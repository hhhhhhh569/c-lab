/*
 * 极简间隔重复（简化版 SM-2）：三档 1 / 3 / 7 天。
 *
 * 纯函数，不碰 DOM、不读时钟（「今天是哪天」一律由参数传入，缺省才取当前日期）。
 * 这样「答对三次后应该到期在哪一天」这种断言可以在 Node 里几行写完，
 * 不用去伪造系统时间。
 *
 * 为什么只留三档、不做 SM-2 的 ease factor：
 * 教学场景下用户一学期几十道题，间隔该是「明天 → 三天后 → 一周后」这种
 * 人能记住的节奏；ease factor 那种每次微调倍率的机制，在这个题量下
 * 既看不出差别，也没法手算验证。三档的代价是间隔到头就固定 7 天，
 * 也就是「一周复习一次」的长期维持状态——对期末前的复习正好合适。
 */

/** 三档间隔（天）。答对第 n 次用第 n 档；超过三档就停在最后一档。 */
export const INTERVALS = [1, 3, 7];

/** 日期一律用 "YYYY-MM-DD" 存：字符串可直接比较，也能在 localStorage 里一眼看懂。 */
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 是不是一个形状合法的日期串。 */
export function isDayStr(s) {
  return typeof s === "string" && DAY_RE.test(s);
}

/** 把 "YYYY-MM-DD" 解析成本地时间的 Date（只取年月日，不含时间）。 */
function parseDay(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** 本地时间的 Date → "YYYY-MM-DD"。用本地字段而不是 toISOString：后者是 UTC，晚上会差一天。 */
function dayStr(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return y + "-" + m + "-" + d;
}

/**
 * 归一到「今天」的日期串。
 * 接受三种入参：Date（用它的本地日期）、已是合法日期串（原样返回）、其他/缺省（取现在）。
 *
 * 第三种之外必须显式处理日期串：否则传 "2026-12-27" 会被当成「不是 Date」而
 * 悄悄改用真实时钟，让「按指定日期算」的调用（dueLabel 这类）静默算错——
 * 页面上看不出异常，只有断言能拦。这也是本函数不再叫 todayStr 只取今天的原因。
 */
export function todayStr(now) {
  if (isDayStr(now)) return now;
  return dayStr(now instanceof Date ? now : new Date());
}

/**
 * 日期串加 n 天，返回新的日期串。
 * 用 Date 的本地字段做加减，跨月、跨年、闰年都由 Date 自己处理；
 * 不要用「毫秒 + n*86400000」那种写法——夏令时切换当天不是 24 小时，
 * 会导致某些时区下算出来的日期差一天。
 */
export function addDays(day, n) {
  if (!isDayStr(day)) return day;
  const dt = parseDay(day);
  dt.setDate(dt.getDate() + n);
  return dayStr(dt);
}

/** 两个日期串相差多少天（to - from）。负数表示 to 在 from 之前。 */
export function daysBetween(from, to) {
  if (!isDayStr(from) || !isDayStr(to)) return 0;
  const a = parseDay(from);
  const b = parseDay(to);
  // 先按本地字段转成 UTC 再相减，避开夏令时那天只有 23/25 小时的问题
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ub - ua) / 86400000);
}

/** 连续答对 streak 次之后该用哪一档间隔（天）。streak 从 1 开始数。 */
export function intervalFor(streak) {
  const n = Math.max(1, Math.floor(streak || 0));
  return INTERVALS[Math.min(n - 1, INTERVALS.length - 1)];
}

/** 一条记录的初始形状。没有记录 = 从没复习过。 */
export function emptyRecord() {
  return { wrongCount: 0, streak: 0, lastSeen: null, nextDue: null };
}

/** 把来路不明的记录（null、旧版本缺字段、字段类型不对）补成合法形状。 */
export function normalizeRecord(rec) {
  const r = rec && typeof rec === "object" ? rec : {};
  return {
    wrongCount: Number.isFinite(r.wrongCount) && r.wrongCount > 0 ? Math.floor(r.wrongCount) : 0,
    streak: Number.isFinite(r.streak) && r.streak > 0 ? Math.floor(r.streak) : 0,
    lastSeen: isDayStr(r.lastSeen) ? r.lastSeen : null,
    nextDue: isDayStr(r.nextDue) ? r.nextDue : null
  };
}

/**
 * 核心：答完一题，算出新记录。
 *
 * @param {object|null} record 旧记录（可为 null / 缺字段）
 * @param {boolean} correct 这次答对了吗
 * @param {string} [today] "YYYY-MM-DD"，缺省取今天（测试里固定传，保证可复现）
 * @returns {{wrongCount:number, streak:number, lastSeen:string, nextDue:string}}
 *
 * 答对：连续答对次数 +1，按档位推后 1 / 3 / 7 天。
 * 答错：连续答对次数清零（这就是「重置」的含义），回到第一档，明天再来；
 *       累计答错次数 +1，它只作为「这题有多难」的长期信号保留，不参与间隔计算。
 *
 * 注意答错**不是**「今天再来一遍」：同一天把刚错的题立刻再抽到，只会让人
 * 靠短期记忆选对，反而学不会。放到明天才是间隔重复。
 */
export function schedule(record, correct, today) {
  const now = isDayStr(today) ? today : todayStr();
  const prev = normalizeRecord(record);

  if (correct) {
    const streak = prev.streak + 1;
    return {
      wrongCount: prev.wrongCount,
      streak: streak,
      lastSeen: now,
      nextDue: addDays(now, intervalFor(streak))
    };
  }

  return {
    wrongCount: prev.wrongCount + 1,
    streak: 0,
    lastSeen: now,
    nextDue: addDays(now, INTERVALS[0])
  };
}

/**
 * 这条记录今天到期了吗。
 * 没记录（从没复习过）不算到期——「今日复习」只收已经进过循环的题。
 * 记录存在但 nextDue 缺失（旧数据）按「立刻到期」处理，否则那题会永远不出现。
 */
export function isDue(record, today) {
  const now = isDayStr(today) ? today : todayStr();
  if (!record) return false;
  const r = normalizeRecord(record);
  if (!r.nextDue) return true;
  return r.nextDue <= now; // "YYYY-MM-DD" 字符串可直接比大小
}

/**
 * 今天该复习哪些题。
 *
 * @param {object} records qid → record 的映射
 * @param {string[]} wrongIds 错题本里的 id
 * @param {string} today
 * @returns {Array<{id:string, record:object, overdueDays:number, fromWrongBook:boolean}>}
 *   按「逾期越久越靠前」排序；同一天到期的按传入顺序保持稳定。
 *
 * 两个来源合并：
 *   1) 有记录且到期 —— 正常路径。答对过而被移出错题本的题会从这里回来，
 *      这是整个机制的关键：**离开错题本不等于不用复习**。
 *   2) 在错题本里但没有记录 —— 老数据（拆分 srs 之前存的 wrong[]）以及
 *      测试/演示里直接 setState 塞进去的错题。没有它们，升级后老用户
 *      会看到「今日复习」是空的。
 */
export function dueIds(records, wrongIds, today) {
  const now = isDayStr(today) ? today : todayStr();
  const recs = records && typeof records === "object" ? records : {};
  const wrong = Array.isArray(wrongIds) ? wrongIds : [];
  const wrongSet = new Set(wrong);

  const seen = new Set();
  const out = [];

  // 1) 有记录且到期的
  Object.keys(recs).forEach((id) => {
    if (!isDue(recs[id], now)) return;
    seen.add(id);
    const r = normalizeRecord(recs[id]);
    out.push({
      id: id,
      record: r,
      // 没有 nextDue 的旧记录算今天到期，不算逾期
      overdueDays: r.nextDue ? Math.max(0, daysBetween(r.nextDue, now)) : 0,
      fromWrongBook: wrongSet.has(id)
    });
  });

  // 2) 在错题本里但没记录的（老数据 / 直接塞进去的错题）：当作今天到期
  wrong.forEach((id) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ id: id, record: emptyRecord(), overdueDays: 0, fromWrongBook: true });
  });

  // 逾期久的先做；逾期天数相同时保持插入顺序（稳定排序，结果可断言）
  return out
    .map((x, i) => ({ x: x, i: i }))
    .sort((a, b) => b.x.overdueDays - a.x.overdueDays || a.i - b.i)
    .map((p) => p.x);
}
