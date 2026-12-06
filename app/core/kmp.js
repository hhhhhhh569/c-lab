/*
 * KMP 的 next / nextval 手算演示 + 暴力匹配对比 —— 纯函数，不碰 DOM。
 *
 * 约定与王道《数据结构》一致：下标从 1 开始，next[1] = 0。
 * 刻意按「定义」算：next[j] = p1…p(j-1) 的最长相等前后缀长度 + 1，
 * 而不是教材里给写代码用的 next[j+1] = next[j]+1 递推——手算时人用的是定义。
 */
import { esc } from "./html.js";

/**
 * 求 p[1..j-1]（1-based）的最长相等真前后缀。
 * @returns {{len:number, prefix:string, suffix:string}}
 */
export function longestBorder(p, j) {
  const m = j - 1;
  let best = 0;
  let bestPrefix = "";
  let bestSuffix = "";
  // 真前缀/真后缀的长度 k 最多 m-1（不能取整个串）
  for (let k = m - 1; k >= 1; k--) {
    let pre = "";
    let suf = "";
    for (let a = 1; a <= k; a++) pre += p[a];
    for (let b = m - k + 1; b <= m; b++) suf += p[b];
    if (pre === suf) {
      best = k;
      bestPrefix = pre;
      bestSuffix = suf;
      break;
    }
  }
  return { len: best, prefix: bestPrefix, suffix: bestSuffix };
}

/**
 * 计算 next 与 nextval，并给出每一步的文字推导。
 * @param {string} raw 模式串（忽略所有空白）
 * @returns {null|{s:string,p:string[],n:number,next:number[],nextval:number[],
 *                 steps:Array<{j:number,text:string}>,
 *                 border:Object<string,{len:number,prefix:string,suffix:string}>,
 *                 optimized:number[]}}
 */
export function buildKmp(raw) {
  const s = String(raw).replace(/\s+/g, "");
  const n = s.length;
  if (n === 0) return null;

  const p = [""];
  for (let i = 0; i < n; i++) p.push(s.charAt(i));

  const next = new Array(n + 1).fill(0);
  const nextval = new Array(n + 1).fill(0);
  const steps = [];
  const border = {};

  next[1] = 0;
  steps.push({
    j: 1,
    text: "<b>next[1] = 0</b>。这是规定：第 1 个字符就失配，说明主串这一位不可能起头，" +
      "主串和模式串一起右移一位。这一格不需要推导，记死。"
  });

  for (let j = 2; j <= n; j++) {
    const bd = longestBorder(p, j);
    border[j] = bd;
    let seg = "";
    for (let q = 1; q <= j - 1; q++) seg += p[q];
    let text;
    if (bd.len === 0) {
      text = `看 <code>p1…p${j - 1}</code> = <code>${esc(seg)}</code>：找不到任何相等的真前缀和真后缀，` +
        `所以最长相等前后缀长度 <b>L = 0</b>，<code>next[${j}] = 0 + 1 = <b>1</b></code>。` +
        "（含义：没有可借的结构，回到模式串第 1 个字符重比。）";
    } else {
      text = `看 <code>p1…p${j - 1}</code> = <code>${esc(seg)}</code>：` +
        `真前缀 <code>${esc(bd.prefix)}</code> 和真后缀 <code>${esc(bd.suffix)}</code> 相同，长度 <b>L = ${bd.len}</b>，` +
        `所以 <code>next[${j}] = ${bd.len} + 1 = <b>${bd.len + 1}</b></code>。` +
        `（含义：失配后可以直接把模式串第 ${bd.len + 1} 个字符对到主串当前位置，前 ${bd.len} 个字符不用重比。）`;
    }
    next[j] = bd.len + 1;
    steps.push({ j, text });
  }

  for (let v = 1; v <= n; v++) {
    if (v === 1) { nextval[1] = 0; continue; }
    const nj = next[v];
    if (p[v] !== p[nj]) nextval[v] = nj;       // 不相等：沿用 next
    else nextval[v] = nextval[nj];             // 相等：继续往前借，避免无谓比较
  }

  /*
   * 被 nextval 优化掉的位置：p[j] == p[next[j]]，这时 nextval[j] != next[j]。
   * 之所以要单独列出来，是因为「为什么 nextval 能少比几次」只在
   * 「跳过去的字符和我自己相同」时才成立，这个条件是手算最容易记反的。
   */
  const optimized = [];
  for (let j = 2; j <= n; j++) {
    if (nextval[j] !== next[j]) optimized.push(j);
  }

  return { s, p, n, next, nextval, steps, border, optimized };
}

/* ==================== 暴力匹配 vs KMP ==================== */

/**
 * 暴力（朴素）匹配：主串 S 的每一位都当作可能的起点，逐个字符比。
 * 统计「字符比较次数」——这才是两种算法真正的差距所在，而不是循环轮数。
 * @param {string} text 主串
 * @param {string} pat  模式串（非空）
 * @returns {null|{found:boolean,index:number,cmps:number,steps:Array,text:string,pat:string}}
 */
export function bruteMatch(text, pat) {
  const S = String(text).replace(/\s+/g, "");
  const P = String(pat).replace(/\s+/g, "");
  const n = S.length;
  const m = P.length;
  if (m === 0) return null;

  let cmps = 0;
  const steps = [];

  for (let start = 0; start + m <= n; start++) {
    let k = 0;
    while (k < m) {
      cmps++;
      if (S[start + k] !== P[k]) break;
      k++;
    }
    if (k === m) {
      steps.push({ start, offset: k, matched: true, cmps, text: "从主串第 " + start + " 位起，全部 " + m + " 个字符比中——找到了。" });
      return { found: true, index: start, cmps, steps, text: S, pat: P };
    }
    steps.push({
      start, offset: k, matched: false, cmps,
      text: "从主串第 " + start + " 位起比，比到模式串第 " + (k + 1) + " 个字符时失配（主串是 " +
        (S[start + k] === undefined ? "越界" : esc(S[start + k])) + "，模式是 " + esc(P[k]) +
        "）。"
    });
    if (steps.length >= 60) break; // 主串很长时不至于生成上千步
  }
  return { found: false, index: -1, cmps, steps, text: S, pat: P };
}

/**
 * KMP 匹配：失配时模式串按 next 数组滑动，主串指针不回退。
 * @param {string} text
 * @param {string} pat
 * @returns {null|{found:boolean,index:number,cmps:number,steps:Array,text:string,pat:string}}
 */
export function kmpMatch(text, pat) {
  const S = String(text).replace(/\s+/g, "");
  const P = String(pat).replace(/\s+/g, "");
  const n = S.length;
  const m = P.length;
  if (m === 0) return null;

  const d = buildKmp(P);
  // next 用 1-based：next[j] 表示失配后模式串该从第几个字符继续比
  const next = d.next;

  let cmps = 0;
  const steps = [];
  let i = 0;   // 主串下标（0-based）
  let j = 1;   // 模式串下标（1-based）

  while (i < n && j <= m) {
    cmps++;
    if (S[i] === P[j - 1]) {
      steps.push({
        i, j, ok: true, cmps,
        text: "主串第 " + i + " 位 " + esc(S[i]) + " == 模式第 " + j + " 位 " + esc(P[j - 1]) +
          "，两者一起前进。"
      });
      i++;
      j++;
    } else {
      if (j === 1) {
        steps.push({
          i, j, ok: false, cmps,
          text: "主串第 " + i + " 位 " + esc(S[i]) + " 与模式第 1 位失配，next[1] = 0 → 主串往前一位（模式串整体右移）。"
        });
        i++;
      } else {
        const nj = next[j];
        steps.push({
          i, j, ok: false, cmps,
          text: "主串第 " + i + " 位 " + esc(S[i]) + " 与模式第 " + j + " 位失配。j 跳到 <b>next[" + j + "] = " + nj + "</b>，" +
            "主串指针<b>不动</b>——已经比过的 " + (nj - 1) + " 个字符不用重新比，这就是 KMP 省下来的部分。"
        });
        j = nj;
        if (j === 0) { i++; j = 1; }
      }
    }
  }

  if (j > m) {
    const index = i - m;
    steps.push({
      i, j, ok: true, cmps,
      text: "模式串全部 " + m + " 位都比中，起点是主串第 " + index + " 位。"
    });
    return { found: true, index, cmps, steps, text: S, pat: P };
  }
  steps.push({ i, j, ok: false, cmps, text: "主串走完了还没匹配上，返回 -1。" });
  return { found: false, index: -1, cmps, steps, text: S, pat: P };
}

/**
 * 两种算法的对比结论。
 * @returns {{brute:object, kmp:object, saved:number, savedPct:number, text:string, pat:string}}
 */
export function compareMatch(text, pat) {
  const brute = bruteMatch(text, pat);
  const kmp = kmpMatch(text, pat);
  if (!brute || !kmp) return null;
  const saved = brute.cmps - kmp.cmps;
  const savedPct = brute.cmps === 0 ? 0 : Math.round(saved / brute.cmps * 100);
  return { brute, kmp, saved, savedPct, text: brute.text, pat: brute.pat };
}

/** 手算最容易错的四个边界用例，带预期 next，用来做自检。 */
export const KMP_EDGE_CASES = [
  { pat: "a", next: [0], nextval: [0], why: "单字符：next[1] 是规定值 0，没有格子需要推。" },
  { pat: "aaaa", next: [0, 1, 2, 3], nextval: [0, 0, 0, 0], why: "全相同字符：next 会 0,1,2,3 一路递增（每多一个字，前后缀就更长）；而 nextval 一路都是 0，因为跳过去的字符永远和自己相同，直接跳到头。" },
  { pat: "ababab", next: [0, 1, 1, 2, 3, 4], nextval: [0, 1, 0, 1, 0, 1], why: "ababab：next 值随重复的 ab 递增；nextval 隔一位交替，奇数位被优化成 0/1。" },
  { pat: "aaab", next: [0, 1, 2, 3], nextval: [0, 0, 0, 3], why: "aaab：前三个 a 的 nextval 都是 0（全被优化），最后一个 b 与它跳到的位置不同，所以保持 next[4] = 3。" }
];
