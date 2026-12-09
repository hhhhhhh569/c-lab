/*
 * 代码笔记公共 UI：各挂载点只调一行 notesPanel.mount(host, anchor, notesApi)。
 *
 * 设计约束：
 *   - 本文件只渲染 / 绑事件，所有数据操作走 app/core/notes.js 的纯函数（由 notesApi 注入）；
 *   - 折叠展开态**不写 hash**（不碰 router），因此不需要 router.go；
 *   - 导出用 Blob + URL.createObjectURL + <a download>，实测 Edge 在 file:// 下
 *     用户点击可触发下载（详见 AGENTS.md「代码笔记」段）；
 *   - 导入用 <input type=file>，结果逐条回显 rejected 原因。
 *
 * 为将来切侧栏抽屉留接口：mount() 返回 { refresh, destroy }，调用方只依赖它，
 * 不依赖具体 DOM 结构。
 */
import { el } from "./dom.js";
import { esc } from "../core/html.js";

function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

/**
 * @param {HTMLElement} host 容器（卡片里的一个 div）
 * @param {{topic:string, mountId:string, title?:string}} anchor 挂载点关联键
 * @param {object} notesApi createNotes(bank, localStorage) 返回的实例
 * @param {{onChange?:Function}} [hooks]
 * @returns {{refresh:Function, destroy:Function}}
 */
export function mountNotesPanel(host, anchor, notesApi, hooks) {
  const h = hooks || {};
  if (!host || !anchor || !notesApi) return { refresh() {}, destroy() {} };

  const topic = anchor.topic;
  const mountId = anchor.mountId || "";
  const label = anchor.title || "我的版本";

  const details = el("details", "notes-fold");
  const summary = el("summary", "notes-fold-head");
  summary.appendChild(el("span", "notes-fold-title", label));
  const count = el("span", "notes-fold-count", "");
  summary.appendChild(count);
  details.appendChild(summary);

  const body = el("div", "notes-fold-body");
  details.appendChild(body);
  host.appendChild(details);

  let editing = null;
  /* 导入预览：{merged, rejected, fileName}；只有用户点「确认导入」才写盘。 */
  let importPreview = null;

  function visibleNotes() { return notesApi.notesForAnchor(topic, mountId); }

  function notify() {
    if (h.onChange) h.onChange();
  }

  function showError(msg) {
    const bar = body.querySelector(".notes-error");
    if (bar) { bar.textContent = msg; bar.classList.remove("hidden"); }
  }

  function clearError() {
    const bar = body.querySelector(".notes-error");
    if (bar) { bar.textContent = ""; bar.classList.add("hidden"); }
  }

  function doSave(input, id) {
    try {
      if (id) notesApi.updateNote(id, input);
      else notesApi.addNote({ ...input, topic, mountId });
      editing = null;
      clearError();
      notify();
      render();
      return true;
    } catch (e) {
      showError("保存失败：" + (e && e.name ? e.name + " — " : "") + (e && e.message ? e.message : String(e)) +
        "。已有笔记没有被改动；请先导出备份再清理空间。");
      return false;
    }
  }

  function editor(note) {
    const box = el("div", "notes-editor");
    const title = el("input", "notes-field");
    title.type = "text";
    title.placeholder = "标题（例如：我写的 next 数组）";
    title.value = note ? note.title : "";
    const lang = el("select", "notes-field");
    ["c", "c++", "text"].forEach((v) => {
      const o = el("option", "", v);
      o.value = v;
      lang.appendChild(o);
    });
    lang.value = note ? note.language : "c";
    const code = el("textarea", "notes-code");
    code.placeholder = "把你的版本贴在这里……";
    code.rows = 8;
    code.value = note ? note.code : "";
    const row = el("div", "notes-editor-row");
    const save = el("button", "btn", "保存");
    save.type = "button";
    save.addEventListener("click", () => {
      doSave({ title: title.value.trim(), language: lang.value, code: code.value }, note && note.id);
    });
    const cancel = el("button", "btn ghost", "取消");
    cancel.type = "button";
    cancel.addEventListener("click", () => { editing = null; render(); });
    row.appendChild(save);
    row.appendChild(cancel);
    box.appendChild(title);
    box.appendChild(lang);
    box.appendChild(code);
    box.appendChild(row);
    return box;
  }

  function noteCard(n) {
    const card = el("div", "notes-card");
    const head = el("div", "notes-card-head");
    head.appendChild(el("span", "notes-card-title", n.title));
    head.appendChild(el("span", "notes-card-time", (n.updatedAt || "").slice(0, 10)));
    const acts = el("div", "notes-card-acts");
    const edit = el("button", "btn ghost", "编辑");
    edit.type = "button";
    edit.addEventListener("click", () => { editing = n.id; render(); });
    const del = el("button", "btn ghost", "删除");
    del.type = "button";
    del.addEventListener("click", () => {
      try {
        notesApi.deleteNote(n.id);
        notify();
        render();
      } catch (e) {
        showError("删除失败：" + String(e && e.message || e));
      }
    });
    acts.appendChild(edit);
    acts.appendChild(del);
    head.appendChild(acts);
    card.appendChild(head);
    const pre = el("pre", "notes-code-view");
    pre.textContent = n.code;
    card.appendChild(pre);
    return card;
  }

  function exportJson() {
    try {
      const obj = notesApi.exportNotes();
      const text = JSON.stringify(obj, null, 2);
      const blob = new Blob([text], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = el("a");
      a.href = url;
      a.download = "c-lab-notes-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1000);
      clearError();
      render();
    } catch (e) {
      showError("导出失败：" + String(e && e.message || e));
    }
  }

  function importJson(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        /* 只预览，不写盘：UI 先展示摘要，用户确认后再 commit。 */
        const r = notesApi.importNotes(String(reader.result));
        importPreview = { merged: r.merged, rejected: r.rejected, fileName: file.name };
        clearError();
        editing = null;
        render();
      } catch (e) {
        showError("导入失败：" + String(e && e.message || e));
      }
    };
    reader.onerror = () => showError("读取文件失败");
    reader.readAsText(file);
  }

  function confirmImport() {
    if (!importPreview) return;
    try {
      notesApi.saveNotes(importPreview.merged);   // 唯一写盘点，失败抛错由这里接住
      const n = importPreview.rejected.length;
      importPreview = null;
      clearError();
      notify();
      render();
      showError("导入完成" + (n ? "，拒绝 " + n + " 条" : "") + "。");
    } catch (e) {
      showError("确认导入失败：" + (e && e.name ? e.name + " — " : "") + String(e && e.message || e) +
        "。现有笔记没有被改动。");
    }
  }

  function cancelImport() {
    importPreview = null;
    clearError();
    render();
  }

  function importPreviewBox() {
    const p = importPreview;
    const box = el("div", "notes-import-preview");
    const before = notesApi.notes.length;
    const after = p.merged.length;
    box.appendChild(el("p", "notes-import-title",
      "导入预览：" + p.fileName + "（不会立即覆盖现有笔记）"));
    box.appendChild(el("p", "notes-import-summary",
      "当前 " + before + " 条 → 合并后 " + after + " 条；拒绝 " + p.rejected.length + " 条。"));
    if (p.rejected.length) {
      const ul = el("ul", "notes-import-rejects");
      p.rejected.forEach((x) => {
        ul.appendChild(el("li", "", (x.id ? x.id + "：" : "") + x.reason));
      });
      box.appendChild(ul);
    }
    const row = el("div", "notes-editor-row");
    const yes = el("button", "btn", "确认导入");
    yes.type = "button";
    yes.addEventListener("click", confirmImport);
    const no = el("button", "btn ghost", "取消");
    no.type = "button";
    no.addEventListener("click", cancelImport);
    row.appendChild(yes);
    row.appendChild(no);
    box.appendChild(row);
    return box;
  }

  function render() {
    const list = visibleNotes();
    count.textContent = "（" + list.length + "）";
    clear(body);

    const error = el("div", "notes-error hidden");
    body.appendChild(error);

    const bar = el("div", "notes-bar");
    const add = el("button", "btn ghost", "+ 写一条");
    add.type = "button";
    add.addEventListener("click", () => { editing = editing === "__new__" ? null : "__new__"; render(); });
    const exp = el("button", "btn ghost", "导出 JSON");
    exp.type = "button";
    exp.addEventListener("click", exportJson);
    const impLabel = el("label", "btn ghost notes-import", "导入 JSON");
    const file = el("input", "notes-file");
    file.type = "file";
    file.accept = "application/json,.json";
    file.addEventListener("change", () => { importJson(file.files && file.files[0]); file.value = ""; });
    impLabel.appendChild(file);
    bar.appendChild(add);
    bar.appendChild(exp);
    bar.appendChild(impLabel);
    body.appendChild(bar);

    if (importPreview) {
      body.appendChild(importPreviewBox());
      return;
    }

    const last = notesApi.lastExportedAt();
    if (!last && list.length > 0) {
      body.appendChild(el("p", "notes-warn", "还没有导出过。localStorage 可能被清理，建议现在导出一份 JSON 备份。"));
    } else if (last) {
      body.appendChild(el("p", "notes-meta", "上次导出：" + last));
    }

    if (editing === "__new__") body.appendChild(editor(null));
    list.forEach((n) => {
      if (editing === n.id) body.appendChild(editor(n));
      else body.appendChild(noteCard(n));
    });
    if (list.length === 0 && editing !== "__new__") {
      body.appendChild(el("p", "notes-empty", "还没有笔记。答完题、写下你的版本，它会一直挂在这个知识点旁边。"));
    }
  }

  details.addEventListener("toggle", () => {
    if (details.open) render();
  });
  render();

  return {
    refresh: render,
    destroy() { if (host.contains(details)) host.removeChild(details); }
  };
}

/** 便捷函数：在现有容器里直接挂一个面板，返回生命周期对象。 */
export function createNotesPanel(host, anchor, notesApi, hooks) {
  return mountNotesPanel(host, anchor, notesApi, hooks);
}
