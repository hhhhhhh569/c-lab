/*
 * 诊断驱动推荐：把错题按知识点聚合，再按「该练什么」归并成推荐卡片。
 *
 * 纯函数：输入题库 + 错题 id 列表，输出卡片；不读全局、不碰 DOM。
 * 数据全部来自 questions.json 的 topic 字段与 localStorage 的 wrong[]，
 * 不引入任何新数据源——所以加题/改题之后推荐会自动跟着变。
 *
 * 卡片里的「动作」只是描述（kind + 参数），由 ui/quiz.js 决定怎么执行。
 * 这样规则（什么错题推什么）与交互（点了跳哪）能分开测。
 */

/** 页签名 → 中文标签，动作文案要用。 */
export const TAB_LABEL = {
  pitfalls: "易错点",
  quiz: "自测",
  list: "单链表",
  codes: "核心代码",
  book: "教材对照",
  ds: "数据结构",
  kmp: "KMP",
  traps: "C 陷阱",
  sort: "排序动画",
  tree: "树遍历",
  debug: "改错练习"
};

/**
 * 规则所依赖的章节前缀。单独列出来是为了让测试能对着题库 meta.chapters 校验：
 * 题库里改章节名（哪怕是空格，比如 meta 里是「C  第1章」两个空格）时，
 * 规则会静默失配——错题全落到兜底卡，看起来「有推荐」但其实没推荐对，
 * 这种失败在页面上完全看不出来，只能靠断言拦。
 */
export const RULE_CHAPTERS = [
  "C 第6章", "C 第8章", "C 第9章",
  "DS 第1章", "DS 第2章", "DS 第4章", "DS 第5章",
  "DS 第6章", "DS 第7章", "DS 第8章"
];

/** 章节前缀匹配：题库章节名是「<前缀> 章节标题」，所以只看前缀。 */
const inChapter = (t, prefix) => String(t.chapter || "").indexOf(prefix) === 0;

/**
 * 规则表：按顺序匹配，第一条命中即采用。
 *
 * match 以「章节 + 知识点名」为准，而不是写死 topic id。
 * 原因：id 会随着题库调整而变，若写死 id，改题后推荐会静默失配；
 * 而章节名与知识点名在题库校验里是强约束的（check-questions 会拦）。
 */
const RULES = [
  {
    /*
     * 内存类必须排在「指针与链表」之前。
     * 原因：这两条规则的范围会重叠（free 不置空、返回局部数组地址都是 C 第8章的题），
     * 而「指针与链表」是按章节整章吃下的宽规则。若它在前，q28/q29 会被它抢走，
     * 推荐就把人送到链表演示页去看一个跟 free 无关的动画——规则表按下标先到先得，
     * 所以「具体」的规则必须写在「宽」的规则前面。
     */
    key: "memory",
    title: "内存、数组与字符串",
    tab: "traps",
    tip: "去「C 陷阱」页签，重点看 malloc 失败检查与 free 后继续用这两条；再对照「核心代码」里的 pointers.c——它把数组退化、悬空指针都有可编译的对照示例。",
    match: (t) => /free|malloc|悬空|字符串|字符数组|sizeof|数组|结构体|typedef|类型起别名/.test(t.name) ||
      inChapter(t, "C 第6章")
  },
  {
    key: "list",
    title: "指针与链表",
    tab: "list",
    tip: "去「单链表」页签做两件事：① 用「尾插」加几个结点后点「删除」，再按「单步 →」，看 free 之后指针里仍存着旧地址（悬空）以及地址被下一次插入复用；② 点「反例：顺序写错」，看先改 head 再改 next 会自环并丢掉整条链。",
    match: (t) => inChapter(t, "C 第8章") ||
      (inChapter(t, "C 第9章") && /链表|指针/.test(t.name))
  },
  {
    key: "kmp",
    title: "串匹配（KMP）",
    tab: "kmp",
    tip: "去「KMP」页签：先用手算器走一遍 next / nextval 并排表（被优化掉的格会标绿），再用下面的「暴力 vs KMP」对比看你错的那个位置到底省了多少次比较。注意 next[j] 只跟第 j 个字符之前的结构有关。",
    preset: "ababa",
    match: (t) => inChapter(t, "DS 第4章") || /next|KMP/.test(t.name)
  },
  {
    key: "stack",
    title: "栈与队列",
    tab: "ds",
    tip: "去「数据结构」页签看「栈队列和数组」一节，再在「核心代码」里看 stack.c / queue.c 的实现——循环队列的 (rear+1)%CAP 是判满、不是判空。",
    match: (t) => /栈|队列/.test(t.name)
  },
  {
    key: "tree",
    title: "树与二叉树",
    tab: "tree",
    tip: "去「树遍历」页签，把前/中/后/层序各走一遍；中序在二叉搜索树上必须是升序，这是检验你有没有记错顺序最快的办法。",
    match: (t) => inChapter(t, "DS 第5章") || /二叉树|遍历/.test(t.name)
  },
  {
    key: "graph",
    title: "查找与图",
    tab: "ds",
    tip: "去「数据结构」页签看第 6、7 章的考点：Dijkstra 不能处理负权边（负权要用 Floyd 或 Bellman-Ford），折半查找的前提是表有序且顺序存储。这两个都是「条件不满足就整个方法失效」的典型。",
    match: (t) => /查找|折半|图|Dijkstra|BFS|DFS|最小生成树/.test(t.name) ||
      inChapter(t, "DS 第6章") || inChapter(t, "DS 第7章")
  },
  {
    key: "sort",
    title: "排序",
    tab: "sort",
    tip: "去「排序动画」页签：先看稳定性（哪些算法会打乱相同关键字的相对次序），再把数据调成接近有序看快排退化成 O(n²) 的那次比较。",
    match: (t) => inChapter(t, "DS 第8章") || /排序/.test(t.name)
  },
  {
    key: "complexity",
    title: "复杂度与线性表",
    tab: "ds",
    tip: "去「数据结构」页签对照各操作的时间复杂度，重点是「头插 O(1)、顺序表中间插入 O(n)」这类量级差异，别只记名字。",
    match: (t) => /复杂度|线性表|顺序表/.test(t.name) || inChapter(t, "DS 第1章") || inChapter(t, "DS 第2章")
  },
  {
    /*
     * 兜底：任何没被上面命中的错题都给一个可执行建议，而不是静默丢掉。
     * 「改错练习」最接近真实能力检验，所以兜底指向它。
     */
    key: "debug",
    title: "综合练习",
    tab: "debug",
    tip: "去「改错练习」页签：给一段有 bug 的代码，自己点出错的几行再提交，会分别告诉你「命中 / 漏报 / 误报」。比选择题更接近真实读代码的场景。",
    match: () => true
  }
];

/** 规则键，顺序即匹配优先级（供测试断言兜底规则是最后一条）。 */
export const RULE_KEYS = RULES.map((r) => r.key);

/**
 * 按知识点聚合错题。
 * @param {object} bank 题库（含 topics / questions）
 * @param {string[]} wrongIds localStorage 里的错题 id
 * @returns {Array<{id,name,chapter,ids,count}>} 按错题数降序；同一 topic 只出现一次
 */
export function wrongStats(bank, wrongIds) {
  if (!bank || !Array.isArray(bank.questions) || !Array.isArray(bank.topics)) return [];
  // 同一道题可能被重复记进错题本（历史数据），这里去重，避免计数虚高
  const seen = new Set();
  const ids = (Array.isArray(wrongIds) ? wrongIds : []).filter((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });

  const byTopic = new Map();
  ids.forEach((qid) => {
    const q = bank.questions.find((x) => x.id === qid);
    // 题库里已经删掉的题：跳过，不因为它让推荐崩掉或虚报
    if (!q) return;
    const t = bank.topics.find((x) => x.id === q.topic);
    if (!t) return;
    if (!byTopic.has(t.id)) byTopic.set(t.id, { id: t.id, name: t.name, chapter: t.chapter, ids: [], count: 0 });
    const g = byTopic.get(t.id);
    g.ids.push(qid);
    g.count += 1;
  });

  // 排序：错题多的在前；一样多时按知识点名，保证结果稳定可断言
  return [...byTopic.values()].sort((a, b) =>
    b.count - a.count || a.name.localeCompare(b.name, "zh"));
}

/**
 * 生成推荐卡片。
 *
 * @param {object} bank 题库
 * @param {string[]} wrongIds 错题 id
 * @param {{limit?:number}} [opt] limit：最多给几张卡（默认 4）
 * @returns {{cards:Array, stats:Array, total:number, more:number}}
 *   cards 每张形如 {key,title,tip,tab,preset?,topics,ids,count,reason,actions}
 *   more = 因为 limit 没列出来的卡片数（页面据此提示「还有 N 类」）
 */
export function recommend(bank, wrongIds, opt) {
  const stats = wrongStats(bank, wrongIds);
  if (stats.length === 0) return { cards: [], stats: [], total: 0, more: 0 };

  // 先把每个知识点归到一条规则，再按规则合并——同一类问题只出一张卡
  const byRule = new Map();
  stats.forEach((st) => {
    const rule = RULES.find((r) => r.match(st));
    if (!rule) return;
    if (!byRule.has(rule.key)) byRule.set(rule.key, { rule, topics: [], ids: [], count: 0 });
    const g = byRule.get(rule.key);
    g.topics.push(st);
    g.ids.push(...st.ids);
    g.count += st.count;
  });

  const rank = new Map(bank.questions.map((q, i) => [q.id, i]));
  const order = new Map(RULE_KEYS.map((k, i) => [k, i]));
  let cards = [...byRule.values()].map((g) => {
    const ids = [...new Set(g.ids)].sort((a, b) => (rank.get(a) ?? 1e9) - (rank.get(b) ?? 1e9));
    const topics = g.topics.slice().sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh"));
    const names = topics.map((t) => t.name + "（" + t.count + "）").join("、");
    const actions = [{
      kind: "tab",
      label: "去「" + TAB_LABEL[g.rule.tab] + "」看看",
      tab: g.rule.tab
    }];
    if (g.rule.preset) actions.push({ kind: "kmp", label: "手算这组模式串：" + g.rule.preset, preset: g.rule.preset });
    actions.push({ kind: "retry", label: "重做这 " + ids.length + " 道", ids: ids });

    return {
      key: g.rule.key,
      title: g.rule.title,
      tip: g.rule.tip,
      tab: g.rule.tab,
      preset: g.rule.preset || null,
      topics: topics,
      ids: ids,
      count: ids.length,
      reason: "错题集中在：" + names,
      actions: actions
    };
  });

  /*
   * 排序：先「具体」后「兜底」，同类内按错题数降序。
   * 兜底规则（debug）会吸走所有零散错题，数量往往最大；若只按数量排，
   * 它会把「指针错 7 道」这种真正有用的建议压到后面——所以兜底一律垫底。
   * 兜底规则定义为 RULES 里最后一条，这里用 isFallback 标出来。
   */
  const isFallback = (key) => key === RULES[RULES.length - 1].key;
  cards.sort((a, b) => {
    const fa = isFallback(a.key) ? 1 : 0;
    const fb = isFallback(b.key) ? 1 : 0;
    if (fa !== fb) return fa - fb;
    return b.count - a.count || order.get(a.key) - order.get(b.key);
  });

  const limit = opt && opt.limit ? opt.limit : 4;
  const more = Math.max(0, cards.length - limit);
  if (more > 0) cards = cards.slice(0, limit);

  return { cards: cards, stats: stats, total: stats.reduce((s, x) => s + x.count, 0), more: more };
}
