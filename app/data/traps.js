/*
 * C 陷阱专题：比语法更值得讲的一批。
 *
 * 每条的结构：
 *   title  一句话说清陷阱
 *   level  1 基础 / 2 进阶 / 3 老手也会错
 *   why    原理（可含白名单标签）
 *   bad    会踩坑的代码
 *   good   正确写法
 *   out    真实运行结果（键值对，页面渲染成表格）
 *   note   一句话记忆点 / 考法
 *
 * out 里的数字不是凭记忆写的：c-src/traps.c 用 gcc -Wall -Wextra -std=c11
 * 编译运行后 assert 过同样的值，页面展示与仓库里的 C 程序同源。
 */
export const TRAPS = [
  {
    title: "无符号溢出会回绕，有符号溢出是未定义行为",
    level: 1,
    topic: "trap-unsigned-overflow",
    why:
      "C 标准对<b>无符号</b>整数定义了模运算：<code>UINT_MAX + 1</code> 一定回绕成 0，可以依赖。" +
      "但<b>有符号</b>溢出是 <b>未定义行为（UB）</b>，编译器可以假定它不会发生，进而做出" +
      "你完全看不懂的优化。想表达「结果可能超范围」，就用更宽的整数类型承接。",
    bad:
      "unsigned int u = UINT_MAX;\nu = u + 1;                 /* 回绕成 0，能依赖 */\n\n" +
      "int big = INT_MAX;\nbig = big + 1;             /* UB！不是「回绕成负数」这么简单 */\n" +
      "if (big > 0) { /* 编译器可能把这里优化掉 */ }",
    good:
      "unsigned int u = UINT_MAX;\nunsigned int w = u + 1u;   /* 明确定义：0 */\n\n" +
      "/* 用更宽的类型承接，别让 int 溢出 */\nlong long big = (long long)INT_MAX + 1;\n" +
      "/* big == 2147483648 */",
    out: [
      ["UINT_MAX", "4294967295"],
      ["UINT_MAX + 1", "0（回绕，已定义）"],
      ["(long long)INT_MAX + 1", "2147483648"]
    ],
    note: "考法：问「下面哪句是未定义行为」。有符号溢出、越界访问、重复 free、解引用悬空指针都是 UB。"
  },
  {
    title: "有符号和无符号比较，会把有符号那个转成无符号",
    level: 3,
    topic: "trap-sign-compare",
    why:
      "两个操作数一个是 <code>int</code>、一个是 <code>unsigned int</code> 时，C 会把 <code>int</code> " +
      "转换（不是按数值，而是按位模式）成 <code>unsigned int</code>。<code>-1</code> 于是变成 " +
      "<code>UINT_MAX</code>，导致<b>数学上成立的比较在实际运行时是假</b>。这是老手也会栽的坑，" +
      "因为它悄悄发生，不报错。",
    bad:
      "int neg = -1;\nunsigned int one = 1u;\n\n" +
      "if (neg < one) {\n    /* 你以为会进来（-1 < 1），实际不会 */\n}\n" +
      "/* 因为 neg 被当成 4294967295，比较大 */",
    good:
      "int neg = -1;\nunsigned int one = 1u;\n\n" +
      "/* 方式一：把无符号那侧转成更大范围的有符号类型 */\nif (neg < (long long)one) { /* 真，符合直觉 */ }\n\n" +
      "/* 方式二：想比较数值就两边都用有符号 */\nif (neg < (int)one) { /* 真 */ }",
    out: [
      ["(unsigned int)-1", "4294967295"],
      ["(-1) < (1u)", "0（假！这就是坑）"],
      ["(-1) < (int)1", "1（真，符合预期）"]
    ],
    note: "gcc 会给出 -Wsign-compare 警告——那个警告正是这个坑。别关掉它，去修代码。"
  },
  {
    title: "短路求值：&& 左边为假、|| 左边为真时，右边根本不执行",
    level: 1,
    topic: "trap-short-circuit",
    why:
      "<code>&&</code> 和 <code>||</code> 有<b>短路</b>语义。这意味着右边表达式里的函数调用、" +
      "自增、赋值都不会发生。好处是可以写 <code>if (p && *p)</code> 先判空；坏处是把有副作用的操作" +
      "写在右边，就会漏执行。",
    bad:
      "int calls = 0;\nint bump(void) { calls++; return 1; }\n\n" +
      "if (0 && bump()) { }   /* bump() 不执行，calls 还是 0 */\n" +
      "if (1 || bump()) { }   /* bump() 也不执行 */\n" +
      "/* 你把重要的副作用放进 bump()，就悄悄丢了 */",
    good:
      "/* 判空 + 解引用：利用短路，顺序不能反 */\nif (p != NULL && *p == 'x') { /* 安全 */ }\n\n" +
      "/* 有副作用的操作单独写，别藏在条件右边 */\nint r = bump();\nif (r) { }",
    out: [
      ["0 && bump() 后 calls", "0"],
      ["1 || bump() 后 calls", "0"],
      ["1 && bump() 后 calls", "1"]
    ],
    note: "考法：问某段代码里函数被调用了几次。数调用次数时要按短路规则逐条推。"
  },
  {
    title: "宏只是文本替换，参数和整体都要加括号",
    level: 2,
    topic: "trap-macro-parens",
    why:
      "宏不是函数，是<b>预处理阶段的文本替换</b>。<code>#define SQ(x) x * x</code> 展开 " +
      "<code>SQ(1+2)</code> 得到 <code>1+2*1+2</code>，按优先级算出来是 5 而不是 9。" +
      "参数要加括号，整体也要加括号。另外宏参数若被求值多次（如 <code>SQ(i++)</code>），还会重复自增。",
    bad:
      "#define SQ_BAD(x)  x * x\n\n" +
      "printf(\"%d\\n\", SQ_BAD(1 + 2));\n" +
      "/* 展开成 1+2*1+2 = 5，不是 9 */",
    good:
      "/* 参数加括号 + 整体加括号 */\n#define SQ_OK(x)  ((x) * (x))\n\n" +
      "printf(\"%d\\n\", SQ_OK(1 + 2));   /* 9 */\n\n" +
      "/* 更稳的做法：改成 static inline 函数，有类型检查 */\nstatic inline int sq(int x) { return x * x; }",
    out: [
      ["SQ_BAD(1+2)", "5（展开成 1+2*1+2）"],
      ["SQ_OK(1+2)", "9"],
      ["sq(1+2)", "9"]
    ],
    note: "考法：给一个宏，问某次调用的结果。一律先手动展开成文本，再按优先级算。"
  },
  {
    title: "malloc 可能失败，返回 NULL 必须检查",
    level: 1,
    topic: "trap-malloc-check",
    why:
      "<code>malloc</code> 申请不到内存时返回 <b>NULL</b>，不是抛异常、不会自己退出。" +
      "不检查就直接 <code>*p = 7</code>，等于对空地址写入，通常立刻段错误。" +
      "正确的习惯是<b>申请后立刻判断</b>，失败就清理并返回错误码。",
    bad:
      "int *p = malloc(sizeof(int));\n*p = 7;                        /* p 可能是 NULL → 崩 */\n" +
      "free(p);\n\n" +
      "/* 更大的数据更容易失败： */\nint *big = malloc((size_t)-1); /* 一定是 NULL */\nbig[0] = 1;                    /* 崩 */",
    good:
      "int *p = malloc(sizeof(int));\nif (p == NULL) {\n    /* 处理失败：报错、释放已占资源、返回 */\n    return -1;\n}\n*p = 7;\nfree(p);\np = NULL;",
    out: [
      ["malloc((size_t)-1)", "NULL（申请必然失败）"],
      ["未检查就直接写", "段错误 / 未定义行为"],
      ["检查后分支处理", "安全返回"]
    ],
    note: "考法：写代码题里漏了 malloc 检查通常会扣分。看「申请后是否紧跟判断」这一条。"
  },
  {
    title: "结构体对齐：字段顺序会影响 sizeof",
    level: 2,
    topic: "t31",
    why:
      "编译器为了让成员按各自对齐要求访问，会在字段之间<b>插入填充字节</b>。" +
      "<code>struct { char a; int b; char c; }</code> 并不是 1+4+1 = 6，而是 " +
      "1 + <b>3 填充</b> + 4 + 1 + <b>3 尾部填充</b> = 12。" +
      "把大的字段往前放，往往能省下填充。",
    bad:
      "struct { char a; int b; char c; } s;\nprintf(\"%zu\\n\", sizeof(s));\n" +
      "/* 你以为 6，实际 12 */\n\n" +
      "/* 网络协议/文件格式里按字段顺序直接 memcpy，会读到填充垃圾 */",
    good:
      "/* 调整顺序：对齐大的放前面 */\nstruct { int b; char a; char c; }\n" +
      "/* 仍然是 12？看情况——但很多组合能降到 8 */\n\n" +
      "/* 需要精确布局时用 offsetof 核对 */\nprintf(\"%zu\\n\", offsetof(struct S, b));\n\n" +
      "/* 与外部交换数据用显式的序列化，别 memcpy 整个结构体 */",
    out: [
      ["sizeof(struct {char a; int b; char c;})", "12"],
      ["offsetof(..., b)", "4"],
      ["sizeof(struct {int a; int b; int c;})", "12（无填充）"]
    ],
    note: "考法：求 sizeof 或某成员的偏移。按「每个字段起始地址要能被自身对齐数整除」逐字段推。"
  },
  {
    title: "数组作为函数参数会退化成指针",
    level: 2,
    topic: "t21",
    why:
      "形参写成 <code>int arr[10]</code>，编译器一律改看成 <code>int *arr</code>；那个 10 " +
      "被完全忽略。所以在函数里 <code>sizeof(arr)</code> 得到的是<b>指针大小</b>（64 位下 8 字节），" +
      "不是数组总字节数。想拿长度只能<b>额外传一个 n</b>。",
    bad:
      "int sum(int arr[10]) {\n" +
      "    int n = sizeof(arr) / sizeof(arr[0]);\n" +
      "    /* n 恒为 2（8/4），不是 10 → 只算了前两个 */\n" +
      "    int s = 0;\n    for (int i = 0; i < n; i++) s += arr[i];\n    return s;\n}",
    good:
      "int sum(const int *arr, int n) {\n" +
      "    int s = 0;\n    for (int i = 0; i < n; i++) s += arr[i];\n    return s;\n}\n" +
      "/* 调用处把长度带上 */\n/* sum(a, 10); */",
    out: [
      ["函数内 sizeof(int arr[10])", "8（指针大小，非 40）"],
      ["sizeof(arr)/sizeof(arr[0])", "2（不是 10）"],
      ["传入 n 显式长度", "正确遍历 10 个"]
    ],
    note: "同源陷阱：只有「数组本身还在作用域内」时 sizeof 才给总字节数，一旦传给函数就没这信息了。"
  },
  {
    title: "i++ 与 ++i 在表达式里的求值顺序",
    level: 2,
    topic: "t05",
    why:
      "<code>i++</code> 先用旧值再把 i 加 1，<code>++i</code> 先加 1 再用新值。" +
      "单独一行做自增时两者等价；一旦嵌进表达式，结果就不同。更要小心的是 <b>未定序</b>：" +
      "<code>f(i++, i++)</code> 这种一个表达式里对同一变量多次修改，是未定义行为。",
    bad:
      "int i = 5;\nint a = i++;    /* a = 5，i 变 6 */\nint b = ++i;    /* i 变 7，b = 7 */\n\n" +
      "printf(\"%d %d\\n\", i++, i++);\n/* 一个表达式里改同一个变量两次：UB，不同编译器不同结果 */",
    good:
      "int i = 5;\nint a = i;\ni++;            /* 拆开写，顺序明确 */\n\n" +
      "for (int k = 0; k < n; ++k) { /* 循环里用 ++k 没坏处 */ }\n\n" +
      "/* 需要旧值就 i++，需要新值就 ++i，别在同一表达式里混 */",
    out: [
      ["i=5, a=i++", "a=5, i=6"],
      ["i=6, b=++i", "i=7, b=7"],
      ["f(i++, i++)", "未定义行为"]
    ],
    note: "考法：给出若干带自增的表达式问输出。逐个变量列一张「取旧值/新值」小表再算。"
  },
  {
    title: "整数的 / 和 % 是向零截断，不是向下取整",
    level: 2,
    topic: "t06",
    why:
      "C 的整数除法规定<b>商向零截断</b>：<code>-7 / 2</code> 得 <code>-3</code>，不是数学上的 <code>-4</code>（即不是向下取整，也不是四舍五入）。<code>%</code> 的结果满足 <code>(a/b)*b + a%b == a</code>，所以<b>余数的符号永远跟被除数走</b>：<code>-7 % 2</code> 是 <code>-1</code>，而 <code>7 % -2</code> 是 <code>1</code>。很多「把负数当正数处理」的越界 bug 都出在以为 <code>%</code> 一定非负。另外 <code>INT_MIN / -1</code> 在数学上等于 <code>2^31</code>，超出 <code>int</code> 范围，是<b>未定义行为</b>（x86 上直接触发 SIGFPE 崩掉），要先用更宽的类型承接。",
    bad:
      "int a = -7, b = 2;\n" +
      "int q = a / b;   /* 以为是 -4（向下取整），实际 -3 */\n" +
      "int r = a % b;   /* 以为是 1（数学余数），实际 -1 */\n" +
      "\n" +
      "/* 经典越界：以为 r 落在 [0, b)，拿它当下标 */\n" +
      "int idx = a % b;\n" +
      "int arr[2] = {10, 20};\n" +
      "arr[idx];        /* idx 是 -1 → 越界读，未定义行为 */\n" +
      "\n" +
      "/* 另一个坑：负数的边界值 */\n" +
      "int bad = INT_MIN / -1;   /* UB，x86 上 SIGFPE 直接崩溃 */",
    good:
      "/* 想向下取整：自己处理负余数 */\n" +
      "int floor_div(int a, int b) {\n" +
      "    int q = a / b, r = a % b;\n" +
      "    if (r != 0 && ((r < 0) != (b < 0))) q--;   /* 余数与被除数异号才补一 */\n" +
      "    return q;\n" +
      "}\n" +
      "\n" +
      "/* 想把 % 的结果规整到 [0, b)： */\n" +
      "int mod_pos(int a, int b) {\n" +
      "    int r = a % b;\n" +
      "    return r < 0 ? r + b : r;\n" +
      "}\n" +
      "\n" +
      "/* 边界值用更宽类型承接，避开 UB */\n" +
      "long long safe = (long long)INT_MIN / -1;   /* 2147483648 */",
    out: [
      ["-7 / 2", "-3（向零截断，不是 -4）"],
      ["-7 % 2", "-1（余数符号跟被除数）"],
      ["7 / -2", "-3"],
      ["7 % -2", "1（同样是 C99 起明确规定的）"],
      ["INT_MIN / -1", "UB（x86 上是 SIGFPE 崩溃）"]
    ],
    note: "考法：给一段含负数 / 与 % 的代码问输出，或问「为什么用 % 取下标会越界」。记两条：商向零截断；余数符号同被除数。"
  }
];
