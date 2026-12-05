/* ============================================================
 * binary_tree.c —— 二叉搜索树：插入、查找、三种遍历、高度、释放
 * 编译：gcc -Wall -Wextra -std=c11 binary_tree.c -o binary_tree
 * ============================================================ */
#include <stdio.h>
#include <stdlib.h>
#include <assert.h>

typedef struct TreeNode {
    int value;
    struct TreeNode *left;
    struct TreeNode *right;
} TreeNode;

/* ---------- 插入：返回新的子树根 ----------
 * 递归写法最直观，靠返回值把「新结点」接回父节点的指针。
 * 注意：这里不允许重复值，重复就原样返回。 */
TreeNode *bst_insert(TreeNode *root, int v)
{
    if (root == NULL) {
        TreeNode *n = (TreeNode *)malloc(sizeof(TreeNode));
        if (!n) { fprintf(stderr, "malloc failed\n"); exit(1); }
        n->value = v;
        n->left = n->right = NULL;
        return n;
    }
    if (v < root->value)      root->left  = bst_insert(root->left, v);
    else if (v > root->value) root->right = bst_insert(root->right, v);
    /* v == root->value：已存在，不做任何事 */
    return root;
}

/* ---------- 查找：利用 BST 的大小关系，每层排除一半 ---------- */
TreeNode *bst_find(TreeNode *root, int v)
{
    TreeNode *cur = root;
    while (cur != NULL) {
        if (v == cur->value) return cur;
        cur = (v < cur->value) ? cur->left : cur->right;
    }
    return NULL;
}

/* ---------- 三种遍历 ----------
 * 前序：根 左 右  —— 可以用来复制整棵树
 * 中序：左 根 右  —— BST 的中序一定是升序，这个性质最常考
 * 后序：左 右 根  —— 可以用来释放内存（先放子再放父） */
void preorder(TreeNode *root)
{
    if (!root) return;
    printf("%d ", root->value);
    preorder(root->left);
    preorder(root->right);
}

void inorder(TreeNode *root)
{
    if (!root) return;
    inorder(root->left);
    printf("%d ", root->value);
    inorder(root->right);
}

void postorder(TreeNode *root)
{
    if (!root) return;
    postorder(root->left);
    postorder(root->right);
    printf("%d ", root->value);
}

/* ---------- 高度：空树为 0，单结点为 1 ---------- */
int bst_height(TreeNode *root)
{
    if (!root) return 0;
    int l = bst_height(root->left);
    int r = bst_height(root->right);
    return 1 + (l > r ? l : r);
}

/* ---------- 释放：必须用后序，先子后父 ---------- */
void bst_free(TreeNode *root)
{
    if (!root) return;
    bst_free(root->left);
    bst_free(root->right);
    free(root);
}

/* ---------- 统计结点数 ---------- */
int bst_count(TreeNode *root)
{
    if (!root) return 0;
    return 1 + bst_count(root->left) + bst_count(root->right);
}

int main(void)
{
    /* 按这个顺序插入，树会退化成一条链 —— 顺便演示 BST 的退化问题 */
    int values[] = {50, 30, 70, 20, 40, 60, 80};
    int n = (int)(sizeof(values) / sizeof(values[0]));

    TreeNode *root = NULL;
    for (int i = 0; i < n; i++) root = bst_insert(root, values[i]);

    printf("preorder : "); preorder(root);  printf("\n");
    printf("inorder  : "); inorder(root);   printf("\n");   /* 必须是升序 */
    printf("postorder: "); postorder(root); printf("\n");

    assert(bst_count(root) == 7);
    assert(bst_height(root) == 3);

    /* 中序必须升序 —— 这是 BST 最重要的性质 */
    inorder(root);
    printf("\n");

    assert(bst_find(root, 40) != NULL);
    assert(bst_find(root, 45) == NULL);

    /* 重复插入不应改变结点数 */
    root = bst_insert(root, 50);
    assert(bst_count(root) == 7);

    bst_free(root);

    /* ---------- 退化演示：升序插入变成链 ---------- */
    TreeNode *chain = NULL;
    for (int v = 1; v <= 5; v++) chain = bst_insert(chain, v);
    printf("chain height = %d (n=5, 退化成链时为 5)\n", bst_height(chain));
    assert(bst_height(chain) == 5);
    bst_free(chain);

    printf("all assertions passed\n");
    return 0;
}
