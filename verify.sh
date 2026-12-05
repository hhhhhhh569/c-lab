#!/bin/bash
# 一次性校验全部内容：
#   0) 构建一致性：根目录 index.html 必须等于「app/ + data/ 重建」的结果
#   1) c-src 下五个 C 文件编译并运行，断言必须通过
#   2) data/questions.json 题库结构与分布
#   3) core/ 纯函数对拍（KMP、抽题、进度、搜索、高亮、Godbolt、链表）
#   4) ui/ 面板在 DOM 桩上的渲染（重点：表格行列数、四种抽题模式、错题本、进度条）
set -u
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT" || exit 1

FAIL=0

echo "===== 构建一致性 ====="
if node tools/check-build.mjs; then echo "[OK] build"; else echo "[FAIL] build"; FAIL=1; fi

echo ""
echo "===== C 源码（gcc -Wall -Wextra -std=c11） ====="
cd "$ROOT/c-src" || exit 1
for f in linked_list stack queue pointers binary_tree; do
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
echo "===== core 纯函数 ====="
if node tools/test-core.mjs; then echo "[OK] test-core"; else echo "[FAIL] test-core"; FAIL=1; fi

echo ""
echo "===== ui 面板渲染 ====="
if node tools/test-ui.mjs; then echo "[OK] test-ui"; else echo "[FAIL] test-ui"; FAIL=1; fi

echo ""
echo "======================="
if [ "$FAIL" -eq 0 ]; then echo "ALL PASS"; else echo "SOME TESTS FAILED"; fi
exit "$FAIL"
