/*
 * KMP 的 next / nextval 手算演示——纯函数，不碰 DOM。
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
 *                 chosen:Object<string,number>}}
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
  const chosen = {};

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

  return { s, p, n, next, nextval, steps, border, chosen };
}
