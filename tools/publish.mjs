/*
 * 把 Vite 的产物 dist/index.html 发布成仓库根目录的 index.html。
 *
 * 为什么不把 vite 的 outDir 直接指到仓库根：
 * emptyOutDir 会清空输出目录，指到根就等于每次构建都可能删掉源码。
 * 所以让 Vite 写 dist/，这里只做一次带校验的拷贝。
 */
import fs from "node:fs";
import path from "node:path";
import { sourceFingerprint, STAMP_RE } from "./fingerprint.mjs";

const root = path.resolve(import.meta.dirname, "..");

/* 源码指纹：刻进产物首行，供 check-build 在没有 vite 的环境里比对。
 * 算法与 check-build 共用 tools/fingerprint.mjs。 */
const fp = sourceFingerprint(root);

let html = fs.readFileSync(path.join(root, "dist", "index.html"), "utf8");
html = html.replace(STAMP_RE, "");
html = "<!-- build-fingerprint: " + fp.fingerprint + " -->\n" + html;

/* ---------- 产物健康检查：不合格就不许覆盖根目录 ----------
 * 注意产物是压缩过的：JSON 键不带引号，标签属性也可能被压缩，所以用宽松匹配。
 */
const problems = [];

if (!/<!DOCTYPE html>/i.test(html)) problems.push("缺少 doctype");

// 必须自包含，否则 file:// 下加载不了
if (/<script[^>]+\bsrc\s*=/i.test(html)) problems.push("产物里还有外部 script src");
if (/<link[^>]+rel=["']?stylesheet/i.test(html)) problems.push("产物里还有外部样式表");
if (/<link[^>]+rel=["']?modulepreload/i.test(html)) problems.push("产物里还有 modulepreload");

const markers = [
  ["题库数据", /\bquestions\s*:/],
  ["知识点数据", /\btopics\s*:/],
  ["页签：数据结构", /panel-ds/],
  ["页签：KMP", /panel-kmp/],
  ["方向按钮", /btnFront/],
  ["KMP 输入框", /kmpInput/],
  ["进度条", /mBar/],
  ["搜索框", /searchInput/],
  ["Godbolt 链接生成", /godbolt\.org\/clientstate/],
  ["C 源码已注入", /Cascadia Code/]
];
markers.forEach(([label, re]) => {
  if (!re.test(html)) problems.push("缺少 " + label);
});

if (problems.length) {
  console.error("产物检查未通过，未覆盖 index.html：");
  problems.forEach((p) => console.error("  - " + p));
  process.exit(1);
}

/* ---------- 发布 ---------- */
const to = path.join(root, "index.html");
const before = fs.existsSync(to) ? fs.readFileSync(to, "utf8") : null;

if (before === html) {
  console.log("index.html 无变化（" + Buffer.byteLength(html) + " 字节）");
} else {
  fs.writeFileSync(to, html, "utf8");
  console.log("index.html 已更新：" + Buffer.byteLength(html) + " 字节" +
    (before ? "（原 " + Buffer.byteLength(before) + " 字节）" : "（新建）"));
}

/* ---------- 记下指纹与统计，方便人工核对 ---------- */
const reps = {
  fingerprint: fp.fingerprint,
  bytes: Buffer.byteLength(html),
  sourceFiles: fp.files,
  questions: (html.match(/\bid\s*:\s*[`'"]q\d+/g) || []).length,
  cSources: fp.names.filter((f) => f.startsWith("c-src/")).length
};
fs.mkdirSync(path.join(root, "dist"), { recursive: true });
fs.writeFileSync(path.join(root, "dist", "build-info.json"), JSON.stringify(reps, null, 2) + "\n", "utf8");
console.log("源码指纹 " + fp.fingerprint + "（" + fp.files + " 个文件）");
