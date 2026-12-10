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
      const schedule = /每周\s*((?:(?:能够|可以|能|可|需|须|保证|至少|不少于|不低于|最少|出勤|到岗|工作|实习|现场|线下)\s*)*)([1-7一二三四五六七])(?:\s*[-–—~至]\s*([1-7一二三四五六七]))?\s*(?:个)?(?:工作)?天(?!\s*半)(\s*(?:及?以上))?/.exec(clause);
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
      const months = /(?:实习(?:时间|周期|期限|期|时长)?|持续)\s*(?:不短于|达到|为|满|可持续|连续)?\s*(至少|不少于|不低于)?\s*([1-9]|1[0-8])(?:\s*[-–—~至]\s*([1-9]|1[0-8]))?\s*个?月(\s*(?:及?以上))?/.exec(clause) ||
        /(至少|不少于|不低于)\s*([1-9]|1[0-8])(?:\s*[-–—~至]\s*([1-9]|1[0-8]))?\s*个?月(\s*(?:及?以上))?[^，。；]{0,6}实习/.exec(clause);
      if (months && (!months[3] || Number(months[3]) >= Number(months[2]))) {
        duration = (months[1] || months[4] ? '至少 ' : '') + months[2] + (months[3] ? '–' + months[3] : '') + ' 个月';
      }
    }
  }
  return { days, term: [weekly, duration].filter(Boolean).join(' · ') };
}

// A number alone (or an allowance in the benefits section) is not a wage.
export function statedPay(text = '') {
  const match = /(?:日薪|月薪|实习工资|实习薪资|薪资待遇|实习报酬|薪酬|薪资|工资)\s*[:：为]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)(?:\s*[-–—~至]\s*(\d+(?:\.\d{1,2})?))?\s*元?\s*[/每]\s*(天|日|月|小时)(?!\s*(?:起|以上|左右))/.exec(String(text).normalize('NFKC'));
  if (!match) return;
  const pay = { min: Number(match[1]), max: Number(match[2] || match[1]), period: periods[match[3]] };
  if (validPay(pay)) return pay;
}

// Preserve short, factual signals rather than publishing the full source description.
export function requirementSummary(raw = '') {
  const text = raw.replace(/<[^>]*>/g, ' ').normalize('NFKC');
  const topics = [
    ['计算机', /计算机/], ['数学', /数学/], ['统计', /统计学/], ['电子信息', /电子信息/],
    ['自动化', /自动化(?:专业|类|工程|相关|、|等|,|\/)/], ['生物医学工程', /生物医学工程/],
    ['软件工程', /软件工程/], ['人工智能', /人工智能/], ['通信工程', /通信工程/],
    ['信号处理', /信号处理/], ['机械设计', /机械设计/], ['图像处理', /图像处理/],
    ['算法与数据结构', /数据结构/], ['机器学习', /机器学习/], ['深度学习', /深度学习/],
    ['大模型', /大模型|\bLLM\b/i], ['计算机视觉', /计算机视觉/], ['分布式系统', /分布式系统/],
    ['强化学习', /强化学习/], ['嵌入式', /嵌入式/], ['软件测试', /软件测试/],
  ];
  const terms = topics.filter(([, re]) => re.test(text)).map(([name]) => name).slice(0, 6);
  const cohorts = [...new Set([...text.matchAll(/\b(20\d{2})\s*届/g)].map(m => m[1] + '届'))];
  return [cohorts.length && '原文提及 ' + cohorts.join('、'), terms.length && '相关背景与能力涉及' + terms.join('、')].filter(Boolean).join('，');
}
