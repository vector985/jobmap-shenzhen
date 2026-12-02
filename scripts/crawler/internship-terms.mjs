const chineseDays = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7 };
const periods = { 天: 'day', 日: 'day', 月: 'month', 小时: 'hour' };
const periodLabels = { day: '天', month: '月', hour: '小时' };

export function validPay(pay) {
  return pay && Object.hasOwn(periodLabels, pay.period) && Number.isFinite(pay.min) &&
    Number.isFinite(pay.max) && pay.min > 0 && pay.max >= pay.min;
}

export function formatPay(pay) {
  if (!validPay(pay)) return '';
  const amount = pay.min === pay.max ? String(pay.min) : pay.min + '–' + pay.max;
  return amount + ' 元/' + periodLabels[pay.period];
}

export function payFromPosting(html, url) {
  const target = new URL(url);
  if (target.hostname !== 'www.shixiseng.com' || !/^\/intern\/inn_[a-z0-9]+$/i.test(target.pathname)) return;
  const primarySalary = /<span\b[^>]*\bclass=["']job_money cutom_font["'][^>]*>([^<]*)<\/span>/i.exec(html);
  if (!primarySalary || !/<title[^>]*>[^<]*实习[^<]*实习僧<\/title>/i.test(html)) return;
  const value = primarySalary[1].normalize('NFKC').replace(/\s+/g, '');
  const match = /^[¥]?(\d+(?:\.\d{1,2})?)(?:[-–—~至](\d+(?:\.\d{1,2})?))?元?\/(天|日|月|小时)$/.exec(value);
  if (!match) return null;
  const pay = { min: Number(match[1]), max: Number(match[2] || match[1]), period: periods[match[3]] };
  return validPay(pay) ? pay : null;
}

export function readCommitment(text = '') {
  const clauses = String(text ?? '').normalize('NFKC').split(/[,，。；;！？\n]+/).filter((part) => !/优先|加分|无需|不要求|不限制|不需要/.test(part));
  let days;
  let weekly;
  let duration;
  for (const clause of clauses) {
    if (!weekly) {
      const schedule = /每周\s*((?:(?:能|可|需|须|保证|至少|不少于|不低于|最少|出勤|到岗|工作|实习|现场|线下)\s*)*)([1-7一二三四五六七])(?:\s*[-–—~至]\s*([1-7一二三四五六七]))?\s*(?:个)?(?:工作)?天(?!\s*半)(\s*(?:及?以上))?/.exec(clause);
      if (schedule) {
        const first = chineseDays[schedule[2]] || Number(schedule[2]);
        const last = chineseDays[schedule[3]] || Number(schedule[3] || schedule[2]);
        if (last >= first) {
          days = first;
          const minimum = /(至少|不少于|不低于|最少)/.test(schedule[1]) || schedule[4];
          weekly = '每周' + (minimum && first === last ? '至少 ' : ' ') + (first === last ? String(first) : first + '–' + last) + ' 天';
        }
      }
    }
    if (!duration) {
      const months = /(?:实习(?:时间|周期|期限|期)?|持续)\s*(?:为|满)?\s*(至少|不少于|不低于)?\s*([1-9]|1[0-8])(?:\s*[-–—~至]\s*([1-9]|1[0-8]))?\s*个?月(\s*(?:及?以上))?/.exec(clause) ||
        /(至少|不少于|不低于)\s*([1-9]|1[0-8])(?:\s*[-–—~至]\s*([1-9]|1[0-8]))?\s*个?月(\s*(?:及?以上))?[^，。；]{0,6}实习/.exec(clause);
      if (months && (!months[3] || Number(months[3]) >= Number(months[2]))) {
        duration = (months[1] || months[4] ? '至少 ' : '') + months[2] + (months[3] ? '–' + months[3] : '') + ' 个月';
      }
    }
  }
  return { days, term: [weekly, duration].filter(Boolean).join(' · ') };
}
