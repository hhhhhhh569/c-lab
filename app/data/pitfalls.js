/* 由 tools/split.mjs 从原单文件模板机械提取，请勿手抄修改。 */
export const PITFALLS = [
    {
      title: "函数里改指针参数，改不动外面的指针",
      why: "C 只有<b>值传递</b>。你在函数里写 <code>p = malloc(...)</code>，改的是形参 p 这个副本；函数返回后副本消失，调用者的 p 还是原来的值。想让函数给你分配内存，必须传 <b>指针的地址</b>，也就是二级指针。",
      bad: "void bad(int *p) {\n    p = malloc(sizeof(int));  /* 只改了副本 */\n}\n\nint main(void) {\n    int *p = NULL;\n    bad(p);\n    /* p 仍然是 NULL，接下来 *p 就崩了 */\n    return 0;\n}",
      good: "void good(int **pp) {\n    *pp = malloc(sizeof(int));\n    if (*pp) **pp = 42;\n}\n\nint main(void) {\n    int *p = NULL;\n    good(&p);        /* 传地址才能改到 p 本身 */\n    free(p);\n    return 0;\n}"
    },
    {
      title: "数组传进函数就退化成指针，sizeof 不再是数组大小",
      why: "形参写成 <code>int arr[10]</code> 时，编译器会把它当成 <code>int *arr</code>。所以 <code>sizeof(arr)</code> 得到的是<b>指针大小</b>（64 位下 8 字节），不是 40。结论：函数里想拿长度，<b>必须额外传一个 n</b>。",
      bad: "int sum(int arr[10]) {\n    int n = sizeof(arr) / sizeof(arr[0]);\n    /* n 恒等于 2（64位下 8/4），不是 10 */\n    int s = 0;\n    for (int i = 0; i < n; i++) s += arr[i];\n    return s;\n}",
      good: "int sum(const int *arr, int n) {\n    int s = 0;\n    for (int i = 0; i < n; i++) s += arr[i];\n    return s;\n}\n\n/* 调用时显式告诉函数长度 */\n/* sum(a, 10); */"
    },
    {
      title: "返回局部数组的地址",
      why: "局部变量在<b>栈</b>上，函数一返回，那块内存就被回收了。你返回的指针指向一块随时会被别人覆盖的地方，这叫<b>悬空指针</b>。要么让调用者提供缓冲区，要么 malloc 后由调用者 free。",
      bad: "int *bad(void) {\n    int local[3] = {1, 2, 3};\n    return local;   /* 悬空！函数返回后无效 */\n}\n\nint main(void) {\n    int *p = bad();\n    printf(\"%d\\n\", p[0]);  /* 未定义行为 */\n    return 0;\n}",
      good: "/* 方案一：调用者提供缓冲区 */\nvoid fill(int *buf, int n) {\n    for (int i = 0; i < n; i++) buf[i] = i + 1;\n}\n\n/* 方案二：堆上分配，调用者负责 free */\nint *make(int n) {\n    int *a = malloc((size_t)n * sizeof(int));\n    if (!a) return NULL;\n    for (int i = 0; i < n; i++) a[i] = i + 1;\n    return a;\n}"
    },
    {
      title: "想改字符串常量的内容",
      why: "<code>char *s = \"abc\";</code> 里的 \"abc\" 存在<b>只读段</b>，你改它属于未定义行为，通常直接崩。要可修改就得用数组形式 <code>char s[] = \"abc\";</code>，它会把内容复制到栈上。",
      bad: "char *s = \"abc\";\ns[0] = 'x';   /* 运行崩溃（段错误） */\n\n/* 或者函数内部： */\nvoid f(char *s) {\n    s[0] = 'x';   /* 传进来的是常量就崩 */\n}",
      good: "char s[] = \"abc\";   /* 数组：内容可改 */\ns[0] = 'x';\n\n/* 只读参数用 const 明确表达意图 */\nvoid print(const char *s) {\n    while (*s) putchar(*s++);\n}"
    },
    {
      title: "free 之后继续用，或者重复 free",
      why: "free 只是把内存还给分配器，<b>不会把指针置空</b>，也不会擦掉内容。这块内存随时可能被下一次 malloc 拿去用，你再读写就是踩别人数据。重复 free 会破坏堆结构。习惯是 <b>free 完立刻置 NULL</b>。",
      bad: "int *p = malloc(sizeof(int));\n*p = 7;\nfree(p);\nprintf(\"%d\\n\", *p);   /* 用了已释放的内存 */\nfree(p);              /* 重复释放，堆被破坏 */",
      good: "int *p = malloc(sizeof(int));\nif (!p) return -1;\n*p = 7;\nfree(p);\np = NULL;            /* 立刻置空 */\n\n/* 这样重复 free 也不会出事 */\nif (p) free(p);"
    }
  ];
