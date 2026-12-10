import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';

const origin = process.env.JOBMAP_AUTH_ORIGIN?.trim().replace(/\/$/, '');
if (origin) {
  const url = new URL(origin);
  if (url.origin !== origin || url.protocol !== 'https:') throw Error('Invalid production login endpoint');
  const token = process.env.MAP_PUBLISH_TOKEN;
  if (!token) throw Error('Missing MAP_PUBLISH_TOKEN');
  const body = await fs.readFile(new URL('../data/cache/member-map.gz', import.meta.url));
  const id = createHash('sha256').update(body).digest('hex');
  const result = await fetch(origin + '/internal/maps/' + id, {
    method: 'PUT', redirect: 'error', headers: { Authorization: 'Bearer ' + token }, body,
    signal: AbortSignal.timeout(30000),
  });
  if (result.status !== 204) throw Error('Private map upload failed: HTTP ' + result.status);
  console.log('Verified member map uploaded:', id);
} else if (process.env.JOBMAP_AUTH_REQUIRED === 'true') {
  throw Error('Missing JOBMAP_AUTH_ORIGIN');
}
