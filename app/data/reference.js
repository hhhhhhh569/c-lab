/* 由 tools/split.mjs 从原单文件模板机械提取，请勿手抄修改。 */
export const BOOK = [
    { ch: 1, title: "程序设计和C语言", pages: "1–14", star: false,
      points: "程序与算法的关系、C 语言发展史、最简单的 C 程序结构、运行 C 程序的四个步骤（编辑→编译→连接→运行）" },
    { ch: 2, title: "算法——程序的灵魂", pages: "15–36", star: false,
      points: "算法的五个特性（有穷性、确定性、有零个或多个输入、有一个或多个输出、有效性）、流程图、N-S 图、伪代码、结构化程序设计" },
    { ch: 3, title: "最简单的C程序设计——顺序程序设计", pages: "37–82", star: true,
      points: "数据类型（int/char/float/double）、常量与变量、自增自减、混合运算与类型转换、printf 格式控制、scanf 的 & 与格式串陷阱" },
    { ch: 4, title: "选择结构程序设计", pages: "83–109", star: true,
      points: "if / else 配对、关系与逻辑运算符优先级、条件运算符 ?:、switch 的 break 与穿透、switch 只能对整型/字符型" },
    { ch: 5, title: "循环结构程序设计", pages: "110–138", star: true,
      points: "while / do-while / for 三者差异（do-while 至少执行一次）、循环嵌套、break 与 continue 的区别" },
    { ch: 6, title: "利用数组处理批量数据", pages: "139–166", star: true,
      points: "一维/二维数组定义与初始化、下标从 0 开始、字符数组与字符串结束标志 '\\0'、strlen 与 sizeof 的差别、常用字符串函数" },
    { ch: 7, title: "用函数实现模块化程序设计", pages: "167–216", star: true,
      points: "函数定义与调用、形参与实参的值传递、函数原型声明、递归调用、数组名作参数退化为指针、局部变量与全局变量、变量存储类别（auto/static/register/extern）" },
    { ch: 8, title: "善于利用指针", pages: "217–292", star: true,
      points: "指针是「带类型的地址」、指针变量定义与引用、指针作函数参数、指针与数组（a[i] 等价 *(a+i)）、指针与字符串、函数指针、指针数组、动态内存分配 malloc/free" },
    { ch: 9, title: "用户自己建立数据类型", pages: "293–330", star: true,
      points: "结构体定义与引用、结构体数组与指针、链表（静态链表与动态链表）、共用体 union、枚举 enum、typedef" },
    { ch: 10, title: "对文件的输入输出", pages: "331–356", star: false,
      points: "文件指针 FILE *、fopen/fclose、字符与字符串读写、格式化读写、二进制读写、文件定位 fseek/ftell、出错检测" }
  ];

export const DS_CHAPTERS = [
    { ch: 1, title: "绪论", pages: "1–12", star: false,
      points: "数据结构三要素（逻辑结构、存储结构、数据运算）、算法的五个特性、时间复杂度与空间复杂度的分析方法。常考：给一段循环代码求复杂度。" },
    { ch: 2, title: "线性表", pages: "13–62", star: true,
      points: "顺序表 vs 链表的取舍、单链表头插尾插、双链表、循环链表、静态链表。重点：在给定结点前插入、链表逆置、找中间结点这类「不用额外空间」的题。" },
    { ch: 3, title: "栈、队列和数组", pages: "63–108", star: true,
      points: "顺序栈与链栈、循环队列判空判满（牺牲一个单元）、栈在括号匹配和表达式求值中的应用、特殊矩阵的压缩存储与下标换算。" },
    { ch: 4, title: "串", pages: "109–123", star: false,
      points: "串的存储结构、朴素模式匹配、KMP 的 next 数组与 nextval 数组求法。KMP 的 next 数组手算几乎是每年必考的小题。" },
    { ch: 5, title: "树与二叉树", pages: "124–193", star: true,
      points: "二叉树五个性质、满二叉树与完全二叉树的编号规律、四种遍历（先/中/后/层）、由两种遍历序列还原二叉树、线索二叉树、哈夫曼树与编码、并查集。" },
    { ch: 6, title: "图", pages: "194–263", star: true,
      points: "邻接矩阵与邻接表的空间代价、BFS/DFS 的复杂度、最小生成树（Prim 与 Kruskal 的适用场景）、最短路径（Dijkstra 不能有负权、Floyd）、拓扑排序与关键路径。" },
    { ch: 7, title: "查找", pages: "264–330", star: true,
      points: "顺序查找、折半查找的判定树与平均查找长度、分块查找、二叉排序树、平衡二叉树（AVL 的四种旋转）、B 树与 B+ 树的区别、散列表的冲突处理与装填因子。" },
    { ch: 8, title: "排序", pages: "331–391", star: true,
      points: "插入类（直接插入、折半插入、希尔）、交换类（冒泡、快速）、选择类（简单选择、堆）、归并、基数排序。必考：八种算法的时空复杂度与稳定性对比、给中间结果判断是哪种排序。" }
  ];

export const SORT_ROWS = [
    ["直接插入排序", "O(n)", "O(n²)", "O(n²)", "O(1)", "稳定", "是"],
    ["冒泡排序", "O(n)", "O(n²)", "O(n²)", "O(1)", "稳定", "是"],
    ["简单选择排序", "O(n²)", "O(n²)", "O(n²)", "O(1)", "不稳定", "是"],
    ["希尔排序", null, null, null, "O(1)", "不稳定", "否"],
    ["快速排序", "O(n log n)", "O(n log n)", "O(n²)", "O(log n)", "不稳定", "否"],
    ["堆排序", "O(n log n)", "O(n log n)", "O(n log n)", "O(1)", "不稳定", "否"],
    ["2 路归并排序", "O(n log n)", "O(n log n)", "O(n log n)", "O(n)", "稳定", "是"],
    ["基数排序", "O(d(n+r))", "O(d(n+r))", "O(d(n+r))", "O(r)", "稳定", "是"]
  ];

export const TREE_FACTS = [
    { k: "非空二叉树第 i 层最多结点数", v: "2^(i-1)" },
    { k: "高度为 h 的二叉树最多结点数", v: "2^h − 1（即满二叉树）" },
    { k: "n 个结点的完全二叉树高度", v: "⌊log₂n⌋ + 1" },
    { k: "叶子数 n₀ 与度为 2 的结点数 n₂", v: "n₀ = n₂ + 1" },
    { k: "编号 i 的左孩子 / 右孩子 / 双亲", v: "2i / 2i+1 / ⌊i/2⌋" },
    { k: "完全二叉树最后一个非叶结点编号", v: "⌊n/2⌋" }
  ];
