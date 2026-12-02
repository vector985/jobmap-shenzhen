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
    if (source.profile === 'moka') {
      await open();
      return await readMokaPage(page, source, pace);
    }
    return await readDynamicBoard(page, source, pace, open);
  } finally {
    await browser.close();
  }
}
