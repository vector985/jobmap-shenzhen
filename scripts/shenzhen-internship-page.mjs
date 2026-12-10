import { jobIndex, fitLabels } from './job-index.mjs';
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

export function shenzhenInternshipPage({ logos, icons, jobs, tracks, employers, locations, toPx, paths, labels, brandMark, esc, assets, view, prefix, amap, preview, member = false }) {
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
        !point.every(Number.isFinite) || !address || !place || !focus || new URL(source).protocol !== 'https:' ||
        (location.metro && (!location.metro.station || !location.metro.line || location.metro.point?.length !== 2 ||
          !location.metro.point.every(Number.isFinite)))) {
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
  const officeDistrict = employer => locations[employer.id]?.district ||
    labels.find(label => employer.office?.address.includes(label.name))?.name || '';
  const districts = [...new Set([
    ...employers.map(officeDistrict).filter(Boolean),
    ...visible.map((job) => job.district).filter(Boolean),
    ...Object.values(locations).map(({ district }) => district),
  ])].sort((a, b) => visible.filter(j => j.district === b).length - visible.filter(j => j.district === a).length || a.localeCompare(b, 'zh'));
  const icon = (name) => icons.get(name);
  const logo = (id, name) => logos.has(id)
    ? `<img class="logo" alt="" src="${prefix}assets/${logos.get(id)}">`
    : `<span aria-hidden="true" class="logo monogram" data-brand="${esc(id)}">${esc(name.slice(0, 1))}</span>`;
  const external = (url, label) => {
    if (new URL(url).protocol !== 'https:') throw new Error('无效的外链');
    return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}${icon('arrow-up-right')}</a>`;
  };
  const options = (values) => values.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join('');
  const keyedOptions = (values) => values.map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('');
  const sizeLabel = size => size.employees >= 100000 ? '10 万人以上'
    : size.employees >= 10000 ? '1 万人以上' : size.employees >= 5000 ? '5000 人以上' : '1000 人以上';
  const employerItems = preview ? '' : employers.map(employer => {
    const { id, name, aliases, type, url, size } = employer;
    const office = locations[id] || employer.office;
    const focus = employer.focus || office?.focus || '';
    const district = officeDistrict(employer);
    const address = employer.office?.address;
    const evidence = employer.office?.source || size?.source;
    return `<li class="employer-item" data-district="${esc(district)}" data-employer="${id}" data-name="${esc(name)}" data-company-type="${type}" data-search="${esc([name, ...aliases, office?.place, office?.address, focus].join(' '))}">
      <button type="button" class="select-employer">${logo(id, name)}<b>${esc(name)}</b><span></span></button>
      <div class="company-meta">${url ? external(url, '招聘入口') : ''}${esc(district || '深圳')} · ${size ? sizeLabel(size) : companyTypes[type]}</div>
      ${focus ? `<p class="company-focus">${esc(focus)}</p>` : ''}
      <template>
        <div class="company-summary">
          ${focus ? `<p>${esc(focus)}</p>` : ''}
          ${address && address !== '深圳' ? `<p>${esc(address)}</p>` : ''}
          <div>${url ? external(url, '招聘入口') : ''}
          ${size ? external(size.source, sizeLabel(size)) : ''}
          ${evidence && evidence !== size?.source ? external(evidence, '深圳依据') : ''}</div>
          ${size?.basis ? `<p>规模依据为${esc(size.basis)}</p>` : ''}
        </div>
      </template>
    </li>`;
  }).join('');

  const mapLabels = labels.map(({ x, y, name }) =>
    `<text class="map-label" x="${x.toFixed(1)}" y="${y.toFixed(1)}">${esc(name)}</text>`).join('');
  const employerMarkers = employers.filter(({ id }) => locations[id]).map(({ id, type, name, aliases, url }) => {
    const { district, point, address, place, focus, source, label, metro, reference } = locations[id];
    const [x, y] = toPx(...point);
    const amap = 'https://uri.amap.com/search?' + new URLSearchParams({ keyword: place, city: '深圳', src: 'jobmap-shenzhen', callnative: '0' });
    // Approximate straight-line distance between two Shenzhen GCJ-02 reference points.
    const km = metro && Math.hypot((point[0] - metro.point[0]) * 102.7, (point[1] - metro.point[1]) * 111.2);
    const portal = url || visible.find((j) => employerByName.get(j.org).id === id)?.url;
    return `<div class="employer-marker" data-employer="${esc(id)}" data-name="${esc(name)}" data-x="${x.toFixed(1)}" data-y="${y.toFixed(1)}" data-lng="${point[0]}" data-lat="${point[1]}" data-district="${esc(district)}" data-search="${esc([name, ...aliases, place].join(' '))}" data-company-type="${type}"${preview ? ` data-preview-count="${visible.filter(j => employerByName.get(j.org).id === id).length}"` : ''} hidden>
      <i class="marker-dot" aria-hidden="true"></i><i class="marker-line" aria-hidden="true"></i>
      <button type="button" aria-controls="employer-popover" aria-expanded="false">${logo(id, name)}${esc(label || name)}<b class="pin-count" hidden></b></button>
      ${preview ? '' : `<template>
        <h3 id="employer-title">${logo(id, name)}${esc(name)}</h3>
        <p class="employer-focus">${esc(focus)}</p>
        <div class="company-section">
          <span>${esc(reference || "办公参考地址")}</span><p>${esc(address)}</p>
          <div class="location-links"><button type="button" data-locate>${icon('map-pin')}在地图中定位</button>${external(amap, '高德地图')}</div>
        </div>
        ${metro ? `<div class="company-section metro">${icon('train')}<div>${esc(metro.station)}${metro.station.endsWith('站') ? '' : '站'} · ${esc(metro.line)}<span>${km === 0 ? '地图按参考站标注' : '距参考点直线约 ' + km.toFixed(1) + ' km'}</span></div></div>` : ''}
        <details class="nearby" hidden><summary>相邻参考点</summary><div></div></details>
        <button type="button" class="employer-jobs" data-show-employer-jobs>${icon('list')}<span></span></button>
        <div class="employer-actions">
          ${portal ? external(portal, '招聘官网') : ''}${external(source, '地址来源')}
        </div>
      </template>`}
    </div>`;
  }).join('');
  const quickDistricts = ['', ...districts].map((value) =>
    `<button class="district-chip" type="button" data-district="${esc(value)}" aria-pressed="${!value}">${value ? esc(value.replace(/区$/, '')) : '全部'}</button>`).join('');

  const rankedPreview = preview ? visible.map(job => ({
    job, rank: Object.keys(fitLabels).indexOf(jobIndex(job, employerByName.get(job.org), trackNames.get(job.track)).fit),
  })).sort((a, b) => a.rank - b.rank) : [];
  const previewJobs = [];
  for (const { job } of rankedPreview) {
    if (!previewJobs.some(other => other.org === job.org && other.title === job.title)) previewJobs.push(job);
    if (previewJobs.length === 6) break;
  }
  const cards = (preview ? previewJobs : visible).map((j) => {
    const track = trackNames.get(j.track);
    const { id, type, name, aliases } = employerByName.get(j.org);
    const pay = formatPay(j.pay);
    const days = j.days ?? readCommitment(j.term).days;
    const { fit, search, skillText } = jobIndex(j, employerByName.get(j.org), track);
    const ref = j.code || (j.source === '招聘门户快照' ? j.title : '');
    const posted = j.firstSeen || j.checked;
    const length = /(?:至少\s*)?\d+\s*(?:[–—~-]\s*\d+)?\s*个?月/.exec(j.term || '')?.[0];
    const date = j.checked.slice(5).replace('-', '月') + '日';
    if (preview) return `<article class="role-card"><div class="role-top"><span class="role-org">${logo(id, name)}${esc(name)}</span><span>${esc(j.district || '深圳')}</span></div>
      <h3>${esc(j.title)}</h3><p class="role-meta"><span><b class="fit-tag">${fitLabels[fit]}</b> · ${esc(track)}</span><time>核对 ${date}</time></p>
      <p class="role-terms">${pay ? esc(pay) + ' · ' : ''}${esc(j.education)}</p></article>`;
    const status = j.deadline ? '截止 ' + j.deadline.slice(5).replace('-', '/') : '';
    return `<article class="role-card" id="${j.id}" data-employer="${esc(id)}" data-number="${esc(j.code || j.id.slice(id.length + 1))}" data-fit="${fit}" data-found="${esc(posted)}" data-skill-text="${esc(skillText)}" data-salary="${j.pay ? j.pay.min : 0}" data-unit="${esc(j.pay?.period || '')}" data-track="${j.track}" data-company-type="${type}"${j.district ? ` data-district="${esc(j.district)}"` : ''}${days ? ` data-days="${days}"` : ''}${pay ? ' data-pay' : ''} data-level="${j.level ?? ''}" data-max-level="${j.maxLevel ?? ''}" data-exception-level="${j.exceptionLevel ?? ''}" data-search="${esc(search + ' ' + pay)}" data-deadline="${esc(j.deadline || '')}" data-checked="${esc(j.checked)}">
      <div class="role-top"><button type="button" class="role-org" data-company>${logo(id, name)}${esc(name)}</button><span>${esc(j.district || '深圳')}</span></div>
      <h3><button class="open-role" type="button" hidden>${esc(j.title)}</button><a class="role-fallback" href="${esc(j.url)}">${esc(j.title)}</a></h3>
      <button class="save-role" type="button" aria-label="收藏岗位" aria-pressed="false">${icon('bookmark')}</button>
      <p class="role-meta"><span><b class="fit-tag">${fitLabels[fit]}</b> · ${esc(track)}</span><time title="核查日期 ${esc(j.checked)}" datetime="${esc(j.checked)}">核对 ${date}</time></p>
      <p class="role-terms">${pay ? `<strong class="role-pay">${esc(pay)}</strong> · ` : ''}${esc(j.education)}${days ? ' · 每周 ' + esc(days) + ' 天' : ''}${length ? ' · ' + esc(length) : ''}${j.deadline ? ` · <time datetime="${esc(j.deadline)}">${esc(status)}</time>` : ''}</p>
      <p class="skill-match" hidden></p>
      <p class="listing-number" hidden></p>
      <button type="button" class="same-jobs" hidden></button>
      <template>
        ${j.summary ? `<p class="detail-summary">${esc(j.summary)}</p>` : ''}
        <dl>
          <dt>工作地点</dt><dd>${j.district ? esc(j.district) + ' · ' : ''}${esc(j.location)}</dd>
          <dt>学历与专业</dt><dd>${esc(j.education)} · ${esc(j.fit)}</dd>
          <dt>工作方向</dt><dd>${esc(track)}</dd>
          <dt>公司类型</dt><dd>${companyTypes[type]}</dd>
          ${pay ? `<dt>薪资</dt><dd class="role-pay">${esc(pay)}</dd>` : ''}
          ${j.term ? `<dt>实习安排</dt><dd>${esc(j.term)}</dd>` : ''}
          ${j.requirements ? `<dt>任职要求</dt><dd>${esc(j.requirements)}</dd>` : ''}
          ${j.skills?.length ? `<dt>岗位技能</dt><dd class="detail-skills">${j.skills.map((skill) => `<span>${esc(skill)}</span>`).join('')}</dd>` : ''}
          ${ref ? `<dt>${j.code ? '职位编号' : '检索词'}</dt><dd><button class="copy-ref" type="button" data-ref="${esc(ref)}">${esc(ref)} · 复制</button></dd>` : ''}
          <dt>申请方式</dt><dd>${esc(j.apply)}</dd>
          <dt>来源记录</dt><dd>${esc(j.source)} · 核对日期 ${esc(j.checked)}${j.deadline ? ` · 原文截止 ${esc(j.deadline)}` : ' · 原文未列截止日期'}${j.evidence ? ` · <a class="evidence-link" href="${esc(j.evidence)}" target="_blank" rel="noopener noreferrer">查看公开岗位资料</a>` : ''}</dd>
        </dl>
        <div class="detail-actions"><a class="apply-link" href="${esc(j.url)}" target="_blank" rel="noopener noreferrer">${actionNames[j.source]}</a>
          <button type="button" data-detail-save>收藏</button>
          <button type="button" data-share>复制链接</button>
        </div><p role="status" class="copy-status"></p>
      </template>
    </article>`;
  }).join('');

  const workspace = `<main class="workspace" aria-label="深圳生医工实习地图"${preview ? ' inert' : ''}>
    <header class="app-bar">
      <div class="brand">${brandMark}<b lang="en">JOBMAP</b><h1>深圳生医工实习地图</h1></div>
      <nav class="app-nav" aria-label="实习地图导航">
        <div class="views" role="group" aria-label="浏览方式">
          <button type="button" data-view="jobs" aria-pressed="true">${icon('briefcase')}全部岗位</button>
          <button type="button" data-view="companies" aria-pressed="false">${icon('building')}公司</button>
          <button type="button" data-view="saved" aria-pressed="false">${icon('bookmark')}收藏</button>
        </div>
        <button class="mobile-switch" type="button">${icon('map')}${icon('list')}<span class="switch-map">地图</span><span class="switch-list">返回列表</span></button>
      </nav>
      <details class="personal">
        <summary class="surface"><i>${icon('user')}</i>我的地图${icon('chevron-down')}</summary>
        <div class="surface menu"><button type="button" data-saved>${icon('bookmark')}我的收藏 <span></span></button><button type="button" data-resume>${icon('file-search')}简历匹配</button>${member ? '<button type="button" data-logout>退出登录</button>' : ''}</div>
      </details>
    </header>
    <div class="map-head">
      <div class="district-chips surface" role="group" aria-label="区域"><span>${icon('map-pin')}区域</span>${quickDistricts}</div>
    </div>
    <div class="map-pane">
      <div class="map-stage">
        ${amap ? `<div id="amap-basemap" class="amap-basemap" role="region" aria-label="高德地图" aria-hidden="true" data-key="${esc(amap.key)}" data-service-host="${esc(amap.serviceHost)}"></div>` : ''}
        <svg class="district-map" viewBox="0 0 ${view.w} ${view.h}" role="img" aria-label="深圳行政区底图">
          <g class="district-outline">${paths}</g><g>${mapLabels}</g>
        </svg>
        <div class="employer-markers" role="group" aria-label="机构点位">${employerMarkers}</div>
        <div class="map-tools surface" aria-label="地图缩放" hidden><button type="button" data-zoom="in" aria-label="放大">${icon('plus')}</button><button type="button" data-zoom="out" aria-label="缩小">${icon('minus')}</button><button type="button" data-zoom="reset" aria-label="复位">${icon('rotate-2')}</button></div>
        <section class="employer-popover surface" id="employer-popover" aria-labelledby="employer-title" hidden>
          <button type="button" class="close-employer" aria-label="关闭公司小窗">${icon('x')}</button><div class="employer-info"></div>
        </section>
      </div>
      <button type="button" class="map-filters surface" hidden></button>
      <div class="map-key" hidden></div>
    </div>
    <section class="search-pane" aria-labelledby="results-title">
      <form class="filters surface" role="search">
        <label class="search-box">${icon('search')}<input name="q" type="search" placeholder="搜索公司、岗位或技能" aria-label="搜索公司、岗位或技能" aria-keyshortcuts="/"><kbd aria-hidden="true">/</kbd></label>
        <div class="search-toolbar">
          <button class="filter-toggle" type="button" aria-expanded="false" aria-controls="job-filters" hidden>${icon('adjustments-horizontal')}筛选<span class="filter-count" hidden></span></button>
          <button type="button" data-resume>用简历找相近岗位${icon('arrow-up-right')}</button>
        </div>
        <select hidden name="district" aria-label="工作区"><option value="">全深圳</option>${options(districts)}</select>
        <dialog class="filter-sheet" id="job-filters" aria-label="筛选岗位">
        <div class="sheet-head"><b>筛选岗位</b><button type="button" data-close-filters aria-label="关闭筛选">${icon('x')}</button></div>
        <div class="filter-grid">
          <label>工作方向<select name="track"><option value="">全部方向</option>${keyedOptions([...trackNames])}</select></label>
          <label>专业匹配<select name="fit"><option value="">全部匹配</option>${keyedOptions(Object.entries(fitLabels))}</select></label>
          <label>我的学历<select name="level"><option value="">不限学历</option><option value="2">本科</option><option value="3">硕士</option><option value="4">博士</option></select></label>
          <label>公司类型<select name="companyType"><option value="">全部类型</option>${keyedOptions(Object.entries(companyTypes))}</select></label>
          <label>每周可到岗<select name="days" aria-label="每周可到岗"><option value="">不限天数</option>${keyedOptions([2, 3, 4, 5].map((days) => [days, days + ' 天']))}</select></label>
          <label>薪资<select name="pay" aria-label="薪资"><option value="">不限薪资</option><option value="listed">已标明金额</option></select></label>
        </div>
        <div class="sheet-actions"><button type="button" data-reset-sheet>重置</button><button type="button" data-apply-filters>查看结果</button></div>
        </dialog>
        <div class="applied-filters" role="group" aria-label="已选筛选条件" hidden><div class="chips"></div><button class="reset" type="button">清除</button></div>
      </form>
      <section class="results surface">
        <button class="sheet-grip" type="button" aria-label="调整岗位列表高度"></button>
        <div class="result-head">
          <div class="result-company" hidden></div>
          <h2 id="results-title" tabindex="-1" aria-live="polite"><strong class="result-number">${visible.length}</strong> <span class="result-label">条公开岗位</span></h2>
          <select class="result-sort" aria-label="岗位排序" hidden><option value="">专业匹配优先</option><option value="new">最近新增</option><option value="pay">薪资下限 ↓（分单位）</option><option value="deadline">截止日期优先</option><option value="checked">最近核查优先</option></select>
          <button type="button" class="back" aria-label="返回所有公司" hidden>${icon('arrow-left')}</button>
        </div>
        <div class="role-list">
          <button class="city-more" type="button" hidden></button>
          <div class="company-context" hidden></div>
          <ul class="employer-directory" hidden>${employerItems}</ul>
          <p class="empty" hidden></p>
          <div class="role-results">${cards}</div>
        </div>
      </section>
    </section>
</main>
<dialog class="role-detail" aria-labelledby="detail-title"><div class="detail-head"><div><p class="detail-org"></p><h2 id="detail-title"></h2></div><form method="dialog"><button type="submit" aria-label="关闭岗位详情">${icon('x')}</button></form></div><div class="detail-content"></div></dialog>
<dialog class="resume" aria-labelledby="resume-title">
  <div class="detail-head"><h2 id="resume-title">用简历找相近岗位</h2><form method="dialog"><button aria-label="关闭简历匹配">${icon('x')}</button></form></div>
  <form class="resume-form">
    <label for="resume-text">粘贴技能或项目经历，按命中关键词排序。</label>
    <textarea id="resume-text" placeholder="例如：用 Python 和 PyTorch 做医学图像分割" maxlength="30000" required autocomplete="off"></textarea>
    <p role="status">仅在此页匹配，无需填写姓名和联系方式。</p>
    <button class="apply-link" type="submit">匹配岗位</button>
  </form>
</dialog>
<template id="remove-icon">${icon('x')}</template>`;
  if (member) return workspace;
  return `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>深圳生医工实习地图 · JOBMAP</title>
<meta name="description" content="筛选深圳生物医学工程相关实习，查看工作地点、学历要求与申请方式。">
<link rel="stylesheet" href="${prefix}assets/${assets.bmeCss}">
</head><body>${workspace}
<script src="${prefix}assets/${assets.mapJs}" defer></script>
${preview ? `<aside class="guest-access" data-origin="${esc(preview.origin)}" data-edition="${preview.edition}" data-prefix="${prefix}" data-app="${assets.bmeJs}">
  <div class="visually-hidden"><h1>深圳生医工实习地图预览</h1><p>${visible.length} 条公开岗位</p><ul>${previewJobs.map(job => '<li>' + esc(job.org + ' · ' + job.title) + '</li>').join('')}</ul></div>
  <button class="guest-cover" tabindex="-1" aria-hidden="true" type="button"></button>
  <button class="guest-login surface" type="button" aria-label="微信登录" aria-haspopup="dialog">${icon('user')}<span><span class="login-provider">微信</span>登录</span></button>
  <dialog class="login-panel" aria-labelledby="login-title"><div class="detail-head"><h2 id="login-title">微信登录</h2><form method="dialog"><button aria-label="关闭登录">${icon('x')}</button></form></div>
    <div class="login-body">${preview.qr ? `<img class="account-qr" src="${esc(preview.qr)}" alt="用微信扫描此二维码关注公众号">` : ''}
    <p>${preview.qr ? '微信扫码关注公众号，在对话框发送“登录”。' : '公众号二维码准备中，当前可预览地图。'}</p>
    ${preview.origin && preview.qr ? `<form class="otp-form"><label for="otp">公众号回复的验证码</label><input id="otp" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{8}" maxlength="8" required placeholder="8 位数字"><button class="apply-link" type="submit">登录地图</button></form>` : ''}
    <p class="login-message" role="status"></p><form method="dialog"><button class="return-preview">返回预览</button></form></div></dialog></aside>
  <script defer src="${prefix}assets/${assets.authJs}"></script>` : `<script src="${prefix}assets/${assets.bmeJs}" defer></script>`}
</body>
</html>`;
}
