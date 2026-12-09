import { createHash } from 'node:crypto';
import { chromium } from 'playwright-core';
import { jobFamily } from './official-catalog.mjs';
import { parseEducation } from './zhiye.mjs';
import { readDynamicBoard } from './dynamic-board.mjs';

export const shenzhenCity = /(?:^|[ >·/、,，])(?:深圳(?:市|总部)?|Shenzhen)(?=$|[ >·/、,，])/i;
const internshipTitle = /实习|\bintern(?:ship)?\b/i;
const degreeLevels = { 本科: 2, 硕士: 3, 博士: 4, 研究生: 3 };

export function browserJob({ id, title, location, url, requirements, educationText = '', status = 'open' }) {
  const explicitDegree = /(?:^|\n)学历要求\n(?:学历要求\n)?(本科|硕士|博士|研究生)(?:及以上)?(?:\n|$)/.exec(educationText)?.[1];
  const degree = parseEducation(requirements);
  return {
    externalId: String(id),
    title,
    family: jobFamily(title),
    type: '实习',
    status,
    location,
    locationBasis: 'stated',
    url,
    directPosting: true,
    education: explicitDegree || degree.display,
    educationLevel: explicitDegree ? degreeLevels[explicitDegree] : degree.level,
    ...(explicitDegree ? { educationBasis: 'stated' } : {}),
    requireText: requirements.slice(0, 1000),
  };
}

async function readMokaPage(page, source, pace) {
  const selector = source.projectTitle ? '[class*=" list-"] > a[href*="#/job/"]' : 'a[href*="#/job/"]';
  const anchors = page.locator(selector);
  if (source.projectTitle) {
    await page.getByText(source.projectTitle, { exact: true }).click();
    await page.waitForURL((url) => url.hash.includes('/jobs?project='));
  }
  await page.waitForFunction(({ selector, project }) => {
    const count = document.body.innerText.match(/(\d+)\s*结果/);
    const links = document.querySelectorAll(selector);
    return count && links.length > 0 && (!project ||
      (links.length === Number(count[1]) && /实习/.test(links[0].innerText.split('\n')[0])));
  }, { selector, project: Boolean(source.projectTitle) });
  const totalText = await page.locator('body').innerText();
  const expected = Number(totalText.match(/(\d+)\s*结果/)?.[1]);
  const items = await anchors.evaluateAll((links) => links.map((a) => ({
    url: a.href,
    text: a.innerText,
  })));
  const byId = new Map();
  for (const item of items) {
    const id = /#\/job\/([0-9a-f-]{36})(?:[?&]|$)/i.exec(item.url)?.[1];
    if (!id || new URL(item.url).origin !== new URL(source.portalUrl).origin) continue;
    byId.set(id, item);
  }
  const jobs = [];
  let excluded = 0;
  let unverified = 0;
  for (const [id, item] of byId) {
    const title = item.text.split('\n').find(Boolean)?.trim();
    if (!title || !internshipTitle.test(title)) {
      excluded++;
      continue;
    }
    if (!source.projectTitle) {
      const [header, requirements = ''] = item.text.split(/工作职责[：:\s]*/);
      const location = header.split('\n').find((line) => shenzhenCity.test(line.trim()));
      if (location) jobs.push(browserJob({ id, title, location: location.trim(), url: item.url, requirements }));
      else excluded++;
      continue;
    }
    try {
      await pace(item.url);
      await page.goto(item.url, { waitUntil: 'domcontentloaded' });
      await page.getByText('职位描述', { exact: true }).first().waitFor({ timeout: 7000 });
      await page.getByText(title, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 7000 });
      const body = await page.locator('body').innerText();
      const [header, detail = ''] = body.split(/\n职位描述\n/);
      const [description, educationText = ''] = detail.split(/\n职位信息\n/);
      const place = /(?:^|\n)工作地点\n(?:工作地点\n)?([^\n]+)/.exec(educationText)?.[1];
      const location = place && shenzhenCity.test(place.trim()) ? place : null;
      if (!location) {
        excluded++;
        continue;
      }
      const requirements = /(?:任职要求|任职资格|职位要求)[：:\s]*([\s\S]*?)(?=工作职责|岗位职责|$)/.exec(description)?.[1] || '';
      if (!/申请职位|职位已下线|该职位已关闭/.test(header)) throw new Error('职位详情未显示申请状态');
      jobs.push(browserJob({
        id, title, location: location.trim(), url: item.url, requirements, educationText,
        status: /职位已下线|该职位已关闭/.test(header) ? 'closed' : 'open',
      }));
    } catch (error) {
      unverified++;
      console.error('· ' + title + ' · ' + error.message.split('\n')[0]);
    }
  }
  return {
    jobs, excluded, seenIds: new Set(byId.keys()), scanned: byId.size, total: expected,
    complete: !unverified && Number.isFinite(expected) && byId.size === expected,
  };
}

// Only the internship table is evidence. Product pages and office addresses are not.
export function honorRows(text, portalUrl) {
  const rows = [];
  const pattern = /^([^\n]+)\n([^\n]+类)\n([^\n]+)\n实习\n(\d{4}-\d{2}-\d{2})$/gm;
  for (const [, title, , cities] of text.replaceAll('\r', '').matchAll(pattern)) {
    const id = createHash('sha1').update(title.trim()).digest('hex').slice(0, 16);
    const job = browserJob({ id, title: title.trim(), location: cities, url: portalUrl, requirements: '' });
    rows.push({ ...job, directPosting: false });
  }
  return rows;
}

async function readHonor(page, source, pace) {
  const rows = new Map();
  let complete = false;
  for (let index = 1; index <= 10; index++) {
    await page.waitForFunction(() => /\n实习\n\d{4}-\d\d-\d\d/.test(document.body.innerText));
    const body = await page.locator('body').innerText();
    const part = honorRows(body, source.portalUrl);
    if (!part.length || part.length !== (body.match(/\n实习\n/g) || []).length) break;
    for (const job of part) rows.set(job.externalId, job);
    const footer = body.split(/\n实习\n\d{4}-\d\d-\d\d\n/).at(-1);
    if (!footer.includes('跳至')) break;
    if (!footer.split('\n').includes(String(index + 1))) { complete = true; break; }
    await pace(source.portalUrl);
    await page.getByText(String(index + 1), { exact: true }).last().click();
    await page.waitForFunction(title => !document.body.innerText.split('\n').includes(title), part[0].title);
  }
  const jobs = [...rows.values()].filter(job => shenzhenCity.test(job.location));
  return { jobs, complete, total: rows.size, scanned: rows.size, seenIds: new Set(jobs.map(job => job.externalId)) };
}

export function readDetailText(text, url) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const path = new URL(url).pathname;
  const id = path.match(/\/(?:position|INTERN)\/([a-f0-9-]+)/i)?.[1];
  if (!id) throw new Error('职位网址缺少编号');
  if (/职位已下线|职位已关闭|职位已结束|职位已停止招聘|该职位不存在|职位已失效/.test(text)) {
    return { externalId: id, status: 'closed', url };
  }
  const baidu = path.includes('/INTERN/');
  const at = lines.findIndex(line => baidu ? /深圳市.*实习项目/.test(line) : /^深圳.*校招实习/.test(line));
  const title = lines[at - (baidu ? 2 : 1)];
  if (at < 1 || !title || !title.includes('实习') || !lines.some(line => /^(投递|申请职位|立即投递)$/.test(line))) return null;
  const requirements = text.split(/(?:职位要求|任职要求|职责要求|任职资格)[：:]?/).at(-1);
  return browserJob({ id, title, location: '深圳市', url, requirements });
}

// Public detail pages must still name Shenzhen, show internship status and offer an application action.
async function readDetails(page, source, pace) {
  const jobs = [];
  for (const url of source.details) {
    if (new URL(url).origin !== new URL(source.portalUrl).origin) throw new Error('详情页域名不匹配');
    await pace(url);
    try {
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 14000 });
      if (!response?.ok() || new URL(page.url()).pathname !== new URL(url).pathname) continue;
      await page.waitForFunction(() => /(?:^|\n)(?:投递|申请职位|立即投递)(?:\n|$)|职位已|该职位不存在/.test(document.body.innerText), null, { timeout: 10000 });
      const job = readDetailText(await page.locator('body').innerText(), url);
      if (job) jobs.push(job);
    } catch (error) {
      console.warn('未能核查职位详情', source.id, error.name);
    }
  }
  return { jobs, complete: jobs.length === source.details.length, total: source.details.length, scanned: jobs.length,
    seenIds: new Set(jobs.map(job => job.externalId)) };
}

export async function readPublicBrowser(source, pace) {
  const channel = process.env.JOBMAP_BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chromium');
  const browser = await chromium.launch({ channel, headless: true });
  try {
    const context = await browser.newContext({ locale: source.profile === 'alibaba' ? 'en-US' : 'zh-CN' });
    const page = await context.newPage();
    page.setDefaultTimeout(18000);
    const open = async () => {
      await pace(source.portalUrl);
      const waitUntil = source.profile === 'bytedance' ? 'commit' : 'domcontentloaded';
      const response = await page.goto(source.portalUrl, { waitUntil, timeout: 22000 });
      if (!response?.ok() || new URL(page.url()).origin !== new URL(source.portalUrl).origin) {
        throw new Error('无法读取官方招聘页面');
      }
    };
    if (source.profile === 'details') return await readDetails(page, source, pace);
    if (source.profile === 'honor') {
      await open();
      return await readHonor(page, source, pace);
    }
    if (source.profile === 'moka') {
      await open();
      return await readMokaPage(page, source, pace);
    }
    return await readDynamicBoard(page, source, pace, open);
  } finally {
    await browser.close();
  }
}
