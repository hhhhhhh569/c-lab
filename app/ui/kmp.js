/* KMP 面板：把 core/kmp.js 算出的数据画成表格，不在这里做算法。 */
import { $, el } from "./dom.js";
import { buildKmp } from "../core/kmp.js";

export function initKmp() {
  const kmpInput = $("kmpInput");
  const kmpChars = $("kmpChars");
  const kmpTable = $("kmpTable");
  const kmpExplain = $("kmpExplain");

  const state = { data: null, at: 0 };

  function render() {
    const d = state.data;
    kmpChars.innerHTML = "";
    kmpTable.innerHTML = "";

    // 表头：第一格留空，后面依次是 j = 1..n
    const thead = el("thead");
    const hr = el("tr");
    hr.appendChild(el("th"));
    for (let h = 1; h <= d.n; h++) hr.appendChild(el("th", "", String(h)));
    thead.appendChild(hr);
    kmpTable.appendChild(thead);

    // 三行：p[j] / next[j] / nextval[j]
    const tbody = el("tbody");
    function addRow(label) {
      const tr = el("tr");
      tr.appendChild(el("td", "", label));
      tbody.appendChild(tr);
      return tr;
    }
    const rowCh = addRow("字符 p[j]");
    const rowNext = addRow("next[j]");
    const rowNv = addRow("nextval[j]");

    for (let j = 1; j <= d.n; j++) {
      const revealed = j <= state.at;

      const tdC = el("td", revealed ? "stable" : "", d.p[j]);
      rowCh.appendChild(tdC);
      rowNext.appendChild(el("td", revealed ? "hi" : "", revealed ? String(d.next[j]) : "?"));
      rowNv.appendChild(el("td", revealed ? "hi" : "", revealed ? String(d.nextval[j]) : "?"));
    }
    kmpTable.appendChild(tbody);

    for (let c = 1; c <= d.n; c++) {
      const span = el("span", "kmp-ch", d.p[c]);
      span.setAttribute("data-idx", String(c));
      if (c < state.at) span.classList.add("done");
      else if (c === state.at) span.classList.add("cur");
      kmpChars.appendChild(span);
    }

    if (state.at >= 1 && state.at <= d.steps.length) {
      const st = d.steps[state.at - 1];
      kmpExplain.innerHTML = "<b>第 " + st.j + " 步（算 next[" + st.j + "]）：</b>" + st.text;
    } else {
      kmpExplain.innerHTML = "点「下一步」开始推导。";
    }
  }

  function load(raw) {
    const d = buildKmp(raw);
    if (!d) {
      kmpExplain.innerHTML = "<b>模式串不能为空。</b>";
      return;
    }
    if (d.n > 24) {
      kmpExplain.innerHTML = "<b>太长了</b>：超过 24 个字符就没法在屏幕上横向展开，请换短一点的串。";
      return;
    }
    state.data = d;
    state.at = 0;
    kmpInput.value = d.s; // 回填去掉空白后的版本
    render();
  }

  $("kmpLoad").addEventListener("click", () => load(kmpInput.value));
  kmpInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") load(kmpInput.value);
  });
  $("kmpNext").addEventListener("click", () => {
    if (!state.data) return;
    if (state.at < state.data.steps.length) {
      state.at += 1;
      render();
    }
  });
  $("kmpPrev").addEventListener("click", () => {
    if (!state.data) return;
    if (state.at > 0) {
      state.at -= 1;
      render();
    }
  });
  $("kmpAll").addEventListener("click", () => {
    if (!state.data) return;
    state.at = state.data.steps.length;
    render();
  });

  // 预设串
  const box = $("kmpPresets");
  box.appendChild(el("span", "empty-note", "试试这些："));
  ["abaabcaba", "ababaa", "aabaabaaa", "abcabcaa", "aaaaa"].forEach((s) => {
    const b = el("button", "btn ghost", s);
    b.style.fontFamily = '"Cascadia Code", Consolas, monospace';
    b.addEventListener("click", () => load(s));
    box.appendChild(b);
  });

  return { load, render };
}
