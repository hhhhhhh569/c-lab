#!/usr/bin/env node
/*
 * c-lab 构建脚本 —— 把 data/questions.json 内联进 src/index.template.html，
 * 生成根目录的 index.html。
 *
 * 为什么要有这一步：浏览器把 file:// 视为不透明源，禁止页面 fetch 本地文件，
 * 所以「运行时分文件加载题库」和「双击即用」不能共存。
 * 改成构建期内联后：源码里题库仍是独立 JSON（加题只改 JSON），
 * 产物 index.html 自包含（双击可用，Pages 上也不会有跨域问题）。
 *
 * 用法：
 *   node tools/build.js            生成 index.html
 *   node tools/build.js --check     校验「当前 index.html 是否等于重新构建的结果」
 *   node tools/build.js --init      从当前 index.html 生成 src/index.template.html
 *                                  （只在第一次迁移时用一次）
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const tplPath = path.join(root, "src", "index.template.html");
const jsonPath = path.join(root, "data", "questions.json");
const outPath = path.join(root, "index.html");

const MARK = "__BANK_JSON__";

/* ---------------- 生成模板（迁移用，跑一次就够） ---------------- */

const OLD_BANK_DECL = "  var BANK = null;          // { meta, topics, questions }";
const NEW_BANK_DECL =
  "  // 构建时由 tools/build.js 把下面的占位符替换成 data/questions.json 的内联内容。\n" +
  "  // 页面因此不需要 fetch，双击 index.html 也能用。\n" +
  "  var BANK = " + MARK + ";";

const OLD_LOADER = `  // 加载题库；失败时把原因显示在自测面板里，而不是静默空白
  function loadBank() {
    return fetch("data/questions.json", { cache: "no-cache" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (d) {
        if (!d || !Array.isArray(d.questions) || !Array.isArray(d.topics)) {
          throw new Error("题库结构不对");
        }
        BANK = d;
        return d;
      });
  }`;

const NEW_LOADER = `  // 题库已在构建期内联进本文件，这里不做任何网络请求（所以双击也能用）。
  // 保留 Promise 形式，让启动流程不用改动。
  function loadBank() {
    if (!BANK || !Array.isArray(BANK.questions) || !Array.isArray(BANK.topics)) {
      return Promise.reject(new Error(
        "内联题库缺失或结构不对——如果你改过源码，请跑 node tools/build.js 重新生成 index.html"
      ));
    }
    return Promise.resolve(BANK);
  }`;

const OLD_CATCH = `      "题库加载失败：" + escapeHtml(e.message) + "<br>" +
      "本地直接双击打开 index.html 时，浏览器会禁止 fetch 读本地 JSON（file:// 限制）。<br>" +
      "解决办法：用 <code>npx serve</code> 之类起个本地服务器，或直接访问线上版本。" +`;

const NEW_CATCH = `      "题库加载失败：" + escapeHtml(e.message) + "<br>" +
      "正常情况下题库已内联在本文件里，不应该失败。" +
      "如果你改过 src/ 或 data/，请跑 <code>node tools/build.js</code> 重新生成 <code>index.html</code>。" +`;

const OLD_HEADER = `     二、题库：全部来自 data/questions.json
     页面只负责渲染，加题只需改 JSON。`;

const NEW_HEADER = `     二、题库：源码来自 data/questions.json，构建时内联进本文件
     页面只负责渲染，加题只需改 JSON，然后跑 node tools/build.js。`;

function initTemplate() {
  if (!fs.existsSync(outPath)) throw new Error("index.html 不存在，没法生成模板");
  let html = fs.readFileSync(outPath, "utf8");

  const pairs = [
    [OLD_BANK_DECL, NEW_BANK_DECL, "BANK 变量声明"],
    [OLD_LOADER, NEW_LOADER, "loadBank 的 fetch 实现"],
    [OLD_CATCH, NEW_CATCH, "加载失败提示"],
    [OLD_HEADER, NEW_HEADER, "题库段落标题注释"]
  ];

  for (const [oldText, , label] of pairs) {
    const n = html.split(oldText).length - 1;
    if (n !== 1) {
      throw new Error(
        "迁移失败：在 index.html 里找到 " + n + " 处「" + label + "」，期望恰好 1 处"
      );
    }
  }

  for (const [oldText, newText] of pairs) html = html.split(oldText).join(newText);

  // 再确认旧实现确实没了，避免只替换了一半
  if (html.indexOf("fetch(\"data/questions.json\"") >= 0) {
    throw new Error("迁移失败：模板里仍有 fetch(data/questions.json)");
  }
  if (html.split(MARK).length - 1 !== 1) {
    throw new Error("迁移失败：模板里占位符 " + MARK + " 不是恰好 1 个");
  }

  fs.mkdirSync(path.dirname(tplPath), { recursive: true });
  fs.writeFileSync(tplPath, html, "utf8");
  console.log("OK   已生成 src/index.template.html，" + Buffer.byteLength(html, "utf8") + " 字节");
  console.log("     接下来跑 node tools/build.js 生成自包含的 index.html");
}

/* ---------------- 构建 ---------------- */

function build() {
  const tpl = fs.readFileSync(tplPath, "utf8");
  const raw = fs.readFileSync(jsonPath, "utf8");

  let bank;
  try {
    bank = JSON.parse(raw);
  } catch (e) {
    throw new Error("data/questions.json 不是合法 JSON：" + e.message);
  }
  if (!Array.isArray(bank.questions) || !Array.isArray(bank.topics)) {
    throw new Error("data/questions.json 缺少 questions / topics 数组");
  }

  const n = tpl.split(MARK).length - 1;
  if (n !== 1) throw new Error("模板里占位符 " + MARK + " 出现 " + n + " 次，期望 1 次");

  // 内联；顺手把 </ 转义，防止 JSON 里的 "</script>" 提前闭合脚本块
  const inlined = JSON.stringify(bank).replace(/<\//g, "<\\/");
  return { html: tpl.split(MARK).join(inlined), bank: bank };
}

/* ---------------- 入口 ---------------- */

const args = process.argv.slice(2);

try {
  if (args.includes("--init")) {
    initTemplate();
    process.exit(0);
  }

  const built = build();
  const out = built.html;

  if (args.includes("--check")) {
    if (!fs.existsSync(outPath)) {
      console.log("FAIL index.html 不存在，先跑 node tools/build.js");
      process.exit(1);
    }
    const cur = fs.readFileSync(outPath, "utf8");
    if (cur !== out) {
      console.log("FAIL index.html 与「模板 + 题库」重建结果不一致");
      console.log("     改了 data/questions.json 或 src/index.template.html 后忘了构建？");
      console.log("     跑：node tools/build.js");
      process.exit(1);
    }
    console.log("OK   构建产物与源码一致（src/index.template.html + data/questions.json）");
    process.exit(0);
  }

  fs.writeFileSync(outPath, out, "utf8");
  console.log(
    "OK   index.html 已生成，" + Buffer.byteLength(out, "utf8") + " 字节" +
    "（题库 " + built.bank.questions.length + " 题 / " + built.bank.topics.length +
    " 知识点已内联，无运行时 fetch）"
  );
} catch (e) {
  console.log("FAIL " + e.message);
  process.exit(1);
}
