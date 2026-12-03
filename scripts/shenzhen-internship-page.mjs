import { formatPay, readCommitment, validPay } from './crawler/internship-terms.mjs';

const actionNames = {
  '机构公告': '查看机构公告',
  '招聘平台': '打开岗位原文',
  '招聘门户快照': '去门户查找',
  '企业岗位页': '打开企业岗位页',
};

const todayInShenzhen = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
const companyTypes = {
  medical: '医疗与健康企业',
  multinational: '外资医疗企业',
  tech: '科技与互联网企业',
  institute: '科研院所',
  university: '高校',
};

export function shenzhenInternshipPage({ jobs, tracks, employers, locations, toPx, paths, labels, brandMark, esc, assets, view, prefix, amap }) {
  const trackNames = new Map(tracks.map((track) => [track.id, track.name]));
  const knownDistricts = new Set(labels.map((label) => label.name));
  const ids = new Set();
  const employerByName = new Map();
  for (const employer of employers) {
    if (!Object.hasOwn(companyTypes, employer.type)) throw new Error('无效的公司类型：' + employer.name);
    for (const name of [employer.name, ...employer.aliases]) employerByName.set(name, employer);
  }
  for (const [id, location] of Object.entries(locations)) {
    const { point, district, address, place, focus, source } = location;
    if (!employers.some((employer) => employer.id === id) || !knownDistricts.has(district) ||
        !Array.isArray(point) || point.length !== 2 ||
        !(point[0] >= 113.7 && point[0] <= 114.7 && point[1] >= 22.4 && point[1] <= 22.9) ||
        !point.every(Number.isFinite) || !address || !place || !focus || new URL(source).protocol !== 'https:') {
      throw new Error('无效的机构点位：' + id);
    }
  }
  for (const job of jobs) {
    if (!/^[a-z0-9-]+$/.test(job.id) || ids.has(job.id) || !trackNames.has(job.track) ||
        (job.district != null && !knownDistricts.has(job.district)) || !Object.hasOwn(actionNames, job.source) ||
        !employerByName.has(job.org) ||
        (job.level !== undefined && ![0, 1, 2, 3, 4].includes(job.level)) ||
        (job.maxLevel !== undefined && (![2, 3, 4].includes(job.maxLevel) || job.level === undefined || job.maxLevel < job.level)) ||
        (job.exceptionLevel !== undefined && (![2, 3].includes(job.exceptionLevel) || job.level === undefined || job.exceptionLevel >= job.level)) ||
        (job.pay != null && !validPay(job.pay)) ||
        new URL(job.url).protocol !== 'https:' || !/^\d{4}-\d{2}-\d{2}$/.test(job.checked) ||
        (job.evidence && new URL(job.evidence).protocol !== 'https:') ||
        (job.deadline && !/^\d{4}-\d{2}-\d{2}$/.test(job.deadline))) {
      throw new Error('Invalid Shenzhen internship record: ' + job.id);
    }
    ids.add(job.id);
  }

  const visible = jobs.filter((job) => !job.deadline || job.deadline >= todayInShenzhen());
  const districts = [...new Set([
    ...visible.map((job) => job.district).filter(Boolean),
    ...Object.values(locations).map(({ district }) => district),
  ])].sort((a, b) => a.localeCompare(b, 'zh'));
  const districtCounts = new Map();
  for (const job of visible) {
    if (job.district) districtCounts.set(job.district, (districtCounts.get(job.district) || 0) + 1);
  }
  const options = (values) => values.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join('');
  const keyedOptions = (values) => values.map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('');
  const employerLinks = employers.filter((employer) => employer.url);
  const employerItems = employerLinks.map(({ name, aliases, type, url }) => {
    if (new URL(url).protocol !== 'https:') throw new Error('无效的企业入口：' + name);
    return `<li class="employer-item" data-company-type="${type}" data-search="${esc([name, ...aliases].join(' '))}">
      <b>${esc(name)}</b><a href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="打开${esc(name)}招聘入口">招聘入口</a>
    </li>`;
  }).join('');

  const mapLabels = labels.map(({ x, y, name }) =>
    `<text class="map-label" x="${x.toFixed(1)}" y="${y.toFixed(1)}">${esc(name)}</text>`).join('');
  const employerMarkers = employers.filter(({ id }) => locations[id]).map(({ id, type, name, aliases, url }) => {
    const { district, point, address, place, focus, source, label } = locations[id];
    const [x, y] = toPx(...point);
    const amap = 'https://uri.amap.com/search?' + new URLSearchParams({ keyword: place, city: '深圳', src: 'jobmap-shenzhen', callnative: '0' });
    return `<div class="employer-marker" data-employer="${esc(id)}" data-name="${esc(name)}" data-x="${x.toFixed(1)}" data-y="${y.toFixed(1)}" data-lng="${point[0]}" data-lat="${point[1]}" data-district="${esc(district)}" data-search="${esc([name, ...aliases, place].join(' '))}" data-company-type="${type}" hidden>
      <i class="marker-dot" aria-hidden="true"></i><i class="marker-line" aria-hidden="true"></i>
      <button type="button" aria-controls="employer-popover" aria-expanded="false">${esc(label || name)}</button>
      <template>
        <h3 id="employer-title">${esc(name)}</h3>
        <p class="employer-focus">${companyTypes[type]} · ${esc(focus)}</p>
        <p class="employer-address"><span>办公参考地址</span>${esc(address)}</p>
        <p class="employer-jobs" aria-live="polite"></p>
        <div class="employer-actions">
          <button type="button" data-show-employer-jobs>看该机构岗位</button>
          ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">招聘入口 ↗</a>` : ''}
          <a href="${esc(amap)}" target="_blank" rel="noopener noreferrer">高德地图 ↗</a>
          <a href="${esc(source)}" target="_blank" rel="noopener noreferrer">地址来源 ↗</a>
        </div>
      </template>
    </div>`;
  }).join('');
  const quickDistricts = [['', '全深圳'], ...districts.map((name) => [name, name])].map(([value, name]) => {
    const count = value ? districtCounts.get(value) || 0 : visible.length;
    return `<button class="district-chip" type="button" data-district="${esc(value)}" aria-pressed="${!value}">${esc(name)} <span>${count}</span></button>`;
  }).join('');

  const cards = visible.map((j) => {
    const track = trackNames.get(j.track);
    const { id, type, name, aliases } = employerByName.get(j.org);
    const pay = formatPay(j.pay);
    const days = j.days ?? readCommitment(j.term).days;
    const search = [j.title, j.org, name, ...aliases, track, j.summary, j.requirements, j.district, j.location, j.code, j.term, pay, ...(j.keywords || []), ...(j.skills || [])].join(' ');
    let status = '平台原帖 · 状态待确认';
    if (j.deadline) status = '截止 ' + j.deadline;
    if (j.source === '机构公告') status = '公告可查 · 名额待确认';
    if (j.source === '招聘门户快照') status = '门户快照 · 待重核';
    if (j.source === '企业岗位页') status = '企业入口 · 状态待确认';
    if (j.officialObserved) status = '官方目录 · ' + j.checked.slice(5).replace('-', '/') + ' 核查';
    return `<article class="role-card" id="${j.id}" data-employer="${esc(id)}" data-track="${j.track}" data-company-type="${type}"${j.district ? ` data-district="${esc(j.district)}"` : ''}${days ? ` data-days="${days}"` : ''}${pay ? ' data-pay' : ''} data-level="${j.level ?? ''}" data-max-level="${j.maxLevel ?? ''}" data-exception-level="${j.exceptionLevel ?? ''}" data-search="${esc(search)}" data-deadline="${esc(j.deadline || '')}" data-checked="${esc(j.checked)}">
      <div class="role-top"><span class="track-label" data-track="${j.track}">${esc(track)}</span><span class="role-status">${esc(status)}</span></div>
      <h3><button class="open-role" type="button" hidden>${esc(j.title)}</button><a class="role-fallback" href="${esc(j.url)}">${esc(j.title)}</a></h3>
      <p class="role-org">${esc(j.org)}</p>
      <p class="role-meta">${esc(j.district || '深圳')} <span>·</span> ${esc(j.education)} <span>·</span> ${esc(j.fit)}</p>
      ${pay || j.term ? `<p class="role-terms">${pay ? `<strong class="role-pay">${esc(pay)}</strong>` : ''}${j.term ? `<span>${esc(j.term)}</span>` : ''}</p>` : ''}
      <template>
        ${j.summary ? `<p class="detail-summary">${esc(j.summary)}</p>` : ''}
        <dl>
          <dt>工作地点</dt><dd>${j.district ? esc(j.district) + ' · ' : ''}${esc(j.location)}</dd>
          <dt>学历与专业</dt><dd>${esc(j.education)} · ${esc(j.fit)}</dd>
          <dt>公司类型</dt><dd>${companyTypes[type]}</dd>
          ${pay ? `<dt>薪资</dt><dd class="role-pay">${esc(pay)}</dd>` : ''}
          ${j.term ? `<dt>实习安排</dt><dd>${esc(j.term)}</dd>` : ''}
          ${j.requirements ? `<dt>任职要求</dt><dd>${esc(j.requirements)}</dd>` : ''}
          ${j.skills?.length ? `<dt>岗位技能</dt><dd class="detail-skills">${j.skills.map((skill) => `<span>${esc(skill)}</span>`).join('')}</dd>` : ''}
          <dt>申请方式</dt><dd>${esc(j.apply)}</dd>
          <dt>来源记录</dt><dd>${esc(j.source)} · 核对日期 ${esc(j.checked)}${j.deadline ? ` · 原文截止 ${esc(j.deadline)}` : ' · 原文未列截止日期'}${j.evidence ? ` · <a class="evidence-link" href="${esc(j.evidence)}" target="_blank" rel="noopener noreferrer">查看公开岗位资料</a>` : ''}</dd>
        </dl>
        <a class="apply-link" href="${esc(j.url)}" target="_blank" rel="noopener noreferrer">${actionNames[j.source]}</a>
      </template>
    </article>`;
  }).join('');

  return `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>深圳生医工实习地图 · JOBMAP</title>
<meta name="description" content="筛选深圳生物医学工程相关实习，查看工作地点、学历要求与申请方式。">
<link rel="stylesheet" href="${prefix}assets/${assets.bmeCss}">
</head>
<body>
<header class="mast">
  <div class="brand">${brandMark}<b lang="en">JOBMAP</b><span>深圳生医工实习</span></div>
</header>
<main aria-label="深圳生医工实习地图">
  <section class="workspace" aria-label="地图和实习列表">
    <div class="map-pane">
      <div class="map-head"><h2>机构地图</h2><div class="district-chips" role="group" aria-label="快捷选择工作区" hidden>${quickDistricts}</div></div>
      <div class="map-stage">
        ${amap ? `<div id="amap-basemap" class="amap-basemap" role="region" aria-label="高德地图" aria-hidden="true" data-key="${esc(amap.key)}" data-service-host="${esc(amap.serviceHost)}"></div>` : ''}
        <svg class="district-map" viewBox="0 0 ${view.w} ${view.h}" role="img" aria-label="深圳行政区底图">
          <g class="district-outline">${paths}</g><g>${mapLabels}</g>
        </svg>
        <div class="employer-markers" role="group" aria-label="机构点位">${employerMarkers}</div>
        <div class="map-tools" aria-label="地图缩放" hidden><button type="button" data-zoom="in" aria-label="放大">＋</button><button type="button" data-zoom="out" aria-label="缩小">−</button><button type="button" data-zoom="reset" aria-label="复位">↺</button></div>
        <section class="employer-popover" id="employer-popover" aria-labelledby="employer-title" hidden>
          <button type="button" class="close-employer" aria-label="关闭机构小窗">×</button><div class="employer-info"></div>
        </section>
      </div>
      <div class="map-key" hidden><span>有匹配岗位</span><span>暂无匹配岗位</span></div>
    </div>
    <section class="search-pane" aria-labelledby="results-title">
      <form class="filters" role="search">
        <div class="search-toolbar">
          <label class="search-box"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg><input name="q" type="search" placeholder="搜岗位、机构或技能" aria-label="搜索岗位、机构或技能"></label>
          <button class="filter-toggle" type="button" aria-expanded="false" aria-controls="job-filters" hidden>筛选<span class="filter-count" hidden></span></button>
        </div>
        <div class="filter-grid" id="job-filters">
          <label>工作方向<select name="track"><option value="">全部方向</option>${keyedOptions([...trackNames])}</select></label>
          <label>工作区<select name="district"><option value="">全深圳</option>${options(districts)}</select></label>
          <label>我的学历<select name="level"><option value="">不限学历</option><option value="2">本科</option><option value="3">硕士</option><option value="4">博士</option></select></label>
          <label>公司类型<select name="companyType"><option value="">全部类型</option>${keyedOptions(Object.entries(companyTypes))}</select></label>
          <label>每周可到岗<select name="days" aria-label="每周可到岗"><option value="">不限天数</option>${keyedOptions([2, 3, 4, 5].map((days) => [days, days + ' 天']))}</select></label>
          <label>薪资<select name="pay" aria-label="薪资"><option value="">不限薪资</option><option value="listed">已标明金额</option></select></label>
        </div>
        <div class="applied-filters" role="group" aria-label="已选筛选条件" hidden></div>
      </form>
      <div class="result-head">
        <h2 id="results-title" tabindex="-1" aria-live="polite">${visible.length} 条实习记录</h2>
        <div class="result-actions">
          <button class="reset" type="button" hidden>清除筛选</button>
          <select class="result-sort" aria-label="岗位排序" hidden><option value="">默认排序</option><option value="deadline">截止日期优先</option><option value="checked">最近核查优先</option></select>
        </div>
      </div>
      <div class="role-list">
        <details class="employer-directory"><summary>企业招聘入口 <span class="employer-count">${employerLinks.length} 家</span></summary><ul>${employerItems}</ul></details>
        <p class="empty" hidden>没有符合当前筛选的岗位。</p>
        <div class="role-results">${cards}</div>
      </div>
    </section>
  </section>
</main>
<dialog class="role-detail" aria-labelledby="detail-title"><div class="detail-head"><div><p class="detail-org"></p><h2 id="detail-title"></h2></div><form method="dialog"><button type="submit" aria-label="关闭岗位详情">×</button></form></div><div class="detail-content"></div></dialog>
<script src="${prefix}assets/${assets.mapJs}" defer></script>
<script src="${prefix}assets/${assets.bmeJs}" defer></script>
</body>
</html>`;
}
