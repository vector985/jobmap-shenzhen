// Index aliases at build time. Keep resume matching independent of employer/fit text.
const aliases = [
  [/(?:生物医学工程|生医工|\bBME\b)/i, '生物医学工程 生医工 BME'],
  [/(?:心电|\bECG\b|\bEKG\b)/i, '心电 心电信号 ECG EKG'],
  [/(?:计算机视觉|视觉算法|\bCV\b)/i, '计算机视觉 视觉算法 CV'],
  [/医学影像|医学图像|医疗影像/, '医学影像 医学图像 医疗影像'],
  [/(?:脑电|\bEEG\b)/i, '脑电 脑电信号 EEG'],
  [/光电容积|\bPPG\b/i, '光电容积脉搏波 PPG'],
  [/生物信息|生信分析/, '生物信息 生信分析'],
];
export const fitLabels = {
  explicit: '明确招收生医工', medical: '医疗方向', related: '技能相关', transfer: '跨专业',
};

export function jobIndex(job, employer, track) {
  const skillText = [job.title, ...(job.skills || []), job.requirements, job.summary].join(' ');
  const fit = /原文列出(?:生医工|生物医学工程)/.test(job.fit) ? 'explicit'
    : /医疗|医学|临床|诊断|药物|健康|生物信息|神经成像|康复|脑机/.test(job.title) ||
      ['imaging', 'clinical', 'surgical', 'bioinfo'].includes(job.track) ||
      ['medical', 'multinational'].includes(employer.type) ? 'medical'
    : ['ml', 'vision', 'device'].includes(job.track) ? 'related' : 'transfer';
  const base = [skillText, job.org, employer.name, ...employer.aliases, track, job.education,
    job.fit, job.district, job.location, job.code, job.term, ...(job.keywords || [])].join(' ').normalize('NFKC');
  const search = [base, ...aliases.filter(([pattern]) => pattern.test(base)).map(([, words]) => words)].join(' ').toLowerCase();
  return { fit, search, skillText };
}
