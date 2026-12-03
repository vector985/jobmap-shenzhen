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
const employerCount = directory.querySelector('.employer-count');
const results = document.querySelector('#results-title');
const list = document.querySelector('.role-list');
const roleResults = list.querySelector('.role-results');
const sort = document.querySelector('.result-sort');
const empty = document.querySelector('.empty');
const reset = document.querySelector('.reset');
const dialog = document.querySelector('.role-detail');
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
const mappedEmployers = new Map([...document.querySelectorAll('.employer-marker')].map(({ dataset }) => [dataset.employer, dataset.name]));

let previousQuery = '';
let selectedEmployer = '';
const updateMap = setupEmployerMap((id) => {
  selectedEmployer = selectedEmployer === id ? '' : id;
  render();
  results.focus({ preventScroll: true });
  results.scrollIntoView({ block: 'nearest' });
});

function readUrl() {
  const params = new URLSearchParams(location.search);
  for (const field of fields) {
    field.value = params.get(field.name) || '';
    if (!field.value) field.value = '';
  }
  sort.value = params.get('sort') || '';
  if (!sort.value) sort.value = '';
  const employer = params.get('employer');
  selectedEmployer = mappedEmployers.has(employer) ? employer : '';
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
  const employerCounts = new Map();
  const degree = Number(level.value);
  let totalBeforeDistrict = 0;
  let total = 0;
  for (const card of cards) {
    const data = card.dataset;
    const matchesEducation = !degree || data.exceptionLevel === level.value ||
      (data.level !== '' && Number(data.level) <= degree && (!data.maxLevel || degree <= Number(data.maxLevel)));
    const eligible = (!data.deadline || data.deadline >= date) && matchesEducation &&
      (!track.value || data.track === track.value) &&
      (!days.value || (data.days && Number(data.days) <= Number(days.value))) &&
      (!pay.value || data.pay !== undefined) &&
      (!companyType.value || data.companyType === companyType.value) && matchesQuery(data);
    if (eligible && (!selectedEmployer || selectedEmployer === data.employer)) {
      totalBeforeDistrict++;
      if (data.district) counts.set(data.district, (counts.get(data.district) || 0) + 1);
    }
    const inDistrict = eligible && (!district.value || data.district === district.value);
    if (inDistrict) employerCounts.set(data.employer, (employerCounts.get(data.employer) || 0) + 1);
    card.hidden = !inDistrict || Boolean(selectedEmployer && selectedEmployer !== data.employer);
    if (!card.hidden) total++;
  }
  updateMap({
    counts: employerCounts, district: district.value, companyType: companyType.value, selected: selectedEmployer,
    restrictJobs: Boolean(track.value || level.value || days.value || pay.value), matchesQuery,
  });
  for (const button of districtButtons) {
    const value = button.dataset.district;
    const count = value ? counts.get(value) || 0 : totalBeforeDistrict;
    const selected = value === district.value;
    button.querySelector('span').textContent = count;
    button.setAttribute('aria-pressed', String(selected));
  }
  let employerTotal = 0;
  for (const employer of employers) {
    employer.hidden = Boolean(companyType.value && employer.dataset.companyType !== companyType.value) || !matchesQuery(employer.dataset);
    if (!employer.hidden) employerTotal++;
  }
  directory.hidden = employerTotal === 0 || Boolean(selectedEmployer);
  if (query !== previousQuery) directory.open = Boolean(query && employerTotal && total === 0);
  previousQuery = query;
  employerCount.textContent = employerTotal + ' 家';
  const employerName = mappedEmployers.get(selectedEmployer);
  results.textContent = total + ' 条实习记录' + (employerName ? ' · ' + employerName : '') + (district.value ? ' · ' + district.value : '');
  empty.hidden = total > 0;
  sort.hidden = total < 2;
  reset.hidden = !selectedEmployer && !fields.some((field) => field.value);
  const active = selectors.filter((field) => field.value).map((field) => ({
    label: field.selectedOptions[0].textContent,
    clear: () => { field.value = ''; },
  }));
  if (employerName) active.push({ label: employerName, clear: () => { selectedEmployer = ''; } });
  appliedFilters.hidden = active.length === 0;
  appliedFilters.replaceChildren(...active.map(({ label, clear }) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'applied-filter';
    chip.textContent = label;
    chip.setAttribute('aria-label', '移除筛选 ' + label);
    chip.addEventListener('click', () => {
      clear();
      render();
      (appliedFilters.querySelector('button') || filterToggle).focus();
    });
    return chip;
  }));
  filterCount.hidden = active.length === 0;
  filterCount.textContent = active.length;
  if (resetScroll) list.scrollTop = 0;
  if (updateUrl) {
    const url = new URL(location.href);
    url.searchParams.delete('source');
    url.searchParams.delete('scope');
    if (sort.value) url.searchParams.set('sort', sort.value);
    else url.searchParams.delete('sort');
    if (selectedEmployer) url.searchParams.set('employer', selectedEmployer);
    else url.searchParams.delete('employer');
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
districtChips.hidden = false;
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
  selectedEmployer = '';
  directory.open = false;
  render();
  q.focus();
});

for (const button of districtButtons) {
  button.addEventListener('click', () => {
    district.value = district.value === button.dataset.district ? '' : button.dataset.district;
    render();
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
