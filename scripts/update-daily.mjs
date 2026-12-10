import { employerScope } from './employer-scope.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { UA, fetchPage, politeDelay } from './crawler/http.mjs';
import { loadRobots, isAllowed } from './crawler/robots.mjs';
import { extract, textOf } from './crawler/extract.mjs';
import { postingState, readablePage, transientStatus } from './crawler/health.mjs';
import { payFromPosting } from './crawler/internship-terms.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const data = path.join(root, 'data');
const cache = path.join(data, 'cache');
const reportFile = path.join(cache, 'bme-daily.json');
const lockFile = path.join(cache, 'bme-daily.lock');
const validPolicy = new Set([200, 404, 410]);
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
const readJson = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
const optionalJson = (file) => readJson(file).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});

async function runScript(name, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, 'scripts', name), ...args], { cwd: root, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

async function inspect(url, robots) {
  try {
    let target = new URL(url);
    if (target.protocol !== 'https:') return { status: 0, reason: '仅抓取 HTTPS 来源' };
    const origin = target.origin;
    if (!robots.has(origin)) robots.set(origin, loadRobots(origin, UA, path.join(cache, 'robots')));
    const rules = await robots.get(origin);
    if (!validPolicy.has(rules.status)) return { status: rules.status, reason: '访问规则读取失败' };
    for (let redirects = 0; redirects <= 3; redirects++) {
      if (!isAllowed(rules, target.pathname + target.search)) return { status: 0, reason: '来源禁止自动读取' };
      await politeDelay(target.host, Math.max(1200, (rules.delay || 0) * 1000));
      const page = await fetchPage(target.href, { refresh: true, redirect: 'manual', cacheDir: path.join(cache, 'pages') });
      if (page.status >= 300 && page.status < 400 && page.location) {
        const next = new URL(page.location, target);
        if (next.origin !== origin) return { status: page.status, reason: '入口跳转到另一站点，待人工确认', finalUrl: next.href };
        target = next;
        continue;
      }
      return page;
    }
    return { status: 0, reason: '入口跳转次数过多' };
  } catch (error) {
    return { status: 0, reason: error.message };
  }
}

async function inspectSources(employers, records, report) {
  const sources = new Map();
  function add(url, options) {
    sources.set(url, { ...sources.get(url), ...options });
  }
  for (const employer of employers) {
    if (employer.url && report.employers[employer.id]?.attempt.result !== 'complete') {
      add(employer.url, { employer });
    }
  }
  for (const job of records) {
    if (job.closedOn || job.snapshotCompany || (job.deadline && job.deadline < today())) continue;
    add(job.url, { posting: true });
  }

  const hosts = new Map();
  for (const entry of sources) {
    const host = new URL(entry[0]).host;
    if (!hosts.has(host)) hosts.set(host, []);
    hosts.get(host).push(entry);
  }
  const queue = [...hosts.values()];
  const robots = new Map();
  const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
    let group;
    while ((group = queue.shift())) {
      for (const [url, options] of group) {
        let page = await inspect(url, robots);
        if (!page.reason && transientStatus(page.status)) {
          await politeDelay(new URL(url).host, 3000);
          page = await inspect(url, robots);
        }
        const at = new Date().toISOString();
        const read = readablePage(page);
        const attempt = { at, status: page.status, result: read ? 'read' : page.reason || page.error || '未读取成功' };
        if (page.finalUrl && page.finalUrl !== url) attempt.finalUrl = page.finalUrl;
        console.log((read ? '✓ ' : '· ') + url + ' · ' + attempt.result);
        if (options.employer) {
          const id = options.employer.id;
          const old = report.employers[id];
          const lastSuccessful = read ? {
            at,
            // These are leads from an entry page. They need a Shenzhen location and internship evidence.
            candidates: extract(page.body, page.finalUrl, { limit: 12 }).candidates
              .filter((candidate) => candidate.kind === 'internship'),
          } : options.employer.catalog ? old?.portalLastSuccessful : old?.lastSuccessful;
          report.employers[id] = options.employer.catalog
            ? { ...old, portalAttempt: attempt, portalLastSuccessful: lastSuccessful }
            : { url, attempt, lastSuccessful };
        }
        if (options.posting) {
          const previous = report.postings[url];
          const text = read ? textOf(page.body.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')) : '';
          const samePage = read && new URL(page.finalUrl).pathname === new URL(url).pathname;
          const state = postingState(page.status, samePage ? text : '', previous?.state);
          const pay = samePage
            ? payFromPosting(page.body, page.finalUrl)
            : undefined;
          report.postings[url] = { state, attempt, lastReadableAt: read ? at : previous?.lastReadableAt, pay: pay === undefined ? previous?.pay : pay };
        }
      }
    }
  });
  await Promise.all(workers);
}

await fs.mkdir(cache, { recursive: true });
let lock;
try {
  lock = await fs.open(lockFile, 'wx');
} catch (error) {
  if (error.code === 'EEXIST') throw new Error('已有每日更新在运行，请检查 data/cache/bme-daily.lock');
  throw error;
}

try {
  const [allEmployers, allRecords, previous] = await Promise.all([
    readJson(path.join(data, 'shenzhen-bme-employers.json')),
    readJson(path.join(data, 'shenzhen-bme-internships.json')),
    optionalJson(reportFile),
  ]);
  const { employers, records } = employerScope(allEmployers, allRecords);
  const startedAt = new Date().toISOString();
  const report = {
    startedAt,
    employers: previous?.employers || {},
    postings: previous?.postings || {},
  };
  const catalogs = employers.filter((employer) => employer.catalog);
  report.catalogExit = catalogs.length ? await runScript('crawl-official.mjs', catalogs.map((employer) => employer.catalog)) : 0;
  for (const employer of catalogs) {
    const snapshot = await optionalJson(path.join(data, 'official', employer.catalog + '.json'));
    const fresh = snapshot?.fetchedAt >= startedAt;
    report.employers[employer.id] = {
      ...report.employers[employer.id],
      url: employer.url,
      attempt: { at: new Date().toISOString(), result: fresh ? (snapshot.complete ? 'complete' : 'partial') : 'catalog-unavailable' },
      lastSuccessful: fresh ? {
        at: snapshot.fetchedAt,
        complete: snapshot.complete,
        records: snapshot.jobs.length,
      } : report.employers[employer.id]?.lastSuccessful,
    };
  }
  await inspectSources(employers, records, report);
  report.completedAt = new Date().toISOString();
  const temporary = reportFile + '.' + process.pid + '.tmp';
  await fs.writeFile(temporary, JSON.stringify(report, null, 2) + '\n');
  await fs.rename(temporary, reportFile);
  const buildExit = await runScript('build.mjs');
  const read = [...Object.values(report.employers), ...Object.values(report.postings)]
    .flatMap((entry) => [entry.attempt, entry.portalAttempt])
    .filter((attempt) => attempt?.at >= startedAt && ['read', 'complete', 'partial'].includes(attempt.result)).length;
  console.log('本次成功读取 ' + read + ' 个来源或岗位页面。记录：data/cache/bme-daily.json');
  process.exitCode = buildExit || (read ? 0 : 1);
} finally {
  await lock.close();
  await fs.unlink(lockFile);
}
