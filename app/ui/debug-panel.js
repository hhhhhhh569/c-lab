/*
 * 改错练习面板：把 core/debug.js 的题渲染成「可点击行号」的代码块。
 *
 * 每行是一个 button（可聚焦、可键盘操作），点选即标记。提交后：
 *   命中 → 绿；漏报 → 黄（你该标没标）；误报 → 红（你多标了）。
 * 多标算错，和真实考试一致。
 */
import { $, el } from "./dom.js";
import { esc } from "../core/html.js";
import { DEBUG_QUESTIONS, diagnose, debugTopicName } from "../core/debug.js";

const LEVEL_LABEL = { 1: "一眼能看出", 2: "要读两遍", 3: "老手也容易漏" };

export function initDebugPanel(bank) {
  const sel = $("dbgSelect");
  const lines = $("dbgLines");
  const titleEl = $("dbgTitle");
  const levelEl = $("dbgLevel");
  const hintBox = $("dbgHintBox");
  const resultBox = $("dbgResult");
  const fixBox = $("dbgFix");

  DEBUG_QUESTIONS.forEach((q) => {
    const o = el("option", "", q.id + " · " + q.title);
    o.value = q.id;
    sel.appendChild(o);
  });

  const state = { item: null, picked: new Set(), submitted: false };

  function lineButtons() {
    /*
     * 注意：真实 DOM 里 children 是 HTMLCollection，没有 .filter 方法
     * （只有 NodeList 在部分浏览器上才有 forEach）。必须先转成数组。
     * 这个错误在 DOM 桩上跑不出来——桩里 children 就是普通数组。
     */
    return Array.from(lines.children).filter((c) => c.tagName === "BUTTON");
  }

  function paintLineClasses() {
    const it = state.item;
    if (!it) return;
    lineButtons().forEach((b) => {
      const n = Number(b.getAttribute("data-line"));
      b.classList.remove("picked", "hit", "missed", "extra");
      if (state.submitted) {
        const isBug = it.buggy.includes(n);
        const wasPicked = state.picked.has(n);
        if (isBug && wasPicked) b.classList.add("hit");
        else if (isBug && !wasPicked) b.classList.add("missed");
        else if (!isBug && wasPicked) b.classList.add("extra");
      } else if (state.picked.has(n)) {
        b.classList.add("picked");
      }
    });
  }

  function load(id) {
    const it = DEBUG_QUESTIONS.find((q) => q.id === id) || DEBUG_QUESTIONS[0];
    state.item = it;
    state.picked = new Set();
    state.submitted = false;

    titleEl.textContent = it.title + "　（对应知识点：" + debugTopicName(bank, it) + "）";
    levelEl.textContent = LEVEL_LABEL[it.level];
    levelEl.className = "tag d" + it.level;
    hintBox.style.display = "none";
    hintBox.innerHTML = "";
    resultBox.innerHTML = "点出你认为有问题的那几行，然后点「提交答案」。";
    fixBox.innerHTML = "";

    lines.innerHTML = "";
    it.lines.forEach((src, i) => {
      const n = i + 1;
      const row = el("button", "cline");
      row.type = "button";
      row.setAttribute("data-line", String(n));
      row.appendChild(el("span", "cln", String(n)));
      row.appendChild(el("span", "csrc", src));
      row.addEventListener("click", () => {
        if (state.submitted) return;
        if (state.picked.has(n)) state.picked.delete(n);
        else state.picked.add(n);
        paintLineClasses();
      });
      lines.appendChild(row);
    });
  }

  function submit() {
    const it = state.item;
    if (!it || state.submitted) return;
    state.submitted = true;
    const r = diagnose(it, Array.from(state.picked));
    paintLineClasses();

    const parts = [];
    if (r.pass) {
      parts.push('<b class="ok-txt">全对！</b>你把有问题的那 ' + it.buggy.length + " 行都找出来了，也没有多标。");
    } else {
      parts.push('<b class="bad-txt">还不对。</b>');
      parts.push("漏标 " + r.missed.length + " 行，多标 " + r.extra.length + " 行。");
      if (r.missed.length) parts.push("漏掉的第 " + r.missed.join("、") + " 行是绿的（该标没标）。");
      if (r.extra.length) parts.push("多标的第 " + r.extra.join("、") + " 行是红的（那些行其实没问题）。");
    }
    resultBox.innerHTML = parts.join("<br>") + "<br><br><b>为什么：</b>" + it.why;

    fixBox.innerHTML = "<b>修好的版本</b>" +
      '<pre class="good" style="margin-top:8px"><code>' + esc(it.fix) + "</code></pre>";
  }

  /* ---------- 挂钩 ---------- */
  sel.addEventListener("change", () => load(sel.value));
  $("dbgLoad").addEventListener("click", () => load(sel.value));
  $("dbgSubmit").addEventListener("click", submit);
  $("dbgClear").addEventListener("click", () => {
    state.picked = new Set();
    paintLineClasses();
  });
  $("dbgHint").addEventListener("click", () => {
    hintBox.style.display = "";
    hintBox.innerHTML = "<b>提示：</b>" + state.item.hint;
  });

  load(DEBUG_QUESTIONS[0].id);
  return { load, submit, get state() { return state; } };
}
