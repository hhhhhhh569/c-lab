#!/bin/bash
# 一次性校验全部内容：
#   1) c-src 下五个 C 文件编译并运行，断言必须通过
#   2) index.html 结构与数据校验
#   3) KMP 算法对拍
set -u
ROOT="$(cd "$(dirname "$0")" && pwd)"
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
echo "===== index.html 结构 ====="
if node tools/check-index.js; then echo "[OK] check-index"; else echo "[FAIL] check-index"; FAIL=1; fi

echo ""
echo "===== KMP 对拍 ====="
if node tools/test-kmp.js; then echo "[OK] test-kmp"; else echo "[FAIL] test-kmp"; FAIL=1; fi

echo "======================="
if [ "$FAIL" -eq 0 ]; then echo "ALL PASS"; else echo "SOME TESTS FAILED"; fi
exit "$FAIL"
