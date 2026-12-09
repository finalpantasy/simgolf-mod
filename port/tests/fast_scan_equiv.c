// Checks port/src/port/golf/fast_scan.h against the original translated loops
// (copied below) on random data. Build: clang-cl /O2 -I../src fast_scan_equiv.c
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include "port/golf/fast_scan.h"

static uint32_t rs = 12345;
static uint32_t rnd(void) { rs = rs * 1664525u + 1013904223u; return rs >> 8; }

// --- original loops, one per helper ---
static int ref_top(const uint8_t *p, int pitch, int w, int h, int flag) {
  int iVar8 = 0, n = 0;
  if (0 < h) {
    do {
      int x = 0;
      if (0 < w) {
        do {
          if (p[x] != 0xFF || !flag) goto done;
          x++;
        } while (x < w);
      }
      p += pitch; iVar8++; n++;
    } while (iVar8 < h);
  }
done:
  return n;
}
static int ref_bottom(const uint8_t *last, int pitch, int w, int h, int flag) {
  int iVar8 = 0, n = 0;
  const uint8_t *iVar3 = last - 1;
  if (0 < h) {
    int iVar5 = w;
    do {
      for (; 0 < iVar5; iVar5--)
        if (iVar3[iVar5] != 0xFF || !flag) goto done;
      iVar3 -= pitch; iVar8++; n++; iVar5 = w;
    } while (iVar8 < h);
  }
done:
  return n;
}
static int ref_left(const uint8_t *p, int pitch, int w, int h, int flag) {
  int m = w;
  for (; h > 0; h--) {
    int i = 0;
    if (0 < w) { do { if (p[i] != 0xFF || !flag) break; i++; } while (i < w); }
    if (i < m) m = i;
    p += pitch;
  }
  return m;
}
static int ref_right(const uint8_t *p, int pitch, int w, int h, int flag) {
  int m = w;
  for (; h > 0; h--) {
    int c = 0, k = w;
    while (0 < k && p[-1 + k] == 0xFF && flag) { c++; k--; }
    if (c < m) m = c;
    p += pitch;
  }
  return m;
}
static void ref_keyed(uint8_t *dst, const uint8_t *src, int n) {
  for (int i = 0; i < n; i++) if (src[i] < 0xFE) dst[i] = src[i];
}

int main(void) {
  static uint8_t img[200 * 200], d1[4096], d2[4096], s[4096];
  long bad = 0, cases = 0;
  for (int iter = 0; iter < 300000; iter++) {
    int pitch = 1 + rnd() % 200, w = (int)(rnd() % 70) - 2, h = (int)(rnd() % 9) - 1;
    if (w > pitch) w = pitch;
    int flag = rnd() % 8 != 0;
    int density = rnd() % 5;   // how often a pixel is opaque
    for (int i = 0; i < 200 * 200; i++) img[i] = (rnd() % 16 < (uint32_t)density) ? (uint8_t)(rnd() % 255) : 0xFF;
    if (rnd() % 3 == 0) for (int i = 0; i < 200 * 200; i++) img[i] = 0xFF;
    if (h > 0 && w > 0 && (long)pitch * h + w > 200 * 200) continue;
    const uint8_t *base = img + 16;   // room for the original's p[-1] and last - 1 reads
    const uint8_t *last = base + (h > 0 ? (long)(h - 1) * pitch : 0);
    cases++;
    if (sg_cut_blank_rows_top(base, pitch, w, h, flag) != ref_top(base, pitch, w, h, flag)) bad++;
    if (sg_cut_blank_rows_bottom(last, pitch, w, h, flag) != ref_bottom(last, pitch, w, h, flag)) bad++;
    if (sg_cut_min_left(base, pitch, w, h, flag) != ref_left(base, pitch, w, h, flag)) bad++;
    if (sg_cut_min_right(base, pitch, w, h, flag) != ref_right(base, pitch, w, h, flag)) bad++;
    int n = (int)(rnd() % 100);
    for (int i = 0; i < n; i++) { s[i] = (uint8_t)rnd(); d1[i] = d2[i] = (uint8_t)rnd(); }
    ref_keyed(d1, s, n);
    sg_keyed_row_copy(d2, s, n);
    for (int i = 0; i < n; i++) if (d1[i] != d2[i]) { bad++; break; }
  }
  printf("fast_scan_equiv: %ld cases, %ld mismatches\n", cases, bad);
  return bad != 0;
}
