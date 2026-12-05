# C Lab · C 语言与数据结构练习台

一个用来**练**而不是用来**看**的 C / 数据结构学习页。

在线打开：https://hhhhhhh569.github.io/c-lab/

## 为什么做这个

GitHub 上排序可视化一类的项目已经有几万个，大多是「看动画」。但学 C 和数据结构真正卡住人的地方不是「不知道快排怎么走」，而是：

- 指针传参为什么改不动外面的变量
- `sizeof(arr)` 在函数里为什么不是数组长度
- 结构体为什么平白多出几个字节
- 链表删除头结点为什么要单独判一次
- `free` 之后为什么还能「用」但会出问题

所以这个页面以**易错点对照**和**选择题自测**为主，代码是配角。

## 三个部分

**1. 易错点（5 条）**

每条都是「错误写法 → 为什么错 → 正确写法」，可以展开对照。覆盖：

| # | 坑 | 关键结论 |
|---|---|---|
| 1 | 函数改指针参数 | 值传递，要改指针本身得传二级指针 |
| 2 | 数组传参退化 | 形参 `int arr[10]` 就是 `int *`，长度必须另传 |
| 3 | 返回局部数组地址 | 栈上内存在函数返回后失效，要调用者提供缓冲区 |
| 4 | 改字符串常量 | `"abc"` 在只读段，要可改就用 `char s[]` |
| 5 | free 后继续用 | free 不置空，习惯是 `free(p); p = NULL;` |

**2. 自测（8 题）**

每题四个选项，选完立刻判对错并展开解析。解析讲的是**为什么**，不是「正确答案是 C」。答案位置已打散，不会集中在同一个选项。

题目覆盖：数组下标与指针等价、三种遍历顺序、循环队列判满条件、二级指针的实际用处、结构体内存对齐、malloc/free 语义、数组插入复杂度、栈与队列的区别。

**3. 链表演示**

可以点「头插 / 尾插 / 按值删除 / 反转 / 清空」，实时看到结点变化和对应的时间复杂度提示。头结点会有 `head` 标注，删除时日志会告诉你是「删的是头结点」还是「让前一个 next 跳过它」。

**4. 核心代码**

四个可编译文件的节选：单链表、顺序栈、循环队列、二叉搜索树。

## 仓库里的完整源码

`c-src/` 下面是四个**完整可编译**的文件，每个都自带 `assert` 自测：

```
c-src/
├── linked_list.c    # 头插/尾插/查找/删除/反转/释放
├── stack.c          # 顺序栈 + 括号匹配 + 用栈逆序
├── queue.c          # 循环队列 + 链表队列
├── pointers.c       # 指针五个坑的对照演示
└── binary_tree.c    # BST 插入/查找/三序遍历/高度/释放
```

编译方式（每个都可以单独编译）：

```bash
gcc -Wall -Wextra -std=c11 linked_list.c -o linked_list
./linked_list
```

**所有文件都在 gcc 16.2.0 下用 `-Wall -Wextra` 编译，零警告，运行时 `assert` 全部通过。**

一键验证：

```bash
bash verify.sh              # 编译并运行 c-src 下全部 5 个文件
node tools/check-index.js   # 检查网页：JS 语法、DOM id、答案索引、括号配平
```

## 几个值得留意的实现点

**链表删除用二级指针**

```c
Node *remove_value(Node *head, int v) {
    Node **pp = &head;
    while (*pp != NULL) {
        if ((*pp)->value == v) {
            Node *dead = *pp;
            *pp = dead->next;
            free(dead);
            return head;
        }
        pp = &(*pp)->next;
    }
    return head;
}
```

普通写法要分「删头结点」和「删中间结点」两种情况，这里用 `Node **` 把两者统一成 `*pp = ...`，只有一份代码。

**循环队列的位运算**

```c
#define CAP 8   // 必须是 2 的幂
q->rear = (q->rear + 1) & (CAP - 1);   // 等价于 % CAP
```

要求 `CAP` 是 2 的幂，才能用位与代替取模。满了的判定是 `(rear + 1) % CAP == front`，代价是牺牲一个存储单元。

**反转必须先把 next 存下来**

```c
Node *next = cur->next;   // 先存，否则改完 cur->next 就找不到后面了
cur->next = prev;
prev = cur;
cur = next;
```

## 本地运行

```bash
git clone https://github.com/hhhhhhh569/c-lab.git
cd c-lab
# 网页：直接双击 index.html
# C 源码：
cd c-src && gcc -Wall -Wextra -std=c11 linked_list.c -o linked_list && ./linked_list
```

## Roadmap

- [ ] 加更多数据结构：哈希表、堆、图的邻接矩阵
- [ ] 自测题加错题记录，刷新后保留
- [ ] 链表演示支持在中间位置插入
- [ ] 每个易错点配一道针对性小题

## License

MIT
