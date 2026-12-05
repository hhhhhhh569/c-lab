import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  // 源码树在 app/ 下（Vite 的 root），产物写回仓库根，
  // 让「双击 index.html」这条老路径继续成立。
  root: path.join(root, "app"),
  build: {
    outDir: path.join(root, "dist"),
    emptyOutDir: true,
    // 单文件内联：JS/CSS 全部塞回 index.html，产物自包含。
    assetsDir: "assets",
    cssCodeSplit: false
  },
  plugins: [viteSingleFile({ removeViteModuleLoader: true })],
  server: { open: true }
});
