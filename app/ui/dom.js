/* 极小的 DOM 助手。只做三件事，其余一律用原生 API。 */

export const $ = (id) => document.getElementById(id);

export function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}

/** 建一个可折叠条目（易错点、教材章节共用同一套结构与样式）。 */
export function collapsible(headHtml, bodyHtml) {
  const box = el("div", "pit");
  const head = el("div", "pit-head");
  head.innerHTML = headHtml;
  const body = el("div", "pit-body");
  body.innerHTML = bodyHtml;
  head.addEventListener("click", () => box.classList.toggle("open"));
  box.appendChild(head);
  box.appendChild(body);
  return box;
}
