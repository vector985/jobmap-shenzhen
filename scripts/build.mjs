#!/usr/bin/env node
import { employerScope } from './employer-scope.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { jobIdentity, listedPosting } from './crawler/official-catalog.mjs';
import { shenzhenInternshipPage } from './shenzhen-internship-page.mjs';
import { discoveredPilotJobs } from './crawler/pilot-catalog.mjs';
import { readOfficialSnapshot } from './crawler/snapshot-files.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'data');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DIST = path.join(ROOT, 'dist');

const VIEW = { w: 1180, h: 700 };
const MERCATOR_R = 6378137;

const readJson = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8);
const esc = (value) =>
  String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const mx = (lng) => (MERCATOR_R * lng * Math.PI) / 180;
const my = (lat) => MERCATOR_R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

function geoBounds(geo) {
  const features = geo.features;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const feature of features) {
    for (const polygon of featureRings(feature)) {
      for (const ring of polygon) {
        for (const [lng, lat] of ring) {
          const x = mx(lng);
          const y = my(lat);
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  }
  return minX <= maxX && minY <= maxY ? [minX, maxX, minY, maxY] : null;
}

function segDistSq(p, a, b) {
  let x = a[0];
  let y = a[1];
  let dx = b[0] - x;
  let dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) { x = b[0]; y = b[1]; }
    else if (t > 0) { x += dx * t; y += dy * t; }
  }
  dx = p[0] - x;
  dy = p[1] - y;
  return dx * dx + dy * dy;
}

/** Ramer–Douglas–Peucker，压缩行政边界点数。 */
function simplify(points, eps) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  const threshold = eps * eps;
  while (stack.length) {
    const [first, last] = stack.pop();
    let maxDist = 0;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = segDistSq(points[i], points[first], points[last]);
      if (d > maxDist) { maxDist = d; index = i; }
    }
    if (maxDist > threshold && index > -1) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function featureRings(feature) {
  const geom = feature.geometry;
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  return [];
}

function districtPaths(geo, toPx) {
  const labels = [];
  const paths = [];
  for (const feature of geo.features) {
    const name = feature.properties?.name || '';
    const rings = featureRings(feature);
    let d = '';
    for (const polygon of rings) {
      for (const ring of polygon) {
        const px = simplify(ring.map(([lng, lat]) => toPx(lng, lat)), 0.75);
        if (px.length < 3) continue;
        d += `M${px.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}Z`;
      }
    }
    if (d) paths.push(`<path class="district" vector-effect="non-scaling-stroke" d="${d}"></path>`);

    const center = feature.properties?.centroid || feature.properties?.center;
    if (center) {
      const [x, y] = toPx(center[0], center[1]);
      if (x > -60 && x < VIEW.w + 60 && y > -40 && y < VIEW.h + 40) {
        labels.push({ x, y, name });
      }
    }
  }
  return { paths: paths.join(''), labels };
}

const brandMark = `<svg class="brand-mark" viewBox="0 0 20 20" aria-hidden="true">
  <rect x="0" y="0" width="9" height="9" rx="2.2" fill="currentColor"></rect>
  <rect x="11" y="0" width="9" height="9" rx="2.2" fill="currentColor" opacity=".32"></rect>
  <rect x="0" y="11" width="9" height="9" rx="2.2" fill="currentColor" opacity=".32"></rect>
  <rect x="11" y="11" width="9" height="9" rx="2.2" fill="currentColor" opacity=".92"></rect>
</svg>`;

function reconcilePortalJobs(records, snapshots) {
  return records.flatMap((record) => {
    if (!record.snapshotCompany) return [record];
    const snapshot = snapshots.get(record.snapshotCompany);
    if (snapshot?.city !== 'shenzhen' || snapshot.company !== record.snapshotCompany) return [];
    const job = snapshot.jobs.find((entry) => jobIdentity(entry) === jobIdentity({ jobCode: record.code }));
    if (!job?.jobCode || !['实习', 'intern'].includes(job.type)) return [];
    if (!listedPosting({ ...job, record: job.record || 'posting' })) return [];
    return [{
      ...record,
      firstSeen: job.firstSeen || record.checked,
      checked: job.lastVerifiedOn || job.checkedOn || snapshot.checkedOn || record.checked,
      url: snapshot.portalUrl || record.url,
    }];
  });
}

const [geo, majors, allRecords, allEmployers, locations, styles, js, mapJs] = await Promise.all([
  readJson(path.join(DATA_DIR, 'geo', '440300.json')),
  readJson(path.join(DATA_DIR, 'majors.json')),
  readJson(path.join(DATA_DIR, 'shenzhen-bme-internships.json')),
  readJson(path.join(DATA_DIR, 'shenzhen-bme-employers.json')),
  readJson(path.join(DATA_DIR, 'shenzhen-employer-locations.json')),
  Promise.all(['shenzhen-internships.css', 'map-visuals.css', 'dialog-visuals.css'].map(name =>
    fs.readFile(path.join(PUBLIC_DIR, name), 'utf8'))),
  fs.readFile(path.join(PUBLIC_DIR, 'shenzhen-internships.js')),
  fs.readFile(path.join(PUBLIC_DIR, 'employer-map.js')),
]);
const css = styles.join('\n');
const { employers, records } = employerScope(allEmployers, allRecords);
const tracks = majors.find((major) => major.id === 'bme')?.tracks;
if (!tracks?.length) throw new Error('缺少生医工专业方向');
const bounds = geoBounds(geo);
if (!bounds) throw new Error('缺少深圳行政区划');
const [west, east, south, north] = bounds;
const scale = Math.min((VIEW.w - 96) / (east - west), (VIEW.h - 90) / (north - south));
const toPx = (lng, lat) => [
  VIEW.w / 2 + (mx(lng) - (west + east) / 2) * scale,
  VIEW.h / 2 - (my(lat) - (south + north) / 2) * scale,
];
const map = districtPaths(geo, toPx);

const sources = new Set([
  ...employers.map((employer) => employer.catalog).filter(Boolean),
  ...records.map((record) => record.snapshotCompany).filter(Boolean),
]);
const snapshots = new Map(await Promise.all([...sources].map(async (id) => [id, await readOfficialSnapshot(DATA_DIR, id)])));
const allJobs = [
  ...reconcilePortalJobs(records, snapshots),
  ...discoveredPilotJobs(employers, snapshots, records, map.labels.map((label) => label.name)),
];
const daily = await readJson(path.join(DATA_DIR, 'cache', 'bme-daily.json')).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});
const jobs = allJobs.flatMap((job) => {
  const posting = daily?.postings?.[job.url];
  if (job.closedOn || posting?.state === 'closed') return [];
  return [{ ...job, pay: posting?.pay === undefined ? job.pay : posting.pay }];
});
const assets = {
  bmeCss: 'shenzhen-internships.' + sha1(css) + '.css',
  bmeJs: 'shenzhen-internships.' + sha1(js) + '.js',
  mapJs: 'employer-map.' + sha1(mapJs) + '.js',
};
const authJs = await fs.readFile(path.join(PUBLIC_DIR, 'wechat-login.js'));
assets.authJs = 'wechat-login.' + sha1(authJs) + '.js';
const amapKey = process.env.JOBMAP_AMAP_KEY?.trim();
const serviceHost = process.env.JOBMAP_AMAP_SERVICE_HOST?.trim().replace(/\/$/, '');
const proxyUrl = serviceHost && URL.canParse(serviceHost) ? new URL(serviceHost) : null;
const amap = /^[a-z0-9]{32}$/i.test(amapKey || '') && proxyUrl?.protocol === 'https:' &&
  !proxyUrl.username && !proxyUrl.password && !proxyUrl.search && !proxyUrl.hash &&
  proxyUrl.pathname.endsWith('/_AMapService') ? { key: amapKey, serviceHost: proxyUrl.href } : null;
if ((amapKey || serviceHost) && !amap) console.warn('高德配置不完整或格式无效，使用备用底图。');

const logoDir = path.join(DATA_DIR, 'employer-logos');
const logos = new Map((await fs.readdir(logoDir)).filter((file) => /\.(png|ico)$/.test(file)).map((file) => [file.split('.')[0], file]));
const iconsDir = path.join(ROOT, 'node_modules', '@tabler', 'icons');
const iconNames = ['x', 'search', 'adjustments-horizontal', 'arrow-up-right', 'arrow-left', 'chevron-down', 'plus', 'minus', 'rotate-2', 'bookmark', 'map-pin', 'map', 'list', 'train', 'user', 'current-location', 'building', 'file-search', 'briefcase'];
const icons = new Map(await Promise.all(iconNames.map(async (name) => {
  const svg = await fs.readFile(path.join(iconsDir, 'icons', 'outline', name + '.svg'), 'utf8');
  return [name, svg.trim().replace('<svg', '<svg aria-hidden="true"').replace(/\s+/g, ' ')];
})));
const page = { icons, logos, jobs, tracks, employers, locations, toPx, ...map, brandMark, esc, assets, view: VIEW, amap };
const active = process.env.JOBMAP_AUTH_REQUIRED === 'true';
const origin = process.env.JOBMAP_AUTH_ORIGIN?.trim().replace(/\/$/, '') || '';
if (origin && (!URL.canParse(origin) || new URL(origin).origin !== origin ||
  !(origin.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)))) throw Error('登录 Worker 地址无效');
const qr = await fs.readFile(process.env.JOBMAP_WECHAT_QR_FILE || path.join(DATA_DIR, 'wechat-account.png')).catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});
if (qr && !qr.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) throw Error('公众号图片应为 PNG 原图');
const qrName = qr && 'wechat-account.' + sha1(qr) + '.png';
if (active && (!origin || !qr)) throw Error('正式站启用登录前，请配置登录 Worker 和公众号二维码');
const privatePage = shenzhenInternshipPage({ ...page, prefix: '__JOBMAP__/', member: true });
const bundle = gzipSync(privatePage);
const edition = crypto.createHash('sha256').update(bundle).digest('hex');
const guestPage = (prefix, settings = {}) => shenzhenInternshipPage({ ...page, prefix,
  preview: { origin, edition, qr: qrName ? prefix + 'assets/' + qrName : '', ...settings } });
const home = active ? guestPage('./') : shenzhenInternshipPage({ ...page, prefix: './' });
const shared = active ? guestPage('../') : shenzhenInternshipPage({ ...page, prefix: '../' });

// dist is generated. Resolve it before replacing the old build.
const root = await fs.realpath(ROOT);
const priorOutput = await fs.realpath(DIST).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});
if (priorOutput && priorOutput !== path.join(root, 'dist')) throw new Error('dist 不在项目目录内');
await fs.rm(DIST, { recursive: true, force: true });
const assetsDir = path.join(DIST, 'assets');
const sharedDir = path.join(DIST, 'shenzhen-bme');
const previewDir = path.join(DIST, 'wechat-preview');
await Promise.all([assetsDir, sharedDir, previewDir].map(dir => fs.mkdir(dir, { recursive: true })));
await Promise.all([
  fs.copyFile(path.join(iconsDir, 'LICENSE'), path.join(assetsDir, 'tabler-license.txt')),
  ...[...logos.values()].map((file) => fs.copyFile(path.join(logoDir, file), path.join(assetsDir, file))),
  fs.writeFile(path.join(DIST, 'index.html'), home),
  fs.writeFile(path.join(sharedDir, 'index.html'), shared),
  fs.writeFile(path.join(previewDir, 'index.html'), active ? shared : guestPage('../')),
  fs.writeFile(path.join(assetsDir, assets.authJs), authJs),
  ...(qr ? [fs.writeFile(path.join(assetsDir, qrName), qr)] : []),
  fs.writeFile(path.join(assetsDir, assets.bmeCss), css),
  fs.writeFile(path.join(assetsDir, assets.bmeJs), js),
  fs.writeFile(path.join(assetsDir, assets.mapJs), mapJs),
]);
// Kept outside the public site. Used to compare the actual published job IDs across runs.
const inventory = [...privatePage.matchAll(/<article class="role-card" id="([^"]+)" data-employer="([^"]+)"/g)]
  .map(([, id, employer]) => ({ id, employer }));
await fs.mkdir(path.join(DATA_DIR, 'cache'), { recursive: true });
await fs.writeFile(path.join(DATA_DIR, 'cache', 'member-map.gz'), bundle);
// The browser regression runs against a local Worker with disposable credentials.
await fs.writeFile(path.join(DATA_DIR, 'cache', 'auth-qa.html'), guestPage('../', {
  origin: 'https://wechat.jobmap.invalid', qr: '../assets/edan.ico',
}));
await fs.writeFile(path.join(DATA_DIR, 'cache', 'published-jobs.json'), JSON.stringify(inventory));
console.log('构建完成：深圳生医工实习地图 → dist/');
