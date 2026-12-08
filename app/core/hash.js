/*
 * URL hash 状态：把「在哪个页签、看哪一步、练哪个知识点、手算哪个串」编码进 hash。
 *
 * 纯函数：不读 window.location、不碰 DOM。调用方把 hash 字符串传进来，
 * 这样「解析出来的状态对不对」可以用几行断言测，不用起浏览器。
 *
 * 格式（刻意做成人类可读，方便手改和分享）：
 *   #panel=list&op=del&mark=dangling&step=2
 *   #panel=quiz&topic=t32&mode=topic
 *   #panel=quiz&q=q28
 *   #panel=quiz&retry=q24,q25,q26
 *   #panel=kmp&kmp=ababa
 *   #panel=codes&code=2
 *   #panel=sort&sort=insertion&sstep=12
 *   #panel=graph&gstart=0&galgo=bfs&grep=matrix&gstep=3
 *
 * 为什么要 mark 而不是只记 step 序号：
 *   步骤序号会随动画实现变化（加一步讲解、删一步过渡就整体错位），
 *   而「悬空指针那一步」「先改 head 那一步」是**语义**，不会因为
 *   增删相邻步骤而改变含义。所以对外传 mark，落点的序号在运行时用
 *   谓词从 steps 里现找（见 core/link.js 的 resolveStep）。
 *   step 仍然保留，用于「按序号直接跳」这种高级用法与调试。
 */

/**
 * 允许出现在 hash 里的面板名。多余的一律丢弃，避免把随机 hash 当状态使。
 */
export const PANELS = [
  "pitfalls", "quiz", "list", "codes", "book", "ds",
  "kmp", "traps", "sort", "tree", "debug", "graph"
];

/**
 * 排序页支持写进 hash 的算法 key。
 *
 * 与 core/sortalgo.js 的 SORT_ALGOS 顺序一致，由断言锁死两边同步。
 * 白名单的作用是两个：
 *   1) 乱写的 #panel=sort&sort=xxx 被丢掉，不会让 UI 进未知状态；
 *   2) 加/删算法时两处必须一起改，漏改会被断言抓住。
 *
 * 注意（血的教训）：这里曾经只留三个 O(n²) 算法，把已经上线的快排/归并/堆排
 * 从下拉框和对比表里一起裁掉了——那不是「本轮只做三个」，那是下架三个功能。
 * 白名单只该拒绝「不认识的 key」，不该用来表达「本轮范围」。
 */
export const SORT_KEYS = ["bubble", "selection", "insertion", "quick", "merge", "heap"];

/**
 * 图页签支持写进 hash 的两种**表示法**（邻接矩阵 / 邻接表）。
 *
 * 与 core/graph.js 的 GRAPH_REPRS 一一对应，由断言锁死两边同步。
 * 白名单只做一件事：拒绝不认识的 key，不让手改的 hash 把 UI 带进未知状态。
 */
export const GRAPH_REPRS = ["matrix", "list"];

/**
 * 图页签支持写进 hash 的三种**算法**（BFS / DFS / Dijkstra）。
 *
 * 与 core/graph.js 的 GRAPH_ALGOS 一一对应，由断言锁死。
 * 同样只是白名单：**不要**拿它表达「本轮只做遍历、不做最短路」——
 * 那属于功能边界，写在这里会变成「深链点了就被静默丢弃」的假成功。
 * 白名单必须随算法清单同步扩：少一个 key，那个算法的深链就会被静默降级成 BFS。
 */
export const GRAPH_ALGOS = ["bfs", "dfs", "dijkstra"];

/**
 * 状态的全部合法键。
 *
 * 单独导出是为了让「写 hash 的那一边」能对着它做校验：
 * 推荐卡/搜索等入口必须先产出只含这些键的对象，再交给 router。
 * 否则会出现「写进 hash 但 router 解析不出来」的假成功——
 * 地址栏变了、页面没动，而两边都不报错。
 */
export const STATE_KEYS = [
  "panel", "op", "mark", "step", "topic", "q", "mode", "retry", "code", "kmp",
  "sort", "sstep", "gstart", "galgo", "grep", "gstep"
];

/** 空状态（每个键都在，值为 null）。用它而不是字面量，避免两处漂移。 */
export const EMPTY_STATE = {
  panel: null, op: null, mark: null, step: null,
  topic: null, q: null, mode: null, retry: null, code: null, kmp: null,
  sort: null, sstep: null,
  gstart: null, galgo: null, grep: null, gstep: null
};

/** 把值转成 URL 里安全的字符串：编码 + 去掉会让格式歧义的分隔符。 */
function enc(v) {
  return encodeURIComponent(String(v)).replace(/[&=#]/g, function (c) {
    return "%" + c.charCodeAt(0).toString(16).toUpperCase();
  });
}

function dec(v) {
  try {
    return decodeURIComponent(v);
  } catch (e) {
    // 残缺的 % 序列（用户手改坏了）不该让整页崩，原样保留
    return v;
  }
}

/**
 * 解析 hash 成状态对象。
 * @param {string} hash 可带可不带开头的 '#'，也可传完整 URL（只取 ? 之前的部分并无必要——
 *   这里只看 # 后面那段，所以传 location.hash 或 location.href 都行）
 * @returns {object} 与 EMPTY_STATE 同构
 */
export function parseHash(hash) {
  if (!hash || typeof hash !== "string") return { ...EMPTY_STATE };

  // 只取第一个 # 之后的内容；整体或片段里出现多个 # 时，后面的忽略
  const i = hash.indexOf("#");
  const body = (i >= 0 ? hash.slice(i + 1) : hash).split("#")[0];
  if (!body) return { ...EMPTY_STATE };

  const out = { ...EMPTY_STATE };
  body.split("&").forEach((kv) => {
    if (!kv) return;
    const eq = kv.indexOf("=");
    const k = dec(eq >= 0 ? kv.slice(0, eq) : kv);
    const v = eq >= 0 ? dec(kv.slice(eq + 1)) : "";
    if (!v) return;
    if (k === "panel") {
      // 只接受已知面板名：随机 hash（比如锚点跳转留下的 #foo）不该被当成状态
      if (PANELS.indexOf(v) !== -1) out.panel = v;
    } else if (k === "op") {
      out.op = v;
    } else if (k === "mark") {
      out.mark = v;
    } else if (k === "step") {
      const n = parseInt(v, 10);
      // 步骤序号从 0 开始；非法值当作没给
      if (!isNaN(n) && n >= 0) out.step = n;
    } else if (k === "topic") {
      out.topic = v;
    } else if (k === "q") {
      out.q = v;
    } else if (k === "mode") {
      out.mode = v;
    } else if (k === "retry") {
      out.retry = v;
    } else if (k === "code") {
      const n = parseInt(v, 10);
      // 代码段序号与 step 同理：0 是合法值，负数/非数字丢弃
      if (!isNaN(n) && n >= 0) out.code = n;
    } else if (k === "kmp") {
      out.kmp = v;
    } else if (k === "sort") {
      // 只接受真实存在的三个 O(n²) 算法，别让乱写的 hash 把 UI 带进未知状态
      if (SORT_KEYS.indexOf(v) !== -1) out.sort = v;
    } else if (k === "sstep") {
      const n = parseInt(v, 10);
      // 与 step/code 同理：0 是合法的第一步
      if (!isNaN(n) && n >= 0) out.sstep = n;
    } else if (k === "gstart") {
      // 起点是结点编号：0 是合法结点（本页的图就有一个 0 号结点），不能当假值丢掉
      const n = parseInt(v, 10);
      if (!isNaN(n) && n >= 0) out.gstart = n;
    } else if (k === "galgo") {
      if (GRAPH_ALGOS.indexOf(v) !== -1) out.galgo = v;
    } else if (k === "grep") {
      if (GRAPH_REPRS.indexOf(v) !== -1) out.grep = v;
    } else if (k === "gstep") {
      const n = parseInt(v, 10);
      // 0 是第一步，必须保留
      if (!isNaN(n) && n >= 0) out.gstep = n;
    }
  });
  return out;
}

/**
 * 把状态编成 hash 字符串（**不含** 开头的 '#'）。
 * 空值一律省略，所以 buildHash({panel:"list"}) === "panel=list"。
 * 键的顺序固定，保证同一状态永远得到同一个字符串——测试与「地址栏是否已同步」的判断都靠它。
 */
export function buildHash(state) {
  const s = state || {};
  const parts = [];
  const add = (k, v) => {
    if (v === null || v === undefined || v === "") return;
    parts.push(k + "=" + enc(v));
  };
  if (s.panel && PANELS.indexOf(s.panel) !== -1) add("panel", s.panel);
  add("op", s.op);
  add("mark", s.mark);
  // step 只在「显式给了非负整数」时写出；0 也要写出来（0 是合法步骤）
  if (typeof s.step === "number" && isFinite(s.step) && s.step >= 0) add("step", Math.floor(s.step));
  add("topic", s.topic);
  add("q", s.q);
  add("mode", s.mode);
  add("retry", s.retry);
  if (typeof s.code === "number" && isFinite(s.code) && s.code >= 0) add("code", Math.floor(s.code));
  add("kmp", s.kmp);
  if (s.sort && SORT_KEYS.indexOf(s.sort) !== -1) add("sort", s.sort);
  if (typeof s.sstep === "number" && isFinite(s.sstep) && s.sstep >= 0) add("sstep", Math.floor(s.sstep));
  // 图的四个字段：起点与步号都是「0 合法」，所以只能判 typeof number，不能判真值
  if (typeof s.gstart === "number" && isFinite(s.gstart) && s.gstart >= 0) add("gstart", Math.floor(s.gstart));
  if (s.galgo && GRAPH_ALGOS.indexOf(s.galgo) !== -1) add("galgo", s.galgo);
  if (s.grep && GRAPH_REPRS.indexOf(s.grep) !== -1) add("grep", s.grep);
  if (typeof s.gstep === "number" && isFinite(s.gstep) && s.gstep >= 0) add("gstep", Math.floor(s.gstep));
  return parts.join("&");
}

/** 两个 hash 是否表示同一状态（用于避免无意义地写回地址栏）。 */
export function sameState(hashA, hashB) {
  return buildHash(parseHash(hashA)) === buildHash(parseHash(hashB));
}

/**
 * 校验一个状态对象能不能**原样**经 buildHash → parseHash 走一圈。
 *
 * 为什么需要它：任何「写 hash 的入口」（推荐卡、搜索结果、动画页按钮）
 * 如果拼出的字段名/类型跟 schema 对不上，结果是**地址栏变了、页面没动**，
 * 两边都不抛错——假成功，最难查。所以入口产出状态后必须过这道校验。
 *
 * 会抓两类问题：
 *   unknown —— 出现了 schema 里没有的键（拼错字段名，比如 topics 而不是 topic）
 *   dropped —— 键名对、但值活不过编解码（比如 step 传成了字符串 "2"，
 *              buildHash 只认 number，于是它被静默丢掉，链接里没有 step）
 *
 * @returns {{unknown:string[], dropped:string[], ok:boolean}}
 */
export function stateRoundTrip(state) {
  const s = state || {};
  const unknown = Object.keys(s).filter(
    (k) => STATE_KEYS.indexOf(k) === -1 && s[k] !== null && s[k] !== undefined
  );
  const back = parseHash("#" + buildHash(s));
  const dropped = [];
  STATE_KEYS.forEach((k) => {
    const v = s[k];
    if (v === null || v === undefined || v === "") return;
    if (back[k] !== v) dropped.push(k);
  });
  return { unknown: unknown, dropped: dropped, ok: unknown.length === 0 && dropped.length === 0 };
}

/**
 * 把新状态合并进 old 状态，并保证互斥字段被清掉。
 *
 * 字段按「面板归属」分成四组，只有属于当前 panel 的那组能留下：
 *   list  —— op / mark / step
 *   quiz  —— topic / q / mode / retry
 *   kmp   —— kmp（模式串）
 *   codes —— code（代码段序号）
 *   sort  —— sort / sstep（算法 + 步骤号）
 *   graph —— gstart / galgo / grep / gstep（起点 + 算法 + 表示法 + 步骤号）
 *
 * 例：从「链表某一步」跳到「自测页某知识点」时，旧的 op/mark/step 必须消失，
 * 否则地址栏会留着「quiz 页 + 删除操作的第 2 步」这种自相矛盾的状态。
 *
 * quiz 组内部还有一层互斥：retry 是一整组**显式 id**，与
 * 「按知识点 / 定位某道题 / 指定模式」不是同一种形态。两者同时存在时
 * router 无法判断该按哪个抽题，所以带 retry 进来就清掉另外三个，
 * 带另外三个进来就清掉 retry。这一层有断言盯着。
 */
export function mergeState(oldState, next) {
  const n = next || {};
  const merged = { ...parseHash(oldState), ...n };

  if (merged.panel !== "list") {
    merged.op = null;
    merged.mark = null;
    merged.step = null;
  }
  if (merged.panel !== "kmp") merged.kmp = null;
  if (merged.panel !== "codes") merged.code = null;

  /*
   * 排序页的两个字段只属于 sort 面板：离开它必须清掉，
   * 否则地址栏会留着「quiz 页 + 第 12 步冒泡」这种自相矛盾的状态。
   */
  if (merged.panel !== "sort") {
    merged.sort = null;
    merged.sstep = null;
  } else if (n.sort && !("sstep" in n)) {
    // 只换了算法（没给步骤号）= 想从头看，不该继承上一个算法的旧步骤号
    merged.sstep = null;
  }

  /*
   * 图页的四个字段同理，只属于 graph 面板。
   *
   * 组内还有一层互斥：**换算法或换起点都是「重新开始一次遍历」**，
   * 旧步骤号没有意义（同一个步号在新算法上对应完全不同的画面）。
   * 所以只要这次带了 galgo 或 gstart 而没显式给 gstep，就把步号清掉；
   * 显式深链（同时给 gstep）则保留——那是「直接落到第 k 步」的合法用法。
   *
   * 表现法（grep）不算重新开始：同一个算法同一张图上切换矩阵/表的显示
   * 不该把用户已经走到的步骤号打回 0，那等于「切个视图就把进度弄丢了」。
   */
  if (merged.panel !== "graph") {
    merged.gstart = null;
    merged.galgo = null;
    merged.grep = null;
    merged.gstep = null;
  } else if ((n.galgo || typeof n.gstart === "number") && !("gstep" in n)) {
    merged.gstep = null;
  }

  if (merged.panel !== "quiz") {
    merged.topic = null;
    merged.q = null;
    merged.mode = null;
    merged.retry = null;
  } else if (n.retry) {
    merged.topic = null;
    merged.q = null;
    merged.mode = null;
  } else if (n.topic || n.q || n.mode) {
    merged.retry = null;
  }
  return merged;
}
