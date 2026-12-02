import { textOf } from './extract.mjs';

const comparable = (value) => value.normalize('NFKC').replace(/\s/g, '').replace(/[‐‑–—]/g, '-');

export function noticeSnapshot(source, { html, today = source.checkedOn } = {}) {
  if (html !== undefined) {
    const document = comparable(textOf(html));
    for (const { heading, evidence } of source.jobs) {
      if (!document.includes(comparable(heading)) || (evidence && !document.includes(comparable(evidence)))) {
        throw new Error('公告标题或核对内容已变化，需要重新审核岗位');
      }
    }
  }
  return {
    company: source.company,
    city: source.city,
    portalUrl: source.portalUrl,
    checkedOn: today,
    note: source.note,
    jobs: source.jobs.map(({ id, heading, evidence, ...job }) => ({
      ...job,
      externalId: `${source.id}:${id}`,
      evidenceKind: 'notice',
      status: 'unknown',
      statusNote: '机构公开公告，当前名额请看原文或咨询招聘方',
      checkedOn: today,
      url: source.portalUrl,
    })),
  };
}
