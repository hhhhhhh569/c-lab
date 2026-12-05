/* 链表动手玩：这里只做「把数组画成结点 + 记日志」，指针逻辑在 core/list.js。 */
import { $, el } from "./dom.js";
import { esc } from "../core/html.js";
import { pushFront, pushBack, removeValue, reverseList } from "../core/list.js";

export function initListDemo() {
  const nodeRow = $("nodeRow");
  const listLog = $("listLog");
  const pushVal = $("pushVal");

  let nodes = [];
  let logLines = [];

  function log(msg, kind) {
    const cls = kind === "ok" ? "ok" : kind === "bad" ? "bad" : "";
    logLines.push(cls ? '<span class="' + cls + '">' + esc(msg) + "</span>" : esc(msg));
    if (logLines.length > 40) logLines.shift();
    listLog.innerHTML = logLines.join("\n");
    listLog.scrollTop = listLog.scrollHeight;
  }

  function render(highlight, highlightKind) {
    nodeRow.innerHTML = "";
    if (nodes.length === 0) {
      nodeRow.appendChild(el("span", "empty-note", "空链表（head = NULL）"));
      return;
    }
    nodes.forEach((v, i) => {
      if (i > 0) nodeRow.appendChild(el("span", "arrow", "→"));
      const n = el("div", "node", String(v));
      if (i === 0) n.classList.add("head");
      if (i === highlight && highlightKind === "new") n.classList.add("new");
      if (i === highlight && highlightKind === "del") n.classList.add("del");
      nodeRow.appendChild(n);
    });
    nodeRow.appendChild(el("span", "arrow", "→ NULL"));
  }

  function readVal() {
    const v = parseInt(pushVal.value, 10);
    if (isNaN(v)) {
      log("请输入一个整数", "bad");
      return null;
    }
    return v;
  }

  $("btnFront").addEventListener("click", () => {
    const v = readVal();
    if (v === null) return;
    nodes = pushFront(nodes, v);
    log("头插 " + v + "：O(1)，新结点成为 head");
    render(0, "new");
  });

  $("btnBack").addEventListener("click", () => {
    const v = readVal();
    if (v === null) return;
    nodes = pushBack(nodes, v);
    log("尾插 " + v + "：O(n)，需要从头走到尾");
    render(nodes.length - 1, "new");
  });

  $("btnDel").addEventListener("click", () => {
    const v = readVal();
    if (v === null) return;
    const r = removeValue(nodes, v);
    if (!r.found) {
      log("没找到 " + v + "，链表未变", "bad");
      return;
    }
    nodes = r.nodes;
    // 删除态来不及看就直接刷掉了，所以用日志把指针操作讲清楚
    render(-1, "");
    log("删除 " + v + (r.wasHead
      ? "：删的是头结点，head = head->next"
      : "：让前一个结点的 next 跳过它"), "ok");
  });

  $("btnRev").addEventListener("click", () => {
    const r = reverseList(nodes);
    if (!r.changed) {
      log("长度不足 2，反转没有意义");
      return;
    }
    nodes = r.nodes;
    render(-1, "");
    log("反转完成：原来的尾结点现在是 head", "ok");
  });

  $("btnClear").addEventListener("click", () => {
    nodes = [];
    logLines = [];
    listLog.innerHTML = "";
    render(-1, "");
    log("已清空链表（相当于 free 全部结点），head = NULL");
  });

  render(-1, "");
  log("初始为空链表。先用「头插」和「尾插」加几个结点。");
}
