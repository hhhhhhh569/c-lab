/*
 * 在 Node 里替掉 Vite 的 `?raw` 导入。
 *
 * app/data/code.js 用 `import x from "../../c-src/x.c?raw"` 读源码——这是 Vite
 * 的构建期特性，Node 直接 import 会报 Unknown file extension ".c"。
 * 所以测试不 import 那个模块，而是用这里的 loadCodeFiles() 从磁盘读出同一批
 * 代码；页面模块本身保持不依赖打包器。
 *
 * 关键点：文件清单和 key/label **从 app/data/code.js 里解析出来**，不在这里
 * 另抄一份。否则两边一旦不同步（比如加了新代码文件只改了一处），测试还是会
 * 通过，等于白测。「同一真源」这个保证要落在代码上，不能只写在注释里。
 *
 * 用法：const { loadCodeFiles } = await import("./load-code.mjs");
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CODE_JS = path.join(root, "app", "data", "code.js");

/* 解析 code.js，得到 [{ key, label, rel }]，rel 是相对 app/data/ 的 .c 路径。 */
function parseCodeJs() {
  const src = fs.readFileSync(CODE_JS, "utf8");

  // import 别名 from "../../c-src/xxx.c?raw";
  const imports = {};
  const reImp = /import\s+([A-Za-z_$][\w$]*)\s+from\s+"([^"]+)"/g;
  let m;
  while ((m = reImp.exec(src)) !== null) {
    // .c 文件一定带 ?raw；其他 import 忽略
    if (m[2].indexOf("?raw") === -1) continue;
    imports[m[1]] = m[2].split("?")[0];        // 去掉 ?raw，只留路径
  }

  // CODE_FILES 条目 { key: "…", label: "…", code: 别名 }
  const items = [];
  const reItem = /\{\s*key:\s*"([^"]+)",\s*label:\s*"([^"]+)",\s*code:\s*([A-Za-z_$][\w$]*)\s*\}/g;
  while ((m = reItem.exec(src)) !== null) {
    items.push({ key: m[1], label: m[2], alias: m[3] });
  }

  if (items.length === 0) throw new Error("从 app/data/code.js 解析不到 CODE_FILES 条目");
  items.forEach(function (it) {
    if (!imports[it.alias]) throw new Error("code.js 里的别名 " + it.alias + " 没有对应的 ?raw 导入");
  });

  return items.map(function (it) {
    return { key: it.key, label: it.label, rel: imports[it.alias] };
  });
}

export function loadCodeFiles() {
  return parseCodeJs().map(function (it) {
    const p = path.resolve(path.join(root, "app", "data"), it.rel);
    return { key: it.key, label: it.label, code: fs.readFileSync(p, "utf8") };
  });
}

/* 供测试断言「页面列的代码文件」与磁盘 c-src/*.c 集合一致时使用。 */
export function codeFileNames() {
  return parseCodeJs().map(function (it) { return path.basename(it.rel); });
}
