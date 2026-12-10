export const transientStatus = status => [0, 408, 500, 502, 503, 504].includes(status);
export const readablePage = page => page.status === 200 && Boolean(page.body) &&
  !/本次事件ID|拦截时间：|<title[^>]*>\s*(?:访问验证|安全验证|Just a moment)/i.test(page.body);

export function postingState(status, text, previous) {
  if (status === 410 || /(?:当前|该)?(?:职位|岗位)(?:已经|已)(?:下线|删除|关闭|失效|结束|停止招聘)|this job is no longer available/i.test(text)) return 'closed';
  if (/(?:投个简历|立即投递|立即申请)/.test(text)) return 'apply-link-visible';
  // A failed check must not promote an old application button to today's verification.
  return previous === 'closed' ? 'closed' : 'unknown';
}
