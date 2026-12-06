/*
 * 树遍历面板：把 core/tree.js 的逐步事件画成树的动画。
 *
 * 布局来自 core（中序 x 坐标，深度即 y），UI 只负责摆放与高亮。
 * 连线用一层 SVG 画在底下，结点用绝对定位的 div，这样点结点也好加交互。
 */
import { $, el } from "./dom.js";
import {
  bstFrom, indexTree, layoutTree, treeStats, visitOrder,
  TRAVERSALS, DEMO_TREE_VALUES
} from "../core/tree.js";

const CELL_W = 58;
const CELL_H = 66;
const PAD = 24;
const R = 20;

export function initTreePanel() {
  const canvas = $("treeCanvas");
  const orderSel = $("treeOrder");
  const ruleBox = $("treeRule");
  const noteBox = $("treeNote");
  const seqEl = $("treeSeq");
  const statsEl = $("treeStats");
  const stepInfo = $("treeStepInfo");

  TRAVERSALS.forEach((t) => {
    const o = el("option", "", t.name);
    o.value = t.key;
    orderSel.appendChild(o);
  });

  const state = { root: null, layout: null, events: [], at: 0, timer: null, byId: new Map() };

  function stopTimer() {
    if (state.timer !== null) { clearTimeout(state.timer); state.timer = null; }
    // 所有暂停路径都汇到这里，刷新按钮就只需写一处，不会漏
    paintAutoBtn();
  }

  function build(values) {
    const root = bstFrom(values);
    indexTree(root);
    state.root = root;
    state.layout = layoutTree(root);
    state.byId = new Map();
    state.layout.nodes.forEach((n) => state.byId.set(n.id, n));
  }

  function pickTraversal() {
    /*
     * 换遍历方式必须先停表：不停的话旧遍历的 tick 还在跑，
     * 它会往新遍历的 events 上继续推进（甚至越界），而按钮停在「暂停」上不回来。
     */
    stopTimer();
    const t = TRAVERSALS.find((x) => x.key === orderSel.value) || TRAVERSALS[0];
    state.events = t.run(state.root);
    ruleBox.innerHTML = "<b>" + t.name + "</b>：" + t.rule;
    state.at = 0;
    paint();
  }

  function paint() {
    const lay = state.layout;
    if (!lay || lay.nodes.length === 0) {
      canvas.innerHTML = "";
      canvas.appendChild(el("span", "empty-note", "这棵树是空的，换一组数字试试。"));
      return;
    }

    const w = (lay.width - 1) * CELL_W + PAD * 2;
    const h = (lay.height - 1) * CELL_H + PAD * 2;
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    canvas.style.position = "relative";
    canvas.innerHTML = "";

    const px = (n) => PAD + n.x * CELL_W;
    const py = (n) => PAD + n.y * CELL_H;

    // 连线层
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", String(w));
    svg.setAttribute("height", String(h));
    svg.setAttribute("class", "tree-edges");
    lay.nodes.forEach((n) => {
      if (n.parent === null) return;
      const p = state.byId.get(n.parent);
      if (!p) return;
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("x1", String(px(p) + R));
      line.setAttribute("y1", String(py(p) + R));
      line.setAttribute("x2", String(px(n) + R));
      line.setAttribute("y2", String(py(n) + R));
      line.setAttribute("stroke", "#39435a");
      line.setAttribute("stroke-width", "2");
      svg.appendChild(line);
    });
    canvas.appendChild(svg);

    // 当前步的状态
    const cur = state.events[state.at] || null;
    const visited = visitOrder(state.events.slice(0, state.at + 1));
    const visitedSet = new Set(visited);
    const stackish = new Set();
    // 到当前为止「进入但还没离开」的结点，画成「在栈里/递归中」
    state.events.slice(0, state.at + 1).forEach((e) => {
      if (e.type === "enter") stackish.add(e.id);
      else if (e.type === "leave") stackish.delete(e.id);
    });

    lay.nodes.forEach((n) => {
      const box = el("div", "tnode");
      box.style.left = px(n) + "px";
      box.style.top = py(n) + "px";
      box.style.width = (R * 2) + "px";
      box.style.height = (R * 2) + "px";
      box.textContent = String(n.value);
      box.setAttribute("data-id", n.id);
      if (visitedSet.has(n.id)) box.classList.add("visited");
      if (stackish.has(n.id)) box.classList.add("onstack");
      if (cur && cur.id === n.id) {
        box.classList.add(cur.type === "visit" ? "active" : "enter");
      }
      const order = visited.indexOf(n.id);
      if (order >= 0) box.title = "第 " + (order + 1) + " 个被访问";
      canvas.appendChild(box);
    });

    // 访问顺序
    const m = [];
    visited.forEach((id) => {
      const n = state.byId.get(id);
      if (n) m.push(n.value);
    });
    seqEl.textContent = m.length ? m.join(" → ") : "（还没开始）";

    if (cur) {
      const n = state.byId.get(cur.id);
      const val = n ? n.value : "?";
      const kind = cur.type === "visit" ? "访问（输出）" : cur.type === "enter" ? "进入" : "处理完，返回";
      noteBox.innerHTML = "<b>第 " + (state.at + 1) + " / " + state.events.length + " 步</b>：" +
        kind + "结点 <b>" + val + "</b>。";
    } else {
      noteBox.innerHTML = "还没开始。";
    }
    stepInfo.textContent = "第 " + (state.at + 1) + " / " + state.events.length + " 步";

    const st = treeStats(state.root);
    statsEl.innerHTML = "结点数 <b>" + st.count + "</b>，高度 <b>" + st.height +
      "</b>。中序遍历二叉搜索树一定得到升序，可以拿这条自查答案。";
  }

  function next() {
    if (state.events.length === 0) return;
    stopTimer();
    if (state.at >= state.events.length - 1) state.at = 0;
    else state.at += 1;
    paint();
  }

  function prev() {
    if (state.events.length === 0) return;
    stopTimer();
    state.at = Math.max(0, state.at - 1);
    paint();
  }

  function auto() {
    if (state.events.length === 0) return;
    // 已在播时再点 = 暂停（否则长遍历只能靠刷新停下来）
    if (state.timer !== null) { stopTimer(); return; }
    if (state.at >= state.events.length - 1) state.at = 0;
    paint();
    const tick = () => {
      if (state.at >= state.events.length - 1) { state.timer = null; paintAutoBtn(); return; }
      state.at += 1;
      paint();
      state.timer = setTimeout(tick, 420);
    };
    state.timer = setTimeout(tick, 420);
    paintAutoBtn();
  }

  /** 播放键的两种状态；播到末尾自己停下时也要跟着回到「自动播放」。 */
  function paintAutoBtn() {
    const b = $("tStepAuto");
    if (!b) return;
    const playing = state.timer !== null;
    b.textContent = playing ? "暂停" : "自动播放";
    if (playing) b.setAttribute("aria-pressed", "true");
    else b.removeAttribute("aria-pressed");
  }

  /* ---------- 挂钩 ---------- */
  orderSel.addEventListener("change", pickTraversal);
  $("treeRun").addEventListener("click", () => {
    const raw = $("treeValues").value.trim();
    const vals = raw.split(/[\s,]+/).map((x) => parseInt(x, 10)).filter((x) => !isNaN(x));
    if (vals.length === 0) {
      ruleBox.innerHTML = "请至少输入一个数字。";
      return;
    }
    build(vals.slice(0, 15));      // 太多结点画不下
    pickTraversal();
  });
  $("tStepPrev").addEventListener("click", prev);
  $("tStepNext").addEventListener("click", next);
  $("tStepAuto").addEventListener("click", auto);

  build(DEMO_TREE_VALUES);
  pickTraversal();
  return { build, pickTraversal, get state() { return state; } };
}
