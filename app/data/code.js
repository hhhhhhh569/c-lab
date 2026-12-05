/*
 * 核心代码面板的数据。
 *
 * C 源码不再以字符串形式嵌在 HTML 里，而是直接从 c-src/ 读原始文件
 * （Vite 的 ?raw 导入）。这样 c-src/*.c 是唯一真源，页面上看到的代码
 * 与 gcc 编译、verify.sh 跑的是同一份文件，不可能对不上。
 */
import linkedList from "../../c-src/linked_list.c?raw";
import stack from "../../c-src/stack.c?raw";
import queue from "../../c-src/queue.c?raw";
import binaryTree from "../../c-src/binary_tree.c?raw";
import pointers from "../../c-src/pointers.c?raw";

export const CODE_FILES = [
  { key: "linked_list", label: "单链表", code: linkedList },
  { key: "stack", label: "顺序栈", code: stack },
  { key: "queue", label: "循环队列", code: queue },
  { key: "binary_tree", label: "二叉搜索树", code: binaryTree },
  { key: "pointers", label: "指针五个坑", code: pointers }
];
