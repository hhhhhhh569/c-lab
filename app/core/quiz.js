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
 * @param {"random"|"chapter"|"wrong"|"all"} mode
 * @param {{chapter?:string}} opt  chapter 模式必传章节名
 * @returns {{list:Array, meta:{label:string, hint:string}}}
 */
export function pickQuestions(mode, opt, { bank, wrong, rng } = {}) {
  const o = opt || {};
  if (!bank) return { list: [], meta: { label: "", hint: "" } };
  const all = bank.questions;

  if (mode === "wrong") {
    const w = all.filter((q) => wrong.indexOf(q.id) !== -1);
    return {
      list: shuffle(w, rng),
      meta: {
        label: "只抽错题",
        hint: w.length ? `错题本里有 ${w.length} 道` : "错题本是空的——先在别的模式里做错几道"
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
