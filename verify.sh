#!/bin/bash
# 一次性校验全部内容：
#   0) 构建一致性：index.html 必须等于「模板 + 题库」的重建结果
#   1) c-src 下五个 C 文件编译并运行，断言必须通过
#   2) data/questions.json 题库结构与分布
#   3) index.html 结构与模块完整性
#   4) 练习闭环（抽题/错题本/掌握度/搜索/Godbolt）逻辑对拍
#   5) KMP 算法对拍
set -u
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT" || exit 1

FAIL=0

echo "===== 构建一致性 ====="
if node tools/build.js --check; then echo "[OK] build"; else echo "[FAIL] build"; FAIL=1; fi

cd "$ROOT/c-src" || exit 1

FAIL=0
for f in linked_list stack queue pointers binary_tree; do
  echo "===== $f ====="
  if gcc -Wall -Wextra -std=c11 "$f.c" -o "$f.exe"; then
    if "./$f.exe"; then
      echo "[OK] $f"
    else
      echo "[RUN FAIL] $f"; FAIL=1
    fi
  else
    echo "[COMPILE FAIL] $f"; FAIL=1
  fi
  rm -f "$f.exe"
done

echo "======================="
if [ "$FAIL" -eq 0 ]; then echo "ALL C FILES PASS"; else echo "SOME C TESTS FAILED"; fi

cd "$ROOT" || exit 1

echo ""
echo "===== 题库 questions.json ====="
if node tools/check-questions.js; then echo "[OK] check-questions"; else echo "[FAIL] check-questions"; FAIL=1; fi

echo ""
echo "===== index.html 结构 ====="
if node tools/check-index.js; then echo "[OK] check-index"; else echo "[FAIL] check-index"; FAIL=1; fi

echo ""
echo "===== 练习闭环 ====="
if node tools/test-p0.js; then echo "[OK] test-p0"; else echo "[FAIL] test-p0"; FAIL=1; fi

echo ""
echo "===== KMP 对拍 ====="
if node tools/test-kmp.js; then echo "[OK] test-kmp"; else echo "[FAIL] test-kmp"; FAIL=1; fi

echo "======================="
if [ "$FAIL" -eq 0 ]; then echo "ALL PASS"; else echo "SOME TESTS FAILED"; fi
exit "$FAIL"
