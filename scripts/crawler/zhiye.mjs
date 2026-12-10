// 北森（zhiye.com）招聘门户适配器。
// 说明：门户的职位详情是 SPA 内嵌展开，没有可分享的单条 URL，
// 所以证据 = 门户地址 + 职位编号 + 官方原文摘录 + 采集时间（全部落盘）。
import { UA, politeDelay } from './http.mjs';

const MAJOR_RULES = [
  { id: 'bme', re: /生物医学工程|医学影像|医学图像|生物医学|临床医学|影像学|医疗器械/ },
  { id: 'ai', re: /人工智能|机器学习|深度学习|计算机视觉|数据科学|大模型/ },
  { id: 'cs', re: /计算机科学|软件工程|计算机技术|信息与计算|信息学|计算机/ },
  { id: 'ee', re: /电子信息|通信工程|电子科学|微电子|集成电路|电气工程|信号处理|电路/ },
  { id: 'rob', re: /机器人|自动化|控制工程|控制科学/ },
  { id: 'ie', re: /工业工程|机械工程|机械设计|机电|仪器仪表|精密仪器|材料科学|光学工程|流体力学/ },
];

const EDU_RULES = [
  { label: '博士', re: /博士/ },
  { label: '硕士', re: /硕士|研究生/ },
  { label: '本科', re: /本科|学士/ },
  { label: '大专', re: /大专|专科/ },
];

export function parseMajors(text) {
  const hits = MAJOR_RULES.filter((r) => r.re.test(text)).map((r) => r.id);
  return [...new Set(hits)].sort();
}

const EDU_LEVEL = { 大专: 1, 本科: 2, 硕士: 3, 博士: 4 };

/** 学历是「最低门槛」：返回 label / level / display（如「本科及以上」） */
export function parseEducation(text) {
  // 按「第一次出现」取学历，避免把正文里顺带提到的「博士后」当成岗位要求。
  const hay = String(text || '');
  let best = null;
  for (const rule of EDU_RULES) {
    const m = new RegExp(`${rule.re.source}(?=[^。；;\\n]{0,12}(?:学历|学位|以上|或))|${rule.re.source}学历`).exec(hay);
    if (m && (best === null || m.index < best.index)) best = { index: m.index, label: rule.label };
  }
  if (!best) return { label: '未披露', level: null, display: '未披露' };
  const tail = hay.slice(best.index, best.index + 26);
  const min = /以上/.test(tail);
  return { label: best.label, level: EDU_LEVEL[best.label], display: min ? `${best.label}及以上` : best.label };
}

/**
 * 专业要求分三级：
 * explicit 原文把专业写进「任职要求」；preferred 原文写「相关专业优先」；
 * inferred 原文明细里没有专业，只按技能词推断。
 */
export function parseMajorBasis({ title = '', duty = '', require = '' }) {
  const req = String(require || '');
  const inRequire = parseMajors(req);
  // 只有「专业…优先」挨在一起才算降级；「有经验者优先」不影响专业依据
  const preferred = /(?:相关)?专业[^。；\n]{0,12}优先|优先[^。；\n]{0,12}专业/.test(req);
  if (inRequire.length) return { majors: inRequire, basis: preferred ? 'preferred' : 'explicit' };
  const inferred = parseMajors(`${title}\n${req}\n${duty}`);
  return { majors: inferred, basis: inferred.length ? 'inferred' : 'undisclosed' };
}

export function parseJobCode(title) {
  const m = String(title).match(/[（(]\s*(J\d+)\s*[)）]/);
  return m ? m[1] : null;
}

export function cleanTitle(title) {
  return String(title).replace(/[（(]\s*J\d+\s*[)）]\s*$/, '').trim();
}

export function hiringTypeOfCategory(category = '') {
  const label = typeof category === 'string' ? category : JSON.stringify(category || '');
  if (/实习/.test(label)) return 'intern';
  if (/校园|校招/.test(label)) return 'campus';
  if (/社会|社招/.test(label)) return 'social';
  return 'unknown';
}

function excerpt(text, limit = 260) {
  const s = String(text || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
  return s.length > limit ? `${s.slice(0, limit)}…` : s;
}

/** 拉取门户职位列表（北森开放接口，需要 XHR 头，不需要登录） */
export async function fetchJobPage(source, { pageSize = 50, keyword = '', pageIndex = 0, throttle = true } = {}) {
  if (throttle) await politeDelay(new URL(source.host).host, 1200);
  const res = await fetch(`${source.host}/api/Jobad/GetJobAdPageList`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      'x-requested-with': 'XMLHttpRequest',
      referer: `${source.host}/`,
      'user-agent': UA,
    },
    body: JSON.stringify({
      PageIndex: pageIndex,
      PageSize: pageSize,
      KeyWords: keyword,
      SpecialType: 0,
      PortalId: source.portalId,
      DisplayFields: ['Category', 'LocNames', 'LocId', 'Degree', 'Location', 'WorkPlace', 'Loc', 'Require', 'Duty', 'EndTime'],
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  if (!Array.isArray(json.Data) || !Number.isInteger(json.Count)) {
    throw new Error('北森列表的返回结构已变化');
  }
  return { total: json.Count, items: json.Data };
}

/** 把门户条目归一化成本站的岗位记录 */
export function normalizeJob(item, source, selection) {
  const title = cleanTitle(item.JobAdName);
  const code = parseJobCode(item.JobAdName);
  const text = `${item.Require || ''}\n${item.Duty || ''}`;
  const majorInfo = parseMajorBasis({ title, duty: item.Duty, require: item.Require });
  const degree = /^(本科|硕士|博士|大专)(?:及以上)?$/.exec(item.Degree || '');
  const edu = degree ? { display: item.Degree, level: EDU_LEVEL[degree[1]] } : parseEducation(text);
  return {
    title,
    jobCode: code,
    ...(!code && item.JobAdId ? { externalId: String(item.JobAdId) } : {}),
    family: selection.family,
    type: selection.type,
    hiringType: hiringTypeOfCategory(item.Category),
    category: item.Category || '',
    ...(/^20\d\d-\d\d-\d\d/.test(item.EndTime || '') && Number(item.EndTime.slice(0, 4)) < 2040 ?
      { deadline: item.EndTime.slice(0, 10) } : {}),
    postedAt: String(item.ChangeDate || '').slice(0, 10),
    status: item.Status === 1 ? 'open' : 'closed',
    majors: majorInfo.majors,
    majorsBasis: majorInfo.basis,
    education: edu.display,
    educationLevel: edu.level,
    ...(degree ? { educationBasis: 'stated' } : {}),
    location: source.locationText,
    locationBasis: 'office',
    url: source.portalUrl,
    applyUrl: source.portalUrl,
    vacancy: Number(item.HeadCount) > 0 ? Number(item.HeadCount) : null,
    sourceText: excerpt(item.Require || item.Duty || ''),
    dutyText: excerpt(item.Duty, 900),
    requireText: excerpt(item.Require, 900),
  };
}
