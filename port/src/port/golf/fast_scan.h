// Faster equivalents of byte loops in the translated sprite cutter (FUN_00492000),
// the surface fill (FUN_10011dd0) and the keyed blit (FUN_1005ed80). Each helper
// returns exactly what the original loop left behind (see tools/translate/
// golf.fast_scan.json); they only change how fast the bytes are visited.
#ifndef SIMGOLF_PORT_FAST_SCAN_H
#define SIMGOLF_PORT_FAST_SCAN_H
#include <emmintrin.h>
#include <stdint.h>
#include <string.h>

// Number of leading bytes of p[0..n) equal to 0xFF.
static inline int sg_scan_lead_ff(const uint8_t *p, int n) {
  int i = 0;
  const __m128i ff = _mm_set1_epi8((char)0xFF);
  for (; i + 16 <= n; i += 16) {
    int m = _mm_movemask_epi8(_mm_cmpeq_epi8(_mm_loadu_si128((const __m128i *)(p + i)), ff));
    if (m != 0xFFFF) return i + __builtin_ctz(~m);
  }
  for (; i < n; i++)
    if (p[i] != 0xFF) return i;
  return n;
}

// Number of trailing bytes of p[0..n) equal to 0xFF.
static inline int sg_scan_trail_ff(const uint8_t *p, int n) {
  int i = n;
  const __m128i ff = _mm_set1_epi8((char)0xFF);
  for (; i >= 16; i -= 16) {
    int m = _mm_movemask_epi8(_mm_cmpeq_epi8(_mm_loadu_si128((const __m128i *)(p + i - 16)), ff));
    if (m != 0xFFFF) return n - i + __builtin_clz((unsigned)(~m & 0xFFFF)) - 16;
  }
  for (; i > 0; i--)
    if (p[i - 1] != 0xFF) return n - i;
  return n;
}

// FUN_00492000: leading all-0xFF rows of a w x h block (rows `pitch` apart). With
// flag 0 nothing counts as blank unless w <= 0 (then every row is blank).
static inline int sg_cut_blank_rows_top(const uint8_t *p, int pitch, int w, int h, int flag) {
  int rows = 0;
  while (rows < h) {
    if (w > 0 && (!flag || sg_scan_lead_ff(p, w) < w)) break;
    p += pitch;
    rows++;
  }
  return rows;
}

// Same from the bottom: `last` is the first byte of the last row; rows go upward.
static inline int sg_cut_blank_rows_bottom(const uint8_t *last, int pitch, int w, int h, int flag) {
  int rows = 0;
  while (rows < h) {
    if (w > 0 && (!flag || sg_scan_lead_ff(last, w) < w)) break;
    last -= pitch;
    rows++;
  }
  return rows;
}

// Smallest count of leading 0xFF bytes over h rows, never above w (the start value).
static inline int sg_cut_min_left(const uint8_t *p, int pitch, int w, int h, int flag) {
  int m = w;
  for (int r = 0; r < h && m > 0; r++, p += pitch) {
    int c = (flag && w > 0) ? sg_scan_lead_ff(p, w) : 0;
    if (c < m) m = c;
  }
  return m;
}

// Smallest count of trailing 0xFF bytes over h rows, never above w.
static inline int sg_cut_min_right(const uint8_t *p, int pitch, int w, int h, int flag) {
  int m = w;
  for (int r = 0; r < h && m > 0; r++, p += pitch) {
    int c = (flag && w > 0) ? sg_scan_trail_ff(p, w) : 0;
    if (c < m) m = c;
  }
  return m;
}

// FUN_1005ed80 (forward, unflipped): dst[i] = src[i] for every i with src[i] < 0xFE.
static inline void sg_keyed_row_copy(uint8_t *dst, const uint8_t *src, int n) {
  int i = 0;
  // unsigned src < 0xFE  <=>  not (src == 0xFE || src == 0xFF)  <=>  min(src, 0xFD) == src
  const __m128i lim = _mm_set1_epi8((char)0xFD);
  for (; i + 16 <= n; i += 16) {
    __m128i s = _mm_loadu_si128((const __m128i *)(src + i));
    __m128i keep = _mm_cmpeq_epi8(_mm_min_epu8(s, lim), s);
    __m128i d = _mm_loadu_si128((const __m128i *)(dst + i));
    d = _mm_or_si128(_mm_and_si128(keep, s), _mm_andnot_si128(keep, d));
    _mm_storeu_si128((__m128i *)(dst + i), d);
  }
  for (; i < n; i++)
    if (src[i] < 0xFE) dst[i] = src[i];
}
#endif
