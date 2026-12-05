/* ============================================================
 * linked_list.c —— 单链表：头插、尾插、查找、删除、反转、释放
 * 编译：gcc -Wall -Wextra -std=c11 linked_list.c -o linked_list
 * ============================================================ */
#include <stdio.h>
#include <stdlib.h>
#include <assert.h>

typedef struct Node {
    int value;
    struct Node *next;
} Node;

/* ---------- 创建结点 ---------- */
static Node *node_new(int v)
{
    Node *n = (Node *)malloc(sizeof(Node));
    if (n == NULL) {
        fprintf(stderr, "malloc failed\n");
        exit(1);
    }
    n->value = v;
    n->next  = NULL;
    return n;
}

/* ---------- 头插：O(1)，但插入顺序与遍历顺序相反 ---------- */
Node *push_front(Node *head, int v)
{
    Node *n = node_new(v);
    n->next = head;
    return n;              /* 新头结点要返回给调用者 */
}

/* ---------- 尾插：O(n)，需要 dummy 头结点或二级指针才优雅 ---------- */
Node *push_back(Node *head, int v)
{
    Node *n = node_new(v);
    if (head == NULL) return n;

    Node *cur = head;
    while (cur->next != NULL) cur = cur->next;
    cur->next = n;
    return head;
}

/* ---------- 查找：返回第一个值为 v 的结点，找不到返回 NULL ---------- */
Node *find(Node *head, int v)
{
    for (Node *cur = head; cur != NULL; cur = cur->next) {
        if (cur->value == v) return cur;
    }
    return NULL;
}

/* ---------- 删除：用二级指针，省掉「删除头结点」的特殊分支 ----------
 * 这是链表题里最容易写错的地方。普通写法要单独判断 head，
 * 而 Node **pp 让「修改 head 本身」和「修改某个 next」变成同一件事。 */
Node *remove_value(Node *head, int v)
{
    Node **pp = &head;
    while (*pp != NULL) {
        if ((*pp)->value == v) {
            Node *dead = *pp;
            *pp = dead->next;   /* 让上一个结点的 next 直接跳过它 */
            free(dead);
            return head;        /* 只删第一个 */
        }
        pp = &(*pp)->next;
    }
    return head;
}

/* ---------- 反转：三指针迭代，O(n) 时间 O(1) 空间 ---------- */
Node *reverse(Node *head)
{
    Node *prev = NULL;
    Node *cur  = head;
    while (cur != NULL) {
        Node *next = cur->next;  /* 先存住，否则反转后就找不回来了 */
        cur->next = prev;
        prev = cur;
        cur  = next;
    }
    return prev;                 /* 原来的尾结点成了新头 */
}

/* ---------- 释放：必须从前往后，边存 next 边 free ---------- */
void list_free(Node *head)
{
    while (head != NULL) {
        Node *next = head->next;
        free(head);
        head = next;
    }
}

/* ---------- 打印 ---------- */
void list_print(const char *label, Node *head)
{
    printf("%s: ", label);
    for (Node *cur = head; cur != NULL; cur = cur->next) {
        printf("%d", cur->value);
        if (cur->next) printf(" -> ");
    }
    printf("\n");
}

/* ---------- 自测 ---------- */
static int list_len(Node *head)
{
    int n = 0;
    for (Node *c = head; c; c = c->next) n++;
    return n;
}

int main(void)
{
    Node *h = NULL;

    /* 尾插 1..5 */
    for (int i = 1; i <= 5; i++) h = push_back(h, i);
    list_print("push_back 1..5", h);
    assert(list_len(h) == 5);
    assert(h->value == 1);

    /* 头插 0 */
    h = push_front(h, 0);
    list_print("push_front 0", h);
    assert(h->value == 0);
    assert(list_len(h) == 6);

    /* 查找 */
    assert(find(h, 3) != NULL);
    assert(find(h, 99) == NULL);

    /* 删除中间结点 */
    h = remove_value(h, 3);
    list_print("remove 3", h);
    assert(find(h, 3) == NULL);
    assert(list_len(h) == 5);

    /* 删除头结点 —— 最容易出错的情形 */
    h = remove_value(h, 0);
    list_print("remove head 0", h);
    assert(h->value == 1);
    assert(list_len(h) == 4);

    /* 反转 */
    h = reverse(h);
    list_print("reverse", h);
    assert(h->value == 5);

    list_free(h);
    printf("\nall assertions passed\n");
    return 0;
}
