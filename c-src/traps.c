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
#include <string.h>
#include <assert.h>

/* ---- trap: macro without parentheses around the argument ---- */
#define SQ_BAD(x)  x * x
#define SQ_OK(x)   ((x) * (x))

/* ---- trap: short-circuit means the right side may never run ---- */
static int g_calls = 0;
static int bump(void) { g_calls++; return 1; }

typedef struct { char a; int b; char c; } Padded;      /* padded to 12 */
typedef struct { int a; int b; int c; } Packed3;       /* 12, no padding */

/* ---- trap: swapping the pointer FORMAL PARAMETERS swaps only the copies ---- */
static void swap_formals(int *p1, int *p2)
{
    int *t = p1;
    p1 = p2;
    p2 = t;
}

/* ---- the correct form: swap what the pointers POINT AT ---- */
static void swap_pointees(int *p1, int *p2)
{
    int t = *p1;
    *p1 = *p2;
    *p2 = t;
}

/* ---- trap: switch without break falls through every following case ---- */
static void grade(int score, char *buf, size_t cap)
{
    size_t n = 0;
    buf[0] = '\0';
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wimplicit-fallthrough"
    switch (score / 10) {
        case 10:
        case 9:  n += (size_t)snprintf(buf + n, cap - n, "A ");
        case 8:  n += (size_t)snprintf(buf + n, cap - n, "B ");
        case 7:  n += (size_t)snprintf(buf + n, cap - n, "C ");
        default: n += (size_t)snprintf(buf + n, cap - n, "D ");
    }
#pragma GCC diagnostic pop
    (void)n;
}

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

    /* ---- 8. switch without break falls through ---- */
    char gbuf[32];
    grade(95, gbuf, sizeof gbuf);  printf("grade(95)       = %s\n", gbuf);
    grade(85, gbuf, sizeof gbuf);  printf("grade(85)       = %s\n", gbuf);
    grade(55, gbuf, sizeof gbuf);  printf("grade(55)       = %s\n", gbuf);

    /* ---- 9. free() does not null the pointer ---- */
    int *fp = malloc(sizeof *fp);
    assert(fp != NULL);
    *fp = 42;
    free(fp);
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wuse-after-free"
    int fp_null = (fp == NULL);
#pragma GCC diagnostic pop
    printf("p==NULL after free = %d\n", fp_null);

    /* ---- 10. string literal is read-only; char[] is a writable copy ---- */
    char lit_arr[] = "abc";
    const char *lit_ptr = "abc";
    lit_arr[0] = 'x';                       /* legal: writes the local copy */
    printf("sizeof(\"abc\")    = %zu\n", sizeof("abc"));
    printf("strlen(\"abc\")    = %zu\n", strlen("abc"));
    printf("sizeof(lit_arr)   = %zu\n", sizeof lit_arr);
    printf("sizeof(lit_ptr)   = %zu\n", sizeof lit_ptr);
    printf("lit_arr after w   = %s\n", lit_arr);
    /* NOT executed: lit_ptr[0] = 'x' is undefined behaviour (write to .rodata)
       and would kill this test binary before the asserts below. */

    /* ---- 11. integer promotion: char/short become int before arithmetic ---- */
    unsigned char uc = 255;
    int uc_plus = uc + 1;                    /* 256: promoted to int */
    unsigned char uc_wrapped = (unsigned char)(uc + 1);   /* 0: wraps on assignment */
    unsigned char flags = 0x0F;
    int inv = ~flags;                        /* -16: ~ applies to the int */
    unsigned int inv_masked = ~(unsigned int)flags & 0xFFu;   /* 240 */
    unsigned short us = 65535;
    int us_plus = us + 1;                    /* 65536 */
    printf("uc+1             = %d\n", uc_plus);
    printf("sizeof(uc+1)     = %zu\n", sizeof(uc + 1));
    printf("(unsigned char)  = %u\n", uc_wrapped);
    printf("~flags           = %d\n", inv);
    printf("~flags & 0xFF    = %u\n", inv_masked);
    printf("us+1             = %d\n", us_plus);

    /* ---- 12. the * in a declaration is part of the type, not a deref ---- */
    int ta = 7;
    int *tp1 = &ta;                 /* declaration: p1 is int *; ta is a real object */
    printf("*tp1             = %d\n", *tp1);        /* deref: 7 */
    *tp1 = 42;                      /* deref on the left: writes through */
    printf("ta after *tp1=42 = %d\n", ta);
    printf("sizeof(int*)     = %zu\n", sizeof(int *));

    /* ---- 13. int * vs float *: same address, different interpretation ---- */
    int ia = 1;
    float fv = 1.0f;
    int *ipa = &ia;                 /* the base type must match the pointee */
    float *fpv = &fv;
    int f_bits;                     /* copy bytes to inspect them without UB */
    memcpy(&f_bits, &fv, sizeof f_bits);
    int i_bits;
    memcpy(&i_bits, &ia, sizeof i_bits);
    float int_as_float;
    memcpy(&int_as_float, &ia, sizeof int_as_float);
    float cast_val = (float)ia;     /* converting the VALUE is fine */
    printf("bits of 1.0f     = 0x%08X\n", (unsigned)f_bits);
    printf("bits of int 1    = 0x%08X\n", (unsigned)i_bits);
    printf("int 1 as float   = %g\n", (double)int_as_float);
    printf("(float)1         = %g\n", (double)cast_val);
    printf("sizeof(int)==sizeof(float) %d\n", (int)(sizeof(int) == sizeof(float)));
    printf("*ipa / *fpv      = %d %g\n", *ipa, (double)*fpv);

    /* ---- 14. swapping the pointer parameters does not touch the caller ---- */
    int sx = 1, sy = 2;
    swap_formals(&sx, &sy);         /* only the copies are swapped */
    int sx_after_bad = sx, sy_after_bad = sy;
    printf("after bad swap   = %d %d\n", sx, sy);
    swap_pointees(&sx, &sy);        /* this one really swaps */
    printf("after good swap  = %d %d\n", sx, sy);

    /* --- 15. wild pointer: an uninitialised local pointer holds garbage --- */
    int wp_a = 7;
    int *wp_ok = &wp_a;              /* correct start: point at a real object */
    *wp_ok = 100;
    int *wp_null = NULL;             /* the other safe start */
    printf("wild: *wp_ok    = %d\n", *wp_ok);
    printf("wild: wp_null==0 = %d\n", wp_null == NULL);
    /* NOT executed: `int *wp; *wp = 100;` is UB. Verified separately that this
       machine happens not to crash (it wrote to a garbage address), which is
       exactly why the trap is dangerous -- it can corrupt silently instead of
       aborting. Only the safe forms are asserted below. */

    /* --- 16. an integer is not an address --- */
    int ia2 = 7;
    int *ap = &ia2;                  /* address must come from &, array name or malloc */
    printf("int-as-addr: *ap = %d\n", *ap);
    /* NOT executed: `int *q = (int *)100; *q = 1;` compiles once you cast, then
       faults on access (exit 0xC0000005). Verified separately, not run here. */
    printf("int-as-addr: (int*)100 has no cast warning, but the address is fake\n");

    /* --- 17. a pointer definition without a base type is not a definition --- */
    int da = 7, db = 8;
    int *dp1 = &da;                  /* base type (int) required */
    int *dp2 = &da, *dp3 = &db;      /* each declarator needs its own * */
    printf("decl: *dp1/dp2/dp3 = %d %d %d | dp2!=dp3 %d\n",
           *dp1, *dp2, *dp3, dp2 != dp3);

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

    /* switch falls through: 95 -> "A B C D", 85 -> "B C D", 55 -> "D" */
    grade(95, gbuf, sizeof gbuf);
    assert(strcmp(gbuf, "A B C D ") == 0);
    grade(85, gbuf, sizeof gbuf);
    assert(strcmp(gbuf, "B C D ") == 0);
    grade(55, gbuf, sizeof gbuf);
    assert(strcmp(gbuf, "D ") == 0);
    /* free() does not null the pointer it is given */
    assert(fp_null == 0);
    /* string literals are read-only by rule; the array form is a writable copy */
    assert(sizeof("abc") == 4);
    assert(strlen("abc") == 3);
    assert(sizeof lit_arr == 4);
    assert(sizeof lit_ptr == 8);
    assert(strcmp(lit_arr, "xbc") == 0);
    /* integer promotion happens before arithmetic; wrapping happens on assignment */
    assert(uc_plus == 256);
    assert(sizeof(uc + 1) == sizeof(int));
    assert(uc_wrapped == 0);
    assert(inv == -16);
    assert(inv_masked == 240u);
    assert(us_plus == 65536);
    /* the * in a declaration is part of the type; the * in an expression is a deref */
    assert(tp1 == &ta);
    assert(ta == 42);
    /* int * and float * differ in how the bytes are READ, not in the address */
    assert(f_bits == 0x3F800000);
    assert(i_bits == 0x00000001);
    assert(int_as_float > 0.0f && int_as_float < 1.0e-40f);   /* 1.401298e-45 */
    assert(cast_val == 1.0f);
    assert(sizeof(int) == sizeof(float));
    /* swapping the pointer parameters changes nothing in the caller */
    assert(sx_after_bad == 1 && sy_after_bad == 2);
    assert(sx == 2 && sy == 1);
    /* a wild pointer is never dereferenced; only the safe starts are asserted */
    assert(wp_ok == &wp_a);
    assert(wp_a == 100);
    assert(wp_null == NULL);
    /* an int is not an address: the only legal route is the address-of operator */
    assert(ap == &ia2);
    assert(*ap == 7);
    /* every declarator carries its own *; dp1/dp2/dp3 are three distinct int* */
    assert(dp1 == &da && dp2 == &da && dp3 == &db);
    assert(*dp1 == 7 && *dp3 == 8);
    assert(dp2 != dp3);
    return 0;
}
