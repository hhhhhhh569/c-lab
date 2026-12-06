/* 抽题：纯函数。模式与题库都作为参数传入，不读全局、不碰 DOM。 */

/** Fisher-Yates，返回新数组，不改原数组。 */
export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

/**
 * 按模式抽一组题。
 * @param {"random10"|"random"|"chapter"|"wrong"|"all"|"custom"|"due"} mode
 * @param {{chapter?:string, ids?:string[]}} opt
 *   custom 模式必传 ids：由诊断推荐「重做这 N 道」给出，按题库顺序排列。
 *   due    模式必传 ids：由 progress.dueToday() 给出（今天到期的题），按到期顺序。
 * @param {{bank:object, wrong:string[], rng?:Function}} deps
 * @returns {{list:Array, meta:{label:string, hint:string}}}
 */
export function pickQuestions(mode, opt, { bank, wrong, rng } = {}) {
  const o = opt || {};
  if (!bank) return { list: [], meta: { label: "", hint: "" } };
  const all = bank.questions;

  if (mode === "custom" || mode === "wrong" || mode === "due") {
    /*
     * custom：推荐区点「重做这 N 道」时用，把给定 id 按题库顺序取回来。
     * due：今日复习，ids 由 progress.dueToday() 给出。
     * 两者都**不洗牌**：custom 要方便对照推荐卡片；due 要保持「逾期越久越靠前」
     * 的调度顺序——洗掉它就把间隔重复的优先级也洗掉了。
     * 用 Set 建索引而不是每道题 find，题量大时不会退化成 O(n²)。
     */
    const want = (mode === "custom" || mode === "due")
      ? (Array.isArray(o.ids) ? o.ids : [])
      : wrong;
    const set = new Set(want);
    const picked = mode === "due"
      // due 要严格按传入顺序（= 到期顺序），不能按题库顺序重排
      ? all.filter((q) => set.has(q.id)).sort((a, b) => want.indexOf(a.id) - want.indexOf(b.id))
      : all.filter((q) => set.has(q.id));
    const noShuffle = mode !== "wrong";
    const label = mode === "custom" ? "重做推荐题" : mode === "due" ? "今日复习" : "只抽错题";
    const emptyHint = mode === "due"
      ? "今天没有到期的题——明天再来"
      : "没有可重做的题目";
    return {
      list: noShuffle ? picked : shuffle(picked, rng),
      meta: {
        label: label,
        hint: picked.length ? "共 " + picked.length + " 道" : emptyHint
      }
    };
  }

  if (mode === "chapter") {
    const ch = o.chapter;
    const topicIds = bank.topics.filter((t) => t.chapter === ch).map((t) => t.id);
    const list = all.filter((q) => topicIds.indexOf(q.topic) !== -1);
    return { list: shuffle(list, rng), meta: { label: ch || "按章节", hint: "" } };
  }

  if (mode === "all") {
    return { list: shuffle(all, rng), meta: { label: "全部题目", hint: `共 ${all.length} 道` } };
  }

  const n = Math.min(10, all.length);
  return { list: shuffle(all, rng).slice(0, n), meta: { label: "随机 10 题", hint: `从 ${all.length} 道里抽 ${n} 道` } };
}

/** 章节下拉里只列出「真有题」的章节，按题库 meta.chapters 的顺序。 */
export function chaptersWithQuestions(bank) {
  if (!bank) return [];
  const used = new Set(bank.questions.map((q) => {
    const t = bank.topics.find((x) => x.id === q.topic);
    return t ? t.chapter : null;
  }));
  const declared = (bank.meta && bank.meta.chapters) || [];
  const rest = [...used].filter((c) => c && declared.indexOf(c) === -1);
  return declared.filter((c) => used.has(c)).concat(rest.sort());
}

/** 判分：答对才算对，不做部分分。 */
export function grade(item, picked) {
  return picked === item.answer;
}
