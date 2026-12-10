import { jobIdentity, listedPosting } from './official-catalog.mjs';
import { readCommitment, statedPay, requirementSummary } from './internship-terms.mjs';

const trackRules = [
  ['imaging', /医学影像|医学成像|生理信号|超声|内镜|医疗图像|医学信号/],
  ['surgical', /手术机器人|康复机器人|医疗机器人/],
  ['clinical', /临床应用|临床工程|设备技术支持/],
  ['quality', /质量|法规|医疗器械注册|整机测试|QA文控/],
  ['bioinfo', /生物信息|生物统计|生信分析/],
  ['device', /运动控制|机器人运动规划|嵌入式|硬件|电路|电子|电源|光学实习|芯片开发|光学系统/],
  ['vision', /计算机视觉|视觉算法|图像算法|视觉感知|CV算法|三维重建|3D场景重建|多模态|感知算法|影像算法/],
  ['ml', /算法|机器学习|深度学习|大模型|模型工程|AI开发|AIGC数字人|语音合成/],
  ['software', /软件|测试开发|后端开发|后台开发|高性能计算|系统测试|AI Infra|安卓应用开发|agent开发|AI应用实习/],
];

const searchableSkills = [
  [/\bpython\b/i, 'Python'], [/\bc\+\+/i, 'C++'], [/\bjava\b/i, 'Java'],
  [/\bmatlab\b/i, 'MATLAB'], [/\bopencv\b/i, 'OpenCV'], [/\bpytorch\b/i, 'PyTorch'],
  [/\btensorflow\b/i, 'TensorFlow'], [/\bverilog\b/i, 'Verilog'], [/\bpcb\b/i, 'PCB'],
  [/\bfpga\b/i, 'FPGA'], [/\bros2?\b/i, 'ROS'], [/\bsql\b/i, 'SQL'],
  [/\bLinux\b/i, 'Linux'], [/\bCUDA\b/i, 'CUDA'], [/\bGo(?:lang)?\b/i, 'Go'],
  [/\bRust\b/i, 'Rust'], [/\bLLM\b/i, 'LLM'], [/\bJavaScript\b/i, 'JavaScript'],
  [/医学图像|医学影像/, '医学影像'], [/图像处理/, '图像处理'], [/信号处理/, '信号处理'],
  [/深度学习/, '深度学习'], [/多模态/, '多模态'], [/嵌入式/, '嵌入式'],
  [/机械设计/, '机械设计'], [/机械仿真/, '机械仿真'],
];

function discoveryEvidence(job) {
  if (Array.isArray(job.evidence?.skills)) return job.evidence;
  const requirements = job.requireText || '';
  return {
    explicit: /生物医学工程/.test(requirements),
    mechanicalDesign: /机械设计|结构设计/.test(requirements),
    verifiedMinimum: (job.educationBasis === 'stated' || /(?:博士|硕士|本科|学士|大专|专科)\s*(?:学历|学位)?\s*(?:及|或)?以上/.test(requirements)) &&
      [1, 2, 3, 4].includes(job.educationLevel),
    skills: searchableSkills.filter(([pattern]) => pattern.test(requirements)).map(([, name]) => name),
    requirements: requirementSummary(requirements),
    pay: statedPay(requirements + '\n' + (job.dutyText || '')),
    ...readCommitment(requirements + '\n' + (job.dutyText || '')),
  };
}

export function compactSnapshot(snapshot) {
  const fields = [
    'id', 'jobCode', 'externalId', 'title', 'record', 'family', 'type', 'status', 'location',
    'locationBasis', 'url', 'directPosting', 'education', 'educationLevel', 'checkedOn',
    'lastVerifiedOn', 'attemptedOn', 'statusNote', 'firstSeen', 'deadline',
  ];
  const jobs = snapshot.jobs.map((job) => ({
    ...Object.fromEntries(fields.filter((key) => Object.hasOwn(job, key)).map((key) => [key, job[key]])),
    evidence: discoveryEvidence(job),
  }));
  return { ...snapshot, jobs };
}

export function discoveredPilotJobs(employers, snapshots, knownJobs, districts) {
  return employers.flatMap((employer) => {
    const snapshot = snapshots.get(employer.catalog);
    if (snapshot?.city !== 'shenzhen' || snapshot.company !== employer.id) return [];
    const known = knownJobs.filter((job) => job.org === employer.name || employer.aliases.includes(job.org));
    const knownCodes = new Set(known.map((job) => jobIdentity({ jobCode: job.code })).filter(Boolean));
    const knownUrls = new Set(known.map((job) => job.url));
    const knownTitles = new Set(known.map((job) => job.title.replace(/\s+/g, '')));
    return snapshot.jobs.flatMap((job) => {
      const id = jobIdentity(job);
      if (!/^[a-z0-9:-]+$/.test(id) || !job.title || !['实习', 'intern'].includes(job.type) ||
          !listedPosting({ ...job, record: job.record || 'posting' }) ||
          !['open'].includes(job.status) || job.locationBasis !== 'stated' || !/深圳|\bshenzhen\b/i.test(job.location || '') ||
          knownCodes.has(id) || knownTitles.has(job.title.replace(/\s+/g, '')) ||
          (job.directPosting && knownUrls.has(job.url))) return [];
      const { explicit, mechanicalDesign, verifiedMinimum, skills, term, days, pay, requirements } = discoveryEvidence(job);
      if (!explicit && /产品运营|策略产品|产品实习|市场营销|商务拓展|投资方向|投后管理|采购|财务|行政|数据标注|客服/.test(job.title)) return [];
      const medicalDesign = ['medical', 'multinational'].includes(employer.type) &&
        /机械工程师|结构工程师/.test(job.title) && mechanicalDesign;
      const track = trackRules.find(([, pattern]) => pattern.test(job.title))?.[0] || (medicalDesign ? 'device' : null);
      const medicalTrack = ['medical', 'multinational'].includes(employer.type) && ['bioinfo', 'quality'].includes(track);
      if (!track || (!explicit && !medicalTrack && !['imaging', 'surgical', 'clinical', 'vision', 'ml', 'device', 'software'].includes(track))) return [];
      const checked = job.lastVerifiedOn || job.checkedOn || snapshot.checkedOn;
      const url = job.url || snapshot.portalUrl;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(checked || '') || !url?.startsWith('https://')) return [];
      const matches = districts.filter((district) => job.location.includes(district));
      return [{
        id: employer.id + '-' + id.replaceAll(':', '-'),
        org: employer.name,
        title: job.title,
        track,
        district: matches.length === 1 ? matches[0] : null,
        location: job.location,
        education: verifiedMinimum ? job.education : '学历待确认',
        ...(verifiedMinimum ? { level: job.educationLevel } : {}),
        fit: explicit ? '原文列出生医工' : '技能相关 · 专业范围待确认',
        skills,
        requirements, pay, firstSeen: job.firstSeen || checked, deadline: job.deadline,
        term,
        days,
        apply: job.directPosting ? '打开岗位原文，核对深圳工作地点及申请条件。'
          : job.jobCode ? '打开官方招聘门户，搜索职位编号 ' + job.jobCode + '。'
          : '打开招聘门户，按岗位名称搜索并选择深圳。',
        source: job.directPosting ? '企业岗位页' : '招聘门户快照',
        officialObserved: true,
        url,
        checked,
        code: job.jobCode,
        keywords: employer.aliases,
      }];
    });
  });
}
