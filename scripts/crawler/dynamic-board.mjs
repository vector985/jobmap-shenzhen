import { jobFamily } from './official-catalog.mjs';
import { parseEducation } from './zhiye.mjs';

const locationPattern = /(?:^|[ >·/、,，])(?:深圳(?:市|总部)?|Shenzhen)(?=$|[ >·/、,，])/i;

export function publicJob({ id, title, location, url, requirements = '', education, directPosting = true }) {
  const value = Array.isArray(location) ? location.join(' / ') : location;
  if (!id || !title || typeof value !== 'string' || !locationPattern.test(value.trim())) return null;
  const degree = parseEducation(requirements);
  return {
    externalId: String(id),
    title: title.trim(),
    family: jobFamily(title),
    type: '实习',
    status: 'open',
    location: value.trim(),
    locationBasis: 'stated',
    url,
    directPosting,
    education: education || degree.display,
    educationLevel: degree.level,
    requireText: requirements.slice(0, 1000),
  };
}

const huawei = {
  path: '/api/apig/channelhw/recruitmentPosition/pub/getJobPage',
  result: (x) => ({ rows: x.data?.result, total: x.data?.pageVO?.totalRows }),
  id: (row) => row.jobId,
  job: (row, source) => {
    const advertisement = String(row.advertisementId || '');
    const directPosting = /^\d+$/.test(advertisement);
    const url = directPosting ? new URL('/cn/job-details?advertisementId=' + advertisement, source.portalUrl).href : source.portalUrl;
    return publicJob({
      id: row.jobId, title: row.jobName, location: row.workPlace, requirements: row.jobRequire || '',
      url, directPosting,
    });
  },
  next: (page, index) => page.locator('li,button').filter({ hasText: new RegExp('^' + index + '$') }).filter({ visible: true }).last(),
};

const bytedance = {
  path: '/api/v1/search/job/posts',
  pageLimit: 24,
  result: (x) => ({ rows: x.data?.job_post_list, total: x.data?.count }),
  id: (row) => row.id,
  job: (row, source) => {
    if (!/实习|intern/i.test(String(row.job_subject?.name?.zh_cn || '') + row.title)) return null;
    return publicJob({
      id: row.id, title: row.title, location: row.city_list?.map((city) => city.name),
      requirements: row.requirement || '',
      url: new URL('/campus/position/' + row.id + '/detail', source.portalUrl).href,
    });
  },
  next: (page) => page.locator('[title="下一页"]').filter({ visible: true }).first(),
};

const ali = {
  path: '/position/search',
  pageLimit: 10,
  result: (x) => ({ rows: x.content?.datas, total: x.content?.totalCount }),
  id: (row) => row.id,
  job: (row, source) => publicJob({
    id: row.id, title: row.name,
    location: row.workLocations?.map((item) => typeof item === 'string' ? item : item?.cityName || item?.name || '').filter(Boolean),
    requirements: row.requirement || '',
    url: new URL('/campus/position/' + row.id, source.portalUrl).href,
  }),
  next: (page) => page.locator('button.next-pagination-item.next-next').filter({ visible: true }).first(),
};

async function capture(page, config, action, predicate = () => true) {
  const [response] = await Promise.all([
    page.waitForResponse((res) => new URL(res.url()).pathname === config.path && res.ok() && predicate(res.request()), { timeout: 12000 }),
    action(),
  ]);
  const { rows, total } = config.result(await response.json());
  if (!Array.isArray(rows) || !Number.isInteger(total) || total < 0) throw new Error('官方职位列表格式变化');
  return { rows, total };
}

async function scan(page, source, pace, config, first) {
  const seen = new Map();
  let batch = first;
  const expected = first.total;
  const pageLimit = config.pageLimit || 5;
  for (let index = 1; index <= pageLimit; index++) {
    if (batch.total !== expected) break;
    const before = seen.size;
    for (const row of batch.rows) {
      const id = config.id(row);
      if (id != null) seen.set(String(id), row);
    }
    if (seen.size >= expected || !batch.rows.length || seen.size === before || index === pageLimit) break;
    const next = config.next(page, index + 1);
    if (!await next.count() || !await next.isEnabled()) break;
    try {
      await pace(source.portalUrl);
      batch = await capture(page, config, () => next.click({ timeout: 5000 }));
    } catch (error) {
      console.error('· 翻页未完成：' + error.message.split('\n')[0]);
      break;
    }
  }
  const jobs = [...seen.values()].map((row) => config.job(row, source)).filter(Boolean);
  return {
    jobs, seenIds: new Set(seen.keys()), scanned: seen.size, total: expected,
    excluded: seen.size - jobs.length, complete: seen.size === expected,
  };
}

export async function readDynamicBoard(page, source, pace, open) {
  if (source.profile === 'huawei') {
    const initial = await capture(page, huawei, open, (request) => request.postDataJSON()?.recruitmentType?.includes('INTERN'));
    return scan(page, source, pace, huawei, initial);
  }
  await open();
  if (source.profile === 'bytedance') {
    const guide = page.getByRole('button', { name: '关闭引导', exact: true });
    if (await guide.waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false)) await guide.click();
    const shenzhen = page.getByText('深圳', { exact: true }).filter({ visible: true }).first();
    await shenzhen.waitFor({ timeout: 22000 });
    await capture(page, bytedance, () => shenzhen.click(), (request) => request.postDataJSON()?.location_code_list?.length > 0);
    const engineering = page.locator('[data-cy-value="研发"]').filter({ visible: true }).first();
    await capture(page, bytedance, () => engineering.click(), (request) => request.postDataJSON()?.job_category_id_list?.length > 0);
    const intern = page.getByText('日常实习', { exact: true }).filter({ visible: true }).first();
    const initial = await capture(page, bytedance, () => intern.click(), (request) => {
      const data = request.postDataJSON();
      return data?.location_code_list?.length > 0 && data?.subject_id_list?.length > 0 && data?.job_category_id_list?.length > 0;
    });
    return scan(page, source, pace, bytedance, initial);
  }
  if (source.profile === 'alibaba') {
    const groups = [];
    for (const name of ['Alibaba Research Intern', 'Alibaba Project Intern']) {
      const option = page.getByText(name, { exact: true }).filter({ visible: true }).first();
      const initial = await capture(page, ali, () => option.click());
      groups.push(await scan(page, source, pace, ali, initial));
    }
    const jobs = [...new Map(groups.flatMap((group) => group.jobs.map((job) => [job.externalId, job]))).values()];
    return {
      jobs, seenIds: new Set(groups.flatMap((group) => [...group.seenIds])),
      scanned: groups.reduce((n, group) => n + group.scanned, 0),
      total: groups.reduce((n, group) => n + group.total, 0),
      excluded: groups.reduce((n, group) => n + group.excluded, 0),
      complete: groups.every((group) => group.complete),
    };
  }
  throw new Error('未知的职位页面类型：' + source.profile);
}
