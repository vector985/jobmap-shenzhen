import { DurableObject } from 'cloudflare:workers';
import { LoginStore, digest, keyed } from './auth-store.mjs';
import { decrypt, equal, fields, reply, signature } from './wechat-protocol.mjs';

const clock = () => Date.now();
const editionPath = /^\/(?:internal|api)\/maps\/([0-9a-f]{64})$/;
const tokenOf = request => /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('Authorization') || '')?.[1] || '';
const response = (status, body = null, headers = {}) => new Response(body, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
});

async function bounded(request, limit) {
  const reader = request.body?.getReader();
  if (!reader || Number(request.headers.get('Content-Length')) > limit) throw Error('size');
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); throw Error('size'); }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export class WechatLogin extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.store = new LoginStore(ctx.storage, env.WX_AES_KEY);
  }
  async wakeCleanup() {
    if (await this.ctx.storage.getAlarm() == null) await this.ctx.storage.setAlarm(clock() + 86_400_000);
  }
  async alarm() {
    this.store.cleanup(clock());
    if (this.store.first('SELECT 1 AS pending FROM sessions LIMIT 1') ||
        this.store.first('SELECT 1 AS extra FROM editions LIMIT 1 OFFSET 1')) await this.wakeCleanup();
  }
  async publish(id, body) {
    this.store.publish(id, body, clock());
    await this.wakeCleanup();
  }
  async follow(person, active, at) {
    this.store.follow(person, active, at);
    await this.wakeCleanup();
  }
  async checkExistingFollower(openId) {
    if (!this.env.WX_APP_SECRET) return null;
    const options = { signal: AbortSignal.timeout(1600) };
    if (!this.access || this.access.until <= clock()) {
      const result = await (await fetch('https://api.weixin.qq.com/cgi-bin/stable_token', {
        ...options, method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grant_type: 'client_credential', appid: this.env.WX_APP_ID, secret: this.env.WX_APP_SECRET }),
      })).json();
      if (!result.access_token) return null;
      this.access = { token: result.access_token, until: clock() + (result.expires_in - 120) * 1000 };
    }
    const params = new URLSearchParams({ access_token: this.access.token, openid: openId });
    const info = await (await fetch('https://api.weixin.qq.com/cgi-bin/user/info?' + params, options)).json();
    if (info.errcode === 40001 || info.errcode === 42001) this.access = null;
    return info.openid === openId && [0, 1].includes(info.subscribe) ? Boolean(info.subscribe) : null;
  }
  async keyword(person, openId, msgId, at) {
    const previous = this.store.known(person);
    if (!previous) {
      const followed = await this.checkExistingFollower(openId).catch(() => null);
      if (followed === null && !this.store.known(person)) return '暂未确认关注状态。请确认已关注；如已关注，请联系公众号管理员。';
      if (followed === true && !this.store.known(person)) this.store.follow(person, true, at);
    }
    const code = this.store.issue(person, msgId, at, clock());
    await this.wakeCleanup();
    return code ? 'JOBMAP 登录验证码：' + code + '。5 分钟内有效，仅限本人使用。' : '请确认已关注公众号，然后重新发送“登录”。';
  }
  async redeem(code, network) {
    const result = this.store.redeem(code, network, clock());
    await this.wakeCleanup();
    return result;
  }
  session(token) { return this.store.session(token, clock()) || null; }
  logout(token) { this.store.logout(token); }
  map(token, id) {
    if (!this.store.session(token, clock())) return { status: 401 };
    const body = this.store.edition(id);
    return body ? { status: 200, body } : { status: 404 };
  }
}

async function callback(request, env, db, params) {
  const stamp = params.get('timestamp') || '', nonce = params.get('nonce') || '';
  if (!/^\d{10}$/.test(stamp) || !nonce || nonce.length > 128 || Math.abs(clock() - Number(stamp) * 1000) > 300_000) return response(403);
  const key = Buffer.from(env.WX_AES_KEY + '=', 'base64');
  if (request.method === 'GET') {
    const echo = params.get('echostr') || '';
    if (echo.length > 2048) return response(400);
    if (params.has('msg_signature')) {
      if (!equal(signature(env.WX_TOKEN, stamp, nonce, echo), params.get('msg_signature'))) return response(403);
      try { return response(200, decrypt(echo, key, env.WX_APP_ID)); } catch { return response(403); }
    }
    return equal(signature(env.WX_TOKEN, stamp, nonce), params.get('signature') || '') ? response(200, echo) : response(403);
  }
  if (request.method !== 'POST') return response(405);
  let data;
  try {
    const { Encrypt } = fields((await bounded(request, 64_000)).toString('utf8'));
    if (!Encrypt || !equal(signature(env.WX_TOKEN, stamp, nonce, Encrypt), params.get('msg_signature') || '')) return response(403);
    data = fields(decrypt(Encrypt, key, env.WX_APP_ID));
  } catch { return response(400); }
  if (![data.FromUserName, data.ToUserName].every(id => /^[\w-]{1,128}$/.test(id || ''))) return response(400);
  const person = keyed(env.WX_AES_KEY, 'follower:' + data.FromUserName);
  const at = Number(data.CreateTime) * 1000;
  if (!Number.isFinite(at) || Math.abs(clock() - at) > 300_000) return response(200, 'success');
  if (data.MsgType === 'event' && ['subscribe', 'unsubscribe'].includes(data.Event)) {
    await db.follow(person, data.Event === 'subscribe', at);
  } else if (data.MsgType === 'text' && data.Content?.trim() === '登录' && /^\d{1,24}$/.test(data.MsgId || '')) {
    const message = await db.keyword(person, data.FromUserName, data.MsgId, at);
    return response(200, reply(data, message, key, env), { 'Content-Type': 'application/xml; charset=utf-8' });
  }
  return response(200, 'success');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url), path = url.pathname;
    if (!env.WX_APP_ID || !env.WX_TOKEN || !/^[A-Za-z0-9+/]{43}$/.test(env.WX_AES_KEY || '')) return response(503);
    const db = env.LOGIN.getByName('jobmap-login-v1');
    if (path === '/wechat') return callback(request, env, db, url.searchParams);
    const id = editionPath.exec(path)?.[1];
    if (id && path.startsWith('/internal/')) {
      if (request.method !== 'PUT') return response(405);
      if (!env.MAP_PUBLISH_TOKEN || !equal('Bearer ' + env.MAP_PUBLISH_TOKEN, request.headers.get('Authorization') || '')) return response(403);
      let body;
      try { body = await bounded(request, 1024 * 1024); } catch { return response(413); }
      if (digest(body) !== id) return response(400);
      await db.publish(id, Uint8Array.from(body).buffer);
      return response(204);
    }
    if (!path.startsWith('/api/')) return response(404);
    if (request.headers.get('Origin') !== env.SITE_ORIGIN) return response(403);
    const headers = { 'Access-Control-Allow-Origin': env.SITE_ORIGIN, Vary: 'Origin',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' };
    if (request.method === 'OPTIONS') return response(204, null, headers);
    const json = (status, value) => response(status, JSON.stringify(value), { ...headers, 'Content-Type': 'application/json' });
    if (request.method === 'POST' && path === '/api/login') {
      let code;
      try { code = JSON.parse((await bounded(request, 512)).toString()).code; } catch { return response(400, null, headers); }
      if (typeof code !== 'string') return response(400, null, headers);
      const { status, ...value } = await db.redeem(code, request.headers.get('CF-Connecting-IP') || 'local');
      return json(status, value);
    }
    const token = tokenOf(request);
    if (!token) return response(401, null, headers);
    if (request.method === 'POST' && path === '/api/logout') {
      await db.logout(token);
      return response(204, null, headers);
    }
    if (request.method === 'GET' && path === '/api/session') {
      const session = await db.session(token);
      return json(session ? 200 : 401, session || {});
    }
    if (request.method === 'GET' && id) {
      const result = await db.map(token, id);
      if (result.status !== 200) return response(result.status, null, headers);
      const stream = new Blob([result.body]).stream().pipeThrough(new DecompressionStream('gzip'));
      return response(200, stream, { ...headers, 'Content-Type': 'text/html; charset=utf-8' });
    }
    return response(404, null, headers);
  },
};
