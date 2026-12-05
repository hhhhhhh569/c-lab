/* HTML 转义与关键词高亮：纯字符串函数，不碰 DOM。 */

/** 转义 & < >，用于把任意文本安全地塞进 innerHTML。 */
export function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export const escapeHtml = esc;

/**
 * 把命中的关键词用 <mark> 包起来。
 *
 * 关键词也要一起转义再搜：否则拿 "<" 或 "&" 去搜已转义的正文，会命中
 * "&lt;" 这类实体内部（甚至只把分号染色），把实体拆坏。
 */
export function highlight(raw, kw) {
  const safe = esc(raw);
  if (!kw) return safe;
  const k = esc(kw);
  if (!k) return safe;
  const lower = safe.toLowerCase();
  const kl = k.toLowerCase();
  let out = "";
  let pos = 0;
  for (;;) {
    const at = lower.indexOf(kl, pos);
    if (at < 0) {
      out += safe.slice(pos);
      break;
    }
    out += safe.slice(pos, at) + "<mark>" + safe.slice(at, at + kl.length) + "</mark>";
    pos = at + kl.length;
  }
  return out;
}
