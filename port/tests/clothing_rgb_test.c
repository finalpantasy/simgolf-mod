// Unit test for golf/clothing_rgb.c: choices, shade ramps, generated outfits and the save companion.
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include "../src/port/golf/clothing_rgb.h"

static int g_picker = 1, g_variety = 1;
static char g_path[260];
int mods_get_int(const char *key, int def) {
  if (!strcmp(key, "appearance.rgb_picker")) return g_picker;
  if (!strcmp(key, "appearance.golfer_variety")) return g_variety;
  return def;
}
const char *crt_real_path(unsigned fd) { (void)fd; return g_path; }
int mods_file_crc(const char *path, uint32_t *size, uint32_t *crc) {
  FILE *f = fopen(path, "rb");
  if (!f) return 0;
  uint32_t c = 0xffffffffu, n = 0;
  int ch;
  while ((ch = fgetc(f)) != EOF) {
    c ^= (uint32_t)ch;
    for (int k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320u ^ (c >> 1) : c >> 1;
    n++;
  }
  fclose(f);
  *size = n; *crc = ~c;
  return 1;
}

static void ramp_palette(uint8_t *p) {
  for (int i = 0; i < 256; i++) for (int c = 0; c < 3; c++) p[i * 3 + c] = (uint8_t)(255 - i % 20 * 10);
}

int main(void) {
  uint32_t v;
  for (uint32_t rgb = 0; rgb <= 0xffffff; rgb++)   // every 24-bit color round trips
    if (!clothing_rgb_set(12, CLOTHING_SHIRT, rgb, 1) || !clothing_rgb_get(12, CLOTHING_SHIRT, &v) || v != rgb) return 1;
  if (clothing_rgb_set(129, 0, 0, 1) || clothing_rgb_set(-1, 0, 0, 1) || clothing_rgb_set(1, 3, 0, 1) || clothing_rgb_set(1, 0, 0x1000000, 1)) return 2;
  clothing_reset();

  uint8_t original[768], p[768];
  ramp_palette(original);
  for (int part = 0; part < 3; part++) {   // each garment is a shaded ramp of exactly its range
    clothing_reset(); g_variety = 0;
    memcpy(p, original, sizeof p);
    if (!clothing_rgb_set(12, part, 0x14b8a6, 1) || !clothing_rgb_tint(12, p, 0)) return 3;
    int first = part == 0 ? 0 : part == 1 ? 20 : 60;
    if (p[first * 3] != 20 || p[first * 3 + 1] != 184 || p[first * 3 + 2] != 166) return 4;
    for (int i = 0; i < 256; i++) {
      if ((i < first || i >= first + 20) && memcmp(p + i * 3, original + i * 3, 3)) return 5;
      if (i > first && i < first + 20 && p[i * 3 + 1] >= p[(i - 1) * 3 + 1]) return 6;
    }
    memcpy(p, original, sizeof p);   // another golfer is untouched
    if (clothing_rgb_tint(13, p, 0) || memcmp(p, original, sizeof p)) return 7;
    clothing_rgb_set(12, part, 0, 0);
    if (clothing_rgb_get(12, part, &v)) return 8;
  }
  // A hat that follows the shirt takes the chosen shirt color; not otherwise.
  clothing_reset(); g_variety = 0;
  clothing_rgb_set(5, CLOTHING_SHIRT, 0xff0000, 1);
  memcpy(p, original, sizeof p);
  clothing_rgb_tint(5, p, CLOTHING_HAT_FOLLOWS_SHIRT);
  if (p[60 * 3] != 255 || p[60 * 3 + 1] != 0) return 9;
  memcpy(p, original, sizeof p);
  clothing_rgb_tint(5, p, 0);
  if (memcmp(p + 60 * 3, original + 60 * 3, 60)) return 10;
  // Picker off ignores choices.
  g_picker = 0;
  memcpy(p, original, sizeof p);
  if (clothing_rgb_tint(5, p, 0)) return 11;
  g_picker = 1;

  // Generated outfits: stable, varied, and only for flagged golfers.
  clothing_reset(); g_variety = 1;
  memcpy(p, original, sizeof p);
  if (clothing_rgb_tint(5, p, 0)) return 12;
  uint32_t shirts[129], pants[129];
  int distinct_shirt = 0, distinct_pants = 0;
  for (int i = 0; i < 129; i++) {
    shirts[i] = clothing_generated(i, CLOTHING_SHIRT); pants[i] = clothing_generated(i, CLOTHING_PANTS);
    if (shirts[i] != clothing_generated(i, CLOTHING_SHIRT) || shirts[i] > 0xffffff) return 13;
    int ds = 1, dp = 1;
    for (int j = 0; j < i; j++) { if (shirts[j] == shirts[i]) ds = 0; if (pants[j] == pants[i]) dp = 0; }
    distinct_shirt += ds; distinct_pants += dp;
  }
  if (distinct_shirt < 120 || distinct_pants < 10) return 14;
  memcpy(p, original, sizeof p);
  if (!clothing_rgb_tint(5, p, CLOTHING_GENERATED) || !memcmp(p, original, sizeof p)) return 15;
  // A chosen shirt beats the generated one; generated pants stay.
  uint8_t q[768];
  clothing_rgb_set(5, CLOTHING_SHIRT, 0x112233, 1);
  memcpy(q, original, sizeof q);
  clothing_rgb_tint(5, q, CLOTHING_GENERATED);
  if (q[0] != 0x11 || q[1] != 0x22 || q[2] != 0x33 || memcmp(q + 60, p + 60, 60)) return 16;
  g_variety = 0;

  // Save companion: write, reset, restore; a changed save is refused.
  clothing_reset();
  char dir[200]; snprintf(dir, sizeof dir, "%s", getenv("TEMP") ? getenv("TEMP") : ".");
  snprintf(g_path, sizeof g_path, "%s/clothing_rgb_test.sve", dir);
  FILE *f = fopen(g_path, "wb"); fputs("save bytes", f); fclose(f);
  clothing_rgb_set(7, CLOTHING_SHIRT, 0xA879D4, 1); clothing_rgb_set(7, CLOTHING_HAT, 0x010203, 1); clothing_rgb_set(100, CLOTHING_PANTS, 0xFFFFFF, 1);
  clothing_save_field(0, 0); clothing_written(g_path);
  clothing_reset();
  if (clothing_rgb_get(7, CLOTHING_SHIRT, &v)) return 17;
  clothing_save_field(0, 1);
  if (!clothing_rgb_get(7, CLOTHING_SHIRT, &v) || v != 0xA879D4 || !clothing_rgb_get(7, CLOTHING_HAT, &v) || v != 0x010203 ||
      !clothing_rgb_get(100, CLOTHING_PANTS, &v) || v != 0xFFFFFF || clothing_rgb_get(7, CLOTHING_PANTS, &v)) return 18;
  f = fopen(g_path, "wb"); fputs("different save", f); fclose(f);   // the save changed under the companion
  clothing_save_field(0, 1);
  if (clothing_rgb_get(7, CLOTHING_SHIRT, &v)) return 19;
  char side[300]; snprintf(side, sizeof side, "%s.clothing.txt", g_path); remove(side); remove(g_path);
  puts("PASS clothing_rgb: 16777216 colors, shade ramps, hat follow, generated variety, save companion");
  return 0;
}
