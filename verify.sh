#!/bin/bash
# 一次性校验全部内容：
#   0) 构建一致性：根目录 index.html 必须等于「app/ + data/ 重建」的结果
#   1) c-src 下六个 C 文件编译并运行，断言必须通过
#   2) data/questions.json 题库结构与分布
#   2.5) 内容导入工具：三类 schema 的校验与合并（加内容必须走它，不手改数据）
#   3) core/ 纯函数对拍（KMP、抽题、进度、搜索、高亮、Godbolt、链表）
#   4) ui/ 面板在 DOM 桩上的渲染（重点：表格行列数、四种抽题模式、错题本、进度条）
#   5) node:test 单测：把核心纯函数按边界再覆盖一遍（reverseList / next / grade ...）
set -u
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT" || exit 1

# 本机的 `bash` 可能是 WSL 的 bash，其中 node 为 Linux 版（看不到 Windows 盘符）。
# E2E 因此在 WSL 里必然跳过——这不是失败，但也不能当作通过，脚本会标成 [SKIP]。
echo "提示 本次校验用的 node：$(command -v node)（$(node -e 'console.log(process.platform)' 2>/dev/null)）"

FAIL=0

echo "===== 构建一致性 ====="
if node tools/check-build.mjs; then echo "[OK] build"; else echo "[FAIL] build"; FAIL=1; fi

echo ""
echo "===== 产物自包含（双击即用的前提） ====="
# 单文件产物必须没有外链 script/link、没有运行时 fetch 本地文件。
# 这两件事只要破一件，双击 index.html 就会白屏——而 CI 里跑得好好的，
# 因为它走的是 http:// 而不是 file://。所以要单独查产物本身。
if node tools/check-selfcontained.mjs; then echo "[OK] self-contained"; else echo "[FAIL] self-contained"; FAIL=1; fi

echo ""
echo "===== C 源码（gcc -Wall -Wextra -std=c11） ====="
cd "$ROOT/c-src" || exit 1
for f in linked_list stack queue pointers binary_tree traps; do
  if gcc -Wall -Wextra -std=c11 "$f.c" -o "$f.exe" 2>"$ROOT/.gcc.log"; then
    if "./$f.exe" >/dev/null 2>&1; then
      echo "[OK] $f"
    else
      echo "[RUN FAIL] $f"; FAIL=1
    fi
    # 零警告是硬要求：反面示例要写成注释，不能真触发警告
    if [ -s "$ROOT/.gcc.log" ]; then
      echo "[WARN] $f 编译有输出："; cat "$ROOT/.gcc.log"; FAIL=1
    fi
  else
    echo "[COMPILE FAIL] $f"; cat "$ROOT/.gcc.log"; FAIL=1
  fi
  rm -f "$f.exe"
done
rm -f "$ROOT/.gcc.log"
cd "$ROOT" || exit 1

echo ""
echo "===== 题库 questions.json ====="
if node tools/check-questions.mjs; then echo "[OK] check-questions"; else echo "[FAIL] check-questions"; FAIL=1; fi

echo ""
echo "===== 内容导入工具（tools/add-content.mjs） ====="
# 这一条同时是「加内容不许手改数据文件」这条约定的执行者：
# 三类 schema 的校验、只追加不改写、--dry-run 不落盘、id 重复/topic 不存在/缺字段
# 必须全被拦住。末尾还有一条守卫：测试全程不得写进真仓库的 data 文件。
if node tools/test-add-content.mjs; then echo "[OK] add-content"; else echo "[FAIL] add-content"; FAIL=1; fi

echo ""
echo "===== core 纯函数 ====="
if node tools/test-core.mjs; then echo "[OK] test-core"; else echo "[FAIL] test-core"; FAIL=1; fi

echo ""
echo "===== ui 面板渲染 ====="
if node tools/test-ui.mjs; then echo "[OK] test-ui"; else echo "[FAIL] test-ui"; FAIL=1; fi

echo ""
echo "===== node:test 单测（纯函数边界） ====="
# 用显式 glob：node --test <目录> 在部分版本上不会递归进 tools/unit，会直接失败
if node --test tools/unit/*.test.mjs; then echo "[OK] node:test"; else echo "[FAIL] node:test"; FAIL=1; fi

echo ""
echo "===== 汇总行校验器自身（反向用例：损坏的日志必须被拦） ====="
# 校验器自己也要被验证：它若对什么都放行，上面那道交叉校验就成了摆设。
# 这里构造 6 份日志（缺行 / 混入中文 / 差 1 / verdict 与退出码矛盾 / 正常），
# 逐条确认 check-summary.mjs 的判定符合预期。
if node tools/test-summary-gate.mjs; then echo "[OK] summary-gate"; else echo "[FAIL] summary-gate"; FAIL=1; fi

echo ""
echo "===== E2E 基准（tools/e2e-baseline.json 只升不降） ====="
# 基准是「断言数下界」。它唯一的敌人就是被人往下调——为了让红灯变绿而改成 10，
# 闸门就成了摆设，而 diff 里只是一个数字。所以「不得低于历史最高」做成硬校验。
if node tools/check-baseline.mjs; then echo "[OK] baseline"; else echo "[FAIL] baseline"; FAIL=1; fi

echo ""
echo "===== 基准守卫自身（反向用例：调低必须被拦） ====="
if node tools/test-baseline-guard.mjs; then echo "[OK] baseline-guard"; else echo "[FAIL] baseline-guard"; FAIL=1; fi

echo ""
echo "===== 基准双向比较（反向用例：低于基准必须红灯） ====="
# 上一步验的是「基准文件本身不许被调低」，这一步验的是「跑出来的断言数
# 低于基准必须红、高于基准只提示不改」。两者缺一不可：文件合法也可能
# 因为这次少跑了断言而需要红灯，而那正是「断言被删还报绿」的漏网口。
# 要起真实浏览器；本机 WSL 下必然 SKIP（跳过 ≠ 通过）。
if node tools/test-baseline-gate.mjs; then echo "[OK] baseline-gate"; else echo "[FAIL] baseline-gate"; FAIL=1; fi

echo ""
echo "===== E2E（真实浏览器：答题 → 解析 → 刷新后进度还在） ====="
# E2E 的输出必须**始终**回显出来（逐条用例结果 + 最后的 ALL PASS/FAILURES），
# 不能只印一个 [OK]/[SKIP] 就走。
#
# 为什么：CI 里曾经只见 "===== E2E... =====" 紧跟 "[OK] e2e"，没有任何用例行——
# 结果是「这步到底真跑没跑、跑了哪些断言」在日志里根本没法查证。汇总字样
# 可以撒谎（脚本 bug、0 用例、条件写错都会给出 [OK]），逐条用例不会。
#
# 跳过 ≠ 通过：本机 `bash` 是 WSL 的 bash，其中 node 是 Linux 版，看不到 Windows
# 盘符下的 Edge/Chrome，所以这一步在本机必然 SKIP；CI 侧靠 CLAB_REQUIRE_E2E=1
# 强制真跑（此时找不到浏览器会让 e2e.mjs 自己 fail）。
if node tools/e2e.mjs > "$ROOT/.e2e.log" 2>&1; then
  E2E_EXIT=0
else
  E2E_EXIT=$?
fi

# 交叉校验：e2e.mjs 末尾有一行纯 ASCII 的 SUMMARY cases=.. fail=.. skip=.. gate=.. verdict=..
# 它是「编码无关的锚点」——中文用例名在日志转码后可能全部匹配不上（U+FFFD 仍为 0，
# 不能靠它判断），但这行全是 ASCII 数字，任何编码往返都不会失真。
#
# 解析走 tools/check-summary.mjs，**不在本脚本里另写一份正则**：
# 两份实现对不上时，会出现「脚本说没问题、日志其实不可信」这类最难查的分歧。
# 它核三件事：SUMMARY 行存在、逐字节纯 ASCII、cases 与闸门行里的断言数是同一个数、
# verdict 与退出码不矛盾。
if node tools/check-summary.mjs "$ROOT/.e2e.log" "$E2E_EXIT" > "$ROOT/.e2e.sum" 2>&1; then
  if [ "$E2E_EXIT" -eq 0 ]; then
    if grep -q "^SKIP" "$ROOT/.e2e.log"; then
      echo "[SKIP] e2e —— 未真跑（原因见下；要真跑请在 Windows 侧执行 node tools/e2e.mjs）"
    else
      echo "[OK] e2e"
    fi
  else
    echo "[FAIL] e2e"; FAIL=1
  fi
else
  echo "[FAIL] e2e —— 汇总行交叉校验未通过："
  sed 's/^/       /' "$ROOT/.e2e.sum"
  FAIL=1
fi
rm -f "$ROOT/.e2e.sum"
# 无论通过、失败还是跳过，逐条结果都打出来（含末尾那行 SUMMARY 锚点）
sed 's/^/       /' "$ROOT/.e2e.log"
rm -f "$ROOT/.e2e.log"

echo ""
echo "======================="
if [ "$FAIL" -eq 0 ]; then echo "ALL PASS"; else echo "SOME TESTS FAILED"; fi
exit "$FAIL"
