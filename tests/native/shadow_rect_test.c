// task-112: the attached shadow's rectangle (port/src/port/hd_art_geom.h). Run by tests/native/shadow_rect.sh.
#include <math.h>
#include <stdio.h>

#include "port/hd_art_geom.h"

static int fails;
static void near4(const char *what, const float *got, float x, float y, float w, float h) {
  int ok = fabsf(got[0] - x) < 0.01f && fabsf(got[1] - y) < 0.01f && fabsf(got[2] - w) < 0.01f && fabsf(got[3] - h) < 0.01f;
  printf("%s %s: %.2f,%.2f %.2fx%.2f (want %.2f,%.2f %.2fx%.2f)\n", ok ? "ok  " : "FAIL", what, got[0], got[1], got[2], got[3], x, y, w, h);
  fails += !ok;
}

int main(void) {
  float o[4];
  // same crop and size: the shadow is exactly the sprite's rectangle (every normal golfer)
  float d1[4] = {100, 50, 120, 90};
  hd_art_shadow_rect(40, 30, 120, 90, 40, 30, 120, 90, 0, d1, o);
  near4("same crop, same size", o, 100, 50, 120, 90);
  // the real golfer-in-cart pair from the art index: FemalePLS_Cart sprite (164,156) 220x213, shadow (176,144) 220x218, drawn 1:1
  float d2[4] = {300, 200, 220, 213};
  hd_art_shadow_rect(164, 156, 220, 213, 176, 144, 220, 218, 0, d2, o);
  near4("cart rider pair, 1x", o, 312, 188, 220, 218);
  // the same pair drawn at 2x (zoom): offsets and size scale
  float d3[4] = {300, 200, 440, 426};
  hd_art_shadow_rect(164, 156, 220, 213, 176, 144, 220, 218, 0, d3, o);
  near4("cart rider pair, 2x", o, 324, 176, 440, 436);
  // mirrored: dx = w - dx - sw = 220 - 12 - 220 = -12
  hd_art_shadow_rect(164, 156, 220, 213, 176, 144, 220, 218, 1, d2, o);
  near4("cart rider pair, flipped", o, 288, 188, 220, 218);
  // flipped vertically too: dy = 213 - (-12) - 218 = 7
  hd_art_shadow_rect(164, 156, 220, 213, 176, 144, 220, 218, 3, d2, o);
  near4("cart rider pair, flipped both ways", o, 288, 207, 220, 218);
  return fails ? 1 : 0;
}
