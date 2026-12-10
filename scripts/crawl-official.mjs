import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UA, fetchPage, networkErrorReason, politeDelay, transientNetworkError } from './crawler/http.mjs';
import { isAllowed, loadRobots } from './crawler/robots.mjs';
import { fetchJobPage, hiringTypeOfCategory, normalizeJob, parseJobCode } from './crawler/zhiye.mjs';
import { collectPages, jobFamily, mergeSnapshot, shenzhenLocations } from './crawler/official-catalog.mjs';
import { mokaEndpoint, readMoka } from './crawler/moka.mjs';
import { noticeSnapshot } from './crawler/notice.mjs';
import { readPublicBrowser } from './crawler/public-browser.mjs';
import { readPhenom, readTencent } from './crawler/public-boards.mjs';
import { compactSnapshot } from './crawler/pilot-catalog.mjs';
import { readOfficialSnapshot } from './crawler/snapshot-files.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const OUT = path.join(DATA, 'official');
const ROBOTS = path.join(DATA, 'cache', 'robots');
const PAGES = path.join(DATA, 'cache', 'pages');
const TODAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

async function access(url) {
  const target = new URL(url);
  const policy = await loadRobots(target.origin, UA, ROBOTS);
  if (![200, 404, 410].includes(policy.status)) {
    throw new Error(`无法核对来源访问规则（HTTP ${policy.status}${policy.reason ? '，' + policy.reason : ''}）`);
  }
  if (!isAllowed(policy, target.pathname + target.search)) throw new Error('来源的 robots.txt 禁止访问此路径');
  return { target, delay: Math.max(1200, (policy.delay || 0) * 1000) };
}

async function crawlZhiye(source) {
  const { target, delay } = await access(new URL('/api/Jobad/GetJobAdPageList', source.host));
  const picks = new Map((source.jobs || []).map((job) => [job.code.toLowerCase(), job]));
  const snapshot = await collectPages(
    async (options) => {
      if (source.internSearch) options.keyword = '实习';
      await politeDelay(target.host, delay);
      try {
        return await fetchJobPage(source, { ...options, throttle: false });
      } catch (error) {
        if (!transientNetworkError(error)) throw error;
        await politeDelay(target.host, Math.max(delay, 2400));
        return fetchJobPage(source, { ...options, throttle: false });
      }
    },
    (item) => {
      const code = parseJobCode(item.JobAdName);
      const id = item.JobAdId ?? item.Id ?? item.ID ?? item.id;
      // A single job code may appear in several ads. Count ads for pagination and merge jobs by code later.
      if (source.internSearch && id != null) return String(id);
      return code?.toLowerCase() || (id == null ? '' : String(id).toLowerCase());
    },
  );
  const jobs = [];
  let excluded = 0;
  for (const [key, item] of snapshot.rows) {
    const location = shenzhenLocations(item);
    let selection = picks.get(key);
    if (!selection && source.discover) {
      if (!location.length || (!parseJobCode(item.JobAdName) && !item.JobAdId)) {
        excluded += 1;
        continue;
      }
      const category = hiringTypeOfCategory(item.Category || '');
      const type = /实习/i.test(item.JobAdName) ? 'intern' : category;
      const changed = Date.parse(item.ChangeDate);
      if (Date.parse(item.EndTime) > 0 && Date.parse(item.EndTime) < Date.parse(TODAY)) { excluded++; continue; }
      if (source.internSearch && (type !== 'intern' || !Number.isFinite(changed) ||
          changed < Date.parse(TODAY) - 365 * 86400000)) {
        excluded++;
        continue;
      }
      selection = { family: jobFamily(item.JobAdName), type };
    }
    if (!selection) continue;
    const job = normalizeJob(item, source, selection);
    if (location.length) {
      job.location = location.join(' / ');
      job.locationBasis = 'stated';
    }
    jobs.push(job);
  }
  return { ...snapshot, jobs, seenIds: new Set(jobs.map(job => (job.jobCode || job.externalId).toLowerCase())), excluded };
}

async function crawlMoka(source) {
  const entry = await access(source.portalUrl);
  const list = await access(mokaEndpoint(source, 'jobs'));
  const detail = await access(mokaEndpoint(source, 'job'));
  const delays = new Map([entry, list, detail].map(({ target, delay }) => [target.pathname, delay]));
  return readMoka(source, async (url, body) => {
    const target = new URL(url);
    const delay = delays.get(target.pathname);
    if (target.origin !== entry.target.origin || delay === undefined) throw new Error('门户请求不在登记路径内');
    await politeDelay(target.host, delay);
    const response = await fetch(target, {
      method: body ? 'POST' : 'GET',
      headers: {
        'user-agent': UA,
        accept: body ? 'application/json' : 'text/html',
        referer: entry.target.href,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`门户返回 HTTP ${response.status}`);
    const result = await response.text();
    if (Buffer.byteLength(result) > 3 * 1024 * 1024) throw new Error('门户响应超过体积限制');
    return result;
  });
}

async function crawlNotice(source) {
  const { target, delay } = await access(source.portalUrl);
  await politeDelay(target.host, delay);
  const page = await fetchPage(target.href, { cacheDir: PAGES, refresh: true });
  if (page.status !== 200 || !page.body || new URL(page.finalUrl).origin !== target.origin) {
    throw new Error(`公告页面未读取成功（HTTP ${page.status}）`);
  }
  const snapshot = noticeSnapshot(source, { html: page.body, today: TODAY });
  return { jobs: snapshot.jobs, scanned: 1, total: 1, complete: true };
}

async function crawlPublicBrowser(source) {
  const pace = async (url) => {
    const { target, delay } = await access(url);
    await politeDelay(target.host, delay);
  };
  try {
    return await readPublicBrowser(source, pace);
  } catch (error) {
    if (source.profile !== 'bytedance' || error.name !== 'TimeoutError') throw error;
    console.log('字节招聘页面加载超时，重新读取一次');
    return readPublicBrowser(source, pace);
  }
}

async function crawlPublicBoard(source, read) {
  return read(source, async (url, body) => {
    const { target, delay } = await access(url);
    if (target.origin !== new URL(source.portalUrl).origin) throw new Error('招聘来源跳转到未登记站点');
    const options = {
      method: body ? 'POST' : 'GET', redirect: 'error',
      headers: { 'user-agent': UA, ...(body ? { 'content-type': 'application/json', referer: source.portalUrl } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    };
    for (let attempt = 0; ; attempt++) {
      await politeDelay(target.host, attempt ? Math.max(delay, 2500) : delay);
      try {
        const response = await fetch(target, { ...options, signal: AbortSignal.timeout(18000) });
        if (response.ok) return await response.text();
        if (!attempt && [408, 500, 502, 503, 504].includes(response.status)) {
          await response.body?.cancel();
          continue;
        }
        throw new Error('官方页面 HTTP ' + response.status);
      } catch (error) {
        if (attempt || !transientNetworkError(error)) throw error;
      }
    }
  });
}

const adapters = {
  zhiye: crawlZhiye, moka: crawlMoka, notice: crawlNotice, browser: crawlPublicBrowser,
  phenom: (source) => crawlPublicBoard(source, readPhenom),
  tencent: (source) => crawlPublicBoard(source, readTencent),
};
const sources = JSON.parse(await fs.readFile(path.join(DATA, 'official-sources.json'), 'utf8'));
const ids = new Set(process.argv.slice(2));
for (const id of ids) {
  if (!sources.some((source) => source.id === id)) throw new Error(`未知来源：${id}`);
}
await fs.mkdir(OUT, { recursive: true });
for (const source of sources) {
  if (ids.size && !ids.has(source.id)) continue;
  const file = path.join(OUT, `${source.id}.json`);
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    const read = adapters[source.kind];
    if (!read) throw new Error(`未知来源类型：${source.kind}`);
    const previous = await readOfficialSnapshot(DATA, source.id);
    let scan;
    try {
      scan = await read(source);
    } catch (error) {
      // Do not retry access restrictions, throttling or invalid data.
      if (!['moka', 'notice'].includes(source.kind) ||
          !(transientNetworkError(error) || /HTTP (?:408|500|502|503|504)\b/.test(error.message))) throw error;
      console.log(source.id + ' · 临时错误，退避后重试一次');
      await politeDelay(new URL(source.portalUrl).host, 3500);
      scan = await read(source);
    }
    if (!scan.complete && !scan.jobs.length) throw new Error('来源未完整读取且没有可入库记录');
    const jobs = mergeSnapshot(previous?.jobs || [], scan.jobs, {
      complete: scan.complete,
      seenIds: scan.seenIds,
      today: TODAY,
      previousCheckedOn: previous?.checkedOn,
    });
    const snapshot = {
      company: source.company,
      city: source.city,
      portalUrl: source.portalUrl,
      note: source.note,
      fetchedAt: new Date().toISOString(),
      checkedOn: scan.complete ? TODAY : previous?.checkedOn || null,
      portalTotal: scan.total,
      portalScanned: scan.scanned,
      complete: scan.complete,
      excludedUnconfirmed: scan.excluded || 0,
      jobs,
      missing: jobs.filter((job) => job.status === 'missing').map((job) => job.jobCode || job.externalId),
    };
    const output = process.env.JOBMAP_COMPACT_SNAPSHOTS === '1' ? compactSnapshot(snapshot) : snapshot;
    await fs.writeFile(temporary, `${JSON.stringify(output, null, 2)}\n`);
    await fs.rename(temporary, file);
    console.log(`✓ ${source.id} · 观察到 ${scan.jobs.length} 条 · ${scan.complete ? '完整读取' : '部分读取'} · 跳过地点或编号未确认 ${scan.excluded || 0} 条`);
  } catch (error) {
    await fs.unlink(temporary).catch(() => {});
    const reason = error.cause ? `（${networkErrorReason(error)}）` : '';
    console.error(`✗ ${source.id} · ${error.message}${reason} · 保留上次快照`);
    process.exitCode = 1;
  }
}
