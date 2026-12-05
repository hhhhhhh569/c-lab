/* ============================================================
 * stack.c —— 顺序栈 + 两个经典应用：括号匹配、逆序输出
 * 编译：gcc -Wall -Wextra -std=c11 stack.c -o stack
 * ============================================================ */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <assert.h>

#define STACK_CAP 64

typedef struct {
    int data[STACK_CAP];
    int top;              /* 指向「下一个空位」，空栈时为 0 */
} Stack;

static void stack_init(Stack *s) { s->top = 0; }
static int  stack_empty(const Stack *s) { return s->top == 0; }
static int  stack_full(const Stack *s) { return s->top == STACK_CAP; }
static int  stack_size(const Stack *s) { return s->top; }

static int stack_push(Stack *s, int v)
{
    if (stack_full(s)) return 0;      /* 满：返回失败，不覆盖 */
    s->data[s->top++] = v;
    return 1;
}

static int stack_pop(Stack *s, int *out)
{
    if (stack_empty(s)) return 0;     /* 空：必须返回失败，否则读到垃圾值 */
    *out = s->data[--s->top];
    return 1;
}

static int stack_peek(const Stack *s, int *out)
{
    if (stack_empty(s)) return 0;
    *out = s->data[s->top - 1];
    return 1;
}

/* ---------- 应用 1：括号匹配 ----------
 * 遇左括号入栈；遇右括号，栈顶必须是对应的左括号。
 * 扫描结束时栈必须为空，否则说明左括号多了。 */
int brackets_match(const char *s)
{
    Stack st;
    stack_init(&st);

    for (const char *p = s; *p; p++) {
        char c = *p;
        if (c == '(' || c == '[' || c == '{') {
            if (!stack_push(&st, c)) return -1;   /* 栈溢出，视为配不上 */
        } else if (c == ')' || c == ']' || c == '}') {
            int top;
            if (!stack_pop(&st, &top)) return 0;  /* 右括号比左括号多 */
            char want = (c == ')') ? '(' : (c == ']') ? '[' : '{';
            if (top != want) return 0;            /* 类型不匹配 */
        }
    }
    return stack_empty(&st) ? 1 : 0;              /* 左括号多了也不匹配 */
}

/* ---------- 应用 2：用栈把数组逆序 ---------- */
void reverse_by_stack(int *a, int n)
{
    Stack st;
    stack_init(&st);
    for (int i = 0; i < n; i++) stack_push(&st, a[i]);
    for (int i = 0; i < n; i++) stack_pop(&st, &a[i]);
}

int main(void)
{
    Stack s;
    stack_init(&s);
    assert(stack_empty(&s));

    /* 基本操作 */
    for (int i = 1; i <= 3; i++) assert(stack_push(&s, i));
    assert(stack_size(&s) == 3);

    int v;
    assert(stack_peek(&s, &v) && v == 3);   /* 后进先出 */
    assert(stack_pop(&s, &v) && v == 3);
    assert(stack_pop(&s, &v) && v == 2);
    assert(stack_pop(&s, &v) && v == 1);
    assert(!stack_pop(&s, &v));             /* 空栈 pop 必须失败 */

    /* 括号匹配 */
    assert(brackets_match("()") == 1);
    assert(brackets_match("([]){}") == 1);
    assert(brackets_match("((a+b)*c)") == 1);
    assert(brackets_match("(]") == 0);       /* 类型错 */
    assert(brackets_match("(") == 0);        /* 左括号多了 */
    assert(brackets_match(")") == 0);        /* 右括号多了 */
    assert(brackets_match("") == 1);         /* 空串算匹配 */

    /* 逆序 */
    int a[5] = {1, 2, 3, 4, 5};
    reverse_by_stack(a, 5);
    for (int i = 0; i < 5; i++) assert(a[i] == 5 - i);

    printf("all assertions passed\n");
    return 0;
}
