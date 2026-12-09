/*
 * Near-tie collectible retrieval kernel.
 *
 * Scores every candidate row of V (N x D, row-major float32, rows are
 * L2-normalised embeddings) against a query q (D float32) with a dot
 * product (== cosine for normalised rows), then produces a deterministic
 * ranking: higher score first; exact score ties broken by the public
 * accession sort key (ascending); final tie-break by row id.
 *
 * The library is reentrant: all per-call state is stack/heap local and the
 * shared matrices are read-only, so Python threads may call it concurrently
 * through ctypes.
 */
#define _GNU_SOURCE
#include <stdlib.h>
#include <string.h>

typedef struct {
    const float *scores;
    const int *acc_key;
} rank_ctx_t;

static int compare_ranks(const void *a, const void *b, void *arg) {
    const int ia = *(const int *)a;
    const int ib = *(const int *)b;
    const rank_ctx_t *ctx = (const rank_ctx_t *)arg;
    const float sa = ctx->scores[ia];
    const float sb = ctx->scores[ib];

    if (sa < sb) return 1;   /* larger score ranks first */
    if (sa > sb) return -1;

    const int ka = ctx->acc_key[ia];
    const int kb = ctx->acc_key[ib];
    if (ka < kb) return -1;  /* equal score -> public accession order */
    if (ka > kb) return 1;

    if (ia < ib) return -1;
    if (ia > ib) return 1;
    return 0;
}

/* Raw scores: out[i] = sum_d V[i*D+d] * q[d]. */
void eng_scores(const float *V, int N, int D, const float *q, float *out) {
    for (int i = 0; i < N; ++i) {
        const float *row = V + (size_t)i * (size_t)D;
        float acc = 0.0f;
        for (int d = 0; d < D; ++d) {
            acc += row[d] * q[d];
        }
        out[i] = acc;
    }
}

/*
 * Full retrieval for one query.
 *  - top_idx[0..K-1] / top_sc[0..K-1]: top-K ranked candidates.
 *  - t0/t1: the two challenge pair rows; their 1-based ranks and scores
 *    are returned via r0/r1/s0/s1.
 */
void eng_retrieve(const float *V, const int *acc_key, int N, int D,
                  const float *q, int K,
                  int *top_idx, float *top_sc,
                  int t0, int t1, int *r0, int *r1,
                  float *s0, float *s1) {
    float *scores = (float *)malloc((size_t)N * sizeof(float));
    int *order = (int *)malloc((size_t)N * sizeof(int));
    if (!scores || !order) {
        free(scores);
        free(order);
        *r0 = *r1 = -1;
        *s0 = *s1 = 0.0f;
        return;
    }

    eng_scores(V, N, D, q, scores);

    for (int i = 0; i < N; ++i) order[i] = i;

    rank_ctx_t ctx;
    ctx.scores = scores;
    ctx.acc_key = acc_key;
    qsort_r(order, (size_t)N, sizeof(int), compare_ranks, &ctx);

    if (K > N) K = N;
    for (int k = 0; k < K; ++k) {
        top_idx[k] = order[k];
        top_sc[k] = scores[order[k]];
    }

    int rank0 = -1, rank1 = -1;
    for (int p = 0; p < N; ++p) {
        if (order[p] == t0) rank0 = p + 1;
        if (order[p] == t1) rank1 = p + 1;
    }
    *r0 = rank0;
    *r1 = rank1;
    *s0 = scores[t0];
    *s1 = scores[t1];

    free(order);
    free(scores);
}

/* Number of candidates the kernel was built for (convenience). */
int eng_version(void) { return 1; }
