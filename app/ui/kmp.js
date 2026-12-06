/* KMP 面板：next / nextval 手算表（并排 + 标出被优化位）+ 暴力 vs KMP 步数对比。 */
import { $, el } from "./dom.js";
import { buildKmp, compareMatch } from "../core/kmp.js";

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

    // 四行：p[j] / next[j] / nextval[j] / 「优化」标记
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
    const rowOpt = addRow("nextval 优化");
    rowOpt.children[0].className = "opt-label";

    for (let j = 1; j <= d.n; j++) {
      const revealed = j <= state.at;

      rowCh.appendChild(el("td", revealed ? "stable" : "", d.p[j]));
      rowNext.appendChild(el("td", revealed ? "hi" : "", revealed ? String(d.next[j]) : "?"));

      const optimized = revealed && d.nextval[j] !== d.next[j];
      const nvCell = el("td", revealed ? (optimized ? "nv-opt" : "hi") : "", revealed ? String(d.nextval[j]) : "?");
      rowNv.appendChild(nvCell);

      // 「优化」这一行专门标注：这一格被跳过的那个字符跟自己相同，所以能少比一次
      rowOpt.appendChild(el("td", optimized ? "opt-mark" : "", optimized ? "✓" : ""));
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

    renderOptSummary(d);
  }

    /** 被优化的位置单独列一句：学生最常记反的就是这个条件。 */
  function renderOptSummary(d) {
    const box = $("kmpOptSummary");
    if (!box) return;
    if (state.at < d.n) { box.innerHTML = ""; return; }
    if (d.optimized.length === 0) {
      box.innerHTML = "<b>全部展开后：</b>这个模式串没有可优化的位置（每一处 p[j] 都与 p[next[j]] 不同），" +
        "所以 nextval 与 next 完全相同。";
      return;
    }
    const parts = d.optimized.map((j) => "nextval[" + j + "] 从 " + d.next[j] + " 降到 " + d.nextval[j]).join("；");
    box.innerHTML = "<b>全部展开后：被 nextval 优化的位置有 " + d.optimized.length + " 处</b> —— " + parts +
      "。共性是 <code>p[j] == p[next[j]]</code>：跳过去的字符和自己相同，跳过去也必然失配，所以继续往前借。";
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

  // 预设串：前两个是普通串，后四个是手算最容易错的边界用例
  const box = $("kmpPresets");
  box.appendChild(el("span", "empty-note", "试试这些："));
  ["abaabcaba", "ababaa", "aabaabaaa", "a", "aaaa", "ababab", "abcabcaa"].forEach((s) => {
    const b = el("button", "btn ghost", s);
    b.style.fontFamily = '"Cascadia Code", Consolas, monospace';
    b.addEventListener("click", () => load(s));
    box.appendChild(b);
  });

  /* ==================== 暴力 vs KMP 步数对比 ==================== */

  function renderCompare(cmp, text, pat) {
    const out = $("cmpResult");
    if (!out) return;
    if (!cmp) {
      out.innerHTML = "<b>主串和模式串都不能为空。</b>";
      return;
    }

    const bar = (cmps, max, cls) => {
      const pct = max === 0 ? 0 : Math.round(cmps / max * 100);
      return '<div class="cmp-bar-wrap"><div class="cmp-bar ' + cls + '" style="width:' + pct + '%"></div>' +
        '<span class="cmp-bar-num">' + cmps + " 次比较</span></div>";
    };
    const max = Math.max(cmp.brute.cmps, cmp.kmp.cmps);

    out.innerHTML =
      '<div class="cmp-legend">主串 <code>' + escHtml(text) + "</code>　模式串 <code>" + escHtml(pat) + "</code></div>" +
      '<div class="cmp-line"><span class="cmp-name">暴力匹配</span>' + bar(cmp.brute.cmps, max, "brute") +
      '<span class="cmp-note">' + (cmp.brute.found ? "第 " + cmp.brute.index + " 位找到" : "没找到") + "</span></div>" +
      '<div class="cmp-line"><span class="cmp-name">KMP</span>' + bar(cmp.kmp.cmps, max, "kmp") +
      '<span class="cmp-note">' + (cmp.kmp.found ? "第 " + cmp.kmp.index + " 位找到" : "没找到") + "</span></div>" +
      '<p class="why" style="margin-top:12px"><b>结论：</b>暴力比了 ' + cmp.brute.cmps + " 次字符比较，KMP 只比了 " +
      cmp.kmp.cmps + " 次，<b>省下 " + cmp.saved + " 次（约 " + cmp.savedPct + "%）</b>。" +
      "省下来的不是循环轮数，而是<b>字符比较次数</b>：暴力每次失配都要从模式串第 1 个字符重头比，" +
      "KMP 靠 next 数组知道「前面那一段已经确定相等」，主串指针永不回退。" +
      (cmp.savedPct < 15
        ? "　这个例子里主串太短或冲突太少，差距不明显；换成主串长、模式串里有重复前缀的例子（比如 <code>aaaaab</code>）差距会拉得很大。"
        : "") +
      "</p>";

    renderCompareSteps(cmp);
  }

  function escHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  /** 两边的逐步执行都列出来，方便对照。 */
  function renderCompareSteps(cmp) {
    const box = $("cmpSteps");
    if (!box) return;
    box.innerHTML = "";

    const colDiv = (title, steps, cls) => {
      const wrap = el("div", "cmp-col");
      wrap.appendChild(el("div", "cmp-col-head " + cls, title + "（共 " + steps.length + " 步）"));
      const ul = el("ul", "cmp-step-list");
      steps.slice(0, 80).forEach((s, i) => {
        const li = el("li", s.ok === false ? "s-bad" : "s-ok");
        li.innerHTML = '<span class="s-idx">' + (i + 1) + "</span>" + s.text;
        ul.appendChild(li);
      });
      wrap.appendChild(ul);
      return wrap;
    };

    box.appendChild(colDiv("暴力匹配", cmp.brute.steps, "brute"));
    box.appendChild(colDiv("KMP", cmp.kmp.steps, "kmp"));
  }

  function runCompare() {
    const text = $("cmpText").value;
    const pat = $("cmpPat").value;
    const cmp = compareMatch(text, pat);
    renderCompare(cmp, cmp ? cmp.text : text, cmp ? cmp.pat : pat);
  }

  $("cmpRun").addEventListener("click", runCompare);
  $("cmpText").addEventListener("keydown", (e) => { if (e.key === "Enter") runCompare(); });
  $("cmpPat").addEventListener("keydown", (e) => { if (e.key === "Enter") runCompare(); });

  // 预设：一个是「差距明显」的，一个是「KMP 优势巨大」的
  const cbox = $("cmpPresets");
  [
    { t: "ababcabcacbab", p: "abcac", label: "教材例：ababcabcacbab / abcac" },
    { t: "aaaaaaaaab", p: "aaaaab", label: "重复前缀：KMP 优势最大" },
    { t: "abababab", p: "abab", label: "高度重复" }
  ].forEach((c) => {
    const b = el("button", "btn ghost", c.label);
    b.addEventListener("click", () => {
      $("cmpText").value = c.t;
      $("cmpPat").value = c.p;
      runCompare();
    });
    cbox.appendChild(b);
  });

  return { load, render, runCompare };
}
