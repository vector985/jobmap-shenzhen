const form = document.querySelector('.filters');
const { q, district, level, track, companyType, days, pay } = form.elements;
const selectors = [track, district, level, companyType, days, pay];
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
const views = [...form.querySelectorAll('[data-view]')];
const back = document.querySelector('.back');
const companyHead = document.querySelector('.result-company');
const context = document.querySelector('.company-context');
const companyIndex = new Map(employers.map(item => [item.dataset.employer, item]));
const resume = document.querySelector('.resume');
const storageKey = 'jobmap.saved.v1';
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
  view = params.get('view') === 'companies' ? 'companies' : 'jobs';
}

function writeUrl() {
  const url = new URL(location.href);
  for (const name of ['source', 'scope']) url.searchParams.delete(name);
  const params = { sort: sort.value, employer: selectedEmployer, view: view === 'companies' ? view : '' };
  for (const field of fields) params[field.name] = field.value.trim();
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  if (url.href !== location.href) history.replaceState(null, '', url);
}

function orderResults() {
  const ordered = [...cards];
  if (sort.value === 'deadline') ordered.sort((a, b) => (a.dataset.deadline || '9999').localeCompare(b.dataset.deadline || '9999'));
  else if (sort.value === 'checked') ordered.sort((a, b) => b.dataset.checked.localeCompare(a.dataset.checked));
  else if (skills.length) ordered.sort((a, b) => Number(b.dataset.score) - Number(a.dataset.score));
  roleResults.append(...ordered);
}

function render({ updateUrl = true, resetScroll = true } = {}) {
  const terms = normalize(q.value).split(/\s+/).filter(Boolean);
  const matchesQuery = data => terms.every(term => normalize(data.search).includes(term));
  const date = today();
  const degree = Number(level.value);
  const counts = new Map();
  const eligible = new Set();
  const restrict = Boolean(track.value || level.value || days.value || pay.value || skills.length || view === 'saved');
  for (const card of cards) {
    const data = card.dataset;
    const matchesEducation = !degree || data.exceptionLevel === level.value ||
      (data.level !== '' && Number(data.level) <= degree && (!data.maxLevel || degree <= Number(data.maxLevel)));
    const match = (!data.deadline || data.deadline >= date) && matchesEducation &&
      (!track.value || data.track === track.value) &&
      (!district.value || data.district === district.value) &&
      (!days.value || (data.days && Number(data.days) <= Number(days.value))) &&
      (!pay.value || data.pay !== undefined) &&
      (!companyType.value || data.companyType === companyType.value) &&
      (!skills.length || Number(data.score) > 0) && (view !== 'saved' || saved.has(card.id)) && matchesQuery(data);
    if (match) {
      eligible.add(card);
      counts.set(data.employer, (counts.get(data.employer) || 0) + 1);
    }
  }

  // An office pin is a reference only. Never assign a district to a job without one.
  for (const item of employers) {
    const data = item.dataset;
    if (!restrict && (item.querySelector('a') || data.district) && !counts.has(data.employer) && (!companyType.value || data.companyType === companyType.value) &&
        (!district.value || data.district === district.value) && matchesQuery(data)) counts.set(data.employer, 0);
    item.hidden = !counts.has(data.employer);
    const count = counts.get(data.employer) || 0;
    item.querySelector('.select-employer > span:last-child').textContent = count ? count + ' 条岗位' : '仅入口';
  }
  if (!counts.has(selectedEmployer)) selectedEmployer = '';
  const company = companyIndex.get(selectedEmployer);
  const showDirectory = !company && view === 'companies';
  const total = company ? counts.get(selectedEmployer) : eligible.size;
  for (const card of cards) card.hidden = !eligible.has(card) || Boolean(company && selectedEmployer !== card.dataset.employer);
  for (const button of districtButtons) button.setAttribute('aria-pressed', String(district.value === button.dataset.district));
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
  results.textContent = showDirectory ? (counts.size - institutions) + ' 家千人企业' + (institutions ? ' · ' + institutions + ' 家高校及院所' : '') : total + (view === 'saved' ? ' 条收藏岗位' : ' 条公开岗位');
  sort.hidden = showDirectory || Boolean(company) || total < 2;
  sort.options[0].textContent = skills.length ? '匹配度优先' : '默认排序';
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
  if (resetScroll) list.scrollTop = 0;
  if (updateUrl) writeUrl();
}

function renderChips() {
  const active = selectors.filter(field => field.value).map(field => ({
    label: field.selectedOptions[0].textContent, clear: () => { field.value = ''; },
  }));
  if (skills.length) active.push({ label: '简历匹配', clear: () => setSkills([]) });
  appliedFilters.hidden = active.length === 0 && !q.value;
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
  selectedEmployer = id;
  showFilters(false);
  render();
}

function switchView(next) {
  view = next;
  menu.open = false;
  workspace.classList.remove('mobile-map');
  selectCompany('');
}

function showFilters(open) {
  filterPanel.hidden = !open;
  filterToggle.setAttribute('aria-expanded', String(open));
}

showFilters(false);
filterToggle.hidden = false;
filterToggle.onclick = () => showFilters(filterPanel.hidden);
document.addEventListener('click', event => {
  if (!menu.contains(event.target)) menu.open = false;
  if (!form.contains(event.target)) showFilters(false);
});
form.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || filterPanel.hidden) return;
  event.preventDefault();
  showFilters(false);
  filterToggle.focus();
});
form.onsubmit = event => { event.preventDefault(); showFilters(false); };
form.oninput = () => { selectedEmployer = ''; render(); };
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
    district.value = district.value === button.dataset.district ? '' : button.dataset.district;
    selectCompany('');
  };
}
back.onclick = () => { selectCompany(''); results.focus(); };
for (const item of employers) item.querySelector('button').onclick = () => selectCompany(item.dataset.employer);
document.querySelector('.mobile-switch').onclick = () => {
  showFilters(false);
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
    const text = normalize(card.dataset.search);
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
  button.onclick = () => {
    dialog.querySelector('#detail-title').textContent = button.textContent;
    dialog.querySelector('.detail-org').textContent = companyIndex.get(card.dataset.employer).dataset.name;
    dialog.querySelector('.detail-content').replaceChildren(card.querySelector('template').content.cloneNode(true));
    dialog.showModal();
    dialog.scrollTop = 0;
  };
}

readUrl();
orderResults();
render();
addEventListener('popstate', () => { readUrl(); orderResults(); render({ updateUrl: false }); });
addEventListener('pageshow', () => render({ updateUrl: false, resetScroll: false }));
