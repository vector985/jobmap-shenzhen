import { jobIndex } from '../job-index.mjs';
import { readablePage, postingState, transientStatus } from './health.mjs';
import { statedPay } from './internship-terms.mjs';
import { readFileSync } from 'node:fs';
import { employerScope } from '../employer-scope.mjs';
import { honorRows, readDetailText } from './public-browser.mjs';
import { normalizeJob } from './zhiye.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectPages, listedPosting, mergeSnapshot, shenzhenLocations } from './official-catalog.mjs';
import { readMoka } from './moka.mjs';
import { noticeSnapshot } from './notice.mjs';
import { compactSnapshot, discoveredPilotJobs } from './pilot-catalog.mjs';
import { isAllowed } from './robots.mjs';
import { readPhenomPage, readTencent } from './public-boards.mjs';
import { formatPay, payFromPosting, readCommitment } from './internship-terms.mjs';

test('compensation uses the original posting salary block and preserves its unit', () => {
  const url = 'https://www.shixiseng.com/intern/inn_example';
  const html = (value) => '<title>算法实习招聘-企业实习生招聘-实习僧</title><span class="job_money cutom_font">' +
    value + '</span><footer>其他岗位 500-600/天</footer>';
  assert.deepEqual(payFromPosting(html('200-300/天'), url), { min: 200, max: 300, period: 'day' });
  assert.equal(formatPay(payFromPosting(html('50元/小时'), url)), '50 元/小时');
  assert.equal(formatPay(payFromPosting(html('3000–4500元/月'), url)), '3000–4500 元/月');
  assert.equal(payFromPosting(html('薪资面议'), url), null);
  assert.equal(payFromPosting(html('200/天'), 'https://www.shixiseng.com/job-list'), undefined);
});

test('weekly availability uses the explicit minimum and ignores preferences', () => {
  assert.deepEqual(readCommitment('可连续实习5个月，每周4-5天出勤'), { days: 4, term: '每周 4–5 天 · 5 个月' });
  assert.deepEqual(readCommitment('能保证至少4个月及以上的实习，每周可出勤至少4天及以上'), {
    days: 4, term: '每周至少 4 天 · 至少 4 个月',
  });
  assert.deepEqual(readCommitment('每周实习五天者优先；无需每周4天；每周3 天半'), { days: undefined, term: '' });
});

test('public listings use explicit work cities and official internship project names', async () => {
  const source = { portalUrl: 'https://example.test/post.html?query=p_104', projects: [104] };
  const data = [
    { postId: '100', positionTitle: '机器学习', workCities: '深圳总部 北京', projectName: '日常实习' },
    { postId: '101', positionTitle: '深圳团队算法', workCities: '北京', projectName: '日常实习' },
    { postId: '102', positionTitle: '后端开发', workCities: '深圳', projectName: '应届毕业生' },
  ];
  const result = await readTencent(source, async (_, request) => {
    assert.deepEqual(request.projectMappingIdList, [104]);
    return JSON.stringify({ status: 0, data: { positionList: data, count: data.length } });
  });
  assert.deepEqual(result.jobs.map((job) => job.externalId), ['100']);
  assert.equal(result.jobs[0].url, 'https://example.test/post_detail.html?postid=100');
  assert.equal(result.complete, true);
  assert.deepEqual(readPhenomPage('<script>phApp.ddo = {"a":{"status":200}}; phApp.pageName="search"</script>'), { a: { status: 200 } });
});

test('daily discovery only publishes relevant Shenzhen internships and deduplicates within an employer', () => {
  const employer = { id: 'lab', name: '企业甲', aliases: ['甲'], catalog: 'lab' };
  const open = { jobCode: 'J1', title: '视觉算法实习生', type: '实习', status: 'open',
    locationBasis: 'stated', location: '深圳市南山区', checkedOn: '2026-12-02',
    url: 'https://example.test/jobs', education: '本科及以上', educationLevel: 2,
    requireText: '本科及以上学历，计算机相关专业，熟悉 Python 和 OpenCV' };
  const jobs = [
    open,
    { ...open, jobCode: 'J2', status: 'closed' },
    { ...open, jobCode: 'J3', locationBasis: 'office' },
    { ...open, jobCode: 'J4', location: '上海' },
    { ...open, jobCode: 'J5', type: '校招' },
    { ...open, jobCode: 'J6', title: '行政实习生' },
    { ...open, jobCode: 'J7', title: '硬件实习生' },
  ];
  const snapshots = new Map([['lab', { company: 'lab', city: 'shenzhen', jobs }]]);
  const known = [{ org: '甲', code: 'J7', title: '已有岗位', url: 'https://example.test/jobs' },
    { org: '其他机构', code: 'J1', title: open.title, url: 'https://other.example.test/' }];
  const discovered = discoveredPilotJobs([employer], snapshots, known, ['南山区']);
  assert.deepEqual(discovered.map((job) => [job.id, job.district, job.track, job.level]), [['lab-j1', '南山区', 'vision', 2]]);
  assert.deepEqual(discovered[0].skills, ['Python', 'OpenCV']);
  const compact = compactSnapshot(snapshots.get('lab'));
  assert.equal(compact.jobs[0].requireText, undefined);
  assert.deepEqual(discoveredPilotJobs([employer], new Map([['lab', compact]]), known, ['南山区']), discovered);
});

test('robots rules honor wildcards, query strings, end anchors and a more specific allow', () => {
  const rules = { rules: [
    { path: '/jobs/*?private=*', allow: false },
    { path: '/jobs/test?private=view$', allow: true },
  ] };
  assert.equal(isAllowed(rules, '/jobs/test?private=view'), true);
  assert.equal(isAllowed(rules, '/jobs/test?private=view-more'), false);
  assert.equal(isAllowed(rules, '/jobs/test?public=view'), true);
});

test('a second complete scan adds new jobs and keeps disappeared records out of the live index', async () => {
  const old = { jobCode: 'J1', record: 'posting', status: 'open', checkedOn: '2026-11-28' };
  const next = { jobCode: 'J2', record: 'posting', status: 'open' };
  const pages = [[next], [{ jobCode: 'J3' }]];
  const scan = await collectPages(
    ({ pageIndex }) => ({ items: pages[pageIndex], total: 2 }), (row) => row.jobCode.toLowerCase(), { pageSize: 1 },
  );
  assert.equal(scan.complete, true);
  assert.equal(scan.rows.size, 2);
  const jobs = mergeSnapshot([old], [next], { complete: true, seenIds: new Set(scan.rows.keys()), today: '2026-11-30' });
  assert.deepEqual(jobs.filter(listedPosting).map((job) => job.jobCode), ['J2']);
  assert.equal(jobs[1].checkedOn, '2026-11-28');
  assert.equal(jobs[1].status, 'missing');
});

test('repeated or truncated pages and an observed but unclassified job keep the last verified record', async () => {
  const item = { jobCode: 'J1', status: 'open', checkedOn: '2026-11-28' };
  const scan = await collectPages(() => ({ items: [item], total: 2 }), (row) => row.jobCode, { pageSize: 1 });
  assert.equal(scan.complete, false);
  const options = { today: '2026-11-30' };
  for (const optionsForScan of [{ complete: scan.complete }, { complete: true, seenIds: new Set(['j1']) }]) {
    const [job] = mergeSnapshot([item], [], { ...options, ...optionsForScan });
    assert.equal(job.status, 'open');
    assert.equal(job.checkedOn, '2026-11-28');
  }
});

test('a city mentioned in a team description does not establish a Shenzhen workplace', () => {
  assert.deepEqual(shenzhenLocations({ Duty: '与深圳团队协作', locations: [{ cityName: '北京' }] }), []);
  assert.deepEqual(shenzhenLocations({ Require: '工作地点：深圳市南山区、上海市' }), ['深圳市南山区']);
  assert.deepEqual(shenzhenLocations({ locations: [{ provinceName: '广东', cityName: '深圳市' }] }), ['广东·深圳市']);
});

test('Moka uses a stable external ID, publishes only Shenzhen entries, and keeps a direct original URL', async () => {
  const source = {
    portalUrl: 'https://careers.example.test/social-recruitment/example/123',
    orgId: 'example', siteId: '123', site: 'social', type: '实习',
  };
  const id = '29bc5fd9-902b-40d1-903c-d121d496c435';
  const selected = {
    id, orgId: 'example', title: '硬件实习生', status: 'open', locations: [{ cityName: '深圳市' }],
  };
  const other = {
    ...selected, id: 'c287b4a6-dd1b-41ec-b829-49a625443008', locations: [{ cityName: '北京市' }],
  };
  const calls = [];
  const result = await readMoka(source, async (url, data) => {
    if (!data) return '<input id="init-data" value="{&quot;org&quot;:{&quot;id&quot;:&quot;example&quot;},&quot;siteId&quot;:123}">';
    calls.push(data);
    return JSON.stringify({ code: 0, data: String(url).endsWith('/jobs')
      ? { jobStats: { orgId: 'example', total: 2 }, jobs: [selected, other] }
      : { ...selected, jobDescription: '<p>本科及以上学历，电子信息专业。</p>' } });
  });
  assert.equal(result.complete, true);
  assert.equal(result.jobs.length, 1);
  assert.equal(result.excluded, 1);
  assert.equal(result.jobs[0].url, `${source.portalUrl}#/job/${id}`);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].jobId, id);
});

test('notice snapshots retain separate roles on one source and reject changed evidence', () => {
  const source = {
    id: 'lab', company: 'lab', city: 'shenzhen', portalUrl: 'https://example.test/notice', checkedOn: '2026-11-30',
    jobs: [
      { id: 'intern', heading: '招聘岗位：实习生', evidence: '本科或研究生在读', title: '实习生', type: '实习' },
      { id: 'ra', heading: '招聘岗位：科研助理', title: '科研助理', type: '科研' },
    ],
  };
  const html = '<h2>招聘岗位：实习生</h2><p>本科或研究生在读</p><h2>招聘岗位：科研助理</h2>';
  const snapshot = noticeSnapshot(source, { html });
  assert.equal(snapshot.jobs.length, 2);
  assert.deepEqual(snapshot.jobs.map((job) => job.status), ['unknown', 'unknown']);
  assert.equal(snapshot.jobs[0].url, snapshot.jobs[1].url);
  assert.notEqual(snapshot.jobs[0].externalId, snapshot.jobs[1].externalId);
  assert.throws(() => noticeSnapshot(source, { html: html.replace('本科或研究生在读', '') }), /重新审核/);
});

test('the size gate applies to companies, keeps academic institutions and drops archived aliases', () => {
  const size = { employees: 1000, checked: '2026-12-10', source: 'https://example.org/staff' };
  const small = { name: '小公司', aliases: ['旧名'], archived: true };
  const large = { name: '企业', type: 'tech', size };
  const orgs = [large, small, { name: '高校', type: 'university' }];
  const result = employerScope(orgs, [{ org: '旧名' }, { org: '企业' }, { org: '高校' }]);
  assert.equal(result.employers.length, 2);
  assert.deepEqual(result.records, [{ org: '企业' }, { org: '高校' }]);
  assert.throws(() => employerScope([{ ...large, size: { ...size, employees: 999 } }], []));
  assert.throws(() => employerScope([{ ...large, size: null }], []));
});

test('every active employer has a distinct identifier and every catalog points to its own employer', () => {
  const read = name => JSON.parse(readFileSync(new URL('../../data/' + name + '.json', import.meta.url)));
  const { employers } = employerScope(read('shenzhen-bme-employers'), read('shenzhen-bme-internships'));
  const sources = read('official-sources');
  assert.equal(new Set(employers.map(e => e.id)).size, employers.length);
  for (const e of employers) {
    if (e.catalog) assert.equal(sources.find(s => s.id === e.catalog)?.company, e.id);
    if (e.size) assert.equal(new URL(e.url).protocol, 'https:');
  }
});

test('Zhiye location, stable ad ID and degree use the published structured fields', () => {
  const ad = { JobAdName: '硬件实习生', JobAdId: 12345, LocNames: ['广东省·深圳市·坪山区', '南京市'], Degree: '硕士及以上', Status: 1 };
  const job = normalizeJob(ad, { portalUrl: 'https://example.org' }, { type: 'intern' });
  assert.equal(job.externalId, '12345');
  assert.equal(job.educationLevel, 3);
  assert.deepEqual(shenzhenLocations(ad), ['广东省·深圳市·坪山区']);
});

test('internship tables and detail pages require role-level evidence', () => {
  const portal = 'https://example.org/interns';
  const rows = honorRows('实习生招聘\n运动控制工程师\n研发类\n南京市、深圳市\n实习\n2026-10-03\n软件工程师\n研发类\n深圳市\n社招\n2026-10-03', portal);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].directPosting, false);
  const url = 'https://example.org/campus/position/12345/detail';
  const text = '算法实习生\n深圳校招实习\n职位描述\n工程研发\n职位要求\n硕士及以上学历\n投递';
  assert.equal(readDetailText(text, url).title, '算法实习生');
  assert.equal(readDetailText(text.replace('深圳', '北京'), url), null);
  assert.equal(readDetailText(text.replace('投递', ''), url), null);
  assert.equal(readDetailText(text + '\n职位已下线', url).status, 'closed');
});

test('all professional search aliases retrieve explicit evidence without inflating resume scores', () => {
  const index = jobIndex({ title: '健康算法', fit: '原文列出生物医学工程', skills: ['ECG'] },
    { name: 'OPPO', aliases: [], type: 'tech' }, '医学影像与信号');
  assert.equal(index.fit, 'explicit');
  for (const term of ['生物医学工程', '生医工', 'bme', '心电信号', 'ecg', '医学图像']) assert(index.search.includes(term));
  assert(!index.skillText.includes('生物医学工程'));
  assert.equal(jobIndex({ title: '机器人硬件工程师', track: 'device' },
    { name: '甲', aliases: [], type: 'tech' }, '器械软硬件研发').fit, 'related');
});

test('salary evidence is unit-specific and does not treat a reimbursement as pay', () => {
  assert.equal(formatPay(statedPay('实习薪资：150–200元/天')), '150–200 元/天');
  assert.equal(formatPay(statedPay('工资：3500 元/月')), '3500 元/月');
  assert.equal(statedPay('餐补30元/天，薪资面议'), undefined);
  assert.equal(statedPay('薪资：300元/天以上'), undefined);
});

test('a closed page overrides deadline, old buttons and unrelated links', () => {
  assert.equal(postingState(200, '当前职位已删除 立即投递', 'apply-link-visible'), 'closed');
  assert.equal(postingState(503, '', 'apply-link-visible'), 'unknown');
  assert.equal(postingState(404, '', 'closed'), 'closed');
  assert.equal(postingState(200, '投个简历', 'closed'), 'apply-link-visible');
  assert.equal(readablePage({status:200, body:'拦截时间：本次事件ID'}), false);
  assert(transientStatus(503) && !transientStatus(403) && !transientStatus(429));
});

test('first seen survives rechecking, compact evidence and a narrow medical classification', () => {
  const original = { jobCode: 'J10', title:'机器人运动规划与控制工程师', type:'实习',
    locationBasis: 'stated', location: '深圳市', url:'https://example.test/',
    status:'open', requireText:'自动化专业，需熟悉 Python，实习周期3个月。日薪200元/天' };
  const first = mergeSnapshot([], [original], {today:'2026-11-02', complete:true});
  const second = mergeSnapshot(first, [original], {today:'2026-12-10', complete:true});
  const snapshot = compactSnapshot({company:'example', city:'shenzhen', jobs:second});
  const [job] = discoveredPilotJobs([{catalog:'example', id:'example', type:'tech', aliases:[]}],
    new Map([['example',snapshot]]), [], []);
  assert.equal(job.firstSeen, '2026-11-02');
  assert.equal(job.checked, '2026-12-10');
  assert.equal(job.track, 'device');
  assert.equal(job.term, '3 个月');
  assert(job.requirements.includes('自动化'));
  assert.equal(job.pay.min, 200);
});
