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
 * @param {"random10"|"random"|"chapter"|"wrong"|"all"|"custom"} mode
 * @param {{chapter?:string, ids?:string[]}} opt
 *   custom 模式必传 ids：由诊断推荐「重做这 N 道」给出，按题库顺序排列。
 * @param {{bank:object, wrong:string[], rng?:Function}} deps
 * @returns {{list:Array, meta:{label:string, hint:string}}}
 */
export function pickQuestions(mode, opt, { bank, wrong, rng } = {}) {
  const o = opt || {};
  if (!bank) return { list: [], meta: { label: "", hint: "" } };
  const all = bank.questions;

  if (mode === "custom" || mode === "wrong") {
    /*
     * custom：推荐区点「重做这 N 道」时用，把给定 id 按题库顺序取回来。
     * 与 wrong 的区别是「顺序」：custom 不洗牌也不动错题本，方便对照推荐卡片。
     * 用 Map 建索引而不是每道题 find，题量大时不会退化成 O(n²)。
     */
    const want = mode === "custom" ? (Array.isArray(o.ids) ? o.ids : []) : wrong;
    const set = new Set(want);
    const picked = all.filter((q) => set.has(q.id));
    return {
      list: mode === "custom" ? picked : shuffle(picked, rng),
      meta: {
        label: mode === "custom" ? "重做推荐题" : "只抽错题",
        hint: picked.length ? "共 " + picked.length + " 道" : "没有可重做的题目"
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
