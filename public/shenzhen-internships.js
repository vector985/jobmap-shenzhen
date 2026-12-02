const form = document.querySelector('.filters');
const { q, district, level, track, companyType } = form.elements;
const selectors = [track, district, level, companyType];
const fields = [q, ...selectors];
const filterToggle = form.querySelector('.filter-toggle');
const filterPanel = form.querySelector('#job-filters');
const filterCount = filterToggle.querySelector('.filter-count');
const pins = [...document.querySelectorAll('.map-pin')];
const cards = [...document.querySelectorAll('.role-card')];
const directory = document.querySelector('.employer-directory');
const employers = [...directory.querySelectorAll('.employer-item')];
const employerCount = directory.querySelector('.employer-count');
const results = document.querySelector('#results-title');
const list = document.querySelector('.role-list');
const roleResults = list.querySelector('.role-results');
const sort = document.querySelector('.result-sort');
const empty = document.querySelector('.empty');
const reset = document.querySelector('.reset');
const dialog = document.querySelector('.role-detail');
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });

let previousQuery = '';
function readUrl() {
  const params = new URLSearchParams(location.search);
  for (const field of fields) {
    field.value = params.get(field.name) || '';
    if (!field.value) field.value = '';
  }
  sort.value = params.get('sort') || '';
  if (!sort.value) sort.value = '';
}

function orderResults() {
  const ordered = [...cards];
  if (sort.value === 'deadline') ordered.sort((a, b) => (a.dataset.deadline || '9999').localeCompare(b.dataset.deadline || '9999'));
  if (sort.value === 'checked') ordered.sort((a, b) => b.dataset.checked.localeCompare(a.dataset.checked));
  roleResults.append(...ordered);
}

function render({ updateUrl = true, resetScroll = true } = {}) {
  const query = q.value.normalize('NFKC').toLowerCase().trim();
  const terms = query.split(/\s+/).filter(Boolean);
  const matchesQuery = (data) => {
    const text = data.search.normalize('NFKC').toLowerCase();
    return terms.every((term) => text.includes(term));
  };
  const date = today();
  const counts = new Map();
  const degree = Number(level.value);
  let total = 0;
  for (const card of cards) {
    const data = card.dataset;
    const matchesEducation = !degree || data.exceptionLevel === level.value ||
      (data.level !== '' && Number(data.level) <= degree && (!data.maxLevel || degree <= Number(data.maxLevel)));
    const eligible = (!data.deadline || data.deadline >= date) && matchesEducation &&
      (!track.value || data.track === track.value) &&
      (!companyType.value || data.companyType === companyType.value) && matchesQuery(data);
    if (eligible && data.district) counts.set(data.district, (counts.get(data.district) || 0) + 1);
    card.hidden = !eligible || Boolean(district.value && data.district !== district.value);
    if (!card.hidden) total++;
  }
  for (const pin of pins) {
    const count = counts.get(pin.dataset.district) || 0;
    pin.dataset.empty = String(count === 0);
    pin.querySelector('.pin-count').textContent = count;
    pin.setAttribute('aria-pressed', String(district.value === pin.dataset.district));
    pin.setAttribute('aria-label', pin.dataset.district + ' ' + count + ' 条机会');
  }
  let employerTotal = 0;
  for (const employer of employers) {
    employer.hidden = Boolean(companyType.value && employer.dataset.companyType !== companyType.value) || !matchesQuery(employer.dataset);
    if (!employer.hidden) employerTotal++;
  }
  directory.hidden = employerTotal === 0;
  if (query !== previousQuery) directory.open = Boolean(query && employerTotal && total === 0);
  previousQuery = query;
  employerCount.textContent = employerTotal + ' 家';
  results.textContent = total + ' 条实习记录' + (district.value ? ' · ' + district.value : '');
  empty.hidden = total > 0;
  sort.hidden = total < 2;
  reset.hidden = !fields.some((field) => field.value);
  const activeFilters = selectors.filter((field) => field.value).length;
  filterCount.hidden = activeFilters === 0;
  filterCount.textContent = activeFilters;
  if (resetScroll) list.scrollTop = 0;
  if (updateUrl) {
    const url = new URL(location.href);
    url.searchParams.delete('source');
    url.searchParams.delete('scope');
    if (sort.value) url.searchParams.set('sort', sort.value);
    else url.searchParams.delete('sort');
    for (const field of fields) {
      if (field.value.trim()) url.searchParams.set(field.name, field.value.trim());
      else url.searchParams.delete(field.name);
    }
    if (url.href !== location.href) history.replaceState(null, '', url);
  }
}

function showFilters(open) {
  filterPanel.hidden = !open;
  filterToggle.setAttribute('aria-expanded', String(open));
}

showFilters(false);
filterToggle.hidden = false;
filterToggle.addEventListener('click', () => showFilters(filterPanel.hidden));
form.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || filterPanel.hidden || event.target === q) return;
  event.preventDefault();
  showFilters(false);
  filterToggle.focus();
});

form.addEventListener('submit', (event) => event.preventDefault());
form.addEventListener('input', () => render());
sort.addEventListener('change', () => {
  orderResults();
  render();
});
reset.addEventListener('click', () => {
  form.reset();
  directory.open = false;
  render();
  q.focus();
});

function selectDistrict(pin) {
  district.value = district.value === pin.dataset.district ? '' : pin.dataset.district;
  render();
}

for (const pin of pins) {
  pin.addEventListener('click', () => selectDistrict(pin));
  pin.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    selectDistrict(pin);
  });
}

const map = document.querySelector('.district-map');
const initial = map.viewBox.baseVal;
const mapWidth = initial.width;
const mapHeight = initial.height;
let zoom = 1;
for (const button of document.querySelectorAll('[data-zoom]')) {
  button.addEventListener('click', () => {
    if (button.dataset.zoom === 'reset') zoom = 1;
    else zoom = Math.max(1, Math.min(1.65, zoom * (button.dataset.zoom === 'in' ? 1.18 : 1 / 1.18)));
    const active = pins.find((pin) => pin.getAttribute('aria-pressed') === 'true');
    const center = active?.transform.baseVal.getItem(0).matrix;
    const width = mapWidth / zoom;
    const height = mapHeight / zoom;
    const x = Math.max(0, Math.min(mapWidth - width, (center?.e ?? mapWidth / 2) - width / 2));
    const y = Math.max(0, Math.min(mapHeight - height, (center?.f ?? mapHeight / 2) - height / 2));
    map.setAttribute('viewBox', [x, y, width, height].join(' '));
  });
}

for (const card of cards) {
  const button = card.querySelector('.open-role');
  button.hidden = false;
  card.querySelector('.role-fallback').hidden = true;
  button.addEventListener('click', () => {
    dialog.querySelector('#detail-title').textContent = button.textContent;
    dialog.querySelector('.detail-org').textContent = card.querySelector('.role-org').textContent;
    dialog.querySelector('.detail-content').replaceChildren(card.querySelector('template').content.cloneNode(true));
    dialog.showModal();
    dialog.scrollTop = 0;
  });
}

readUrl();
orderResults();
render();
addEventListener('popstate', () => {
  readUrl();
  orderResults();
  render({ updateUrl: false });
});
addEventListener('pageshow', () => render({ updateUrl: false, resetScroll: false }));
