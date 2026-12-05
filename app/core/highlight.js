/*
 * C 源码高亮：纯函数，返回 HTML 字符串。
 *
 * 做法是「先分词、再逐段转义」，而不是「先转义、再正则替换」——
 * 后者会在 &lt; 这类实体上继续误匹配，属于典型的顺序错误。
 */

const KEYWORDS = new Set([
  "auto", "break", "case", "char", "const", "continue", "default", "do", "double",
  "else", "enum", "extern", "float", "for", "goto", "if", "inline", "int", "long",
  "register", "restrict", "return", "short", "signed", "sizeof", "static", "struct",
  "switch", "typedef", "union", "unsigned", "void", "volatile", "while",
  "NULL", "true", "false", "size_t", "bool"
]);

const esc1 = (s) => s
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;");

// 顺序即优先级：注释和字符串必须最先吃掉，否则里面的关键字会被染色。
const TOKEN = new RegExp([
  "(\\/\\*[\\s\\S]*?\\*\\/|\\/\\/[^\\n]*)", // 1 注释
  '("(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\')', // 2 字符串/字符
  "(^[ \\t]*#[^\\n]*)", // 3 预处理指令
  "\\b(\\d+(?:\\.\\d+)?[fFuUlL]*)\\b", // 4 数字
  "\\b([A-Za-z_][A-Za-z0-9_]*)\\b" // 5 标识符
].join("|"), "gm");

/** 把 C 源码转成带 <span class="tok-*"> 的 HTML。 */
export function highlightC(src) {
  const s = String(src);
  let out = "";
  let last = 0;
  let m;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(s))) {
    if (m.index > last) out += esc1(s.slice(last, m.index));
    const [text, comment, str, pre, num, ident] = m;
    if (comment) out += `<span class="tok-com">${esc1(text)}</span>`;
    else if (str) out += `<span class="tok-str">${esc1(text)}</span>`;
    else if (pre) out += `<span class="tok-pre">${esc1(text)}</span>`;
    else if (num) out += `<span class="tok-num">${esc1(text)}</span>`;
    else if (ident && KEYWORDS.has(ident)) out += `<span class="tok-kw">${esc1(text)}</span>`;
    else out += esc1(text);
    last = m.index + text.length;
  }
  if (last < s.length) out += esc1(s.slice(last));
  return out;
}
