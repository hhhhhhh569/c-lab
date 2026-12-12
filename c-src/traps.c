/*
 * C traps that are worth more than syntax: each one prints a value that is
 * asserted below, so the numbers shown on the page come from a real run
 * instead of being copied from memory.
 *
 * A few of these lines deliberately provoke compiler warnings -- that warning
 * IS the lesson (e.g. comparing signed with unsigned). The repo requires a
 * zero-warning build for c-src, so those lines are wrapped in a local
 * diagnostic push/ignore/pop with a comment explaining why. Never silence a
 * warning like this in real code; the point here is to demonstrate it.
 *
 * ASCII only: the console codepage on this machine mangles Chinese output.
 */
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <limits.h>
#include <stddef.h>
#include <assert.h>

/* ---- trap: macro without parentheses around the argument ---- */
#define SQ_BAD(x)  x * x
#define SQ_OK(x)   ((x) * (x))

/* ---- trap: short-circuit means the right side may never run ---- */
static int g_calls = 0;
static int bump(void) { g_calls++; return 1; }

typedef struct { char a; int b; char c; } Padded;      /* padded to 12 */
typedef struct { int a; int b; int c; } Packed3;       /* 12, no padding */

int main(void)
{
    /* ---- 1. unsigned wraps; signed overflow is UB ---- */
    unsigned int u = UINT_MAX;
    unsigned int u_wrap = u + 1u;                 /* well defined: wraps to 0 */
    printf("UINT_MAX          = %u\n", u);
    printf("UINT_MAX + 1      = %u\n", u_wrap);

    long long big = (long long)INT_MAX + 1;
    printf("INT_MAX           = %d\n", INT_MAX);
    printf("INT_MAX+1 (ll)    = %lld\n", big);

    /* ---- 2. signed/unsigned comparison converts to unsigned ---- */
    /*
     * `neg < one` is exactly the bug we want to show: the int operand is
     * converted to unsigned, so -1 becomes UINT_MAX, and the comparison
     * comes out FALSE -- even though mathematically -1 < 1 is true.
     * gcc rightly warns here, hence the local suppression.
     */
    int neg = -1;
    unsigned int one = 1u;
    unsigned int neg_as_u = (unsigned int)neg;
    printf("-1 as unsigned    = %u\n", neg_as_u);

#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wsign-compare"
    printf("(-1) < (1u)       = %d\n", neg < one);       /* trap: prints 0 */
#pragma GCC diagnostic pop
    printf("(int)-1 < (int)1  = %d\n", neg < (int)one);  /* fixed: prints 1 */

    /* ---- 3. short-circuit: the right side may never run ---- */
    g_calls = 0;
    if (0 && bump()) { }                 /* bump() never runs */
    printf("calls after 0&&   = %d\n", g_calls);

    g_calls = 0;
    if (1 || bump()) { }                 /* bump() never runs */
    printf("calls after 1||   = %d\n", g_calls);

    g_calls = 0;
    if (1 && bump()) { }                 /* bump() runs */
    printf("calls after 1&&   = %d\n", g_calls);

    /* ---- 4. macro parentheses ---- */
    printf("SQ_BAD(1+2)       = %d\n", SQ_BAD(1 + 2));    /* 1+2*1+2 = 5 */
    printf("SQ_OK(1+2)        = %d\n", SQ_OK(1 + 2));     /* 9 */

    /* ---- 5. struct padding is real bytes ---- */
    printf("sizeof(Padded)    = %zu\n", sizeof(Padded));
    printf("offsetof b        = %zu\n", offsetof(Padded, b));
    printf("sizeof(Packed3)   = %zu\n", sizeof(Packed3));

    /* ---- 6. malloc can fail; the failure must be checked ---- */
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Walloc-size-larger-than="
    void *huge = malloc((size_t)-1);     /* absurd size: allocation fails */
#pragma GCC diagnostic pop
    printf("malloc(SIZE_MAX)  = %s\n", huge == NULL ? "NULL" : "not NULL");
    free(huge);

    /* ---- 7. integer / and % truncate toward zero, not toward floor ---- */
    int na = -7, nb = 2;
    int nq = na / nb;                    /* -3, not -4 */
    int nr = na % nb;                    /* -1, not 1 */
    printf("-7 / 2          = %d\n", nq);
    printf("-7 %% 2          = %d\n", nr);
    printf("7 / -2          = %d\n", 7 / -2);
    printf("7 %% -2          = %d\n", 7 % -2);
    /* INT_MIN / -1 overflows int, so it is UB in int; widen the left operand. */
    long long n_min_div = (long long)INT_MIN / -1;
    printf("INT_MIN/-1 (ll) = %lld\n", n_min_div);
    /* ------------- assertions: the page quotes these ------------- */
    assert(u_wrap == 0u);
    assert(big == 2147483648LL);
    assert(neg_as_u == 4294967295u);
    /* -1 converted to unsigned becomes UINT_MAX, so the comparison is FALSE */
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wsign-compare"
    assert(!(neg < one));
#pragma GCC diagnostic pop
    assert(neg < (int)one);
    assert(g_calls != 0);                /* ran after 1&&bump() */
    assert(SQ_BAD(1 + 2) == 5);
    assert(SQ_OK(1 + 2) == 9);
    assert(sizeof(Padded) == 12);
    assert(offsetof(Padded, b) == 4);
    assert(sizeof(Packed3) == 12);
    /* division truncates toward zero; remainder takes the dividend's sign */
    assert(nq == -3);
    assert(nr == -1);
    assert((na / nb) * nb + (na % nb) == na);
    assert(7 / -2 == -3);
    assert(7 % -2 == 1);
    assert(n_min_div == 2147483648LL);
    assert(huge == NULL);
    return 0;
}
