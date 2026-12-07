/* 校验根目录 index.html 是自包含单文件：没有外部 script/link 引用，也没有运行时 fetch。 */
import fs from "node:fs";

const html = fs.readFileSync("index.html", "utf8");
let bad = 0;
const ok = (label, cond, extra) => {
  if (cond) console.log("OK   " + label);
  else { console.log("FAIL " + label + (extra ? "  —— " + extra : "")); bad++; }
};

const SIZE = Buffer.byteLength(html);
console.log("index.html " + SIZE + " 字节");

ok("体积合理（>150KB 说明内联进去了）", SIZE > 150 * 1024, String(SIZE));

// 外链资源：src= / href= 指向 http(s) 或相对路径（排除 data: / # 锚点 / mailto）
const external = [...html.matchAll(/<(script|link)\b[^>]*?(?:src|href)=["']([^"']+)["']/gi)]
  .map((m) => m[2])
  .filter((u) => !/^(data:|#|mailto:)/i.test(u));
ok("没有外链 script/link（file:// 下外链模块会被拦）", external.length === 0,
  JSON.stringify(external.slice(0, 5)));

// 运行时 fetch 本地文件：file:// 下必失败
const fetches = [...html.matchAll(/\bfetch\s*\(\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
const localFetch = fetches.filter((u) => !/^https?:|^data:/i.test(u));
ok("没有运行时 fetch 本地文件（双击即用的前提）", localFetch.length === 0,
  JSON.stringify(localFetch.slice(0, 5)));

// 题库必须内联：找一条已知题干
ok("题库已内联（能搜到一道已知题干的片段）",
  html.indexOf("无符号溢出会回绕") !== -1);

// 排序页的标记也在产物里
ok("排序页伪代码容器在产物里", html.indexOf('id="sortPseudo"') !== -1);
ok("排序页 CSS 在产物里", html.indexOf(".pseudo-line") !== -1);

// 不该有指向本地文件的 <script type=module src=...>
ok("没有 type=module 的外链脚本",
  !/<script[^>]*type=["']module["'][^>]*src=/i.test(html));

console.log(bad === 0 ? "\nALL PASS" : "\nFAILURES: " + bad);
process.exit(bad === 0 ? 0 : 1);
