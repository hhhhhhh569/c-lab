/*
 * 链表动手玩：把 core/list.js 的「步骤快照」画成结点 + 指针 + 虚拟内存。
 *
 * 这里只做渲染与交互，一个指针都不算。快照（snap）里已经带好了
 * 每一步的 head / 结点 / 指针指向，UI 按 index 画就行。
 */
import { $, el } from "./dom.js";
import { esc } from "../core/html.js";
import {
  addrOf, createList, memRows, valuesOf, nodeById,
  pushFrontOp, pushBackOp, removeValueOp, reverseOp, wrongOrderOp,
  hasCycleOp, mergeOp, removeNthOp
} from "../core/list.js";

/* ---------- 通用步骤播放器（基本操作与题型演示共用同一套逻辑） ---------- */
function makePlayer(handles) {
  const state = { steps: [], at: 0, timer: null };

  function stopTimer() {
    if (state.timer !== null) {
      clearTimeout(state.timer);
      state.timer = null;
    }
  }

  function current() {
    return state.steps[state.at] || null;
  }

  function paint() {
    const st = current();
    handles.onStep(st, state.at, state.steps.length);
  }

  function set(steps, toEnd) {
    stopTimer();
    state.steps = steps || [];
    state.at = toEnd ? Math.max(0, state.steps.length - 1) : 0;
    paint();
  }

  function goto(i) {
    stopTimer();
    if (state.steps.length === 0) return;
    state.at = Math.max(0, Math.min(state.steps.length - 1, i));
    paint();
  }

  /** 单步：已经在末尾时，先回到开头再走一步（等于「回放」）。 */
  function next() {
    if (state.steps.length === 0) return;
    if (state.at >= state.steps.length - 1) { state.at = 0; paint(); }
    else { state.at += 1; paint(); }
  }

  function prev() {
    if (state.steps.length === 0) return;
    state.at = Math.max(0, state.at - 1);
    paint();
  }

  function auto() {
    if (state.steps.length === 0) return;
    stopTimer();
    if (state.at >= state.steps.length - 1) state.at = 0;
    paint();
    const tick = () => {
      if (state.at >= state.steps.length - 1) { state.timer = null; return; }
      state.at += 1;
      paint();
      state.timer = setTimeout(tick, 850);
    };
    state.timer = setTimeout(tick, 850);
  }

  return {
    set, goto, next, prev, auto, stopTimer,
    get at() { return state.at; },
    get len() { return state.steps.length; },
    get steps() { return state.steps; }
  };
}

/* ---------- 结点 + 指针 + 内存的渲染 ---------- */

/** 按 snap 里 head 出发走出的链（带 visited 防环）。 */
function chainOf(snap) {
  const byId = {};
  snap.nodes.forEach((n) => { byId[n.id] = n; });
  const out = [];
  const seen = new Set();
  let cur = snap.head;
  while (cur !== null && cur !== undefined && byId[cur] && !seen.has(cur)) {
    seen.add(cur);
    out.push(byId[cur]);
    cur = byId[cur].next;
  }
  return { list: out, byId };
}

function renderNodes(container, snap) {
  container.innerHTML = "";
  const { list } = chainOf(snap);
  if (list.length === 0) {
    container.appendChild(el("span", "empty-note", "空链表（head = NULL）"));
    return;
  }
  const ptrs = snap.ptrs.filter((p) => p.addr !== null);
  list.forEach((n, i) => {
    if (i > 0) container.appendChild(el("span", "arrow", "→"));
    const wrap = el("div", "node-wrap");
    // 该结点上的所有指针名（可能多个：prev/cur/next 同时指过来）
    const names = ptrs.filter((p) => p.id === n.id).map((p) => p.name);
    if (n.id === snap.head) names.unshift("head");
    if (names.length) wrap.appendChild(el("span", "ptr-tag", names.join(" · ")));
    const box = el("div", "node");
    box.appendChild(el("span", "node-val", String(n.value)));
    box.appendChild(el("span", "node-addr", addrOf(n.slot)));
    if (n.freed) box.classList.add("freed");
    if (snap.hl && snap.hl.id === n.id) box.classList.add(snap.hl.kind || "cur");
    wrap.appendChild(box);
    container.appendChild(wrap);
  });
  container.appendChild(el("span", "arrow", "→ NULL"));
}

/** 内存表：一个槽位一行，空闲槽位也列出来（这才看得出地址会被复用）。 */
function renderMem(table, snap) {
  table.innerHTML = "";
  const hlSlot = snap.hl && snap.hl.id ? (snap.nodes.find((x) => x.id === snap.hl.id) || {}).slot : -1;
  const rows = memRows({ mem: snap.nodes, head: snap.head }, hlSlot);

  const thead = el("thead");
  const hr = el("tr");
  ["地址", "值", "next 指向", "状态"].forEach((t) => hr.appendChild(el("th", "", t)));
  thead.appendChild(hr);
  table.appendChild(thead);

  const tbody = el("tbody");
  rows.forEach((r) => {
    const tr = el("tr");
    if (r.hl) tr.classList.add("mem-hl");
    tr.appendChild(el("td", "", r.addr));
    tr.appendChild(el("td", "", r.free ? "—" : String(r.value)));
    tr.appendChild(el("td", "", r.free ? "—" : (r.nextAddr === null ? "NULL" : r.nextAddr)));
    const statusCell = el("td", r.free ? (r.everFreed ? "mem-reused" : "mem-free") : "mem-live",
      r.free ? (r.everFreed ? "空闲（曾被 free）" : "空闲") : "占用");
    tr.appendChild(statusCell);
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
}

/* ==================== 面板入口 ==================== */

export function initListDemo() {
  const nodeRow = $("nodeRow");
  const listLog = $("listLog");
  const pushVal = $("pushVal");
  const memTable = $("memTable");
  const stepCode = $("stepCode");
  const stepNote = $("stepNote");
  const stepInfo = $("stepInfo");

  // 当前链表状态（纯数据）与「悬空指针」提示
  let list = createList();
  let dangling = null;
  let logLines = [];

  function log(msg, kind) {
    const cls = kind === "ok" ? "ok" : kind === "bad" ? "bad" : "";
    logLines.push(cls ? '<span class="' + cls + '">' + esc(msg) + "</span>" : esc(msg));
    if (logLines.length > 40) logLines.shift();
    listLog.innerHTML = logLines.join("\n");
    listLog.scrollTop = listLog.scrollHeight;
  }

  /* ----- 基本操作的播放器 ----- */
  const basic = makePlayer({
    onStep(st, at, total) {
      if (!st) {
        nodeRow.innerHTML = "";
        nodeRow.appendChild(el("span", "empty-note", "空链表（head = NULL）"));
        stepCode.textContent = "";
        stepNote.innerHTML = "先做一次操作（头插 / 尾插 / 删除 / 反转），再点「单步」看指针是怎么动的。";
        memTable.innerHTML = "";
        stepInfo.textContent = "";
        return;
      }
      renderNodes(nodeRow, st.snap);
      renderMem(memTable, st.snap);
      stepCode.textContent = st.code || "";
      stepNote.innerHTML = st.note || "";
      stepInfo.textContent = "第 " + (at + 1) + " / " + total + " 步";
      dangling = st.snap.dangling || null;
    }
  });

  function loadResult(result) {
    list = result.list;
    dangling = null;
    basic.set(result.steps, true);   // 先显示最终结果
    if (result.log) log(result.log, result.found === false || result.changed === false ? "bad" : "ok");
  }

  function readVal(input) {
    const v = parseInt(input.value, 10);
    if (isNaN(v)) {
      log("请输入一个整数", "bad");
      return null;
    }
    return v;
  }

  /* ----- 基本操作按钮 ----- */
  $("btnFront").addEventListener("click", () => {
    const v = readVal(pushVal);
    if (v === null) return;
    loadResult(pushFrontOp(list, v));
  });

  $("btnBack").addEventListener("click", () => {
    const v = readVal(pushVal);
    if (v === null) return;
    loadResult(pushBackOp(list, v));
  });

  $("btnDel").addEventListener("click", () => {
    const v = readVal(pushVal);
    if (v === null) return;
    loadResult(removeValueOp(list, v));
  });

  $("btnRev").addEventListener("click", () => {
    loadResult(reverseOp(list));
  });

  $("btnWrong").addEventListener("click", () => {
    const v = readVal(pushVal);
    if (v === null) return;
    loadResult(wrongOrderOp(list, v));
  });

  $("btnClear").addEventListener("click", () => {
    list = createList();
    logLines = [];
    listLog.innerHTML = "";
    basic.set([], false);
    nodeRow.innerHTML = "";
    nodeRow.appendChild(el("span", "empty-note", "空链表（head = NULL）"));
    memTable.innerHTML = "";
    stepCode.textContent = "";
    log("已清空链表（相当于 free 全部结点），head = NULL，内存视图也一起清空");
  });

  $("lStepNext").addEventListener("click", () => basic.next());
  $("lStepPrev").addEventListener("click", () => basic.prev());
  $("lStepAuto").addEventListener("click", () => basic.auto());

  /* ==================== 题型演示 ==================== */
  const probSel = $("probSelect");
  const probA = $("probA");
  const probB = $("probB");
  const probN = $("probN");
  const probNodes = $("probNodes");
  const probCode = $("probCode");
  const probNote = $("probNote");
  const probInfo = $("probInfo");
  const probHint = $("probHint");

  const prob = makePlayer({
    onStep(st, at, total) {
      if (!st) {
        probNodes.innerHTML = "";
        probNodes.appendChild(el("span", "empty-note", "先点「运行」，再看单步。"));
        probCode.textContent = "";
        probNote.innerHTML = "";
        probInfo.textContent = "";
        return;
      }
      renderNodes(probNodes, st.snap);
      probCode.textContent = st.code || "";
      probNote.innerHTML = st.note || "";
      probInfo.textContent = "第 " + (at + 1) + " / " + total + " 步";
    }
  });

  function syncProbInputs() {
    const kind = probSel.value;
    probB.style.display = kind === "merge" ? "" : "none";
    probN.style.display = kind === "nth" ? "" : "none";
    probHint.textContent = {
      cycle: "用「快慢指针」判环：慢的走 1 步、快的走 2 步，相遇就有环。末尾位置填 -1 表示无环。",
      merge: "合并两条已升序的链：每次取两条链头里较小的那个接到结果链尾。",
      nth: "删除倒数第 N 个：让 fast 先走 N 步，再和 slow 同步走，fast 到头时 slow 正好在待删结点的前一个。"
    }[kind] || "";
  }

  function parseVals(s) {
    return String(s).split(/[\s,，]+/).filter((x) => x !== "").map((x) => parseInt(x, 10)).filter((x) => !isNaN(x));
  }

  function runProb() {
    const kind = probSel.value;
    let result = null;
    if (kind === "cycle") {
      const vals = parseVals(probA.value);
      const pos = parseInt(probN.value, 10);
      result = hasCycleOp(vals, isNaN(pos) ? -1 : pos);
    } else if (kind === "merge") {
      const valsA = parseVals(probA.value);
      const valsB = parseVals(probB.value);
      if (valsA.length === 0 || valsB.length === 0) {
        probNote.innerHTML = "<b>两条链都得有结点</b>，否则没什么可合并的。";
        return;
      }
      result = mergeOp(valsA, valsB);
    } else {
      const vals = parseVals(probA.value);
      const n = parseInt(probN.value, 10);
      if (isNaN(n) || n < 1 || n > vals.length) {
        probNote.innerHTML = "<b>N 要在 1 到链表长度（" + vals.length + "）之间。</b>";
        return;
      }
      result = removeNthOp(vals, n);
    }
    if (!result) return;
    prob.set(result.steps, true);
    if (result.line && $("probResult")) $("probResult").innerHTML = "<b>结论：</b>" + result.line;
  }

  probSel.addEventListener("change", () => { syncProbInputs(); prob.set([], false); runProb(); });
  $("probRun").addEventListener("click", runProb);
  $("pStepNext").addEventListener("click", () => prob.next());
  $("pStepPrev").addEventListener("click", () => prob.prev());
  $("pStepAuto").addEventListener("click", () => prob.auto());

  /* ----- 初始化 ----- */
  basic.set([], false);
  syncProbInputs();
  log("初始为空链表。先用「头插」和「尾插」加几个结点，然后点「单步」看指针怎么动。");
  runProb();
}
