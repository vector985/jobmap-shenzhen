import { createDecipheriv } from 'node:crypto';
import { decode, textOf } from './extract.mjs';
import { collectPages, jobFamily, shenzhenLocations } from './official-catalog.mjs';
import { parseEducation, parseMajorBasis } from './zhiye.mjs';

const API = '/api/outer/ats-apply/website/';
const validId = (value) => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

export const mokaEndpoint = (source, action) => new URL(API + action, source.portalUrl);

export function readBootstrap(html, source) {
  const input = html.match(/<input\b[^>]*\bid=["']init-data["'][^>]*>/i)?.[0];
  const value = input?.match(/\bvalue=(["'])(.*?)\1/is)?.[2];
  if (!value) throw new Error('门户没有可读取的公开初始化数据');
  const data = JSON.parse(decode(value));
  if (data.org?.id !== source.orgId || String(data.siteId) !== source.siteId) {
    throw new Error('门户站点标识与配置不符');
  }
  return data.aesIv;
}

// Moka 的匿名职位页面使用公开初始化参数读取其响应格式。
function responseData(response, iv) {
  if (typeof response?.necromancer === 'string') {
    if (typeof iv !== 'string' || Buffer.byteLength(iv) !== 16 || Buffer.byteLength(response.necromancer) !== 16) {
      throw new Error('门户响应格式发生变化');
    }
    const decoder = createDecipheriv('aes-128-cbc', response.necromancer, iv);
    response = JSON.parse(Buffer.concat([
      decoder.update(response.data, 'base64'),
      decoder.final(),
    ]).toString('utf8'));
  }
  if (response?.code !== 0 || response.success === false) throw new Error('门户未返回有效的职位数据');
  return response.data;
}

export async function readMoka(source, request) {
  const iv = readBootstrap(await request(source.portalUrl), source);
  const read = async (name, body) => responseData(
    JSON.parse(await request(mokaEndpoint(source, name), {
      ...body,
      orgId: source.orgId,
      siteId: source.siteId,
    })), iv,
  );
  const snapshot = await collectPages(
    async ({ pageIndex, pageSize }) => {
      const data = await read('jobs', {
        site: source.site,
        needStat: true,
        limit: pageSize,
        offset: pageIndex * pageSize,
      });
      if (data?.jobStats?.orgId !== source.orgId || !Array.isArray(data.jobs)) {
        throw new Error('门户列表标识或格式发生变化');
      }
      return { items: data.jobs, total: data.jobStats.total };
    },
    (row) => row.orgId === source.orgId && validId(row.id) ? row.id.toLowerCase() : '',
    { pageSize: 20, pageLimit: 20 },
  );

  const jobs = [];
  let excluded = 0;
  for (const [id, row] of snapshot.rows) {
    if (!shenzhenLocations(row).length) {
      excluded += 1;
      continue;
    }
    const detail = typeof row.jobDescription === 'string' && row.jobDescription.trim()
      ? row
      : await read('job', { jobId: id });
    const locations = shenzhenLocations(detail);
    if (String(detail?.id).toLowerCase() !== id || detail.orgId !== source.orgId ||
        !detail.title || !locations.length || !['open', 'closed'].includes(detail.status) ||
        typeof detail.jobDescription !== 'string' || !detail.jobDescription.trim()) {
      throw new Error('职位正文、工作地点或状态与列表不一致');
    }
    jobs.push(normalizeMokaJob(detail, source, locations));
  }
  if (!snapshot.rows.size && !snapshot.complete) throw new Error('未取得可验证的职位列表');
  return { ...snapshot, jobs, seenIds: new Set(snapshot.rows.keys()), excluded };
}

function normalizeMokaJob(job, source, locations) {
  const body = textOf(job.jobDescription);
  const parts = body.split(/(?:任职资格|任职要求|岗位要求|职位要求)[：:\s]*/);
  const requirements = parts.length > 1 ? parts.at(-1) : '';
  const education = parseEducation(requirements);
  const major = parseMajorBasis({ title: job.title, require: requirements, duty: body });
  const url = new URL(source.portalUrl);
  url.hash = `/job/${job.id}`;
  return {
    title: job.title.trim(),
    externalId: job.id,
    evidenceKind: 'posting',
    family: jobFamily(job.title),
    type: /实习|\bintern(?:ship)?\b/i.test([job.title, job.category, job.employmentType].join(' ')) ? '实习' : 'unknown',
    status: job.status,
    education: education.display,
    educationLevel: education.level,
    majors: major.majors,
    majorsBasis: major.basis,
    location: locations.join(' / '),
    locationBasis: 'stated',
    postedAt: job.publishedAt?.slice(0, 10) || null,
    url: url.href,
    directPosting: true,
    requireText: requirements.slice(0, 900),
    dutyText: (requirements ? parts[0] : body).slice(0, 900),
  };
}
