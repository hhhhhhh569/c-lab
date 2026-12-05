/* ============================================================
 * queue.c —— 循环队列（顺序存储）+ 链表队列
 * 编译：gcc -Wall -Wextra -std=c11 queue.c -o queue
 *
 * 循环队列的核心是「牺牲一个单元」来区分空和满，
 * 以及用 & (CAP-1) 代替 % CAP —— 前提是 CAP 是 2 的幂。
 * ============================================================ */
#include <stdio.h>
#include <stdlib.h>
#include <assert.h>

#define CAP 8                     /* 必须是 2 的幂，才能用位与取模 */

typedef struct {
    int data[CAP];
    int front;                    /* 队首元素下标 */
    int rear;                     /* 下一个入队位置 */
} RingQueue;

static void rq_init(RingQueue *q) { q->front = q->rear = 0; }

static int rq_empty(const RingQueue *q) { return q->front == q->rear; }

/* 满的条件：(rear + 1) % CAP == front，即永远空一格 */
static int rq_full(const RingQueue *q)
{
    return ((q->rear + 1) & (CAP - 1)) == q->front;
}

static int rq_size(const RingQueue *q)
{
    return (q->rear - q->front + CAP) & (CAP - 1);
}

static int rq_push(RingQueue *q, int v)
{
    if (rq_full(q)) return 0;
    q->data[q->rear] = v;
    q->rear = (q->rear + 1) & (CAP - 1);
    return 1;
}

static int rq_pop(RingQueue *q, int *out)
{
    if (rq_empty(q)) return 0;
    *out = q->data[q->front];
    q->front = (q->front + 1) & (CAP - 1);
    return 1;
}

static int rq_front(const RingQueue *q, int *out)
{
    if (rq_empty(q)) return 0;
    *out = q->data[q->front];
    return 1;
}

/* ---------- 链表实现：没有容量上限，但每个元素多一个指针 ---------- */
typedef struct QNode {
    int value;
    struct QNode *next;
} QNode;

typedef struct {
    QNode *head;
    QNode *tail;
    int    count;
} LinkedQueue;

static void lq_init(LinkedQueue *q) { q->head = q->tail = NULL; q->count = 0; }

static int lq_push(LinkedQueue *q, int v)
{
    QNode *n = (QNode *)malloc(sizeof(QNode));
    if (!n) return 0;
    n->value = v;
    n->next  = NULL;

    if (q->tail == NULL) {
        q->head = q->tail = n;    /* 空队列：head 和 tail 都指向它 */
    } else {
        q->tail->next = n;        /* 挂到尾部 */
        q->tail = n;              /* 移动尾指针 */
    }
    q->count++;
    return 1;
}

static int lq_pop(LinkedQueue *q, int *out)
{
    if (q->head == NULL) return 0;

    QNode *dead = q->head;
    *out = dead->value;
    q->head = dead->next;
    if (q->head == NULL) q->tail = NULL;   /* 取空后 tail 必须归零 */
    free(dead);
    q->count--;
    return 1;
}

static void lq_free(LinkedQueue *q)
{
    int dummy;
    while (lq_pop(q, &dummy)) { }
}

int main(void)
{
    /* ---------- 循环队列 ---------- */
    RingQueue q;
    rq_init(&q);
    assert(rq_empty(&q));
    assert(rq_size(&q) == 0);

    /* 最多存 CAP-1 个 */
    for (int i = 0; i < CAP - 1; i++) assert(rq_push(&q, i));
    assert(rq_full(&q));
    assert(rq_size(&q) == CAP - 1);
    assert(!rq_push(&q, 999));        /* 满了要拒绝 */

    int v;
    assert(rq_front(&q, &v) && v == 0);

    /* 出队再入队，验证「绕回」是否正确 */
    assert(rq_pop(&q, &v) && v == 0);
    assert(rq_push(&q, 100));
    assert(rq_full(&q));

    /* 全部弹出，顺序必须是 FIFO */
    int expect = 1;
    while (rq_pop(&q, &v)) {
        assert(v == expect || v == 100);
        if (v == 100) break;
        expect++;
    }
    assert(rq_empty(&q));

    /* ---------- 链表队列 ---------- */
    LinkedQueue lq;
    lq_init(&lq);
    assert(lq.count == 0);

    for (int i = 0; i < 5; i++) assert(lq_push(&lq, i * 10));
    assert(lq.count == 5);

    assert(lq_pop(&lq, &v) && v == 0);
    assert(lq_pop(&lq, &v) && v == 10);
    assert(lq.count == 3);

    lq_free(&lq);
    assert(lq.count == 0);
    assert(lq.head == NULL && lq.tail == NULL);

    printf("all assertions passed\n");
    return 0;
}
