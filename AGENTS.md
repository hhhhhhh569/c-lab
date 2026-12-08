# AGENTS.md — c-lab 交接约定

> 给接手的 AI / 未来的自己看。**先读完这一页再动手。**
> 最后更新：2026-12-08（新增「图遍历」页签：BFS/DFS + 邻接矩阵/邻接表）

## 一句话

C 语言与数据结构**练习**台：易错点对照 + 选择题自测 + 可单步播放的算法可视化。
线上 <https://hhhhhhh569.github.io/c-lab/>；产物是根目录自包含单文件 `index.html`，双击即用（`file://` 可跑，不依赖网络与本地服务器）。

## 架构

| 路径 | 职责 |
|---|---|
| `app/` | Vite 源码树：`index.html` 骨架、`styles.css`、`main.js` 装配、`core/` 纯函数、`ui/` 只碰 DOM、`data/` 数据装载 |
| `data/questions.json` | 题库，唯一数据源（加题只改这个） |
| `c-src/*.c` | 完整可编译的 C 源码，构建时注入页面并高亮 |
| `tools/` | 校验/发布脚本，**不参与产物指纹** |
| `dist/` | 构建中间产物（gitignore） |
| `index.html` | 构建产物，入库；**不要手改**，下次构建会覆盖 |

## 硬约束

1. **改 `app/` 或 `data/` 之后必须先 `npm run build` 再提交。** `verify.sh` 第一步是 `tools/check-build.mjs`，源码指纹或逐字节比对不一致会直接红灯报「忘了重建」。
2. **全站写 hash 只走 `app/ui/router.js`。** 任何面板都不得自己拼 hash 或直接改 `location.hash` / `history.*`；跳转一律产出 state 交给 router（`go` / `sync`）。这条有断言 + `stateRoundTrip` 往返校验锁着。
3. **提示词里的「本轮只做 X」指新增范围，不意味着裁剪已有功能。** 接手先核实现状；若 X 已存在、甚至已有 X+Y+Z，正确动作是在现有基础上补齐本轮该做的新东西，而不是把 Y、Z 从界面删掉。判断依据是「这个改动会不会减少用户当前能做的事」。
4. **删除或下架任何已上线功能，必须显式确认。** 不得因提示词歧义自行推断；真要收窄，先说清「这等于移除 A/B/C」，让用户选。
5. **读 CI / 日志证据用 `Invoke-WebRequest -OutFile`（或 `cmd /c "... > file"`）保存原始字节，不要用 `.Content`。** `.Content` 是已解码字符串，再 `WriteAllText` 会按 ANSI 回写，中文被「合法地」转成乱码。等价地：不要用 PowerShell 的 `Get-Content` / `Set-Content` 管道处理含非 ASCII 的文本。两条补充判据：
   - 乱码检测不能只看 U+FFFD（「合法乱码」的哨兵计数是 0）；要「ASCII 结构指标 + 一条已知中文串」**同时**命中才算解码正常。
   - 从 CI 日志取锚点要先剥掉每行前面的 ISO 时间戳（GitHub Actions 给每一行都加前缀）。

## 当前状态

- **已完成阶段**：P0 练习闭环 → P1 单文件拆分与构建链 → P2 可视化（链表 / KMP / 树 / C 陷阱 / 改错练习）→ P3 排序可视化（6 算法）→ **P4 图遍历可视化（BFS / DFS）**
- **当前 commit / CI**：**不在此处硬编码**——commit sha 与 run id 会因「提交这份文档」本身而过期。现查：
  ```bash
  git -C <repo> log -1 --oneline          # 或 GitHub API: /repos/hhhhhhh569/c-lab/commits?per_page=1
  # CI 结论：/repos/hhhhhhh569/c-lab/actions/runs?per_page=1 → status=completed 且 conclusion=success
  ```
  > 这里刻意**不留任何 sha / run id 快照**：只要写下它们，下一次提交就会让它们指向「上一版」，读的人反而要多一步去怀疑。取数一律走上面两条命令。
- **产物**：`index.html` 233764 字节，源码指纹 `0f2d9efad441bbbba692bfb2db8f7f90`（47 个参与构建的源文件）。此值与源码绑定，只要没改 `app/`、`data/`、`c-src/`、`package.json`、`vite.config.js` 就不会变，可用 `node tools/check-build.mjs` 复核。
- **排序页**：**6 种算法全部可用**——冒泡 / 简单选择 / 直接插入 / 快速 / 二路归并 / 堆排序。下拉 6 项、对比表 6 行，全部走同一套单步执行器（柱状图 + 伪代码当前行高亮 + 比较/交换写入计数 + hash 复原）
- **图页**：**BFS / DFS 两种遍历 + 邻接矩阵 / 邻接表两种表示法**。固定 6 结点图（边 `0-1,0-2,1-3,2-3,3-4,4-5`），坐标写死不做力导向；邻接点按编号升序访问、DFS 用递归 BFS 用队列，两条约定写在 `app/core/graph.js` 头部注释里并被断言锁死。BFS 从 0 出发 = `[0,1,2,3,4,5]`、DFS = `[0,1,3,2,4,5]`（精确到序列，不是「访问过」）。步骤数组每步带 当前结点/已访问序列/队列或递归栈/高亮边/伪代码行号；单步、自动播放（再点即暂停）、回到开头；矩阵与表的对应行/桶随当前结点高亮。hash 四字段 `gstart/galgo/grep/gstep` 全走 `router.go`，刷新可复原
- **E2E 基准**：`tools/e2e-baseline.json` 的 `minCases = 176`，实际跑出 **176** 条断言。只升不降，由 `tools/check-baseline.mjs` 守卫、`tools/test-baseline-guard.mjs` 反向验证；**双向比较**（低于基准红灯 / 高于基准只 `HINT` 不自动改）在 `tools/baseline.mjs`，由 `tools/test-baseline-gate.mjs` 跑真 E2E 反向验证
- **本轮注意**：基准已从仓库根迁到 `tools/`；根目录若再冒出 `e2e-baseline.json` 会被 `check-baseline.mjs` 直接判红（两份基准等于没有基准）
- **图页的三个断言口径**：① 访问序列必须**逐项精确比对**（`[0,1,2,3,4,5]` / `[0,1,3,2,4,5]`），不接受「访问过」这类模糊断言；② 除从 0 出发外，另有「从叶子 5 出发」与「7 结点含孤立点 6 号」两组用例（孤立点从它出发只能访问它自己，从 0 出发则永远到不了它）。改 `app/core/graph.js` 的遍历顺序或数据里的边，这几条会立刻红——它们就是用来锁「实现与注释一致」的；
  ③ 「两种表示法互斥显示」不能只查类名：`tools/e2e.mjs` 里查浏览器算出的 `getComputedStyle(...).display` 与 `offsetParent`，断言「恰好一个占版面」，并做过反向验证（临时移除隐藏逻辑 → 该组断言 5 条全红、`verdict=fail`；恢复后全绿）

## 已知环境差异（本机 vs CI）

| | 本机（Windows + WSL bash） | CI（ubuntu-latest） |
|---|---|---|
| `bash verify.sh` 的 E2E | **必然 `[SKIP]`** | **真跑** |
| 原因 | WSL 的 bash 里 `node` 是 Linux 版，看不到 Windows 盘符下的 Edge；反向调 `node.exe` 报 `Exec format error` | 下载 chromium，`CLAB_REQUIRE_E2E=1` 强制真跑 |
| 要验 E2E | 必须在 Windows 侧 `node tools/e2e.mjs` | 无需额外操作 |
| 根目录的 `CON` 文件 | **存在**（35 字节，内容 `Username for 'https://github.com': `）。**未跟踪**：`git ls-files CON` 空、`git cat-file -t HEAD:CON` 报 not exist、全新 clone 里也没有它。**已被 `.gitignore` 忽略**（`git check-ignore -v CON` 命中 `.gitignore` 里的规则），所以 `git status --porcelain` 里不再出现 `?? CON`，只在 `--ignored` 里以 `!! CON` 出现 | **不存在**（从未入库，CI 的 checkout 里没有这个文件，所以不影响 clone / 构建 / CI） |

**关于根目录的 `CON`**：Windows 把 `CON` 当成控制台设备名，所以正常读写这个路径会直接挂住（不是报错，是无限等待——实测 `head -c 100 CON` 会一直卡到超时）。要看内容必须用扩展路径前缀 `\\?\<绝对路径>\CON`：由此确认它是一行 `Username for 'https://github.com': `，是本机早前某次 `git push` 卡在凭据提示、输出被重定向到 `CON` 留下的残骸（`D:\c-lab\CON` 是同一份内容的另一处残留）。**它从未入库**（`git ls-files CON` 为空、`git cat-file -t HEAD:CON` 报 not exist、全新 clone 里没有），所以不影响 clone、构建与 CI。**处置：加进 `.gitignore`（连同类设备名 CON/PRN/AUX/NUL 一起），不删除**——它没有敏感内容、删了也无法阻止下次再被重定向出来，而忽略规则能让 `git status` 保持干净、同时留一条「这里为什么会有个 CON」的线索。

CI 的 E2E 有**逐条回显 + 断言数闸门**：日志里能看到每一行 `OK ...`，以及纯 ASCII 的 `SUMMARY cases=N fail=0 skip=0 gate=M verdict=pass`。本机的 `[SKIP]` 是合法分支，不是失败——不要为了「全绿」把校验关掉。

## 验证方式

```bash
bash verify.sh                # 全量：构建一致性 + 自包含 + C 编译 + 题库 + core + ui + node:test + summary-gate + baseline + baseline-guard + baseline-gate + E2E
node tools/e2e.mjs            # Windows 侧真跑 E2E（本机唯一能验 E2E 的方式）
node tools/test-baseline-gate.mjs   # 反向验证「低于基准红灯 / 高于基准只提示」（要真实浏览器）
npm run build                 # 改完 app/ 或 data/ 必须跑
node tools/check-build.mjs    # 只验产物是否等于重建结果
```

- **成功只报一行**（如 `verify.sh → ALL PASS` 或 `E2E 124 条全过`），不要把整篇日志贴给用户。
- **失败才贴失败行**：只贴 `FAIL` / `FAILURES` / 堆栈里定位所需的那几行，并说明是哪一步红的。
- 报「已上线」前至少确认三件：CI 三个 job success、`check-build` 逐字节一致、线上指纹与本地相同。

## 关键文件速查

| 想改什么 | 去哪 |
|---|---|
| 题库 / 知识点 / 章节 | `data/questions.json` |
| hash schema（有哪些字段、互斥规则） | `app/core/hash.js` |
| 跳转的唯一入口 | `app/ui/router.js` |
| 排序算法与伪代码行号 | `app/core/sortalgo.js`；UI 在 `app/ui/sort-panel.js` |
| 图遍历（BFS/DFS）与步骤数组 | `app/core/graph.js`；UI 在 `app/ui/graph-panel.js`；示例图数据在 `app/data/graph.js` |
| 诊断推荐规则表 | `app/core/recommend.js`（**窄规则必须排在宽规则之前**） |
| 间隔重复三档调度 | `app/core/srs.js` |
| 断言 | `tools/test-core.mjs`、`tools/test-ui.mjs`、`tools/unit/core.test.mjs`、`tools/e2e.mjs` |

## 会话管理

- **一个 P 阶段 = 一个新对话。** 阶段结束先更新本文件的「当前状态」，再开新对话。
- **若单轮上下文明显变长，或发现自己在重复强调同一条约束，立即提醒开新对话**——这通常说明上一轮的上下文已经在拖慢判断。
- 新对话开场只需要两样：**本文件路径 + 一行任务**。其余背景从本文件与 `README.md` 取，不必复述。
