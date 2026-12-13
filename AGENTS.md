# AGENTS.md — c-lab 交接约定

> 给接手的 AI / 未来的自己看。**先读完这一页再动手。**
> 最后更新：2026-12-13（P14：同一篇 Obsidian 笔记剩下 3 条 C 陷阱导入，陷阱 16 → 19；EXTRA_TOPIC_IDS 7 → 10；基准 371 → 383。P10–P13 见正文「当前状态」）

## 一句话

C 语言与数据结构**练习**台：易错点对照 + 选择题自测 + 可单步播放的算法可视化。
线上 <https://hhhhhhh569.github.io/c-lab/>；产物是根目录自包含单文件 `index.html`，双击即用（`file://` 可跑，不依赖网络与本地服务器）。

## 架构

| 路径 | 职责 |
|---|---|
| `app/` | Vite 源码树：`index.html` 骨架、`styles.css`、`main.js` 装配、`core/` 纯函数、`ui/` 只碰 DOM、`data/` 数据装载 |
| `data/questions.json` | 题库，唯一数据源（**加题/加知识点走 `tools/add-content.mjs`，不手改**） |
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

6. **外部生成的知识点条目（C 陷阱 / 题库 / 教材知识点）一律先过 `tools/add-content.mjs`，不手动改数据文件。**
   
   ```bash
   node tools/add-content.mjs <trap|question|topic> <file.json|file.mjs> [--dry-run]
   ```
   
   它会做三类 schema 校验（字段齐全、id 唯一且大于现有最大值、`question` 的 `topic` 必须存在于 `topics[].id`、`trap` 的 `topic` 必须是题库 t-id 或 `EXTRA_TOPIC_IDS` 里已登记的 `trap-xxx`、`trap.out` 每行必须 2 格），**失败逐条报原因、退出码非 0、一字节不写**；通过后只追加、不改写，写完回读自检、不过就回滚。
   
   为什么：手改数据文件最容易错的三件事（id 打错/重复、topic 指向不存在、字段少一个）都只会在 CI 里才红，而数据文件同时是构建输入，改错还连带产物指纹不一致。schema 定义与 `tools/check-questions.mjs`、`app/ui/traps.js` 的渲染要求逐条对齐，**没有新造字段**。
   
   两类内容的「关联规则」要单独记：`question.topic` 指向已有知识点（新知识点先导入 `topic` 再导题）；`trap.topic` 是「我的版本」笔记的关联键，题库没对应题的陷阱必须在 `app/core/notes.js` 的 `EXTRA_TOPIC_IDS` 里登记（工具只校验、不改源码），且同一 topic 只能有一条陷阱。
   
   对应的测试是 `tools/test-add-content.mjs`（`verify.sh` 里跑，108 条断言），末尾有一条守卫：**测试全程不得写进真仓库的 `data/questions.json` 与 `app/data/traps.js`**——`--root` 漏传就会污染真数据而测试还报绿，这条就是防线。

## 顺手修的规则

**发现与本轮任务无关的 bug 时，不要顺手改掉。** 按三步走：

1. **先报告**：说清三件事——现象（在哪个页面/哪条路径能看到）、根因（`git blame` 指到哪个 commit / 代码为什么错）、影响面（会误导谁、会不会影响本轮功能）。能复现的给一条最小复现，不要只说「我觉得有问题」。
2. **等确认**：用户点头再动。**不要**因为「改动很小」「反正测试是绿的」就自己决定修——第 4 条硬约束（下架/收窄功能要显式确认）的精神同样适用于「改动别人已经验收过的东西」。
3. **单独 commit**：修 bug 的 commit 只含这个 bug 的代码 + 对应断言 + 必要的文档，**不和功能内容混在一起**。理由是可回滚性：功能提交要能整体 revert 而不带走 bug 修复，反之亦然；混在一起时，`git log` 上看不出哪一行属于哪个意图，出问题也没法只回退一半。

边界（这几件事**不算**「无关 bug」，可以直接在本轮做）：

- 本轮改动自己引入的问题——那是返工，不是顺手修。
- 本轮功能暴露出的、直接挡住本轮验收的问题（例如新挂载点根本挂不上）——属于本轮任务的完成条件。
- 纯文档/注释错别字，且就在你这次要改的那几行里。

判不准时的默认动作是**报告而不是动手**：多问一句的成本，低于一次「用户以为没改的东西被改了」。

## 顺手修的记录：笔记代码块文字隐形（2026-12-13）

按上面的规则补记。这次是在做 P10（导入 4 条 C 陷阱）时发现的**既有 bug**，与陷阱内容无关。

**当时的实际做法与本规则有一处偏差，如实记下来**：修复确实单独成了 commit（`51af67f`，功能内容在 `fd5262b`，两者没混），但**没有先报告、没有等确认**——发现后直接就修了，事后才向用户说明并取得接受。「单独 commit」这一步做对了，「先报告 + 等确认」这两步没做，本规则就是为此立的。

- **bug 是什么**：笔记卡片（「我的版本」折叠区里保存的笔记）的代码块 `.notes-code-view` 文字与背景几乎同色，**代码一个字都看不见**，只剩一个空框。原因是 CSS 把深色**背景**变量当成了文字颜色：`background: var(--bg); color: var(--code);`，而 `--code: #0b0e13`、`--bg: #0e1014`——两者相对亮度比只有 **1.02 : 1**（WCAG 正常文字要求 ≥ 4.5 : 1）。
- **怎么发现的**：不是断言报的——所有既有断言只读 `textContent`，DOM 里有文本、条数也对，所以一直全绿。是做 P10 页面自查时**截图目视**发现的：笔记卡片出现一个空白框。随后用 `getComputedStyle` 读出实际颜色确认：`color: rgb(11,14,19)` / `background: rgb(14,16,20)`。`git blame` 定位到 `5bf2ef4`（2026-12-09 代码笔记第一阶段），说明它与本轮内容无关，已存在三天。
- **改了什么**：`app/styles.css` 的 `.notes-code-view` 一行——`background: var(--bg); color: var(--code);` → `background: var(--code); color: #cdd6e4;`。`#cdd6e4` 与全局 `pre code` 是同一个前景色，改完对比度 **13.2 : 1**。CSS 里留了注释说明为什么不能写 `var(--code)`。**没有改** `app/ui/notes-panel.js`（渲染逻辑本来就是对的，只是颜色选错）、没有改任何笔记数据结构或存储格式。
- **新增了什么对比度断言**：`tools/e2e.mjs` 第 23 节（陷阱挂载点那一段）里加了一条——取 `.trap-notes .notes-code-view` 的 `getComputedStyle`，把 `color` 与 `backgroundColor` 各自按 WCAG 公式（sRGB → 线性 → `0.2126R+0.7152G+0.0722B`）算相对亮度，再算 `(max+0.05)/(min+0.05)`，断言 **≥ 4.5**，失败时把实测的 `color/bg/ratio` 打进 `extra`。这条断言的要点是**算浏览器解析后的实际 RGB，不是查类名也不是查文本**——查文本正是当初放过这个 bug 的原因。基准因此从 334 → 335。

> 教训一句话：**「DOM 里有这段文字」不等于「用户看得见这段文字」**。凡是验收「某内容显示在页面上」，至少做一次真实截图目视；能被算法验的可读性（对比度、可见性、遮挡）就写成断言，别只查 `textContent`。

## 当前状态

- **已完成阶段**：P0 练习闭环 → P1 单文件拆分与构建链 → P2 可视化（链表 / KMP / 树 / C 陷阱 / 改错练习）→ P3 排序可视化（6 算法）→ P4 图遍历可视化（BFS / DFS）→ P5 图最短路可视化（Dijkstra）→ P6 代码笔记第一阶段（自测解析 + KMP 两处挂载点）→ P7 代码笔记第二阶段（C 陷阱 8 条全部挂载）→ P8 代码笔记第三阶段（全局笔记抽屉：聚合 / 搜索 / 统一导出导入 / 页签级跳转）→ **P9 内容导入工具（`tools/add-content.mjs`：trap/question/topic 三类校验与合并，C 陷阱 9 条）** → **P10 第二批内容（再导入 4 条 C 陷阱，共 13 条：`t09` 落空 / `t28` free 不置空 / `trap-string-literal` / `trap-integer-promotion`；EXTRA_TOPIC_IDS 5 → 7）** → **P11 顺手修（既有 CSS bug：笔记代码块文字隐形；基准 334 → 335；同时把「无关 bug 先报告、确认后单独 commit」写成本节规则）** → **P12 视频式开场文案（链表 / 排序 / 图 / KMP 四页签）+ 顺序表 vs 链表并排对比视图（基准 335 → 359）** → **P13 从 Obsidian 笔记导入 3 条 C 陷阱（陷阱 13 → 16：`t25` 定义处 `*` vs 使用处 `*` / `t26` int* 与 float* 基类型 / `t20` 只换形参的 swap；topic 全部复用题库 t-id，未动 `EXTRA_TOPIC_IDS`；基准 359 → 371）** → **P14 同一篇笔记剩下 3 条坑（陷阱 16 → 19：`trap-wild-pointer` 野指针未初始化 / `trap-int-as-address` 整数当地址 / `trap-pointer-decl-type` 漏写基类型；EXTRA_TOPIC_IDS 7 → 10 且经用户**先确认清单**后改；基准 371 → 383）**
- **当前 commit / CI**：**不在此处硬编码**——commit sha 与 run id 会因「提交这份文档」本身而过期。现查：
  ```bash
  git -C <repo> log -1 --oneline          # 或 GitHub API: /repos/hhhhhhh569/c-lab/commits?per_page=1
  # CI 结论：/repos/hhhhhhh569/c-lab/actions/runs?per_page=1 → status=completed 且 conclusion=success
  ```
  > 这里刻意**不留任何 sha / run id 快照**：只要写下它们，下一次提交就会让它们指向「上一版」，读的人反而要多一步去怀疑。取数一律走上面两条命令。
- **产物**：`index.html` 300592 字节，源码指纹 `de1905a1b4ef21ef47a1cc15844b285c`（51 个参与构建的源文件）。此值与源码绑定，只要没改 `app/`、`data/`、`c-src/`、`package.json`、`vite.config.js` 就不会变，可用 `node tools/check-build.mjs` 复核。
- **排序页**：**6 种算法全部可用**——冒泡 / 简单选择 / 直接插入 / 快速 / 二路归并 / 堆排序。下拉 6 项、对比表 6 行，全部走同一套单步执行器（柱状图 + 伪代码当前行高亮 + 比较/交换写入计数 + hash 复原）
- **图页**：**三种算法（BFS / DFS / Dijkstra）+ 邻接矩阵 / 邻接表两种表示法**，三种算法**共用同一套执行器**（同一个步骤数组、同一组单步/自动/暂停按钮、同一个伪代码高亮区）——不是给 Dijkstra 另起一套播放器。固定 6 结点图（边 `0-1,0-2,1-3,2-3,3-4,4-5`，本轮明确**未改**），坐标写死不做力导向；邻接点按编号升序访问、DFS 用递归 BFS 用队列，两条约定写在 `app/core/graph.js` 头部注释里并被断言锁死。BFS 从 0 出发 = `[0,1,2,3,4,5]`、DFS = `[0,1,3,2,4,5]`（精确到序列，不是「访问过」）。Dijkstra 的边权在 `app/data/graph.js` 的 `weights`（`0-1=4,0-2=10,1-3=5,2-3=1,3-4=3,4-5=1`，无向；权重表里的 `1-2=2` 因示例图没有这条边而未落地）；从 0 出发 **dist=`[0,4,10,9,12,13]`、pred=`[-1,0,0,1,3,4]`、路径 `0→1→3→4→5`**。步骤数组每步带 当前结点/已访问(或已确定)序列/队列或递归栈/高亮边/伪代码行号，Dijkstra 另带 `settled/dist/pred`；单步、自动播放（再点即暂停）、回到开头；矩阵与表的对应行/桶随当前结点高亮；Dijkstra 下结点旁实时显示 dist、边中点显示权重、正在松弛的边高亮。hash 四字段 `gstart/galgo/grep/gstep` 全走 `router.go`，刷新可复原（`galgo=dijkstra` 是合法深链）
- **E2E 基准**：`tools/e2e-baseline.json` 的 `minCases = 383`，实际跑出 **383** 条断言（P14 新增 12 条：第四批 3 条陷阱各 4 条——`data-topic` 有且只有一条 / 能展开 / 结果表行数 / 正文含关键结论；P13 新增 12 条、P12 新增 24 条见下条）。只升不降，由 `tools/check-baseline.mjs` 守卫、`tools/test-baseline-guard.mjs` 反向验证；**双向比较**（低于基准红灯 / 高于基准只 `HINT` 不自动改）在 `tools/baseline.mjs`，由 `tools/test-baseline-gate.mjs` 跑真 E2E 反向验证
- **P12 视频式开场文案 + 对比视图（本轮）**：四个可视化页签（链表 / 排序 / 图 / KMP）标题下方各一段 `.intro-lead`，写在 `app/index.html` 里，内容 = 痛点 + 具体生活类比（如链表「只写值和下一张纸条在哪的小纸条」、KMP「失配时告诉你往哪跳的小抄」），刻意不用「简单/容易」这类空话；纯展示、不写 hash、不碰执行器/步骤数组，CSS 只加 `.intro-lead` 一条规则。**「看得见」按 AGENTS.md 的教训写成断言**：E2E 读 `getComputedStyle` 算真实 RGB 的 WCAG 对比度 ≥ 4.5 并检查非零尺寸/非 none（沿用 P11 笔记代码块那条的做法，本机模型读不了图所以走算法验而非截图目视）。对比视图挂在 `#cmpCard`，左 `#cmpArrCells`（顺序表挪格）右 `#cmpLinkNodes`（链表改箭头），由 `app/core/list.js` 新增纯函数 `compareHeadInsertOp()` 的**同一个步骤数组**驱动——每步同时带 `arr` 与 `nodes/arrows/head`，所以左右同步与步数一致是数据性质而非两份计时器；UI 复用 `makePlayer`（第三个实例），不写 hash（纯演示）、不新增动画框架。`app/ui/router.js` 与 `app/core/hash.js` 本轮零改动
- **P13 从 Obsidian 笔记导入（本轮）**：来源是用户本地 vault `D:\DSH知识库\程序设计基础C语言\99_错题与杂项\C语言常见错误与坑.md`（本会话**没有 Obsidian MCP 工具**，只有 misterdownloadmanager/snowluma/snowluma-host/web-search-safe，所以笔记是靠文件系统读的；vault 里 18 篇 .md 已枚举）。该笔记 6 条指针坑，本轮取 3 条（受「≤3 条/批」上限）：`t25`（定义处 `*` 是类型的一部分 / 使用处 `*` 才是解引用）、`t26`（`float *p = &a` 基类型不匹配）、`t20`（只交换形参的 swap，调用方不变）。清洗口径：删双链 `[[...]]`、`#标签`、`> 出处：` 引用块、`## 待补充` 占位段与 emoji；`**加粗**`→`<b>`、`` `代码` ``→`<code>`。**原文只有 bad 片段和散文式「正确：……」**，good/out/note 是补写的，且 `out` 每一格都用 gcc 16.2.0 `-Wall -Wextra -std=c11` 实跑核对过（`c-src/traps.c` 新增第 12–14 节与对应 assert：`f_bits == 0x3F800000`、`i_bits == 0x00000001`、`int_as_float` 落在 `(0, 1e-40)`、坏 swap 后 `sx==1&&sy==2`、好 swap 后 `sx==2&&sy==1`）。**实测差异**：原文说 `float *p = &a` 只是「VC++ 警告」，gcc 16 下是 **error**（`-Wincompatible-pointer-types` 自 gcc 14 起默认 error），按实测写进 why/out。三条 topic 都复用题库已有 t-id，**没有动 `EXTRA_TOPIC_IDS`**。剩余 3 条坑（野指针未初始化 / 整数当地址赋给指针 / 定义漏写基类型）留待下一批，届时若要新增 `trap-*` 专用 id 需**先贴清单与知识点解释给用户确认**再改 `notes.js` 源码。
- **P14 同一篇笔记剩下 3 条坑（本轮）**：把 P13 留的 3 条做完了。`trap-wild-pointer`（局部指针未初始化就解引用）、`trap-int-as-address`（整数不能赋给指针；强转骗过编译器后地址依然非法）、`trap-pointer-decl-type`（`*pointer_1;` 不是定义，文件作用域报 `type defaults to 'int'`、函数体内报 `undeclared`）。这三个知识点题库 48 个 t-id 里**没有对应题**（最接近的 `t29` 是「返回局部数组地址」= 悬空指针，与野指针语义不同，不能复用），所以按约定**先贴 id 清单与知识点解释给用户确认**，得到同意后才改 `app/core/notes.js` 的 `EXTRA_TOPIC_IDS`（7 → 10），并同步改了 `tools/test-core.mjs` 与 `tools/test-add-content.mjs` 里写死「7 条」的两处断言——不改就会红。`c-src/traps.c` 新增第 15–17 节与 assert（`wp_ok==&wp_a`、`wp_a==100`、`wp_null==NULL`、`ap==&ia2`、`*ap==7`、`dp1==&da&&dp2==&da&&dp3==&db`、`dp2!=dp3`），**故意不执行** `*wp = 100` 与 `*(int*)100 = 1`（前者 UB、后者必崩 0xC0000005），只写成注释说明，并单独实测记录：本机未初始化指针这次读到 `0x00007ff690d8e048` 且**没崩**（正是它危险的地方）、`(int*)100` 零警告编译通过但运行必崩——两点都写进了 out 表。E2E 加 12 条断言，基准 371 → 383。
- **代码笔记第一阶段**：`app/core/notes.js`（纯函数，`clab.notes.v1` 单 key 整包 JSON，写入失败抛错不吞）、`app/ui/notes-panel.js`（公共折叠组件，各挂载点只调一行）。两个挂载点：自测每题解析下（`topic=q.topic`、`mountId=quiz-explain`）与 KMP 串格下方（`topic=t41`、`mountId=kmp-str`）。关联键复用题库 t-id；存储全站共用一个 `createNotes` 实例（`window.__clab.notes`）。导出走 `Blob + URL.createObjectURL + <a download>`——**实测 file:// 下必须由真实点击触发**；页面加载时脚本自动 click 不产生 download 事件。导入校验 schemaVersion/字段/topic，重复 id 按 updatedAt 取新、非法 topic 进 rejected 并显示原因；**导入是两段式**——`notesApi.importNotes(json)` 只返回预览 `{merged, rejected}` 不写盘，UI 展示合并/拒绝摘要，用户点「确认导入」才 `saveNotes(merged)`（误点导入不会覆盖已有笔记）。配额满：`saveNotes` 抛错、UI 显示可见提示、已有笔记整包不动（E2E 用字节级写满实测）。
- **代码笔记第二阶段**：C 陷阱 8 条全部挂上「我的版本」（**P9 起共 9 条，P10 起共 13 条，P13 起共 16 条，P14 起共 19 条**）。`app/ui/traps.js` 的 `trapBody(t, notes)` 在「记忆点」之后追加 `.trap-notes` 容器并调 `mountNotesPanel(host, {topic, mountId: MOUNT_IDS.TRAP, title}, api)`——第三处挂载点只有这一个实例，`initTraps({notes})` 由 `main.js` 注入 `{api: notesModel, mount: mountNotesPanel}`。**`trapBody` 是唯一渲染入口**（陷阱专题页 `#panel-traps` 与搜索命中 `#panel-traps` 都走它，首页 pitfalls 是另一套 `PITFALLS` 数据 + `initPitfalls`，与 `TRAPS` 无关，没有被漏掉的第二处）。`mountId` 常量 `'trap'` 加在 `app/core/notes.js` 的 `MOUNT_IDS.TRAP`。关联键在 `app/data/traps.js` 每条加 `topic` 字段：复用题库 t-id 的 9 条（结构体对齐 `t31`、数组退化 `t21`、`i++`/`++i` 求值 `t05`、整除取余 `t06`、switch 穿透 `t09`、free 不置空 `t28`、P13 的 `t25`/`t26`/`t20`），题库里没有对应题的 10 条用 `app/core/notes.js` 的 `EXTRA_TOPIC_IDS` 白名单（`trap-unsigned-overflow` / `trap-sign-compare` / `trap-short-circuit` / `trap-macro-parens` / `trap-malloc-check` / `trap-string-literal` / `trap-integer-promotion` / P14 的 `trap-wild-pointer` / `trap-int-as-address` / `trap-pointer-decl-type`）。`validateNote` 的 topic 校验改成「题库 t-id **或** EXTRA_TOPIC_IDS」，`bank=null`（读旧数据）照旧不校验。`<details>` 折叠态不写 hash；`.pit` 上有 `data-topic` 供 E2E 稳定定位（标题会改，topic 不会）。
- **代码笔记第三阶段（本轮）**：全局笔记抽屉「A 薄壳」。新增 `app/ui/notes-drawer.js`（读 / 搜 / 聚合 / 统一导出导入 / 页签级跳转，**不做编辑**）、`app/ui/notes-transfer.js`（导出与「预览→确认」导入的公共流程，内联折叠区与抽屉共用同一份实现，所以两边导出的 JSON **逐条相同**，E2E 实际下载两次比对）。聚合与搜索是**纯函数**，在 `app/core/notes.js` 里加了 `groupNotes(notes, by)`（按 `topic` / `mountId` 分组；组按 key 升序、组内按 `updatedAt` 倒序；用普通字符串比较而非 `localeCompare`——ISO 字典序即时间序，`localeCompare` 依赖 locale 会让本机与 CI 排出不同顺序）与 `searchNotes(notes, query)`（`title/code/topic/mountId` 包含匹配、大小写不敏感、空查询返回全量副本）。入口按钮 `#notesEntry` 与容器 `#notesDrawer` 都在**所有 `#panel-*` 之外**（`app/index.html` 页签栏正下方），也不在 `<nav class="tabs">` 内——否则要么被 `tabs.show()` 的 `hidden` 跟着藏掉，要么被 `initTabs` 当成第 13 个页签接管点击。抽屉开合**不写 hash**（不是路由状态），跳转仍然只有 `navigate(state) → router.go` 一条路；**`app/ui/router.js` 与 `app/core/hash.js` 本轮零改动**。跳转只到页签级：自测用既有 `quizStateForTopic`（`panel/topic/mode`），KMP/陷阱用裸 `tabState`；落点后沿祖先链把 `.pit` 的 `.open` 与 `<details>.open` 都打开，再 `scrollIntoView`，否则会滚到 `display:none` 的元素上。**行为变更**：各锚点不再重复「还没导出过」警告（原来自测每题、陷阱每条各喊一遍），锚点只保留事实性的「上次导出：X」+ 导出按钮；警告现在**只在抽屉里出现一份**，E2E 有反向断言（锚点下有笔记且从未导出时，锚点内不得出现该警告）。`main.js` 里 `notesHooks.mount` 包了一层 `onChange`（**链式调用**，不覆盖调用方自己的），让入口计数、抽屉列表与内联写入三处同步；`syncNotesCount` 有重入保护 `syncingNotes`，因为抽屉 `refresh` 会回调 `onChange`。
- **本轮的一个坑（已写进代码注释）**：E2E 造数据时只 `localStorage.clear()` 不够——内存里的 `createNotes` 模型还留着上一条，`addNote` 是「原数组 + 新条目」整包写回，于是 5 条会变成 8 条。必须先 `window.__clab.notes.loadNotes()` 让模型对齐存储，再写。同理，抽屉开合是 toggle 语义，E2E 里要点入口按钮必须**先查状态**（`ensureDrawer` 助手），否则「已经开着再点一次」就变成关闭，后面一片假红。
- **内容导入工具（P9，本轮）**：`tools/add-content.mjs`。`node tools/add-content.mjs <trap|question|topic> <file.json|file.mjs> [--dry-run]`。
  - **校验口径与现有校验器同源**：`question` 的字段/`options`(4)/`answer`(0~3)/`explain`(≥30 字)/`whyNot`(4 项、正确位空串、其余各 ≥8 字) 与 `tools/check-questions.mjs` 逐条对齐；`topic` 的 `chapter` 必须命中 `meta.chapters`；`trap` 的 `out` 每行必须 2 格（`app/ui/traps.js` 的 `trapBody` 里 `row.length !== 2` 会抛错）。**没有新造字段**。
  - **两类关联规则**：`question.topic` 必须在 `topics[].id` 里；`trap.topic` 必须是题库 t-id 或 `EXTRA_TOPIC_IDS` 已登记的 `trap-xxx`，且**同一 topic 只能挂一条陷阱**（否则「我的版本」笔记抽屉会裂开）。新陷阱在题库没对应题、白名单也没登记时，工具**只报错不改 `notes.js`**——那是源码不是数据。
  - **只追加不改写**：`mergeTraps` 只动文件结尾（旧末条补一个逗号 + 新条目），`mergeBankJson` 先校验现有文件就是 `JSON.stringify(data, null, 2) + "\n"`，被手工重排过就**拒绝重写**而不是把几百行 diff 拉开。id 必须大于当前最大值（保持 tNN/qNN 升序）。
  - **写完回读自检、失败回滚**：`trap` 用真实 ESM import 读回、`question`/`topic` 用 JSON.parse，比条数与末条内容；`question` 还额外跑 `tools/check-questions.mjs`（仅 `--root` 是真仓库时）。任何一步不过就把原字节写回。
  - **测试 `tools/test-add-content.mjs`**（`verify.sh` 里跑，108 条断言）：纯函数层（格式生成/校验）+ CLI 层（在 `--root` 指向的临时仓库副本上真跑）。**临时目录放仓库内 `.tmpwork/`**，因为本机 `%TEMP%` 可能 EPERM（见 TMPDIR 陷阱那节）。末尾有守卫断言「测试全程不得写进真仓库的 data 文件」——开发时漏传过一次 `--root`，把测试条目写进了真 `traps.js`，守卫就是为此加的。
  - **端到端演示（真实内容，不是占位）**：导入的第 9 条陷阱 `整数的 / 和 % 是向零截断，不是向下取整`（`topic: t06`）。`c-src/traps.c` 同步加了 `-7/2 == -3`、`-7%2 == -1`、`7/-2 == -3`、`7%-2 == 1`、`(long long)INT_MIN/-1 == 2147483648` 五条 assert（gcc 实跑、零警告），E2E 侧断言这条在页面上可定位/可展开/结果表 5 行/含「向零截断」。
  - **第二批（P10）4 条**：`t09` switch 落空（6 行 out）、`t28` free 不置空（5 行）、`trap-string-literal` 字符串字面量只读（6 行）、`trap-integer-promotion` 整数提升（7 行）。`c-src/traps.c` 同步加了 `grade(95)=="A B C D "`、`grade(85)=="B C D "`、`grade(55)=="D "`、`free 后 p==NULL 为 0`、`sizeof("abc")==4`、`strlen("abc")==3`、`sizeof(lit_arr)==4`、`sizeof(lit_ptr)==8`、`uc_plus==256`、`sizeof(uc+1)==sizeof(int)`、`uc_wrapped==0`、`inv==-16`、`inv_masked==240`、`us_plus==65536` 等 assert。同时新增 2 处 `#pragma GCC diagnostic ignored`（`-Wimplicit-fallthrough`、`-Wuse-after-free`），与原有的 `-Wsign-compare` / `-Walloc-size-larger-than=` 一起构成「故意演示警告」的 4 处局部抑制，每处都写了注释。**demo 里故意不执行 `lit_ptr[0]='x'`**——那会直接杀掉测试二进制，只写成注释说明它是 UB。
  - **E2E 里的陷阱条数不再写死 8**：`tools/e2e.mjs` 改为从 `app/data/traps.js` 读 `TRAP_COUNT`。加内容时零改 E2E，避免「加一条内容 = 顺手改断言」而把数字改错。
- **本轮注意**：基准已从仓库根迁到 `tools/`；根目录若再冒出 `e2e-baseline.json` 会被 `check-baseline.mjs` 直接判红（两份基准等于没有基准）
- **图页的三个断言口径**：① 访问序列必须**逐项精确比对**（`[0,1,2,3,4,5]` / `[0,1,3,2,4,5]`），不接受「访问过」这类模糊断言；② 除从 0 出发外，另有「从叶子 5 出发」与「7 结点含孤立点 6 号」两组用例（孤立点从它出发只能访问它自己，从 0 出发则永远到不了它）。改 `app/core/graph.js` 的遍历顺序或数据里的边，这几条会立刻红——它们就是用来锁「实现与注释一致」的；
  ③ 「两种表示法互斥显示」不能只查类名：`tools/e2e.mjs` 里查浏览器算出的 `getComputedStyle(...).display` 与 `offsetParent`，断言「恰好一个占版面」，并做过反向验证（临时移除隐藏逻辑 → 该组断言 5 条全红、`verdict=fail`；恢复后全绿）
- **Dijkstra 的四条断言口径**：① 结果必须是**字面量**——dist `[0,4,10,9,12,13]`、pred `[-1,0,0,1,3,4]`、0→5 路径 `[0,1,3,4,5]`，不是「跑一遍看看」；② 必须证明**中途真的发生过松弛**（`保持-1` 这类空断言不算）：断言 `1-3` 那一步把 `dist[3]` 从 `∞` 改成 `9`（不是 `0-2-3` 的 11）、`3-4` 把 `dist[4]` 改成 `12`；③ **「相等不更新」单独一条**：确定 3 后松弛 `3-2`，`9+1=10` 与 `dist[2]=10` 相等 → `updated=false` 且 `pred[2]` 保持 0（把 `<` 写成 `<=` 会当场红）；④ **不可达用例**：7 结点含孤立点 6 时 `dist[6]=Infinity`、`pred[6]=-1`、**不进入已确定集合**（教科书版会把剩下的 ∞ 结点也「取最小」取出来）。E2E 侧另有「逐帧 dist 对账」「中途出现 dist[3]=9 的那一帧」「刷新/深链复原」「切回 BFS 后读数收起且老功能仍在」

## 已知环境差异（本机 vs CI）

| | 本机（Windows + WSL bash） | CI（ubuntu-latest） |
|---|---|---|
| `bash verify.sh` 的 E2E | **必然 `[SKIP]`** | **真跑** |
| 原因 | WSL 的 bash 里 `node` 是 Linux 版，看不到 Windows 盘符下的 Edge；反向调 `node.exe` 报 `Exec format error` | 下载 chromium，`CLAB_REQUIRE_E2E=1` 强制真跑 |
| 要验 E2E | 必须在 Windows 侧 `node tools/e2e.mjs` | 无需额外操作 |
| 根目录的 `CON` | 仓库根 `CON` 为 **35 字节普通文件（非字符设备）**；`ls -la` 显示 `crw-rw-rw- ... 0` 是 **Windows 设备名解析假象**，真实元数据需用 `\\?\` 前缀读取。已加入 `.gitignore`，**未跟踪**，不影响构建 / CI / clone | **不存在**（从未入库，CI 的 checkout 里没有这个文件） |
| `file://` 下 `<a download>` 的触发方式 | **脚本自动 `click()` 不触发下载**——Edge headless 与 headed 均实测如此（blob: 与 data: 都试过）；必须由**真实用户点击**按钮才产生 download 事件。代码笔记的导出按钮与 E2E 都按真实点击做 | 同上（`<a download>` 本身行为一致，脚本自动点击同样不可靠）；E2E 必须用 `page.click()` 真实点击并 `waitForEvent("download")` |

**关于根目录的 `CON`**：Windows 把 `CON` 当控制台设备名，所以**直接用 `ls` / `cat` / `Get-Item` 访问这个路径会被设备名劫持**——`ls -la` 报的是设备属性（`crw-rw-rw- ... 0`，看着像 0 字节字符设备），`cat`/`head` 则会一直阻塞到超时。**这不是文件损坏，是路径解析**：要拿真实元数据和内容，必须用扩展路径前缀 `\\?\<绝对路径>\CON`（实测由此得到：35 字节、普通文件、内容一行 `Username for 'https://github.com': `）。成因是本机早前某次 `git push` 卡在交互式凭据提示时，输出被重定向到了 `CON`（`D:\c-lab\CON` 是同一份内容的另一处残留）。**处置：先加进 `.gitignore`（连同类设备名 `CON/PRN/AUX/NUL` 一起，防止下次再被重定向生成时污染 `git status`），随后用 `\\?\` 前缀把这个 35 字节删掉**——它只是一句固定提示语，不含用户名/密码/token，没有保留价值；而留着它反而会让每一次按名字访问的工具都被设备名劫持（读挂住、或读到控制台而不是文件）。删掉文件、保留忽略规则：规则防复发，文件不留隐患。它从未入库，所以删除不影响 clone / 构建 / CI。

CI 的 E2E 有**逐条回显 + 断言数闸门**：日志里能看到每一行 `OK ...`，以及纯 ASCII 的 `SUMMARY cases=N fail=0 skip=0 gate=M verdict=pass`。本机的 `[SKIP]` 是合法分支，不是失败——不要为了「全绿」把校验关掉。

### CI 配置（2026-12-08 优化，`build-and-deploy.yml`）

- **concurrency**：`group: ${{ github.workflow }}-${{ github.ref }}` + `cancel-in-progress: true`。连续 push 只跑最新一次，旧 run 直接 `cancelled`，不再排队。实测：push `f741bbb` 时，前一次 run 在 41 秒后被取消。
- **paths-ignore**：只有 `'*.md'`（根目录）与 `'LICENSE'`。**不要改成 `'**/*.md'`**——指纹对 `app/core`、`c-src` 等目录是递归且不按扩展名过滤的，`app/core/notes.md` 这类文件**会**进指纹；用 `**/*.md` 会制造「改了被指纹的文件却不跑 CI」的盲区。文档与源码混在同一个 push 里时不会跳过（需全部命中才跳过）。
- **缓存**：`setup-node` 的 `cache: npm` 覆盖 `node_modules`（约 21 MB）；`actions/cache` 单独缓 `~/.cache/ms-playwright`（约 325 MiB）。浏览器缓存的 key 用**从 `package-lock.json` 读出的 playwright-core 精确版本**，**不用 lock 文件哈希**——完整版 playwright 是 `--no-save` 现装的、不在 lock 里，lock 不变时它仍可能升版并要求另一个 chromium 修订号，lock 哈希会「命中」错的目录。缓存的收益只在下浏览器那一段：实测下载 8s → 0s；`--with-deps` 的 apt 段（3–78s，随镜像速度波动）不受缓存影响，必须保留，否则缺系统库会变成随机红。
- **分支限定**：只有 `deploy` 限 `main`。`verify` / `build` **不限**——PR 也要过全量校验与逐字节产物比对，收窄到 main 等于让 PR 合并前不受任何检查。
- 三个 job 在 `github.com/hhhhhhh569/c-lab/actions` 里看；断言数闸门现为 `383`。

### 本机跑 `verify.sh` 的 TMPDIR 陷阱（2026-12-08 记）

本会话里 `%TEMP%`（`C:\Users\qwe\AppData\Local\Temp`）对进程**不可写**时，会出现一串**看起来像代码坏了**的假红，实际全是临时目录权限：

- `gcc` 报 `Cannot create temporary file in ...: Permission denied` → 六个 C 文件全 `[COMPILE FAIL]`
- Playwright 报 `EPERM: operation not permitted, mkdtemp '...\Temp\playwright-artifacts-XXXXXX'` → E2E 连带 `baseline-gate` 全红

绕过（不要改仓库里任何脚本）：把临时目录指到仓库内可写路径，**用 Windows 正斜杠或反斜杠写法**，不要用 `/c/...`（MSYS 会把它拼成 `C:\c\...` 而报 `No such file or directory`）：

```bash
mkdir -p .tmpwork/tmp
env TMPDIR='C:/Users/qwe/.dsh/projects/c-lab/.tmpwork/tmp' \
    TMP='C:/Users/qwe/.dsh/projects/c-lab/.tmpwork/tmp' \
    TEMP='C:/Users/qwe/.dsh/projects/c-lab/.tmpwork/tmp' \
    bash verify.sh
```

`.tmpwork/` 已在 `.gitignore` 里。**判断是「环境假红」而不是「代码真红」的方法**：`gcc` 单独编译同一个文件成功，但 `verify.sh` 里六个全挂在同一句 `Cannot create temporary file`。

### 本机 git 环境（2026-12-08 记）

- **本地 `.git` 曾被误移**（用户迁移操作所致），已重建并用 `git fetch --unshallow` 补全至 **67 提交**（非浅克隆）；当前 `HEAD == origin/main == e339688`。
- **本会话用的 `git.exe` 是 niugit，不是 `D:\Git`**：`command -v git` → `.../winuxcmd/usr/bin/git.exe`，exec-path 在 `.../winuxcmd/opt/niugit/mingw64/libexec/git-core`。**它读的 system config 是 `.../winuxcmd/opt/niugit/etc/gitconfig`，其中没有 `credential.helper`**（全文只有 `[http] sslBackend = schannel`）。`D:\Git\etc\gitconfig` 里的 `helper = manager` 对这套 git **无效**——`manager` / `manager-core` 在它的 exec-path 里没有对应可执行文件（那里只有 `git-credential-wincred.exe`），所以别名解析失败。
- **解决办法：本仓库 local 配置 `credential.helper = wincred`**。`wincred` 是 niugit 自带的 helper，不依赖外部绝对路径，`git credential fill` 与 `push --dry-run` 均实测通过。**不要再"删掉 local 配置靠 system 层回落"**——这条 git 的 system 层没有可回落的 helper。
- **不动 niugit 的 system config**：改它会影响这台机器上所有 DSH 会话，超出本仓库范围。要一劳永逸应由 DSH 侧决定（例如统一改用 `D:\Git` 那套 git）。
- **`wincred` 不会弹窗刷新 token**；token 过期时表现为 `fatal: Authentication failed`，此时**临时**用一次性覆盖（不写配置）：

  ```bash
  git -c credential.helper='D:/Git/mingw64/bin/git-credential-manager.exe' push origin main
  ```

  注意 GCM 用 `D:/` 正斜杠写法、**不要加 `!` 前缀**（纯路径不需要 shell 执行）。

- **`github.com` 连不上时（2026-12-12 首记，2026-12-13 修订）**：表现为 `git push` 报 `fatal: unable to access ...: Recv failure: Connection was reset` 或 `Failed to connect to github.com:443 after N ms`，而 **`api.github.com` 通常仍正常**（`curl https://api.github.com/` 返回 200）。**两种成因都要先分清**：
  - **解析错**：`nslookup github.com` 给出的 IP 不可达（2026-12-12 那次解析到 `20.247.166.64`）。
  - **解析对但 IP 不通**：2026-12-13 那次 `nslookup` 解析到 `20.205.243.166`（看起来正常），但 `curl --resolve github.com:443:20.205.243.166 https://github.com/` 8 秒超时返回 `000`——**DNS 没错，是这条 A 记录指向的那个 IP 本身现在不可达**。

  ⚠️ **固定 IP 会过期，不要照抄**，而且过期得很快——实测三连：
  - `20.205.243.166`：2026-12-12 实测可用 → 2026-12-13 16:4x 已超时（`000`）。
  - `20.27.177.113`：2026-12-13 17:5x 正是靠它推上去的 → **同一天 18:2x 再探已连续两次超时（`000`）**，间隔不到一小时。
  - `140.82.121.3`：12-13 两次探测均 `200`（2s 左右），但**不要因此就把它当永久值**。

  还有一条判据：**「返回 200 但耗时贴着 `--max-time` 上限」= 边缘可用，不能算通**。上面第一次探测 `20.27.177.113` 打出 `200 8.001390s`（上限正好 8s），一小时后即彻底不通——所以挑候选时要按**耗时排序**，优先 2 秒级的，别只看 `http_code`。本文**不给出「永久可用 IP」**：写死任何一个，下次都可能把读的人带进同一个坑。

  **策略：现场探测，用当前通的那个，不要写死。** 先探再推：

  ```bash
  # 1) 候选 = 当前 DNS 解析结果 + 几个 GitHub 常见段（按需增删，不要当成固定值）
  IP=$(nslookup github.com 2>/dev/null | awk '/^Address: /{print $2}' | tail -1)
  for ip in "$IP" 140.82.121.3 20.27.177.113 140.82.113.3; do
      printf "%-16s " "$ip"
      curl -s -o /dev/null -w "%{http_code} %{time_total}s\n" --max-time 8 \
           --resolve github.com:443:$ip https://github.com/
  done
  # 2) 挑返回 200 且**耗时最短**的那个，代入下面这条命令
  git -c http.curloptResolve=github.com:443:<可用IP> push origin main
  ```

  `http.curloptResolve` 直接传给底层 libcurl，优先于 DNS；实测这个版本 git（`2.56.0.windows.4.niugit`）支持它。也可以先 `git -c http.curloptResolve=... ls-remote origin HEAD` 验通再推。

  **硬约定**：① 不要把任何 IP 写进仓库 remote、`.git/config` 或系统 `hosts`——IP 会变，改 hosts 还会影响整台机器上所有项目；② 不要把「这次探到的 IP」当成结论写进文档当永久依赖，只能记成「某日某 IP 曾可用」；③ 推送成功后如果发现文档里的候选 IP 又失效了，顺手把那一行换成当次探测的命令（**而不只是换一个新 IP**），免得下一个人再踩。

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
| 新增陷阱 / 题目 / 知识点 | `tools/add-content.mjs`（校验 + 只追加合并，`--dry-run` 只看不写）；测试在 `tools/test-add-content.mjs` |
| hash schema（有哪些字段、互斥规则） | `app/core/hash.js` |
| 跳转的唯一入口 | `app/ui/router.js` |
| 排序算法与伪代码行号 | `app/core/sortalgo.js`；UI 在 `app/ui/sort-panel.js` |
| 图遍历（BFS/DFS）与最短路（Dijkstra）、步骤数组 | `app/core/graph.js`；UI 在 `app/ui/graph-panel.js`；示例图数据与边权在 `app/data/graph.js` |
| 诊断推荐规则表 | `app/core/recommend.js`（**窄规则必须排在宽规则之前**） |
| 间隔重复三档调度 | `app/core/srs.js` |
| 代码笔记（纯函数 / 公共折叠组件） | `app/core/notes.js`（`MOUNT_IDS`、`EXTRA_TOPIC_IDS`、`groupNotes`、`searchNotes`）；内联折叠区 UI 在 `app/ui/notes-panel.js`；三个挂载点：`app/ui/quiz.js`（quiz-explain）、`app/index.html#kmpNotes`（kmp-str，接线在 `main.js`）、`app/ui/traps.js` 的 `trapBody`（trap） |
| 全局笔记抽屉 / 导出导入流程 | `app/ui/notes-drawer.js`（聚合/搜索/跳转，只读）；`app/ui/notes-transfer.js`（导出与两段式导入的公共实现） |
| 断言 | `tools/test-core.mjs`、`tools/test-ui.mjs`、`tools/unit/core.test.mjs`、`tools/e2e.mjs` |

## 会话管理

- **一个 P 阶段 = 一个新对话。** 阶段结束先更新本文件的「当前状态」，再开新对话。
- **若单轮上下文明显变长，或发现自己在重复强调同一条约束，立即提醒开新对话**——这通常说明上一轮的上下文已经在拖慢判断。
- 新对话开场只需要两样：**本文件路径 + 一行任务**。其余背景从本文件与 `README.md` 取，不必复述。
