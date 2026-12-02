// robots.txt 解析与判定：只实现「最长匹配优先」这一条通行规则，
// 遇到无法解析的行就忽略，不因为格式错误而放行。
import fs from 'node:fs';
import path from 'node:path';
import { networkErrorReason, politeDelay, transientNetworkError } from './http.mjs';

const CACHE_TTL = 1000 * 60 * 60 * 24; // 24h

function parse(text, uaToken) {
  const groups = [];
  let current = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === 'user-agent') {
      if (!current || current.done) {
        current = { agents: [], rules: [], delay: null, sitemaps: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      continue;
    }
    if (!current) continue;
    if (key === 'allow' || key === 'disallow') {
      current.done = true;
      if (!value) continue;
      current.rules.push({ allow: key === 'allow', path: value });
    } else if (key === 'crawl-delay') {
      const n = Number(value);
      if (Number.isFinite(n) && n >= 0) current.delay = n;
    } else if (key === 'sitemap') {
      current.sitemaps.push(value);
    }
  }

  const score = (group) => {
    if (group.agents.includes(uaToken)) return 2;
    if (group.agents.includes('*')) return 1;
    return 0;
  };
  let best = null;
  let bestScore = 0;
  for (const group of groups) {
    const s = score(group);
    if (s > bestScore) {
      best = group;
      bestScore = s;
    }
  }
  return best || { agents: [], rules: [], delay: null, sitemaps: [] };
}

export function isAllowed(group, pathname) {
  const target = pathname && pathname.startsWith('/') ? pathname : `/${pathname || ''}`;
  let decision = true;
  let matchLength = -1;
  for (const rule of group.rules) {
    const anchored = rule.path.endsWith('$');
    const path = anchored ? rule.path.slice(0, -1) : rule.path;
    const pattern = path.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    const length = path.replaceAll('*', '').length;
    if (new RegExp('^' + pattern + (anchored ? '$' : '')).test(target) &&
        (length > matchLength || (length === matchLength && rule.allow))) {
      matchLength = length;
      decision = rule.allow;
    }
  }
  return decision;
}

export async function loadRobots(origin, uaToken, cacheDir) {
  const file = path.join(cacheDir, `${origin.replace(/^https?:\/\//, '').replace(/[^\w.-]+/g, '_')}.json`);
  try {
    const stat = fs.statSync(file);
    if (Date.now() - stat.mtimeMs < CACHE_TTL) {
      const cached = JSON.parse(fs.readFileSync(file, 'utf8'));
      if ([200, 404, 410].includes(cached.status)) return cached;
    }
  } catch {
    /* 无缓存 */
  }
  let text = '';
  let status = 0;
  let reason;
  const host = new URL(origin).host;
  for (let attempt = 0; attempt < 2; attempt++) {
    await politeDelay(host, 1200);
    try {
      const res = await fetch(`${origin}/robots.txt`, {
        headers: { 'user-agent': uaToken, accept: 'text/plain,*/*' },
        redirect: 'follow',
        signal: AbortSignal.timeout(10000),
      });
      const body = res.ok ? await res.text() : '';
      status = res.status;
      text = body;
      reason = undefined;
      break;
    } catch (error) {
      reason = networkErrorReason(error);
      if (attempt || !transientNetworkError(error)) break;
    }
  }
  const group = parse(text, uaToken.replace(/\/.*$/, '').toLowerCase());
  const result = {
    origin,
    status,
    ...(reason ? { reason } : {}),
    fetchedAt: new Date().toISOString(),
    delay: group.delay,
    sitemaps: group.sitemaps,
    rules: group.rules,
    agents: group.agents,
    allowAll: group.rules.length === 0,
  };
  if ([200, 404, 410].includes(status)) {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(result, null, 2));
  }
  return result;
}
