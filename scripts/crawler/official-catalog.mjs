const text = (value) => String(value ?? '').trim();

export const jobIdentity = (job) => text(job.jobCode || job.externalId || job.id).toLowerCase();

export function jobFamily(title) {
  if (/临床|医学应用|注册法规/.test(title)) return 'med';
  if (/算法|机器学习|识别|图像处理|智能感知/.test(title)) return 'ai';
  if (/硬件|嵌入式|电路|电源/.test(title)) return 'hw';
  if (/测试|品质|质量|运维/.test(title)) return 'qa';
  if (/工艺|制造|生产|供应链/.test(title)) return 'mfg';
  if (/产品经理|设计师/.test(title)) return 'product';
  if (/运营|营销|品牌|销售/.test(title)) return 'biz';
  if (/人力|行政|财务|法务/.test(title)) return 'corp';
  return 'eng';
}

export function workLocation(item) {
  const read = (value) => {
    if (typeof value === 'string') return value.split(/[、,，;；]+/).map(text).filter(Boolean);
    if (Array.isArray(value)) return value.flatMap(read);
    if (!value || typeof value !== 'object') return [];
    const location = [value.provinceName, value.cityName, value.districtName, value.name].filter(Boolean).join('·');
    return location ? [location] : [];
  };
  const fields = ['LocNames', 'locations', 'Locations', 'WorkPlace', 'Workplace', 'WorkLocation', 'workLocation', 'JobLocation', 'CityName', 'cityName'];
  const structured = fields.flatMap((key) => read(item[key]));
  const stated = [item.Require, item.Duty].map(text).flatMap((value) =>
    [...value.matchAll(/(?:^|[\n。；])\s*(?:工作地点|实习地点|工作城市)\s*[:：]\s*([^\n。；<]+)/g)].flatMap((match) => read(match[1])),
  );
  return [...new Set([...structured, ...stated])];
}

export const shenzhenLocations = (item) =>
  workLocation(item).filter((location) => /深圳|\bshenzhen\b/i.test(location));

export async function collectPages(fetchPage, keyOf, { pageSize = 100, pageLimit = 12 } = {}) {
  const rows = new Map();
  let total = null;
  let scanned = 0;
  for (let pageIndex = 0; pageIndex < pageLimit; pageIndex += 1) {
    const page = await fetchPage({ pageIndex, pageSize });
    if (!Array.isArray(page.items) || !Number.isInteger(page.total) || page.total < 0) {
      throw new Error('门户返回了无法识别的职位列表');
    }
    if (total !== null && page.total !== total) {
      return { rows, total, scanned, complete: false };
    }
    total = page.total;
    scanned += page.items.length;
    const before = rows.size;
    for (const item of page.items) {
      const key = keyOf(item);
      if (key) rows.set(key, item);
    }
    if (rows.size === total && scanned === total) return { rows, total, scanned, complete: true };
    if (page.items.length === 0 || rows.size === before || scanned >= total) break;
  }
  return { rows, total, scanned, complete: false };
}

export function mergeSnapshot(previousJobs, observedJobs, { complete, seenIds = new Set(), today, previousCheckedOn }) {
  const previous = new Map(previousJobs.map((job) => [jobIdentity(job), job]));
  const jobs = new Map();
  for (const job of observedJobs) {
    const key = jobIdentity(job);
    if (!key) continue;
    const old = previous.get(key);
    jobs.set(key, {
      ...job,
      firstSeen: old?.firstSeen || old?.lastVerifiedOn || old?.checkedOn || today,
      checkedOn: today,
      lastVerifiedOn: job.status === 'open'
        ? today
        : old?.lastVerifiedOn || (old?.status === 'open' ? old.checkedOn || previousCheckedOn : null) || null,
    });
  }
  for (const [key, old] of previous) {
    if (jobs.has(key)) continue;
    const missing = complete && !seenIds.has(key) && old.status !== 'closed';
    jobs.set(key, {
      ...old,
      attemptedOn: today,
      ...(missing ? { status: 'missing', statusNote: '完整职位列表中未再次观察到该记录' } : {}),
    });
  }
  return [...jobs.values()];
}

export const listedPosting = (job) =>
  job.record === 'posting' && !['closed', 'missing'].includes(job.status);
