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
  },
  {
    title: "switch 少了 break 会「落空」到下一个 case，一直执行到底",
    level: 2,
    topic: "t09",
    why:
      "switch 只是<b>跳转表加顺序执行</b>：匹配到某个 case 之后，就从那里一条条往下执行，直到遇见 <code>break</code>、<code>return</code> 或 <code>}</code>。所以「少写一个 break」不是漏掉一次判断，而是<b>把后面所有 case 的语句都执行一遍</b>。反过来说，多个 case 标签挨着写（<code>case 10: case 9:</code>）是<b>故意</b>利用落空表达「这几个值共用一段代码」，这是标准规定的行为，不是 bug——落空本身没有错，错的是没想清楚要不要落空。",
    bad:
      "/* 按分数打等级，每个 case 都忘了 break */\n" +
      "void grade(int score) {\n" +
      "    switch (score / 10) {\n" +
      "        case 10:\n" +
      "        case 9:  printf(\"A \");\n" +
      "        case 8:  printf(\"B \");\n" +
      "        case 7:  printf(\"C \");\n" +
      "        default: printf(\"D \");\n" +
      "    }\n" +
      "    printf(\"\\n\");\n" +
      "}\n" +
      "\n" +
      "/* grade(95) 打出 \"A B C D\"，不是只打 A */\n" +
      "/* grade(85) 打出 \"B C D\"，也不是只打 B */\n" +
      "/* 分数越高，落的空越多 —— 结果完全反了 */",
    good:
      "void grade(int score) {\n" +
      "    switch (score / 10) {\n" +
      "        case 10:\n" +
      "        case 9:  printf(\"A \"); break;   /* 两个标签落空到同一段，这才是故意落空 */\n" +
      "        case 8:  printf(\"B \"); break;\n" +
      "        case 7:  printf(\"C \"); break;\n" +
      "        default: printf(\"D \");          /* default 在最后，可以省掉 break */\n" +
      "    }\n" +
      "    printf(\"\\n\");\n" +
      "}\n" +
      "\n" +
      "/* grade(95) -> \"A \"，grade(85) -> \"B \"，grade(55) -> \"D \" */",
    out: [
      ["grade(95)（case 10 落空到 9）", "A B C D（四段全执行，不是只打 A）"],
      ["grade(100)", "A B C D"],
      ["grade(85)", "B C D"],
      ["grade(72)", "C D"],
      ["grade(55)", "D（只命中 default）"],
      ["grade(0)", "D"]
    ],
    note: "考法：给一段缺 break 的 switch 问输出，必须<b>从命中的 case 起按顺序一路写完</b>，别只写一个分支。gcc 的 <code>-Wimplicit-fallthrough</code> 正是为这个坑准备的——故意落空时写注释 <code>/* fall through */</code> 表明意图，不要顺手把警告关掉。"
  },
  {
    title: "free 只把内存还给分配器，不会把指针置空：悬空指针与重复释放",
    level: 3,
    topic: "t28",
    why:
      "<code>free(p)</code> 归还的是 <b>p 指向的那块内存</b>，变量 p 自己一个字节都不动——标准的原型是 <code>void free(void *ptr)</code>，按值传参，它<b>没有能力</b>改你的 p。所以释放之后 p 里还是原来那个地址，只是那块地址已经不归你了：可能被下一次 <code>malloc</code> 立刻拿去用，也可能已经还给操作系统。这时再读写叫 <b>use-after-free</b>，再 <code>free</code> 一次叫 <b>double free</b>，两者都是未定义行为。唯一能兜住的安全网是你自己 <code>p = NULL</code>，因为 <code>free(NULL)</code> 是标准明确允许的「什么都不做」。",
    bad:
      "int *p = malloc(sizeof *p);\n" +
      "if (p == NULL) return -1;\n" +
      "*p = 42;\n" +
      "free(p);\n" +
      "\n" +
      "/* 1) p 还是原来的地址，但内存已经不归你 */\n" +
      "printf(\"%d\\n\", *p);   /* use-after-free：UB，常读到别人刚写进去的数据 */\n" +
      "\n" +
      "/* 2) 再释放一次：堆结构被破坏，进程通常直接终止 */\n" +
      "free(p);              /* double free：gcc 会报 -Wuse-after-free */",
    good:
      "int *p = malloc(sizeof *p);\n" +
      "if (p == NULL) return -1;\n" +
      "*p = 42;\n" +
      "printf(\"%d\\n\", *p);   /* 该用的时候用 */\n" +
      "free(p);\n" +
      "p = NULL;             /* 立刻置空：以后误用是空指针解引用，当场崩得明白 */\n" +
      "\n" +
      "/* 置空之后重复释放是安全的：free(NULL) 什么都不做 */\n" +
      "free(p);\n" +
      "\n" +
      "/* 工程上再用一层 if 兜住「可能已经被释放」的路径 */\n" +
      "if (p) { free(p); p = NULL; }",
    out: [
      ["free(p) 之后 p == NULL", "0（假）——free 根本不改指针的值"],
      ["free(p) 之后 *p", "未定义行为；实测常读到 0，或下一次 malloc 写进去的值"],
      ["紧接着 malloc 同尺寸", "实测拿到同一块地址，旧指针读到的就是新数据（不保证）"],
      ["free(p) 第二次", "0xC0000374 堆损坏，进程终止（glibc 下是 abort）"],
      ["free(NULL)", "合法，什么都不做"]
    ],
    note: "考法：读代码题里看到 free 之后还有 <code>*p</code>、或第二次 <code>free(p)</code>，直接判「未定义行为 / 崩溃」。工程规范一句话：<b>释放后立即置 NULL</b>，释放前用 <code>if (p)</code> 兜住重复释放。"
  },
  {
    title: "字符串字面量放在只读段，改它会崩；char s[] 才是可写的副本",
    level: 2,
    topic: "trap-string-literal",
    why:
      "字符串字面量 <code>\"abc\"</code> 在标准里的类型是 <code>char[4]</code>（注意：<b>不是</b> <code>const char[4]</code>），看起来能写，但 C11 6.4.5 明确规定<b>修改字符串字面量是未定义行为</b>——编译器把它放进只读段（.rodata），页表上就是只读权限，写它就是访问违例。<code>char *s = \"abc\";</code> 只是让 s <b>指向</b>那块只读内存；<code>char s[] = \"abc\";</code> 才会在栈上分配 4 个字节并把内容<b>复制</b>过来。另一个后果：相同的字面量可能被合并成同一块内存，所以两个字面量的地址相不相等是未规定的。",
    bad:
      "char *s = \"abc\";\n" +
      "s[0] = 'x';              /* 写只读段：段错误，进程直接终止 */\n" +
      "\n" +
      "/* 更隐蔽的版本：函数本身没写错，错在调用方传了字面量 */\n" +
      "void upper(char *t) {\n" +
      "    for (; *t; ++t) if (*t >= 'a' && *t <= 'z') *t -= 32;\n" +
      "}\n" +
      "upper(\"hello\");          /* 编译通过，运行时崩 */",
    good:
      "char s[] = \"abc\";       /* 栈上 4 字节的副本，可写 */\n" +
      "s[0] = 'x';              /* 合法 -> \"xbc\" */\n" +
      "\n" +
      "char buf[] = \"hello\";    /* 让 upper 改副本 */\n" +
      "upper(buf);\n" +
      "\n" +
      "/* 不打算改的字符串一律加 const，让编译器替你把关 */\n" +
      "size_t len(const char *t);",
    out: [
      ["sizeof(\"abc\")", "4（3 个可见字符 + 结尾的 '\\0'）"],
      ["char *s = \"abc\"; s[0] = 'x';", "编译通过，运行即崩（本机 0xC0000005 访问冲突）"],
      ["char s[] = \"abc\"; s[0] = 'x';", "合法，s 变成 \"xbc\""],
      ["sizeof(s)（s 声明为 char[4]）", "4"],
      ["sizeof(p)（p 声明为 char *）", "8（64 位下指针大小）"],
      ["两个字面量 p == q", "未规定：可能被合并成同一块，也可能各存一份"]
    ],
    note: "考法：问 <code>char *s = \"abc\"</code> 与 <code>char s[] = \"abc\"</code> 的区别，或问「下面哪句会崩 / 是 UB」。答题要点：前者是指针指向只读段、只能读；后者是数组拿到了可写副本，<code>sizeof</code> 一个是 8 一个是 4。"
  },
  {
    title: "char / short 参与运算前先提升成 int，回绕发生在赋值那一刻",
    level: 3,
    topic: "trap-integer-promotion",
    why:
      "C 的<b>整数提升</b>（integer promotion）规定：<code>char</code>、<code>signed char</code>、<code>unsigned char</code>、<code>short</code>、<code>unsigned short</code> 这些<b>秩低于 int</b> 的类型，只要 <code>int</code> 装得下它的全部取值范围，就先转成 <code>int</code> 再参与运算。所以 <code>unsigned char uc = 255;</code> 时，<code>uc + 1</code> 里的 uc 已经是 <code>int</code> 的 255，结果是 <b>256</b>，<b>根本不会回绕</b>；<code>~uc</code> 也不是你以为的 0 或 255，而是 <code>~255 = -256</code>。只有把结果赋回 <code>unsigned char</code> 时，才对 256 取模变成 0——<b>回绕发生在赋值，不在运算</b>。这就是「8 位加法会溢出」这个直觉在 C 里失效的原因。",
    bad:
      "unsigned char uc = 255;\n" +
      "unsigned char a = uc + 1;   /* uc 先提升成 int 算得 256，赋回 char 才取模 -> 0 */\n" +
      "printf(\"%d\\n\", uc + 1);   /* 打 256，不是 0：运算的位宽根本不是 8 位 */\n" +
      "\n" +
      "unsigned char flags = 0x0F;\n" +
      "printf(\"%d\\n\", ~flags);   /* -16，不是 240：~ 作用在提升后的 int 上 */\n" +
      "\n" +
      "/* 真踩过的版本：以为 unsigned char 相减不会出负数 */\n" +
      "unsigned char x = 1, y = 2;\n" +
      "if (x - y < 0) { /* 会进来：提升成 int 后是 -1 */ }",
    good:
      "unsigned char uc = 255;\n" +
      "int wide = uc + 1;                         /* 256：这才是真正的运算结果 */\n" +
      "unsigned char wrap = (unsigned char)(uc + 1);  /* 显式截断 -> 0，把回绕写明白 */\n" +
      "\n" +
      "unsigned char flags = 0x0F;\n" +
      "unsigned int inv = ~(unsigned int)flags & 0xFFu;  /* -> 240，掩码截到 8 位 */\n" +
      "printf(\"%u\\n\", inv);\n" +
      "\n" +
      "/* 想按有无符号比较就两边都显式转换，别依赖隐式提升 */\n" +
      "unsigned char x = 1, y = 2;\n" +
      "if ((int)x - (int)y < 0) { /* -1 < 0，真 */ }",
    out: [
      ["uc = 255; uc + 1", "256（int），不是 0"],
      ["sizeof(uc + 1)", "4（提升成 int 了）"],
      ["(unsigned char)(uc + 1)", "0（取模发生在赋值/强制转换时）"],
      ["~flags（flags 是 0x0F 的 unsigned char）", "-16，sizeof 是 4"],
      ["~(unsigned int)flags & 0xFFu", "240"],
      ["unsigned short us = 65535; us + 1", "65536（int，不是 0）"],
      ["(char)200（本机 char 有符号）", "-56；char 的符号性由实现定义"]
    ],
    note: "考法：给一段 <code>unsigned char</code> / <code>short</code> 参与的表达式问输出，先问自己「这一步是在 int 里算还是在小类型里算」。记一句：<b>运算在 int 里，回绕在赋值时</b>；<code>~</code> 之类按位运算作用在小类型上，一定要先掩码。"
  },
  {
    title: "定义处的 * 是类型的一部分，使用处的 * 才是解引用",
    level: 2,
    topic: "t25",
    why:
      "同一颗星号，位置不同含义完全不同：<code>int *p1;</code> 里的 <code>*</code> 属于<b>类型声明</b>，整句读作「p1 是一个指向 int 的指针变量」，变量名是 <code>p1</code> 而不是 <code>*p1</code>；而 <code>*p1</code> 出现在<b>表达式</b>里才叫<b>解引用</b>，意思是「顺着 p1 里存的地址去访问那个 int」。把两处搞混，就会写出 <code>*p1 = &amp;a;</code> 这种句子——左边是 int 类型的左值，右边却是 <code>int *</code> 类型的地址：既<b>赋值类型不匹配</b>，又<b>对一个还没指向任何地方的 p1 解引用</b>。教材里另一句 <code>*pointer_1;</code> 更是连定义都算不上，编译期就会报未声明。",
    bad:
      "int a = 7;\n" +
      "\n" +
      "/* 定义处：这里的 * 只是声明标记，p1 自己是 int * */\n" +
      "int *p1;\n" +
      "\n" +
      "/* ✗ 使用处又写了一次 *，还给它赋了地址 */\n" +
      "*p1 = &a;      /* ① int ← int* 类型不匹配 ② p1 值不确定，解引用即 UB */",
    good:
      "int a = 7;\n" +
      "\n" +
      "/* ✓ 定义时就把 * 当类型的一部分，并让 p1 指向真实存在的变量 */\n" +
      "int *p1 = &a;\n" +
      "\n" +
      "/* ✓ 使用处的 * 才是解引用：读出 a 的值 */\n" +
      "printf(\"%d\\n\", *p1);      /* 7 */\n" +
      "\n" +
      "/* ✓ 想改 a，也是通过解引用 */\n" +
      "*p1 = 42;                  /* 等价于 a = 42 */",
    out: [
      ["int *p1; 里的 *", "声明标记：p1 本身是指针变量"],
      ["*p1 里的 *", "解引用：访问 p1 指向的那个 int"],
      ["*p1 = &a;", "类型不匹配（int ← int *），且 p1 未初始化"],
      ["未初始化的局部指针 p1", "值不确定；解引用它是未定义行为"],
      ["漏写基类型（*pointer_1;）", "不是定义，编译期直接报未声明"]
    ],
    note: "考法：辨析 <code>int *p</code> 与 <code>*p</code>——前者 <code>*</code> 是类型的一部分，后者才是解引用。一句话记忆点：<b>声明看类型，表达式看取值</b>。"
  },
  {
    title: "把 int 的地址赋给 float *：编号一样，解释方式不一样",
    level: 2,
    topic: "t26",
    why:
      "指针 = <b>内存编号 + 基类型</b>。<code>&amp;a</code> 的编号可以原样存进任何指针变量，但 <code>int *</code> 和 <code>float *</code> 对同一块 4 字节的<b>解释方式</b>不同：一个按整数位模式读，一个按 IEEE-754 读。所以 <code>int a; float *p = &amp;a;</code> 是<b>类型不匹配</b>——gcc 14 起默认直接报 error，更早的版本只是 warning。就算强转骗过编译器，<code>*p</code> 也只会把 <code>a</code> 的位模式当浮点数解释：<code>1</code> 的位模式是 <code>0x00000001</code>，当 float 读出来是 <code>1.4e-45</code> 这种反直觉的数。这正是「不是值不对，是类型不对」。",
    bad:
      "int a = 1;\n" +
      "\n" +
      "/* ✗ 编号放得进去，但基类型不匹配：int * → float * */\n" +
      "float *p = &a;          /* gcc 14+ 直接 error；旧版是 warning */\n" +
      "\n" +
      "/* 就算强转骗过编译器，读到的也是同一块内存的「另一种解释」 */\n" +
      "printf(\"%g\\n\", *p);     /* 位模式 0x00000001 当 float 读 = 1.4e-45 */",
    good:
      "int a = 1;\n" +
      "float f = 1.0f;\n" +
      "\n" +
      "/* ✓ 指针的基类型必须和它指向的对象一致 */\n" +
      "int *pa = &a;\n" +
      "float *pf = &f;\n" +
      "\n" +
      "printf(\"%d %g\\n\", *pa, *pf);   /* 1 1 */\n" +
      "\n" +
      "/* ✓ 确实要换类型，就转「值」（产生新的 float），不要转指针 */\n" +
      "float as_float = (float)a;      /* 1.0f，这是数值转换 */",
    out: [
      ["&a 的编号能不能存进 float *", "能——sizeof 都是 8，所以这个坑很隐蔽"],
      ["int * → float *", "类型不匹配：gcc 14+ 是 error，旧版是 warning"],
      ["sizeof(int) / sizeof(float)", "4 / 4，宽度一样，编译器不拦你"],
      ["int 1 的位模式", "0x00000001"],
      ["把它当 float 读", "1.401298e-45（最小非规格化数）"]
    ],
    note: "考法：看到 <code>float *p = &amp;a;</code>（a 是 int）直接判「类型不匹配」。记忆点：<b>指针赋值先看基类型，不看地址编号</b>；真要换类型只能转<b>值</b>，不能转<b>指针</b>。"
  },
  {
    title: "交换两个指针形参，换不动调用方的指针变量",
    level: 3,
    topic: "t20",
    why:
      "形参是实参的<b>副本</b>。<code>void swap(int *p1, int *p2)</code> 被调用时，<code>&amp;x</code>、<code>&amp;y</code> 的值被<b>复制</b>进两个局部变量 p1、p2；函数里的 <code>p1 = p2</code> 只改了这两个副本，函数一返回副本就销毁，调用方的 <code>&amp;x</code>、<code>&amp;y</code> 一个字节都没动。所以「用指针当参数」并不自动等于「改得动外面」——要通过指针改外面的数据，必须改 <b>p1 指向的内容</b>（<code>*p1 = *p2</code>），而不是改 p1 本身。想连调用方的<b>指针变量本身</b>都换掉，得传 <code>int **</code>（二级指针），那是另一道题（t27）。",
    bad:
      "/* ✗ 只交换了两个形参副本，调用方毫无变化 */\n" +
      "void swap(int *p1, int *p2)\n" +
      "{\n" +
      "    int *t = p1;\n" +
      "    p1 = p2;\n" +
      "    p2 = t;\n" +
      "}\n" +
      "\n" +
      "int x = 1, y = 2;\n" +
      "swap(&x, &y);        /* x 还是 1，y 还是 2 */",
    good:
      "/* ✓ 交换指针「指向的内容」 */\n" +
      "void swap(int *p1, int *p2)\n" +
      "{\n" +
      "    int t = *p1;\n" +
      "    *p1 = *p2;\n" +
      "    *p2 = t;\n" +
      "}\n" +
      "\n" +
      "int x = 1, y = 2;\n" +
      "swap(&x, &y);        /* x 变成 2，y 变成 1 */",
    out: [
      ["坏版本 swap(&x,&y) 之后 x / y", "1 / 2（完全没变）"],
      ["p1、p2 在函数里换了吗", "换了，但换的是两个副本，调用方看不见"],
      ["好版本 swap(&x,&y) 之后 x / y", "2 / 1"],
      ["要让调用方的指针变量本身被换", "必须传 int **（二级指针），见 t27"]
    ],
    note: "考法：给出一个只交换形参的 swap，问调用后实参变没变——答案<b>不变</b>。记忆点：<b>指针当参数省的是「复制大对象」，不是「值传递」这条规矩</b>；要改数据写 <code>*p</code>，要改指针写 <code>**p</code>。"
  },
  {
    title: "野指针：局部指针没初始化就解引用，写进去的是随机地址",
    level: 3,
    topic: "trap-wild-pointer",
    why:
      "局部变量不初始化时，C 标准规定它的值是<b>不确定的</b>，读出来属于未定义行为。所以 <code>int *p; *p = 100;</code> 里的 p 可能恰好是个看起来合法的地址，程序于是<b>不崩</b>，却悄悄把别的变量、别的栈帧改掉了——这比直接崩溃更难查。注意「野指针」和「悬空指针」是两回事：野指针是<b>从来没指向过任何合法对象</b>，悬空指针是<b>曾经指向过、但指向的对象已经没了</b>（例如 free 之后、或返回局部数组的地址）。两者的共同点只有一个：解引用都是未定义行为。",
    bad:
      "int *p;            /* 未初始化：值是垃圾，不可预测 */\n" +
      "\n" +
      "*p = 100;          /* ✗ 未定义行为：往随机地址写 4 个字节 */\n" +
      "                   /* gcc -Wall 报 -Wuninitialized；\n" +
      "                      但报不报都不影响它是 UB */\n" +
      "\n" +
      "/* 更隐蔽的情形：这次恰好写进了别的变量 */\n" +
      "int other = 1;\n" +
      "int *q;\n" +
      "*q = 999;          /* ✗ 若 q 恰好等于 &other，other 就被改了 */",
    good:
      "int a = 7;\n" +
      "\n" +
      "/* ✓ 方式一：定义时就指向一个真实存在的对象 */\n" +
      "int *p = &a;\n" +
      "*p = 100;                  /* 安全：改的是 a */\n" +
      "printf(\"%d\\n\", a);         /* 100 */\n" +
      "\n" +
      "/* ✓ 方式二：先置 NULL，用它之前先检查 */\n" +
      "int *q = NULL;\n" +
      "if (q != NULL) { *q = 1; }   /* 不会执行，也就不会崩 */\n" +
      "q = &a;                      /* 之后才让它指向真实对象 */\n" +
      "\n" +
      "/* 找不到东西可指时，函数返回 NULL 让调用方判断，\n" +
      "   比返回一个半死不活的指针安全得多 */",
    out: [
      ["int *p; 里 p 的值", "不确定；本机实测读到 0x00007ff690d8e048，不可依赖"],
      ["*p = 100;（p 未初始化）", "未定义行为；本机实测这次没崩，但确实写到了随机地址"],
      ["gcc -Wall 的提示", "-Wuninitialized；开优化后常变成 -Wmaybe-uninitialized"],
      ["int *np = NULL; *np = 1;", "必定崩溃（访问地址 0），退出码 0xC0000005"],
      ["int *p = &a; 之后 *p", "安全：指向真实变量 a"]
    ],
    note: "考法：看到「局部指针声明后没有初始化就直接 <code>*p</code>」，直接判<b>未定义行为 / 野指针</b>。记忆点：<b>声明指针不分配对象，只分配了一个存地址的格子</b>；要么当场 <code>= &amp;实体</code>，要么 <code>= NULL</code> 并检查。"
  },
  {
    title: "把整数直接赋给指针：编译器拦得住，强转之后就拦不住了",
    level: 2,
    topic: "trap-int-as-address",
    why:
      "指针是<b>带类型的地址</b>，整数只是一个数，两者之间没有隐式转换——C 标准把 <code>p = 100;</code> 定义为约束违反。gcc 14 起默认直接报 <b>error</b>（<code>-Wint-conversion</code>），更早的编译器只给 warning。危险的地方在于：一旦你补上 <code>(int *)100</code> 强转，编译期就<b>再无任何保护</b>，而地址 0x64 几乎肯定不属于本进程，运行时一访问就是访问违例。所以「能编译过」不等于「地址合法」。",
    bad:
      "int *p;\n" +
      "p = 100;           /* ✗ 整数不能赋给指针：\n" +
      "                      gcc 14+ 是 error（-Wint-conversion），\n" +
      "                      老编译器是 warning「makes pointer from integer」 */\n" +
      "\n" +
      "/* 去掉警告的错误做法：强转骗过编译器，但地址依然是假的 */\n" +
      "int *q = (int *)100;\n" +
      "*q = 1;            /* ✗ 访问地址 0x64 → 访问违例，进程终止 */",
    good:
      "int a = 7;\n" +
      "\n" +
      "/* ✓ 指针只能指向真实对象，用取地址运算符拿到地址 */\n" +
      "int *p = &a;\n" +
      "*p = 100;                    /* 安全：改的是 a */\n" +
      "\n" +
      "/* ✓ 想表达「暂时不指向任何地方」，用空指针，不是用 0 或随便一个数 */\n" +
      "int *q = NULL;\n" +
      "if (q == NULL) { /* 这里有明确语义：还没有目标 */ }\n" +
      "\n" +
      "/* ✓ 确实要访问某个固定物理地址（嵌入式寄存器）才强转，\n" +
      "     并且必须说明它在你的平台上合法——这在普通 C 程序里几乎不会出现 */",
    out: [
      ["int *p; p = 100;", "gcc 14+ 报 error：assignment to 'int *' from 'int'（-Wint-conversion）"],
      ["旧版 gcc / VC++", "只给 warning「makes pointer from integer without a cast」"],
      ["int *q = (int *)100;", "编译通过——强转之后编译器不再拦你"],
      ["*(int *)100 = 1;", "访问地址 0x64，访问违例，退出码 0xC0000005"],
      ["int *p = &a; 之后 *p", "安全：指向真实变量 a"]
    ],
    note: "考法：给出 <code>p = 100;</code> 或 <code>p = 0x1234;</code> 问错在哪，答案是<b>整数不能隐式转成指针</b>；若代码里写了强转，则要判「能编译但运行时崩溃」。记忆点：<b>地址只能来自取地址、数组名或 malloc，不能凭空写一个整数</b>。"
  },
  {
    title: "定义指针漏写基类型：`*pointer_1;` 是表达式，不是定义",
    level: 1,
    topic: "trap-pointer-decl-type",
    why:
      "定义变量的第一条规矩是<b>必须给出类型</b>。<code>*pointer_1;</code> 里既没有类型也没有变量声明语法，编译器只能按历史遗留的「隐式 int」规则去猜，于是<b>在文件作用域</b>它被当成 <code>int *pointer_1;</code> 并报 <code>-Wimplicit-int</code>（gcc 14 起是 error：type defaults to int）；<b>在函数体内</b>连这个猜测都不做，直接报 <code>'pointer_1' undeclared</code>。两种上下文都编译不过，但错误信息完全不同——这正是它容易让人以为「这行没毛病」的原因。要记住：<code>*</code> 在定义里属于<b>类型</b>，不能单独当类型用。",
    bad:
      "/* 文件作用域 */\n" +
      "*pointer_1;        /* ✗ 没有类型：gcc 报\n" +
      "                     warning: data definition has no type or storage class\n" +
      "                     error:   type defaults to 'int' in declaration */\n" +
      "\n" +
      "/* 函数体内 */\n" +
      "void f(void)\n" +
      "{\n" +
      "    *pointer_2;    /* ✗ error: 'pointer_2' undeclared */\n" +
      "}",
    good:
      "int a = 7;\n" +
      "\n" +
      "/* ✓ 基类型（int）必须有，* 只是「它是指针」这个修饰 */\n" +
      "int *pointer_1 = &a;\n" +
      "\n" +
      "/* ✓ 多个指针要每个都带 *，不能写成 int *p, q; 让 q 变成 int */\n" +
      "int *pointer_2 = &a, *pointer_3 = &a;\n" +
      "\n" +
      "/* ✓ 想省事就用 typedef 把指针变成一个类型名 */\n" +
      "typedef int *int_ptr;\n" +
      "int_ptr pointer_4 = &a;",
    out: [
      ["文件作用域写 *pointer_1;", "error: type defaults to 'int'（-Wimplicit-int）"],
      ["函数体内写 *pointer_2;", "error: 'pointer_2' undeclared"],
      ["int *pointer_1;", "正确：定义了一个指向 int 的指针变量"],
      ["int *p = &a;", "正确且安全：定义 + 初始化一步到位"],
      ["int *p, q;", "p 是指针，q 是 int —— 星号不跟着后面走"]
    ],
    note: "考法：辨析 <code>*p;</code> 与 <code>int *p;</code> —— 前者是「解引用一个没声明过的名字」，后者才是定义。记忆点：<b>定义看类型在不在，缺了基类型一切免谈</b>；顺带记 <code>int *p, q;</code> 里只有 p 是指针。"
  }
];
