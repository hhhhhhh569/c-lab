/*
 * 源码指纹：把「参与构建的源文件 + 各自内容」算成一个短哈希。
 *
 * 由 tools/publish.mjs 在产物首行刻下，tools/check-build.mjs 重算比对。
 * **两边必须共用这一个实现**，否则算法一旦分叉，比对就失去意义。
 *
 * 关键：读进来的字节先做换行归一化（\r\n 和 \r 都压成 \n）。
 * 原因：同一个仓库在 Windows 与 Linux 上被 checkout 时，工作区的换行可能不同
 * （git 的 autocrlf / .gitattributes 会影响），而 CI 跑的又是 Linux。
 * 不归一化的话，同一份源码在两边会算出不同指纹，「忘了重建」的红灯就会误报，
 * 最后只能把这个检查关掉——那才是真正的损失。
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

/** 参与构建的源；目录会被递归展开。顺序无关（后面会排序）。 */
export const SOURCE_PATHS = [
  "app/index.html", "app/styles.css", "app/main.js",
  "app/core", "app/ui", "app/data",
  "data/questions.json",
  "c-src",
  "vite.config.js", "package.json"
];

/** 换行归一化后再读，保证跨平台一致。 */
export function readNormalized(abs) {
  return fs.readFileSync(abs, "utf8").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function listSourceFiles(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return [];
  if (fs.statSync(abs).isFile()) return [rel];
  return fs.readdirSync(abs).sort()
    .flatMap((name) => listSourceFiles(root, rel + "/" + name));
}

/**
 * @param {string} root 仓库根目录
 * @returns {{fingerprint: string, files: number, names: string[]}}
 */
export function sourceFingerprint(root) {
  const unique = [...new Set(SOURCE_PATHS.flatMap((p) => listSourceFiles(root, p)))].sort();
  const h = crypto.createHash("sha256");
  unique.forEach((f) => {
    h.update(f);
    h.update("\0");
    // 用归一化后的文本参与哈希
    h.update(readNormalized(path.join(root, f)));
    h.update("\0");
  });
  return {
    fingerprint: h.digest("hex").slice(0, 32),
    files: unique.length,
    names: unique
  };
}

/** 产物首行的指纹标记。 */
export const STAMP_RE = /<!--\s*build-fingerprint:\s*([0-9a-f]+)\s*-->\r?\n?/;

/** 从产物文本里取指纹（没有则返回 null）。 */
export function stampedFingerprint(html) {
  const m = html.match(STAMP_RE);
  return m ? m[1] : null;
}
