#!/bin/bash
# 一次性把 c-src 下所有文件编译并运行，确认全部通过
set -u
cd "$(dirname "$0")/c-src" || exit 1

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
if [ "$FAIL" -eq 0 ]; then echo "ALL C FILES PASS"; else echo "SOME TESTS FAILED"; fi
exit "$FAIL"
