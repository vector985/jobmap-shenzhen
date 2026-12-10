const form = document.querySelector('.filters');
const { q, district, level, track, companyType, days, pay, fit } = form.elements;
const selectors = [track, district, level, companyType, days, pay, fit];
const fields = [q, ...selectors];
const filterToggle = form.querySelector('.filter-toggle');
const filterPanel = form.querySelector('#job-filters');
const filterCount = filterToggle.querySelector('.filter-count');
const appliedFilters = form.querySelector('.applied-filters');
const districtChips = document.querySelector('.district-chips');
const districtButtons = [...districtChips.querySelectorAll('button')];
const cards = [...document.querySelectorAll('.role-card')];
const directory = document.querySelector('.employer-directory');
const employers = [...directory.querySelectorAll('.employer-item')];

const results = document.querySelector('#results-title');
const list = document.querySelector('.role-list');
const roleResults = list.querySelector('.role-results');
const sort = document.querySelector('.result-sort');
const empty = document.querySelector('.empty');
const reset = document.querySelector('.reset');
const dialog = document.querySelector('.role-detail');
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });

const workspace = document.querySelector('.workspace');
const menu = document.querySelector('.personal');
const savedMenu = menu.querySelector('[data-saved]');
const views = [...workspace.querySelectorAll('.views [data-view]')];
const back = document.querySelector('.back');
const companyHead = document.querySelector('.result-company');
const context = document.querySelector('.company-context');
const companyIndex = new Map(employers.map(item => [item.dataset.employer, item]));
const resume = document.querySelector('.resume');
const storageKey = 'jobmap.saved.v1' + (document.body.dataset.account ? '.' + document.body.dataset.account : '');
let saved = new Set();
try {
  const ids = JSON.parse(localStorage.getItem(storageKey) || '[]');
  saved = new Set(cards.filter(card => ids.includes(card.id)).map(card => card.id));
} catch { /* Private browsing may disable storage. */ }

let view = 'jobs';
let selectedEmployer = '';
let skills = [];
const updateMap = setupEmployerMap(selectCompany);

function readUrl() {
  const params = new URLSearchParams(location.search);
  for (const field of [...fields, sort]) {
    field.value = params.get(field === sort ? 'sort' : field.name) || '';
    if (!field.value) field.value = '';
  }
  const employer = params.get('employer');
  selectedEmployer = companyIndex.has(employer) ? employer : '';
  cityOnly = params.get('area') === 'city' && Boolean(district.value);
  view = params.get('view') === 'companies' ? 'companies' : 'jobs';
}

function writeUrl() {
  const url = new URL(location.href);
  for (const name of ['source', 'scope']) url.searchParams.delete(name);
  const params = { area: cityOnly ? 'city' : '', sort: sort.value, employer: selectedEmployer, view: view === 'companies' ? view : '' };
  for (const field of fields) params[field.name] = field.value.trim();
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  if (url.href !== location.href) history.replaceState(history.state, '', url);
}

function orderResults() {
  const fitRank = ['explicit', 'medical', 'related', 'transfer'];
  const unit = ['day', 'hour', 'month', ''];
  const ordered = [...cards];
  ordered.sort((a, b) => {
    const x = a.dataset, y = b.dataset;
    if (sort.value === 'deadline') return (x.deadline || '9999').localeCompare(y.deadline || '9999');
    if (sort.value === 'checked') return y.checked.localeCompare(x.checked);
    if (sort.value === 'new') return y.found.localeCompare(x.found);
    // Never convert hourly/monthly amounts using an assumed timetable.
    if (sort.value === 'pay') return unit.indexOf(x.unit) - unit.indexOf(y.unit) || y.salary - x.salary;
    return (skills.length && y.score - x.score) || fitRank.indexOf(x.fit) - fitRank.indexOf(y.fit);
  });
  roleResults.append(...ordered);
}

const expandedGroups = new Set();
const cityMore = document.querySelector('.city-more');
const mapFilters = document.querySelector('.map-filters');
const compact = matchMedia('(max-width: 760px)');
let cityOnly = false;
let currentCard;
let lastCompanyScroll = 0;
const cardKeys = new Map(cards.map(card => [card, card.dataset.employer + '/' +
  normalize(card.querySelector('h3 button').textContent).replace(/\s+/g, '')]));

function groupResults() {
  const groups = new Map();
  for (const card of roleResults.children) {
    if (card.hidden) continue;
    const key = cardKeys.get(card);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(card);
  }
  for (const [key, matches] of groups) {
    const expanded = expandedGroups.has(key);
    for (const [i, card] of matches.entries()) {
      const toggle = card.querySelector('.same-jobs');
      card.classList.toggle('folded', i > 0 && !expanded);
      toggle.hidden = matches.length < 2 || i !== 0;
      const number = card.querySelector('.listing-number');
      number.hidden = matches.length < 2;
      if (matches.length > 1) {
        number.textContent = '编号 ' + card.dataset.number;
        if (i > 0 && expanded) matches[i - 1].after(card);
      }
      if (toggle.hidden) continue;
      toggle.textContent = expanded ? '收起同名岗位' : '展开同名岗位 · 共 ' + matches.length + ' 条';
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.onclick = () => {
        if (expanded) expandedGroups.delete(key);
        else expandedGroups.add(key);
        groupResults();
      };
    }
  }
}

function render({ updateUrl = true, resetScroll = true } = {}) {
  const terms = normalize(q.value).split(/\s+/).filter(Boolean);
  const matchesQuery = data => terms.every(term => normalize(data.search).includes(term));
  const date = today();
  const degree = Number(level.value);
  const counts = new Map();
  const eligible = new Set();
  const unassigned = [];
  const restrict = Boolean(track.value || fit.value || level.value || days.value || pay.value || skills.length || view === 'saved');
  if (!district.value || view === 'companies') cityOnly = false;
  for (const card of cards) {
    const data = card.dataset;
    const matchesEducation = !degree || data.exceptionLevel === level.value ||
      (data.level !== '' && Number(data.level) <= degree && (!data.maxLevel || degree <= Number(data.maxLevel)));
    const match = (!data.deadline || data.deadline >= date) && matchesEducation &&
      (!track.value || data.track === track.value) && (!fit.value || data.fit === fit.value) &&
      (!days.value || (data.days && Number(data.days) <= Number(days.value))) &&
      (!pay.value || data.pay !== undefined) &&
      (!companyType.value || data.companyType === companyType.value) &&
      (!skills.length || Number(data.score) > 0) && (view !== 'saved' || saved.has(card.id)) && matchesQuery(data);
    if (!match) continue;
    if (district.value && !data.district) unassigned.push(card);
    if (!district.value || data.district === district.value) eligible.add(card);
  }
  if (!unassigned.length) cityOnly = false;
  const visible = cityOnly ? new Set(unassigned) : eligible;
  for (const { dataset: data } of visible) counts.set(data.employer, (counts.get(data.employer) || 0) + 1);
  // An office pin is a reference only. Never assign a district to a job without one.
  for (const item of employers) {
    const data = item.dataset;
    if (!cityOnly && !restrict && (item.querySelector('a') || data.district) && !counts.has(data.employer) && (!companyType.value || data.companyType === companyType.value) &&
        (!district.value || data.district === district.value) && matchesQuery(data)) counts.set(data.employer, 0);
    item.hidden = !counts.has(data.employer);
    const count = counts.get(data.employer) || 0;
    item.querySelector('.select-employer > span:last-child').textContent = count ? count + ' 条岗位' : '仅入口';
  }
  if (!counts.has(selectedEmployer)) selectedEmployer = '';
  const company = companyIndex.get(selectedEmployer);
  const showDirectory = !company && view === 'companies';
  const total = company ? counts.get(selectedEmployer) : visible.size;
  cityMore.hidden = Boolean(company || showDirectory || !district.value || !unassigned.length);
  cityMore.textContent = cityOnly ? '返回' + district.value + ' · ' + eligible.size + ' 条' : '另看仅注明深圳的 ' + unassigned.length + ' 条 ›';
  const apply = filterPanel.querySelector('[data-apply-filters]');
  apply.textContent = showDirectory ? '查看 ' + counts.size + ' 家机构' : '查看 ' + total + ' 条岗位';
  for (const card of cards) card.hidden = !visible.has(card) || Boolean(company && selectedEmployer !== card.dataset.employer);
  groupResults();
  for (const button of districtButtons) button.setAttribute('aria-pressed', String(!cityOnly && district.value === button.dataset.district));
  for (const button of views) button.setAttribute('aria-pressed', String(button.dataset.view === view));
  savedMenu.querySelector('span').textContent = saved.size;
  if (showDirectory) {
    const sorted = [...employers].sort((a, b) => Number(Boolean(counts.get(b.dataset.employer))) - Number(Boolean(counts.get(a.dataset.employer))));
    directory.append(...sorted);
  }
  directory.hidden = !showDirectory;
  roleResults.hidden = showDirectory;
  back.hidden = companyHead.hidden = !company;
  workspace.classList.toggle('selected', Boolean(company));
  context.hidden = !company;
  if (company) context.replaceChildren(company.querySelector('template').content.cloneNode(true));
  if (company) companyHead.replaceChildren(company.querySelector('.logo').cloneNode(true), company.querySelector('b').cloneNode(true));
  const institutions = employers.filter(item => !item.hidden && ['university', 'institute'].includes(item.dataset.companyType)).length;
  results.querySelector('.result-number').textContent = showDirectory ? counts.size - institutions : total;
  results.querySelector('.result-label').textContent = showDirectory ? '家千人企业' + (institutions ? ' · ' + institutions + ' 家高校及院所' : '') :
    (cityOnly ? '条仅注明深圳' : view === 'saved' ? '条收藏岗位' : '条公开岗位');
  sort.hidden = showDirectory || Boolean(company) || total < 2;
  sort.options[0].textContent = skills.length ? '简历匹配优先' : '专业匹配优先';
  empty.hidden = showDirectory ? counts.size > 0 : total > 0;
  empty.textContent = view === 'saved' && !saved.size ? '还没有收藏，点击岗位旁的书签即可收藏。' :
    showDirectory ? '没有匹配的公司或机构。' : '没有匹配的岗位。';
  if (!empty.hidden && company) empty.textContent = '暂无匹配的实习记录，可查看招聘入口。';
  if (!empty.hidden && !company && !showDirectory && counts.size) {
    const link = document.createElement('button');
    link.textContent = '查看公司招聘入口';
    link.onclick = () => switchView('companies');
    empty.append(' ', link);
  }
  updateMap({ counts, selected: selectedEmployer });
  renderChips();
  if (resetScroll) {
    list.scrollTop = 0;
    list.querySelector('.missing-role')?.remove();
  }
  if (updateUrl) writeUrl();
}

function renderChips() {
  const active = selectors.filter(field => field.value).map(field => ({
    label: field === district && cityOnly ? '仅注明深圳' : field.selectedOptions[0].textContent, clear: () => { field.value = ''; },
  }));
  if (skills.length) active.push({ label: '简历匹配', clear: () => setSkills([]) });
    mapFilters.hidden = !active.length && !q.value;
  mapFilters.textContent = '筛选 · ' + (active.length + Number(Boolean(q.value)));
  appliedFilters.hidden = active.length === 0;
  appliedFilters.querySelector('.chips').replaceChildren(...active.map(({ label, clear }) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.textContent = label;
    chip.append(document.querySelector('#remove-icon').content.cloneNode(true));
    chip.setAttribute('aria-label', '移除筛选 ' + label);
    chip.onclick = () => { clear(); render(); filterToggle.focus(); };
    return chip;
  }));
  filterCount.hidden = active.length === 0;
  filterCount.textContent = '· ' + active.length;
}

function selectCompany(id) {
  if (id && !selectedEmployer) lastCompanyScroll = list.scrollTop;
  selectedEmployer = id;
  showFilters(false);
  render();
}

function switchView(next) {
  cityOnly = false;
  view = next;
  menu.open = false;
  workspace.classList.remove('mobile-map');
  selectCompany('');
}

function showFilters(open) {
  if (open && !filterPanel.open) {
    if (compact.matches) filterPanel.showModal();
    else filterPanel.show();
  } else if (!open && filterPanel.open) filterPanel.close();
  filterToggle.setAttribute('aria-expanded', String(open));
}

showFilters(false);
filterToggle.hidden = false;
filterToggle.onclick = () => showFilters(!filterPanel.open);
document.addEventListener('keydown', event => {
  if (event.key !== '/' || !(event.target instanceof Element) || event.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
      event.target.isContentEditable || event.target.closest('input, textarea, select') || document.querySelector('dialog[open]')) return;
  event.preventDefault();
  workspace.classList.remove('mobile-map');
  q.focus();
});
filterPanel.onclose = () => filterToggle.setAttribute('aria-expanded', String(filterPanel.open));
filterPanel.querySelector('[data-close-filters]').onclick = () => showFilters(false);
filterPanel.querySelector('[data-apply-filters]').onclick = () => { showFilters(false); results.focus(); };
filterPanel.querySelector('[data-reset-sheet]').onclick = () => {
  for (const item of selectors) item.value = '';
  setSkills([]);
  selectedEmployer = '';
  render();
};
filterPanel.addEventListener('click', event => {
  if (event.target !== filterPanel) return;
  const r = filterPanel.getBoundingClientRect();
  if (event.clientY < r.top || event.clientX < r.left || event.clientX > r.right) showFilters(false);
});
compact.addEventListener('change', () => showFilters(false));
document.addEventListener('click', event => {
  if (!menu.contains(event.target)) menu.open = false;
  if (!form.contains(event.target)) showFilters(false);
});
form.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !filterPanel.open) return;
  event.preventDefault();
  showFilters(false);
  filterToggle.focus();
});
form.onsubmit = event => { event.preventDefault(); showFilters(false); };
form.oninput = () => { cityOnly = false; selectedEmployer = ''; render(); };
sort.onchange = () => { orderResults(); render(); };
reset.onclick = () => {
  form.reset();
  sort.value = '';
  setSkills([]);
  selectCompany('');
  q.focus();
};
for (const button of views) button.onclick = () => switchView(button.dataset.view);
savedMenu.onclick = () => switchView('saved');
for (const button of districtButtons) {
  button.onclick = () => {
    cityOnly = false;
    district.value = district.value === button.dataset.district ? '' : button.dataset.district;
    selectCompany('');
  };
}
back.onclick = () => { selectCompany(''); list.scrollTop = lastCompanyScroll; results.focus({ preventScroll: true }); };
for (const item of employers) item.querySelector('button').onclick = () => selectCompany(item.dataset.employer);
document.querySelector('.mobile-switch').onclick = () => {
  showFilters(false);
  workspace.classList.remove('list-focus');
  workspace.classList.toggle('mobile-map');
};

function normalize(text) { return text.normalize('NFKC').toLowerCase().trim(); }

const vocabulary = ('Python|C++|Java|JavaScript|TypeScript|React|Linux|SQL|MATLAB|R语言|CUDA|ROS|PyTorch|TensorFlow|OpenCV|FPGA|DSP|ARM|PCB|CAD|SolidWorks|嵌入式|硬件|电路|单片机|医学影像|医学图像|图像重建|图像处理|图像分割|信号处理|目标检测|计算机视觉|多模态|大模型|深度学习|机器学习|自然语言处理|强化学习|数据分析|统计学|生物信息|机器人|运动控制|传感器|光学|超声|磁共振|心电|脑电|临床|康复|体外诊断|医疗器械|法规|注册|质量管理|软件测试|前端|后端|算法').split('|');
function mentions(text, skill) {
  const word = normalize(skill);
  return /^[a-z]+$/.test(word) ? new RegExp('(?:^|[^a-z])' + word + '(?![a-z])').test(text) : text.includes(word);
}
function setSkills(value) {
  skills = value;
  for (const card of cards) {
    const text = normalize(card.dataset.skillText);
    const matches = skills.filter(skill => mentions(text, skill));
    card.dataset.score = matches.length;
    const match = card.querySelector('.skill-match');
    match.hidden = !matches.length;
    match.textContent = '匹配 · ' + matches.join('、');
  }
  orderResults();
}

const resumeText = resume.querySelector('textarea');
const message = resume.querySelector('[role=status]');
for (const button of document.querySelectorAll('[data-resume]')) {
  button.onclick = () => {
    menu.open = false;
    showFilters(false);
    message.textContent = '仅在此页匹配，无需填写姓名和联系方式。';
    resume.showModal();
    resumeText.focus();
  };
}
resume.onclose = () => { resumeText.value = ''; };
resume.querySelector('.resume-form').onsubmit = event => {
  event.preventDefault();
  const text = normalize(resumeText.value);
  const matches = vocabulary.filter(skill => mentions(text, skill));
  if (!matches.length) {
    message.textContent = '未识别到技能，请尝试加入 Python、医学影像或嵌入式等关键词。';
    return;
  }
  sort.value = '';
  setSkills(matches);
  resume.close();
  switchView('jobs');
};

for (const card of cards) {
  const button = card.querySelector('.open-role');
  const company = card.querySelector('.role-org');
  const save = card.querySelector('.save-role');
  const paintSave = () => {
    save.setAttribute('aria-pressed', String(saved.has(card.id)));
    save.title = saved.has(card.id) ? '取消收藏' : '收藏岗位';
    save.setAttribute('aria-label', save.title + ' · ' + button.textContent);
  };
  paintSave();
  save.onclick = () => {
    if (saved.has(card.id)) saved.delete(card.id);
    else saved.add(card.id);
    try { localStorage.setItem(storageKey, JSON.stringify([...saved])); } catch { /* Keep this session's set. */ }
    paintSave();
    render({ resetScroll: false });
  };
  company.onclick = () => selectCompany(card.dataset.employer);
  button.hidden = false;
  card.querySelector('.role-fallback').hidden = true;
  button.onclick = () => showRole(card);
}

const detailBody = dialog.querySelector('.detail-content');
function showRole(card, push = true) {
  if (!card) return;
  currentCard = card;
  const url = new URL(location.href);
  url.searchParams.set('job', card.id);
  if (push) history.pushState({ detail: true }, '', url);
  dialog.querySelector('#detail-title').textContent = card.querySelector('.open-role').textContent;
  dialog.querySelector('.detail-org').textContent = companyIndex.get(card.dataset.employer).dataset.name;
  detailBody.replaceChildren(card.querySelector('template').content.cloneNode(true));
  const status = detailBody.querySelector('.copy-status');
  const copy = async value => {
    try {
      await navigator.clipboard.writeText(value);
      status.textContent = '已复制';
    } catch {
      const input = document.createElement('input');
      input.readOnly = true;
      input.value = value;
      input.setAttribute('aria-label', '手动复制');
      status.replaceChildren(input);
      input.select();
    }
  };
  const ref = detailBody.querySelector('[data-ref]');
  if (ref) ref.onclick = () => copy(ref.dataset.ref);
  detailBody.querySelector('[data-share]').onclick = () => copy(url.href);
  const save = detailBody.querySelector('[data-detail-save]');
  function paint() {
    save.textContent = saved.has(card.id) ? '取消收藏' : '收藏';
    save.setAttribute('aria-pressed', String(saved.has(card.id)));
  }
  save.onclick = () => { card.querySelector('.save-role').click(); paint(); };
  paint();
  const marker = document.querySelector('.employer-marker[data-employer="' + card.dataset.employer + '"]');
  if (marker && !marker.hidden && (!card.dataset.district || marker.dataset.district === card.dataset.district)) {
    const locate = document.createElement('button');
    locate.className = 'detail-location';
    locate.textContent = card.id === 'oppo-sleep-sensing' ? '定位楼宇附近' : '查看公司参考点';
    locate.onclick = () => {
      currentCard = null;
      dialog.close();
      const next = new URL(location.href);
      next.searchParams.delete('job');
      history.replaceState(null, '', next);
      workspace.classList.add('mobile-map');
      selectCompany(card.dataset.employer);
      document.querySelector('[data-locate]')?.click();
    };
    detailBody.querySelector('dd').append(locate);
  }
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
dialog.onclose = () => {
  if (!currentCard) return;
  currentCard = null;
  if (history.state?.detail) history.back();
  else {
    const url = new URL(location.href);
    url.searchParams.delete('job');
    history.replaceState(null, '', url);
  }
};
function fromUrl() {
  const id = new URLSearchParams(location.search).get('job');
  const card = cards.find(item => item.id === id);
  if (card && (!card.dataset.deadline || card.dataset.deadline >= today())) showRole(card, false);
  else if (dialog.open) { currentCard = null; dialog.close(); }
  else if (id) {
    const url = new URL(location.href);
    url.searchParams.delete('job');
    history.replaceState(null, '', url);
    const notice = document.createElement('p');
    notice.className = 'missing-role';
    notice.textContent = '该岗位已不在当前列表中';
    list.prepend(notice);
  }
}
cityMore.onclick = () => { cityOnly = !cityOnly; selectCompany(''); };
mapFilters.onclick = () => { workspace.classList.remove('mobile-map'); showFilters(true); };
const grip = document.querySelector('.sheet-grip');
let dragStart;
grip.onpointerdown = event => { dragStart = event.clientY; grip.setPointerCapture(event.pointerId); };
grip.onpointerup = event => {
  if (dragStart == null) return;
  const delta = event.clientY - dragStart;
  dragStart = null;
  workspace.classList.toggle('list-focus', Math.abs(delta) < 15 ? !workspace.classList.contains('list-focus') : delta < 0);
};
grip.onclick = event => { if (!event.detail) workspace.classList.toggle('list-focus'); };
readUrl();
orderResults();
render();
fromUrl();
addEventListener('popstate', () => {
  if (!skills.length && view !== 'saved') readUrl();
  render({ updateUrl: false, resetScroll: false });
  fromUrl();
});
addEventListener('pageshow', () => render({ updateUrl: false, resetScroll: false }));
