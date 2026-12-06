/* 搜索索引：纯函数。所有数据作为参数传入，返回可被 indexOf 扫描的扁平数组。 */

/** 从 C 源码里抽出 // 与 /* *\/ 注释，供搜索命中「代码注释」这一维度。 */
export function commentsOf(code) {
  const out = [];
  const src = String(code);
  let m;
  const re1 = /\/\/([^\n]*)/g;
  while ((m = re1.exec(src)) !== null) out.push(m[1]);
  const re2 = /\/\*([\s\S]*?)\*\//g;
  while ((m = re2.exec(src)) !== null) out.push(m[1]);
  return out.join(" · ");
}

const stripTags = (s) => String(s || "").replace(/<[^>]+>/g, "");

/**
 * @param {{bank, pitfalls, codeFiles, book, dsChapters, traps}} data
 * @returns {Array<{kind,title,where,text,panel,codeIdx?}>}
 */
export function buildSearchIndex(data) {
  const { bank, pitfalls, codeFiles, book, dsChapters, traps } = data;
  const idx = [];

  if (bank) {
    bank.topics.forEach((t) => {
      idx.push({
        kind: "知识点", title: t.name, where: t.chapter,
        text: t.name + " " + t.chapter, panel: "quiz"
      });
    });
    bank.questions.forEach((q) => {
      idx.push({
        kind: "题目",
        title: stripTags(q.q).slice(0, 60),
        where: (bank.topics.find((t) => t.id === q.topic) || {}).name || q.topic,
        // whyNot 也进索引：学生常常是「记得某个错误选项的说法」来找解释的
        text: stripTags(q.q) + " " + stripTags(q.explain) + " " + q.options.join(" ") +
          " " + stripTags((q.whyNot || []).join(" ")),
        panel: "quiz"
      });
    });
  }

  (pitfalls || []).forEach((p) => {
    idx.push({
      kind: "易错点", title: p.title, where: "指针与内存",
      text: p.title + " " + stripTags(p.why) + " " + p.bad + " " + p.good,
      panel: "pitfalls"
    });
  });

  (codeFiles || []).forEach((f, i) => {
    idx.push({
      kind: "代码", title: f.label + " 的完整实现", where: "核心代码",
      text: f.label + " " + f.code + " " + commentsOf(f.code),
      panel: "codes", codeIdx: i
    });
  });

  (book || []).forEach((b) => {
    idx.push({
      kind: "C 教材", title: "第 " + b.ch + " 章 " + b.title, where: "p." + b.pages,
      text: b.title + " " + b.points, panel: "book"
    });
  });

  (dsChapters || []).forEach((b) => {
    idx.push({
      kind: "数据结构", title: "第 " + b.ch + " 章 " + b.title, where: "p." + b.pages,
      text: b.title + " " + b.points, panel: "ds"
    });
  });

  // C 陷阱专题：连「会踩坑的写法」一起进索引——学生往往是搜自己写错的写法
  (traps || []).forEach((t) => {
    idx.push({
      kind: "C 陷阱", title: t.title, where: "难度 " + t.level,
      text: t.title + " " + stripTags(t.why) + " " + t.bad + " " + t.good + " " +
        (t.out || []).map((r) => r.join(" ")).join(" "),
      panel: "traps"
    });
  });

  return idx;
}

/**
 * 在全量索引上做一遍 indexOf 扫描。
 * @returns {Array<{item,pos}>} 最多 limit 条
 */
export function searchIndex(idx, kw, limit = 30) {
  const lower = String(kw).toLowerCase();
  const hits = [];
  for (let i = 0; i < idx.length; i++) {
    const pos = idx[i].text.toLowerCase().indexOf(lower);
    if (pos >= 0) hits.push({ item: idx[i], pos });
    if (hits.length >= limit) break;
  }
  return hits;
}

/** 命中位置附近的上下文片段，前面带省略号。 */
export function snippetAt(text, pos, before = 26, after = 54) {
  const from = Math.max(0, pos - before);
  return (from > 0 ? "…" : "") + text.slice(from, Math.min(text.length, pos + after)) + "…";
}
