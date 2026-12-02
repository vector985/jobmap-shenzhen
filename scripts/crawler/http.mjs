// 抓取层：UA、超时、体积上限、落地缓存与「同源串行」限速。
// 缓存的意义不只是省流量：证据字段要能复现，评审可以只看缓存。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const UA = 'JobMapBot/0.1 (+careers research prototype; respects robots.txt)';
const MAX_BYTES = 3 * 1024 * 1024;
const DEFAULT_TTL = 1000 * 60 * 60 * 24 * 7; // 7 天

const lastHit = new Map();

export async function politeDelay(host, ms) {
  const prev = lastHit.get(host) || 0;
  const wait = prev + ms - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastHit.set(host, Date.now());
}

export function networkErrorReason(error) {
  const causes = error.cause?.errors || [error.cause || error];
  return [...new Set(causes.map((cause) => cause.code || cause.name).filter(Boolean))].join(', ') || error.name;
}

export function transientNetworkError(error) {
  return error.name === 'TimeoutError' ||
    networkErrorReason(error).split(', ').some((code) =>
      /^(?:UND_ERR_(?:CONNECT_TIMEOUT|HEADERS_TIMEOUT|BODY_TIMEOUT|SOCKET)|EAI_AGAIN|ECONNRESET|ETIMEDOUT|ENETUNREACH)$/.test(code),
    );
}

export function sha1(text) {
  return crypto.createHash('sha1').update(text).digest('hex');
}

export function pageCachePath(cacheDir, url) {
  return path.join(cacheDir, sha1(url));
}

export async function fetchPage(url, { cacheDir, ttl = DEFAULT_TTL, refresh = false, redirect = 'follow' } = {}) {
  const base = pageCachePath(cacheDir, url);
  const metaFile = `${base}.json`;
  if (!refresh) {
    try {
      const stat = fs.statSync(metaFile);
      if (Date.now() - stat.mtimeMs < ttl) {
        const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
        const body = fs.readFileSync(`${base}.html`, 'utf8');
        return { ...meta, body, cached: true };
      }
    } catch {
      /* 无缓存 */
    }
  }

  const startedAt = Date.now();
  let res;
  try {
    res = await fetch(url, {
      headers: {
        'user-agent': UA,
        accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.6',
      },
      redirect,
      signal: AbortSignal.timeout(20000),
    });
  } catch (err) {
    return { url, finalUrl: url, status: 0, error: err.name === 'TimeoutError' ? 'timeout' : err.message, fetchedAt: new Date().toISOString(), body: '', cached: false };
  }

  let body = '';
  try {
    const buf = await res.arrayBuffer();
    body = Buffer.from(buf.slice(0, MAX_BYTES)).toString('utf8');
  } catch {
    body = '';
  }

  const meta = {
    url,
    finalUrl: res.url || url,
    status: res.status,
    location: res.headers.get('location') || null,
    contentType: res.headers.get('content-type') || '',
    bytes: Buffer.byteLength(body),
    fetchedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    cached: false,
  };

  if (res.ok && body) {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(`${base}.html`, body);
    fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2));
  }
  return { ...meta, body };
}
