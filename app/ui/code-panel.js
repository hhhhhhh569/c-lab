/* 核心代码面板：把 c-src/ 的真实文件渲染出来，带复制与 Godbolt 链接。 */
import { $, el } from "./dom.js";
import { highlightC } from "../core/highlight.js";
import { godboltUrl } from "../core/godbolt.js";

/**
 * @param {Array<{key,label,code}>} codeFiles 由调用方注入：
 *   页面传 app/data/code.js（Vite 从 c-src/ ?raw 读入），
 *   测试传磁盘上的同一批文件。这样这个模块本身不依赖打包器特性。
 */
export function initCodePanel(codeFiles) {
  const codeTabs = $("codeTabs");
  const codeView = $("codeView");
  let currentCodeIdx = 0;

  function copyText(text, btn, doneLabel) {
    const old = btn.textContent;
    function ok() {
      btn.textContent = doneLabel || "已复制";
      btn.classList.add("copied");
      setTimeout(() => {
        btn.textContent = old;
        btn.classList.remove("copied");
      }, 1200);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok).catch(() => fallbackCopy(text, ok, btn));
    } else {
      fallbackCopy(text, ok, btn);
    }
  }

  /** 老浏览器 / 非 https 下的兜底：临时 textarea + execCommand。 */
  function fallbackCopy(text, ok, btn) {
    try {
      const ta = el("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      ok();
    } catch (e) {
      btn.textContent = "复制失败，请手动选";
      setTimeout(() => { btn.textContent = "复制代码"; }, 1600);
    }
  }

  function renderOps(code) {
    const wrap = $("codeOps");
    wrap.innerHTML = "";

    const btnCopy = el("button", "btn", "复制代码");
    btnCopy.addEventListener("click", () => copyText(code, btnCopy));
    wrap.appendChild(btnCopy);

    const link = el("a", "btn", "在 Compiler Explorer 打开 ↗");
    link.href = godboltUrl(code);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.title = "在新标签页用 gcc 16.2 -Wall -Wextra -std=c11 编译这段代码";
    wrap.appendChild(link);

    const note = el("span", "copied", "（Godbolt 里可直接看汇编和警告）");
    note.style.color = "var(--muted)";
    wrap.appendChild(note);
  }

  function showCode(idx) {
    currentCodeIdx = idx;
    const code = codeFiles[idx].code;
    codeView.innerHTML = '<pre><code class="c">' + highlightC(code) + "</code></pre>";
    renderOps(code);
    Array.prototype.forEach.call(codeTabs.children, (b, i) => {
      b.className = "btn" + (i === idx ? "" : " ghost");
    });
  }

  codeFiles.forEach((f, i) => {
    const b = el("button", "btn" + (i === 0 ? "" : " ghost"), f.label);
    b.addEventListener("click", () => showCode(i));
    codeTabs.appendChild(b);
  });

  // 默认就把第一段渲染出来，否则面板初始是空的
  showCode(0);

  return { showCode, get currentIdx() { return currentCodeIdx; } };
}
