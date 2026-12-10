import { Miniflare } from 'miniflare';
import { randomBytes, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { encrypt, decrypt, fields, signature } from '../deploy/wechat-protocol.mjs';

export async function wechatFixture(site) {
  const key = randomBytes(32);
  const settings = { WX_APP_ID: 'wxTestAccount', WX_TOKEN: randomBytes(16).toString('hex'),
    WX_AES_KEY: key.toString('base64').slice(0, -1), MAP_PUBLISH_TOKEN: randomBytes(32).toString('hex'), SITE_ORIGIN: site };
  const modules = {};
  for (const name of ['auth-worker.mjs', 'auth-store.mjs', 'wechat-protocol.mjs']) {
    modules[name] = { type: 'esm', contents: await readFile(new URL('../deploy/' + name, import.meta.url), 'utf8') };
  }
  const env = Object.fromEntries(Object.entries(settings).map(([k, value]) => [k, { type: 'text', value }]));
  env.LOGIN = { type: 'durable-object', worker: 'jobmap', exportName: 'WechatLogin' };
  const mf = new Miniflare({ workers: [{ config: {
    name: 'jobmap', compatibilityDate: '2026-06-01', compatibilityFlags: ['nodejs_compat'],
    manifest: { mainModule: 'auth-worker.mjs', modules }, env,
    exports: { WechatLogin: { type: 'durable-object', storage: 'sqlite' } },
  } }] });
  const origin = 'https://wechat.jobmap.invalid';
  const request = (path, init) => mf.dispatchFetch(origin + path, init);
  function event(person, type, value, msgId = String(Date.now()), second = Math.floor(Date.now()/1000)) {
    const xml = '<xml><ToUserName>gh_Test</ToUserName><FromUserName>' + person + '</FromUserName><CreateTime>' + second +
      '</CreateTime><MsgType>' + type + '</MsgType>' + (type === 'text' ? '<MsgId>' + msgId + '</MsgId><Content>' + value +
      '</Content>' : '<Event>' + value + '</Event>') + '</xml>';
    const ciphertext = encrypt(xml, key, settings.WX_APP_ID), stamp = String(second), nonce = 'fixture';
    const sig = signature(settings.WX_TOKEN, stamp, nonce, ciphertext);
    return { path: '/wechat?' + new URLSearchParams({ timestamp: stamp, nonce, msg_signature: sig, encrypt_type: 'aes' }),
      init: { method: 'POST', body: '<xml><Encrypt><![CDATA[' + ciphertext + ']]></Encrypt></xml>' } };
  }
  async function send(...args) {
    const {path, init} = event(...args);
    const res = await request(path, init);
    if (res.status !== 200) throw Error('WeChat callback HTTP ' + res.status);
    const body = await res.text();
    if (body === 'success') return '';
    const envelope = fields(body);
    if (envelope.MsgSignature !== signature(settings.WX_TOKEN, envelope.TimeStamp, envelope.Nonce, envelope.Encrypt)) throw Error('Reply signature');
    return fields(decrypt(envelope.Encrypt, key, settings.WX_APP_ID)).Content;
  }
  const login = code => request('/api/login', { method: 'POST', headers: { Origin: site, 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
  async function publish(bytes) {
    const id = createHash('sha256').update(bytes).digest('hex');
    const result = await request('/internal/maps/' + id, { method: 'PUT', headers: { Authorization: 'Bearer ' + settings.MAP_PUBLISH_TOKEN }, body: bytes });
    if (result.status !== 204) throw Error('Publication HTTP ' + result.status);
    return id;
  }
  return { dispose: () => mf.dispose(), event, request, send, login, publish, settings };
}
