// 抽取层：从 HTML 里找「可能是岗位/招聘入口」的链接，并给出可复现的证据。
// 两条路：结构化（JSON-LD JobPosting）优先；否则用启发式打分，宁可少抓也不错抓。
const ATS_HOSTS = [
  'mokahr.com',
  'zhiye.com',
  'hotjob.cn',
  'dayee.com',
  'workday.com',
  'myworkdayjobs.com',
  'greenhouse.io',
  'lever.co',
  'smartrecruiters.com',
  'jobvite.com',
  'icims.com',
  'taleo.net',
  'successfactors.com',
  'oraclecloud.com',
];

const JOB_WORDS = ['实习', '校招', '校园招聘', '应届', '招聘', '岗位', '职位', '热招', '社招', '内推'];
const ROLE_WORDS = ['工程师', '算法', '开发', '研究员', '架构师', '设计师', '产品经理', '运营', '测试', '科学家', '分析师', '专员', '经理'];
const EN_WORDS = ['job', 'career', 'position', 'intern', 'campus', 'recruit', 'vacanc', 'apply'];
const EXCLUDE_WORDS = ['隐私', '公告', '新闻', '声明', '提醒', 'FAQ', '常见问题', '虚假', '条款', '协议', 'Cookies'];
const NAV_WORDS = ['首页', '关于我们', '联系我们', '隐私', '条款', '新闻', '投资者', '供应商', '下载中心', '文档中心', '登录', '注册', '客服', '走进', '关于我们', '公司介绍', '企业文化', '员工故事', '员工福利', '社会招聘首页', '帮助中心', '网站地图', 'English', '中文', '更多', '查看全部', '了解更多', 'Learn more', 'components', 'products', 'solutions', 'pricing', 'support', 'docs', 'documentation', 'blog', 'contact', 'login', 'sign in', 'sign up'];

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decode(text) {
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}

export function textOf(html) {
  return decode(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function absolute(href, base) {
  try {
    const u = new URL(href, base);
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function isAts(url, pageHost) {
  const h = hostOf(url);
  if (!h) return false;
  if (h === pageHost || h.endsWith(`.${pageHost}`)) return true;
  return ATS_HOSTS.some((a) => h === a || h.endsWith(`.${a}`));
}

export function extractJsonLd(html, baseUrl) {
  const out = [];
  const re = /<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    let data;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    const queue = Array.isArray(data) ? [...data] : [data];
    while (queue.length) {
      const node = queue.shift();
      if (!node || typeof node !== 'object') continue;
      if (Array.isArray(node['@graph'])) queue.push(...node['@graph']);
      const type = node['@type'];
      const types = Array.isArray(type) ? type : [type];
      if (types.includes('JobPosting')) {
        const url = node.url ? absolute(node.url, baseUrl) : baseUrl;
        out.push({
          title: textOf(node.title || node.name || ''),
          url,
          kind: /intern/i.test(String(node.employmentType || '')) ? 'internship' : 'social',
          score: 100,
          evidence: { via: 'json-ld', datePosted: node.datePosted || null, employmentType: node.employmentType || null },
        });
      }
      for (const key of ['itemListElement', 'item', 'mainEntity', 'hasPart']) {
        if (Array.isArray(node[key])) queue.push(...node[key]);
        else if (node[key] && typeof node[key] === 'object') queue.push(node[key]);
      }
    }
  }
  return out;
}

export function extractAnchors(html, baseUrl) {
  const pageHost = hostOf(baseUrl);
  const seen = new Set();
  const found = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1];
    const hrefMatch = /href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    if (!hrefMatch) continue;
    const hrefRaw = decode(hrefMatch[2] ?? hrefMatch[3] ?? hrefMatch[4] ?? '').trim();
    if (!hrefRaw || /^(javascript:|mailto:|tel:|#)/i.test(hrefRaw)) continue;
    const url = absolute(hrefRaw, baseUrl);
    if (!url || seen.has(url)) continue;

    const label = textOf(m[2]);
    if (!label || label.length > 60) continue;
    const lower = label.toLowerCase();
    if (NAV_WORDS.some((w) => { const lw = w.toLowerCase(); return lower === lw || lower.startsWith(lw); })) continue;
    if (EXCLUDE_WORDS.some((w) => label.includes(w))) continue;
    if (label.length > 42) continue;
    if (/\.(pdf|zip|rar|png|jpe?g|gif|svg|mp4|docx?|xlsx?)$/i.test(url)) continue;

    const hay = `${label} ${url}`.toLowerCase();
    const hits = [];
    let score = 0;
    for (const w of JOB_WORDS) {
      if (label.includes(w)) {
        score += 7;
        hits.push(w);
      }
    }
    for (const w of ROLE_WORDS) if (label.includes(w)) { score += 2; hits.push(w); }
    for (const w of EN_WORDS) if (hay.includes(w)) { score += 3; hits.push(w); }
    if (/jobs?|position|careers?|campus|recruit|zhaopin|intern/i.test(url)) { score += 4; hits.push('url-pattern'); }
    if (isAts(url, pageHost)) score += 4;
    // 必须有「岗位信号」：标签里有招聘词、或 URL 是招聘路径、或落在 ATS 域名下。
    // 只有「开发 / 工程师」这类职能词不算，否则会把开发者文档、产品页一起抓进来。
    const labelJob = JOB_WORDS.some((w) => label.includes(w)) || /job|career|position|intern|recruit|campus|vacanc|apply/i.test(label);
    const urlJob = /\/(jobs?|careers?|positions?|recruit|campus|zhaopin|intern)/i.test(url);
    const atsHost = ATS_HOSTS.some((a) => hostOf(url) === a || hostOf(url).endsWith('.' + a));
    if (!labelJob && !urlJob && !atsHost) continue;
    if (score < 6) continue;

    seen.add(url);
    const generic = /^(careers?|jobs?|招贤纳士|加入我们|人才招聘|招聘|工作机会|职业机会|校园招聘)$/i;
  const kind = /实习|intern/i.test(label) ? 'internship' : /校招|校园招聘|应届|campus|fresh/i.test(label) ? 'campus' : generic.test(label.trim()) ? 'portal' : 'social';
    found.push({
      title: label,
      url,
      kind,
      score,
      evidence: { via: 'anchor', linkText: label, matched: [...new Set(hits)].slice(0, 6) },
    });
  }
  return found;
}

export function extract(html, baseUrl, { limit = 40 } = {}) {
  const jsonld = extractJsonLd(html, baseUrl);
  const anchors = extractAnchors(html, baseUrl);
  const seen = new Set();
  const merged = [];
  for (const c of [...jsonld, ...anchors]) {
    if (!c.url || seen.has(c.url)) continue;
    if (!c.title) continue;
    seen.add(c.url);
    merged.push(c);
  }
  merged.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'zh'));
  return {
    candidates: merged.slice(0, limit),
    counts: {
      jsonld: jsonld.length,
      anchors: anchors.length,
      internships: merged.filter((c) => c.kind === 'internship').length,
      campus: merged.filter((c) => c.kind === 'campus').length,
      social: merged.filter((c) => c.kind === 'social').length,
    },
  };
}

export function looksClientRendered(html) {
  const anchors = (html.match(/<a\b/gi) || []).length;
  const scripts = (html.match(/<script\b/gi) || []).length;
  const text = textOf(html);
  return anchors < 12 && scripts > 3 && text.length < 4000;
}