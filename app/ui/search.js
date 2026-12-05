/* 全站搜索：纯前端 indexOf，索引覆盖知识点、题干、解析、代码注释、易错点、章节。 */
import { $, el } from "./dom.js";
import { escapeHtml, highlight } from "../core/html.js";
import { buildSearchIndex, searchIndex, snippetAt } from "../core/search.js";

/**
 * @param {object} data      见 core/search.js 的 buildSearchIndex
 * @param {Function} switchTab 跳页签
 * @param {Function} showCode  跳到某个代码段
 * @param {Function} [getBank] 题库可能后到，命中时用它决定是否需要重建索引
 */
export function initSearch(data, switchTab, showCode, getBank) {
  const input = $("searchInput");
  const clear = $("searchClear");
  const hitsBox = $("searchHits");

  let index = null;
  let timer = null;

  function ensureIndex() {
    if (index) return index;
    index = buildSearchIndex(typeof data === "function" ? data() : data);
    return index;
  }

  /** 题库加载完成后调用：丢掉旧索引，下次搜索重建。 */
  function invalidate() {
    index = null;
  }

  function runSearch(raw) {
    const kw = String(raw || "").trim();
    clear.style.display = kw ? "" : "none";
    if (kw.length < 1) {
      hitsBox.innerHTML = "";
      return;
    }

    const hits = searchIndex(ensureIndex(), kw);

    if (hits.length === 0) {
      hitsBox.innerHTML = '<div class="hits"><div class="hit" style="cursor:default">' +
        "没有匹配「" + escapeHtml(kw) + "」。试试更短的词，比如 <b>指针</b>、<b>队列</b>、<b>排序</b>。" +
        "</div></div>";
      return;
    }

    const box = el("div", "hits");
    hits.forEach((h) => {
      const row = el("div", "hit");
      row.innerHTML =
        '<span class="kind">' + escapeHtml(h.item.kind) + "</span>" +
        "<b>" + highlight(h.item.title, kw) + "</b>" +
        ' <span class="where">' + escapeHtml(h.item.where || "") + "</span><br>" +
        '<span class="where">' + highlight(snippetAt(h.item.text, h.pos), kw) + "</span>";
      row.addEventListener("click", () => {
        switchTab(h.item.panel);
        if (h.item.panel === "codes" && typeof h.item.codeIdx === "number") {
          showCode(h.item.codeIdx);
        }
        hitsBox.innerHTML = "";
        input.value = "";
        clear.style.display = "none";
      });
      box.appendChild(row);
    });
    hitsBox.innerHTML = "";
    hitsBox.appendChild(box);
  }

  input.addEventListener("input", () => {
    // 去抖，避免每敲一个字就全量扫一遍
    if (timer) clearTimeout(timer);
    const v = input.value;
    timer = setTimeout(() => runSearch(v), 120);
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      input.value = "";
      hitsBox.innerHTML = "";
      clear.style.display = "none";
    }
  });

  clear.addEventListener("click", () => {
    input.value = "";
    hitsBox.innerHTML = "";
    clear.style.display = "none";
    input.focus();
  });

  return { invalidate, runSearch };
}
