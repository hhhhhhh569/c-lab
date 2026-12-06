/*
 * URL hash 状态：把「在哪个页签、看哪一步、练哪个知识点」编码进 hash。
 *
 * 纯函数：不读 window.location、不碰 DOM。调用方把 hash 字符串传进来，
 * 这样「解析出来的状态对不对」可以用几行断言测，不用起浏览器。
 *
 * 格式（刻意做成人类可读，方便手改和分享）：
 *   #panel=list&op=del&mark=dangling&step=2
 *   #panel=quiz&topic=t32&mode=chapter
 *   #panel=quiz&q=q28
 *
 * 为什么要 mark 而不是只记 step 序号：
 *   步骤序号会随动画实现变化（加一步讲解、删一步过渡就整体错位），
 *   而「悬空指针那一步」「先改 head 那一步」是**语义**，不会因为
 *   增删相邻步骤而改变含义。所以对外传 mark，落点的序号在运行时用
 *   谓词从 steps 里现找（见 core/link.js 的 resolveStep）。
 *   step 仍然保留，用于「按序号直接跳」这种高级用法与调试。
 */

/** 允许出现在 hash 里的面板名。多余的一律丢弃，避免把随机 hash 当状态使。 */
export const PANELS = [
  "pitfalls", "quiz", "list", "codes", "book", "ds",
  "kmp", "traps", "sort", "tree", "debug"
];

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
 * @returns {{panel:string|null, op:string|null, mark:string|null, step:number|null,
 *            topic:string|null, q:string|null, mode:string|null}}
 */
export function parseHash(hash) {
  const empty = { panel: null, op: null, mark: null, step: null, topic: null, q: null, mode: null };
  if (!hash || typeof hash !== "string") return empty;

  // 只取第一个 # 之后的内容；整体或片段里出现多个 # 时，后面的忽略
  const i = hash.indexOf("#");
  const body = (i >= 0 ? hash.slice(i + 1) : hash).split("#")[0];
  if (!body) return empty;

  const out = { ...empty };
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
  return parts.join("&");
}

/** 两个 hash 是否表示同一状态（用于避免无意义地写回地址栏）。 */
export function sameState(hashA, hashB) {
  return buildHash(parseHash(hashA)) === buildHash(parseHash(hashB));
}

/**
 * 把新状态合并进 old 状态，并保证互斥字段被清掉。
 * 例：从「链表某一步」跳到「自测页某知识点」时，旧的 op/mark/step 必须消失，
 * 否则地址栏会留着「quiz 页 + 删除操作的第 2 步」这种自相矛盾的状态。
 */
export function mergeState(oldState, next) {
  const merged = { ...parseHash(oldState), ...(next || {}) };
  if (merged.panel === "quiz") {
    merged.op = null;
    merged.mark = null;
    merged.step = null;
  } else if (merged.panel && merged.panel !== "list") {
    // 只有链表演示页用得上「操作 + 步骤」；其余面板一律不带
    merged.op = null;
    merged.mark = null;
    merged.step = null;
  }
  if (merged.panel !== "quiz") {
    merged.topic = null;
    merged.q = null;
    merged.mode = null;
  }
  return merged;
}
