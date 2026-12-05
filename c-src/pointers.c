/* ============================================================
 * pointers.c —— C 语言指针与内存的五个经典坑，每个都附「正确写法」
 * 编译：gcc -Wall -Wextra -std=c11 pointers.c -o pointers
 *
 * 这个文件不是「怎么用指针」的教程，而是「哪里会错」的对照表。
 * 每个 pitfall_* 函数演示一种真实会踩的坑。
 * ============================================================ */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <assert.h>

/* ---------- 坑 1：函数内改指针参数，改不动外面的指针 ----------
 * 传参是「值传递」，指针本身也是值。想改调用者的指针，
 * 必须传它的地址，也就是二级指针。 */
static void bad_alloc(int **p)
{
    *p = (int *)malloc(sizeof(int));
    if (*p) **p = 42;
}

static void demo_pass_by_value(void)
{
    int *p = NULL;

    /* 错误示范：如果这里写 p = malloc(...) 在函数里，外面 p 仍是 NULL。
     * 正确做法是传 &p。 */
    bad_alloc(&p);
    assert(p != NULL && *p == 42);
    free(p);
}

/* ---------- 坑 2：数组名在函数参数里退化成指针，sizeof 不再是数组大小 ----------
 *
 * 错误写法（编译会有 -Wsizeof-array-argument 警告，结果不是 40 而是 8）：
 *
 *     size_t wrong_size(int arr[10]) {
 *         return sizeof(arr);   // 参数里 int arr[10] 等价于 int *arr
 *     }
 *
 * 结论：函数里想拿长度，必须额外传一个 n 参数。
 */
static size_t correct_size(const int *arr, size_t n)
{
    return n * sizeof(arr[0]);    /* 长度得由调用者告诉函数 */
}

static void demo_array_decay(void)
{
    int arr[10] = {0};
    size_t real   = sizeof(arr);                 /* 40 */
    size_t in_func = correct_size(arr, 10);      /* 40，但要传 n */
    assert(real == 10 * sizeof(int));
    assert(in_func == real);
}

/* ---------- 坑 3：返回局部数组的地址 ----------
 *
 * 错误写法（编译会有 -Wreturn-local-addr 警告）：
 *
 *     int *bad(void) {
 *         int local[3] = {1,2,3};
 *         return local;      // 函数返回后这块栈内存就无效了
 *     }
 *
 * 正确做法：由调用者提供缓冲区，或者 malloc 后交给调用者 free。
 */
static void fill_array(int *buf, size_t n)
{
    for (size_t i = 0; i < n; i++) buf[i] = (int)(i + 1);
}

static void demo_dangling(void)
{
    int buf[3] = {0};
    fill_array(buf, 3);                   /* 缓冲区由调用者持有，安全 */
    assert(buf[0] == 1 && buf[2] == 3);
}

/* ---------- 坑 4：字符串常量不能改 ---------- */
static void demo_string_literal(void)
{
    /* char *s = "abc";  s[0] = 'x';  // 崩溃或静默失败 */
    char s[] = "abc";             /* 数组形式：内容可修改 */
    s[0] = 'x';
    assert(strcmp(s, "xbc") == 0);

    const char *lit = "abc";      /* 指向常量：只读 */
    assert(strcmp(lit, "abc") == 0);
    /* lit[0] = 'x';  // 编译警告 / 运行崩溃 */
}

/* ---------- 坑 5：free 之后继续用 / 重复 free ---------- */
static void demo_double_free(void)
{
    int *p = (int *)malloc(sizeof(int));
    assert(p != NULL);
    *p = 7;
    free(p);
    p = NULL;                     /* 立刻置空，防止后面误用 */
    assert(p == NULL);

    /* 常见正确姿势：free 后立刻 p = NULL，
     * 这样 if (p) free(p); 是安全的，重复 free 也会被 NULL 检查挡住。 */
    if (p) free(p);
}

/* ---------- 附加：memcpy 与结构体对齐 ---------- */
typedef struct {
    char  a;      /* 1 字节 */
    int   b;      /* 4 字节，需要 4 字节对齐，a 后面会填充 3 字节 */
    char  c;      /* 1 字节 */
} Padded;

static void demo_struct_padding(void)
{
    /* 典型结果：a(1) + padding(3) + b(4) + c(1) + padding(3) = 12 */
    assert(sizeof(Padded) >= 1 + 4 + 1);
    printf("sizeof(Padded) = %zu  (a=1, pad=3, b=4, c=1, pad=3)\n", sizeof(Padded));
    printf("offsetof b      = %zu\n", (size_t)((char *)&((Padded *)0)->b - (char *)0));
}

int main(void)
{
    demo_pass_by_value();
    demo_array_decay();
    demo_dangling();
    demo_string_literal();
    demo_double_free();
    demo_struct_padding();
    printf("all assertions passed\n");
    return 0;
}
