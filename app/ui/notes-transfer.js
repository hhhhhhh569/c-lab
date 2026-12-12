/*
 * 代码笔记的「导出 / 导入」公共流程：内联折叠区（notes-panel）与全局抽屉
 * （notes-drawer）必须走**同一份实现**，否则两边会慢慢长成两套行为——
 * 比如一边先预览再写盘、另一边直接覆盖，用户看到的就取决于他从哪个入口点的。
 *
 * 这里只搬运 IO：真正的数据操作仍然在 app/core/notes.js（exportNotes / importNotes /
 * saveNotes）。本模块不拼 hash、不碰路由。
 *
 * 导出为什么必须是「真实点击」触发：file:// 下 `<a download>` 的脚本自动 click
 * 不产生 download 事件（AGENTS.md 有实测记录），所以只能由用户点按钮，函数在
 * 点击处理器里被调用——这里不做任何 setTimeout 延迟点击。
 */
import { el } from "./dom.js";

/**
 * 导出当前笔记为 JSON 文件（同时由 core 记下 exportedAt）。
 * 调用方必须在真实的点击处理器里调用它。
 * @param {object} notesApi createNotes(...) 的实例
 * @returns {object} 导出的整包对象（供调用方断言/回显）
 */
export function exportNotesFile(notesApi) {
  const obj = notesApi.exportNotes();
  const text = JSON.stringify(obj, null, 2);
  const blob = new Blob([text], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = el("a");
  a.href = url;
  a.download = "c-lab-notes-" + new Date().toISOString().slice(0, 10) + ".json";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    if (a.parentNode) a.parentNode.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1000);
  return obj;
}

/**
 * 读一个 JSON 文件并**只做预览**（不写盘）。
 *
 * 返回 Promise<{merged, rejected, fileName}>；调用方展示摘要，用户点「确认导入」
 * 后再调 commitImport。误点导入不会覆盖已有笔记，这条与第一阶段一致。
 * @param {File} file <input type=file> 取到的文件
 * @param {object} notesApi createNotes(...) 的实例
 */
export function readImportFile(file, notesApi) {
  return new Promise((resolve, reject) => {
    if (!file) { reject(new Error("没有选择文件")); return; }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const r = notesApi.importNotes(String(reader.result));
        resolve({ merged: r.merged, rejected: r.rejected, fileName: file.name });
      } catch (e) {
        reject(e);
      }
    };
    reader.onerror = () => reject(new Error("读取文件失败"));
    reader.readAsText(file);
  });
}

/** 用户点「确认导入」——唯一的写盘点（失败抛错，由 UI 接住并显示）。 */
export function commitImport(notesApi, preview) {
  if (!preview) return null;
  notesApi.saveNotes(preview.merged);
  return preview.merged;
}
