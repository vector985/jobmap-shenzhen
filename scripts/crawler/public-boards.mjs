import { collectPages } from './official-catalog.mjs';
import { publicJob } from './dynamic-board.mjs';

export async function readTencent(source, request) {
  const endpoint = new URL('/api/v1/position/searchPosition', source.portalUrl);
  endpoint.searchParams.set('timestamp', String(Date.now()));
  const result = await collectPages(async ({ pageIndex, pageSize }) => {
    const response = JSON.parse(await request(endpoint, {
      projectIdList: [],
      projectMappingIdList: source.projects,
      keyword: '',
      bgList: [],
      workCountryType: 0,
      workCityList: [],
      recruitCityList: [],
      positionFidList: [],
      pageIndex: pageIndex + 1,
      pageSize,
    }));
    if (response.status !== 0) throw new Error('腾讯校招没有返回有效的实习职位列表');
    return { items: response.data?.positionList, total: response.data?.count };
  }, (row) => row.postId || String(row.id || ''), { pageSize: 10, pageLimit: 10 });
  const jobs = [...result.rows].flatMap(([id, row]) => {
    if (!/实习/.test(row.projectName || row.recruitLabelName || '')) return [];
    const directPosting = /^\d+$/.test(id);
    const url = directPosting ? new URL('/post_detail.html?postid=' + id, source.portalUrl).href : source.portalUrl;
    const job = publicJob({
      id, title: row.positionTitle, location: row.workCities, url, directPosting,
    });
    return job ? [job] : [];
  });
  return { ...result, jobs, seenIds: new Set(result.rows.keys()), excluded: result.rows.size - jobs.length };
}

export function readPhenomPage(html) {
  const match = /phApp\.ddo\s*=\s*(\{[\s\S]*?\});\s*phApp\./.exec(html);
  if (!match) throw new Error('公开职位页面缺少可验证的结构化数据');
  return JSON.parse(match[1]);
}

export async function readPhenom(source, request) {
  const result = await collectPages(async ({ pageIndex, pageSize }) => {
    const url = new URL(source.portalUrl);
    if (pageIndex) url.searchParams.set('from', String(pageIndex * pageSize));
    const data = readPhenomPage(await request(url)).eagerLoadRefineSearch;
    if (data?.status !== 200) throw new Error('官方职位搜索没有返回成功结果');
    return { items: data.data?.jobs, total: data.totalHits };
  }, (job) => String(job.jobId || ''), { pageSize: 10, pageLimit: 6 });

  const jobs = [];
  let unverified = 0;
  const origin = new URL(source.portalUrl).origin;
  for (const [id, row] of result.rows) {
    if (!/^(?:Shenzhen|深圳市?)$/i.test(row.city || '') ||
        !/internship|intern|实习/i.test(row.category + ' ' + row.title)) continue;
    const pathId = row.jobSeqNo || id;
    if (!/^[a-z0-9-]+$/i.test(pathId)) continue;
    const url = new URL('/global/en/job/' + pathId, origin);
    try {
      const detail = readPhenomPage(await request(url)).jobDetail?.data?.job;
      if (!detail || String(detail.jobId) !== id) continue;
      const job = publicJob({
        id, title: row.title, location: row.location || row.city, url: url.href,
        requirements: row.descriptionTeaser || '',
      });
      if (job) jobs.push(job);
    } catch (error) {
      unverified++;
      console.error('· ' + row.title + ' · ' + error.message.split('\n')[0]);
    }
  }
  return {
    ...result, jobs, seenIds: new Set(result.rows.keys()), excluded: result.rows.size - jobs.length,
    complete: result.complete && !unverified,
  };
}
