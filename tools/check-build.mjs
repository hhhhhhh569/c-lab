/*
 * 「改了源忘了重建」的红灯。
 *
 * 仓库里同时存在源（app/ + data/ + c-src/）与产物（根目录 index.html）。
 * 只比对一次不够：之后有人改了源却没重建，线上就会静默停在旧产物上，
 * 而构建脚本自己永远退出码 0。所以把「源指纹是否与产物里刻的一致」做成校验第一步。
 *
 * 两条路径：
 *   1) 指纹比对 ——始终跑。用与 publish.mjs 同一份 tools/fingerprint.mjs 重算，
 *      与产物首行刻的比。不需要 vite，因此 CI 与本地混用环境都能给出可靠信号。
 *   2) 字节比对 ——能跑 vite 时才做，作为更强的确认。
 *
 * 用法：node tools/check-build.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { sourceFingerprint, stampedFingerprint, STAMP_RE } from "./fingerprint.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const shipped = fs.readFileSync(path.join(root, "index.html"), "utf8");

/* ---------- 1. 指纹比对：始终跑，最能说明「忘了重建」 ---------- */
const stamped = stampedFingerprint(shipped);
const now = sourceFingerprint(root);

if (!stamped) {
  console.log("FAIL index.html 首行没有 build-fingerprint 标记");
  console.log("     这份产物不是 tools/publish.mjs 生成的，请跑 npm run build。");
  process.exit(1);
}
if (stamped !== now.fingerprint) {
  console.log("FAIL 源码变了，但 index.html 没有重新构建");
  console.log("     产物里刻的指纹：" + stamped);
  console.log("     当前源码指纹：  " + now.fingerprint);
  console.log("     参与指纹的源文件共 " + now.files + " 个（app/、data/、c-src/ 等）。");
  console.log("     请跑 npm run build 重新生成 index.html 并提交。");
  process.exit(1);
}
console.log("OK   源码指纹一致（" + now.files + " 个源文件，指纹 " + now.fingerprint + "）");

/* ---------- 2. 字节比对：能跑 vite 时才做，作为更强的确认 ---------- */
const viteBin = path.join(root, "node_modules", ".bin",
  process.platform === "win32" ? "vite.cmd" : "vite");
if (!fs.existsSync(viteBin)) {
  console.log("提示 本机找不到 vite 可执行文件，跳过逐字节比对（指纹比对已通过）");
  process.exit(0);
}

const r = spawnSync(viteBin, ["build"], {
  cwd: root,
  shell: process.platform === "win32",
  stdio: ["ignore", "pipe", "pipe"],
  encoding: "utf8"
});

if (r.error || r.status !== 0) {
  // 依赖装得有问题（版本不匹配、原生绑定缺失）——不把它当成「源码不一致」
  const detail = (r.error ? r.error.message : (r.stderr || r.stdout || "")).split("\n")[0];
  console.log("提示 vite 跑不起来（" + detail + "），跳过逐字节比对（指纹比对已通过）");
  process.exit(0);
}

/* 逐字节比：先各自去掉首行指纹标记，再比正文。
 * 注意 Vite 在这台机器上产出的换行可能是 CRLF 或 LF，而仓库里那份是另一次
 * 构建写的；所以比较前统一归一化换行，只关心「内容是否一致」。 */
const norm = (s) => s.replace(STAMP_RE, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
const rebuilt = norm(fs.readFileSync(path.join(root, "dist", "index.html"), "utf8"));
const shippedBody = norm(shipped);

if (rebuilt === shippedBody) {
  console.log("OK   逐字节比对一致（重建结果与仓库里的 index.html 相同，" +
    Buffer.byteLength(shipped) + " 字节）");
  process.exit(0);
}

console.log("FAIL 重建结果与仓库里的 index.html 逐字节不一致");
console.log("     重建 " + Buffer.byteLength(rebuilt) + " 字节，仓库里 " + Buffer.byteLength(shippedBody) + " 字节");
console.log("     请跑 npm run build 并提交结果。");
process.exit(1);
