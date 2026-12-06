/*
 * 代码改错练习：纯函数，不碰 DOM。
 *
 * 每道题给一段有 bug 的 C 代码，把代码按行存起来；正确的那一行（或那几行）
 * 就是答案。页面把每行渲染成可点击的行，学生点出自己认为有问题的那行。
 *
 * 相比选择题更接近真实能力：没有选项可以排除，必须自己定位。
 *
 * 数据结构：
 *   id        题目编号
 *   title     一句话说明这段代码要干什么
 *   topic     对应知识点
 *   level     1 一眼能看出 / 2 要读两遍 / 3 老手也容易漏
 *   lines     代码行（逐行渲染，行号从 1 开始）
 *   buggy     有问题的那几行的行号（1-based）
 *   why       每处 bug 的原因
 *   fix       修好的代码（整段）
 *   hint      给学生的第一层提示（不直接说答案）
 */
export const DEBUG_QUESTIONS = [
  {
    id: "d01",
    title: "在函数里给调用者的指针分配内存",
    topic: "t26",
    level: 1,
    lines: [
      "#include <stdlib.h>",
      "",
      "void make(int *p) {",
      "    p = malloc(sizeof(int));",
      "    *p = 42;",
      "}",
      "",
      "int main(void) {",
      "    int *p = NULL;",
      "    make(p);",
      "    printf(\"%d\\n\", *p);",
      "    free(p);",
      "    return 0;",
      "}"
    ],
    buggy: [3, 4],
    why:
      "第 3 行的形参 <code>int *p</code> 是<b>副本</b>，第 4 行让它指向新内存，调用者的 p 完全没有被改到。" +
      "所以 main 里的 p 仍是 NULL，第 11 行解引用空指针直接崩。要让函数改到外面的指针，必须传" +
      "<b>指针的地址</b>（二级指针）。",
    fix:
      "void make(int **pp) {\n" +
      "    *pp = malloc(sizeof(int));\n" +
      "    if (*pp) **pp = 42;\n" +
      "}\n\n" +
      "int main(void) {\n" +
      "    int *p = NULL;\n" +
      "    make(&p);          /* 传地址 */\n" +
      "    if (p) { printf(\"%d\\n\", *p); free(p); }\n" +
      "    return 0;\n" +
      "}",
    hint: "注意函数签名：形参类型是不是能改到调用者那个变量的值？"
  },
  {
    id: "d02",
    title: "翻转字符串里的字符",
    topic: "t14",
    level: 2,
    lines: [
      "void reverse(char *s) {",
      "    int n = strlen(s);",
      "    for (int i = 0; i < n / 2; i++) {",
      "        char t = s[i];",
      "        s[i] = s[n - i];",
      "        s[n - i] = t;",
      "    }",
      "}"
    ],
    buggy: [5, 6],
    why:
      "下标算错了。长度为 n 的字符串最后一个字符是 <code>s[n-1]</code>，不是 <code>s[n-1+1]</code>。" +
      "第 5、6 行用 <code>s[n-i]</code>，当 i=0 时访问的是 <code>s[n]</code>，也就是<b>结尾的 '\\0'</b> 之后一格，" +
      "第一次就发生了越界写。正确下标是 <code>n-1-i</code>。",
    fix:
      "void reverse(char *s) {\n" +
      "    int n = strlen(s);\n" +
      "    for (int i = 0; i < n / 2; i++) {\n" +
      "        char t = s[i];\n" +
      "        s[i] = s[n - 1 - i];\n" +
      "        s[n - 1 - i] = t;\n" +
      "    }\n" +
      "}",
    hint: "把 n 设成 3 手动代进去，看第一轮 i=0 时访问的是第几个字符。"
  },
  {
    id: "d03",
    title: "求数组平均值",
    topic: "t08",
    level: 2,
    lines: [
      "double average(int *a, int n) {",
      "    int sum = 0;",
      "    for (int i = 0; i < n; i++) {",
      "        sum += a[i];",
      "    }",
      "    return sum / n;",
      "}"
    ],
    buggy: [6],
    why:
      "<code>sum</code> 和 <code>n</code> 都是 <code>int</code>，所以 <code>sum / n</code> 执行的是" +
      "<b>整数除法</b>，小数部分被直接丢掉，再转成 double 已经是残缺的值。" +
      "要得到小数，得先让运算里出现浮点数。",
    fix:
      "double average(int *a, int n) {\n" +
      "    int sum = 0;\n" +
      "    for (int i = 0; i < n; i++) {\n" +
      "        sum += a[i];\n" +
      "    }\n" +
      "    /* 把其中一个操作数转成 double，整段运算就按浮点算 */\n" +
      "    return (double)sum / n;\n" +
      "}",
    hint: "看返回类型是 double，但参与除法的两个操作数是什么类型？"
  },
  {
    id: "d04",
    title: "释放结点的链表删除",
    topic: "t27",
    level: 3,
    lines: [
      "void removeNode(Node **head, int v) {",
      "    Node *cur = *head;",
      "    Node *prev = NULL;",
      "    while (cur != NULL && cur->value != v) {",
      "        prev = cur;",
      "        cur = cur->next;",
      "    }",
      "    if (cur == NULL) return;",
      "    if (prev == NULL) *head = cur->next;",
      "    else prev->next = cur->next;",
      "}",
      ""
    ],
    buggy: [10],
    why:
      "找到并摘除结点后<b>没有 free</b>。链表结构上看不出问题（遍历结果是对的），" +
      "但那块内存从此没人指向、也没归还分配器，这就是典型的内存泄漏。" +
      "考试写代码题漏 free、或面试被追问「还有别的问题吗」时就是这里。" +
      "另外摘链之后 <code>cur</code> 就是悬空指针，不该再读写它的成员。",
    fix:
      "void removeNode(Node **head, int v) {\n" +
      "    Node *cur = *head;\n" +
      "    Node *prev = NULL;\n" +
      "    while (cur != NULL && cur->value != v) {\n" +
      "        prev = cur;\n" +
      "        cur = cur->next;\n" +
      "    }\n" +
      "    if (cur == NULL) return;\n" +
      "    if (prev == NULL) *head = cur->next;\n" +
      "    else prev->next = cur->next;\n" +
      "    free(cur);          /* 摘下来必须还回去 */\n" +
      "    cur = NULL;         /* 立刻置空，避免悬空 */\n" +
      "}",
    hint: "逻辑结果是对的，但没人在用的那块内存去哪了？"
  },
  {
    id: "d05",
    title: "复制一个字符串到新缓冲区",
    topic: "t18",
    level: 3,
    lines: [
      "char *dup_string(const char *src) {",
      "    char buf[64];",
      "    strcpy(buf, src);",
      "    return buf;",
      "}"
    ],
    buggy: [2, 4],
    why:
      "两处问题叠在一起。第 4 行返回的是<b>局部数组的地址</b>，函数一返回那块栈内存就失效，" +
      "调用者拿到的是悬空指针。另外第 2 行写死了 64 字节，源串比 64 长就会写越界。" +
      "正确做法是按 <code>strlen + 1</code> 在堆上分配，由调用者负责 free。",
    fix:
      "char *dup_string(const char *src) {\n" +
      "    size_t n = strlen(src) + 1;          /* 别忘了结尾的 '\\0' */\n" +
      "    char *buf = malloc(n);\n" +
      "    if (buf == NULL) return NULL;        /* 申请失败要检查 */\n" +
      "    memcpy(buf, src, n);\n" +
      "    return buf;                          /* 交给调用者 free */\n" +
      "}",
    hint: "这个函数的返回值指向哪块内存？那块内存在函数返回后还在吗？"
  },
  {
    id: "d06",
    title: "累加数组并判断是否溢出",
    topic: "t10",
    level: 3,
    lines: [
      "int sumArray(int *a, int n) {",
      "    int sum = 0;",
      "    for (int i = 0; i < n; i++) {",
      "        if (sum + a[i] > INT_MAX) {",
      "            return -1;",
      "        }",
      "        sum += a[i];",
      "    }",
      "    return sum;",
      "}"
    ],
    buggy: [4, 7],
    why:
      "第 4 行的检查根本没起作用：<code>sum + a[i]</code> 一旦真的溢出，那次加法已经产生" +
      "<b>未定义行为</b>，之后拿它去和 <code>INT_MAX</code> 比是没意义的（编译器甚至可以把这个判断优化掉）。" +
      "正确做法是在做加法之前用减法判断，并且用更宽的类型做中间结果。",
    fix:
      "int sumArray(int *a, int n) {\n" +
      "    long long sum = 0;                   /* 用更宽的类型累加 */\n" +
      "    for (int i = 0; i < n; i++) {\n" +
      "        sum += a[i];\n" +
      "        if (sum > INT_MAX || sum < INT_MIN) return -1;\n" +
      "    }\n" +
      "    return (int)sum;\n" +
      "}",
    hint: "你用来判断溢出的那个表达式，会不会自己先溢出？"
  },
  {
    id: "d07",
    title: "数组作为参数求和",
    topic: "t12",
    level: 2,
    lines: [
      "int sumAll(int arr[10]) {",
      "    int n = sizeof(arr) / sizeof(arr[0]);",
      "    int s = 0;",
      "    for (int i = 0; i < n; i++) {",
      "        s += arr[i];",
      "    }",
      "    return s;",
      "}"
    ],
    buggy: [1, 2],
    why:
      "形参里的 <code>[10]</code> 会被编译器忽略，<code>arr</code> 实际是 <code>int *</code>。" +
      "所以第 2 行的 <code>sizeof(arr)</code> 是<b>指针大小</b>（64 位下 8 字节），" +
      "<code>8/4 = 2</code>，函数永远只累加前两个元素。数组长度无法从形参里恢复，只能额外传 n。",
    fix:
      "int sumAll(const int *arr, int n) {\n" +
      "    int s = 0;\n" +
      "    for (int i = 0; i < n; i++) {\n" +
      "        s += arr[i];\n" +
      "    }\n" +
      "    return s;\n" +
      "}\n" +
      "/* 调用：sumAll(a, 10); */",
    hint: "在这个函数里 sizeof(arr) 到底是多少？为什么不是 40？"
  },
  {
    id: "d08",
    title: "比较两个字符串是否相同",
    topic: "t15",
    level: 2,
    lines: [
      "int same(const char *a, const char *b) {",
      "    if (a == b) {",
      "        return 1;",
      "    }",
      "    return 0;",
      "}"
    ],
    buggy: [2],
    why:
      "<code>a == b</code> 比较的是<b>两个指针的地址</b>，不是字符串内容。" +
      "只有 a 和 b 指向同一块内存时才是真。要比较内容必须用 <code>strcmp</code>：" +
      "<code>strcmp(a, b) == 0</code> 才表示内容相同。",
    fix:
      "int same(const char *a, const char *b) {\n" +
      "    return strcmp(a, b) == 0;   /* 内容相同返回 1 */\n" +
      "}",
    hint: "C 里字符串是字符数组，那 a 和 b 这两个变量本身装的是什么？"
  }
];

/**
 * 判分：学生选出的行号集合与 buggy 集合比较。
 * 返回命中的行、漏报的行、误报的行。允许存在多处 bug。
 */
export function diagnose(item, pickedLines) {
  const picked = Array.from(new Set(pickedLines)).sort((x, y) => x - y);
  const wanted = item.buggy.slice().sort((x, y) => x - y);
  const hit = wanted.filter((l) => picked.includes(l));
  const missed = wanted.filter((l) => !picked.includes(l));
  const extra = picked.filter((l) => !wanted.includes(l));
  return {
    hit,
    missed,
    extra,
    // 全中且没有误报才算通过：改错题「多报」也是错，考试里乱标行不给分
    pass: missed.length === 0 && extra.length === 0 && hit.length === wanted.length
  };
}

/** 题库里这道题对应的知识点名，用于展示。 */
export function debugTopicName(bank, item) {
  if (!bank) return item.topic;
  const t = bank.topics.find((x) => x.id === item.topic);
  return t ? t.name : item.topic;
}
