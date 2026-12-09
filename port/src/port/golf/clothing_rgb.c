// Golfer clothing colors (see clothing_rgb.h). The choices live in this table;
// the original save bytes never change. A companion file next to each save,
// "<name>.sve.clothing.txt", keeps them, bound to the save by size and CRC-32.
#include "clothing_rgb.h"
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#ifndef __EMSCRIPTEN__
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include "mods/mods.h"
#include "port/camera_tiles.h"
int mods_file_crc(const char *path, uint32_t *size, uint32_t *crc);
#endif

static uint32_t g_rgb[CLOTHING_MAX_PROFILES][CLOTHING_PARTS];
static uint8_t g_set[CLOTHING_MAX_PROFILES][CLOTHING_PARTS];
static const char *const part_name[CLOTHING_PARTS] = {"shirt", "pants", "hat"};
static int valid(int profile, int part) { return (unsigned)profile < CLOTHING_MAX_PROFILES && (unsigned)part < CLOTHING_PARTS; }

static void hsv(float h, float s, float v, uint8_t out[3]) {
  h -= (float)(int)h;
  float c = v * s, k = h * 6, m = v - c;
  int sector = (int)k;
  float f = k - (float)sector, x = (sector & 1) ? c * (1 - f) : c * f, r = 0, g = 0, b = 0;
  switch (sector % 6) {
    case 0: r = c; g = x; break; case 1: r = x; g = c; break; case 2: g = c; b = x; break;
    case 3: g = x; b = c; break; case 4: r = x; b = c; break; default: r = c; b = x; break;
  }
  out[0] = (uint8_t)((r + m) * 255 + .5f); out[1] = (uint8_t)((g + m) * 255 + .5f); out[2] = (uint8_t)((b + m) * 255 + .5f);
}
static uint32_t mix32(uint32_t x) { x ^= x >> 16; x *= 0x7feb352dU; x ^= x >> 15; x *= 0x846ca68bU; x ^= x >> 16; return x; }

uint32_t clothing_generated(int profile, int part) {
  static const uint32_t pants[] = {0x243B62, 0xC2B280, 0x3C4048, 0x6B7A45, 0x8C6A45, 0xE8E4DA, 0x9AA3AD,
                                   0x6E2B3A, 0x2F6B6B, 0x4A3A2E, 0x1F2A44, 0xB7A98A, 0x55636B, 0xA9885A};
  uint32_t h = mix32((uint32_t)profile * 2654435761u + 17u), h2 = mix32(h ^ 0x9e3779b9u);
  uint8_t c[3];
  if (part == CLOTHING_PANTS) return pants[(h2 >> 8) % (sizeof pants / sizeof *pants)];
  // Shirt (and a matching hat): a hashed hue, saturation and brightness, so
  // neighbors on the roster differ without a visible pattern in the numbering.
  float hue = (float)((h >> 8) & 0xffff) / 65536.f;
  float sat = 0.50f + (float)((h2 >> 16) & 255) / 255.f * 0.45f, val = 0.70f + (float)(h2 & 255) / 255.f * 0.28f;
  hsv(hue, sat, val, c);
  return (uint32_t)c[0] << 16 | (uint32_t)c[1] << 8 | c[2];
}

#ifndef __EMSCRIPTEN__
int clothing_rgb_enabled(void) { return mods_get_int("appearance.rgb_picker", 1) != 0; }
int clothing_variety_enabled(void) { return mods_get_int("appearance.golfer_variety", 1) != 0; }
#else
int clothing_rgb_enabled(void) { return 0; }
int clothing_variety_enabled(void) { return 0; }
#endif

int clothing_rgb_get(int profile, int part, uint32_t *rgb) {
  if (!valid(profile, part) || !g_set[profile][part]) return 0;
  if (rgb) *rgb = g_rgb[profile][part];
  return 1;
}
int clothing_rgb_set(int profile, int part, uint32_t rgb, int enabled) {
  if (!valid(profile, part) || rgb > 0xffffff) return 0;
  g_set[profile][part] = enabled != 0;
  g_rgb[profile][part] = enabled ? rgb : 0;
  return 1;
}
void clothing_reset(void) { memset(g_rgb, 0, sizeof g_rgb); memset(g_set, 0, sizeof g_set); }

int clothing_rgb_tint(int profile, uint8_t *palette, int flags) {
  static const int first[CLOTHING_PARTS] = {0, 20, 60};
  if (!valid(profile, 0)) return 0;
  int changed = 0, picker = clothing_rgb_enabled(), variety = (flags & CLOTHING_GENERATED) && clothing_variety_enabled();
  uint32_t shirt = 0;
  int have_shirt = 0;
  for (int part = 0; part < CLOTHING_PARTS; part++) {
    uint32_t rgb;
    int use = 0;
    if (picker && g_set[profile][part]) { rgb = g_rgb[profile][part]; use = 1; }
    else if (variety && part != CLOTHING_HAT) { rgb = clothing_generated(profile, part); use = 1; }
    else if (part == CLOTHING_HAT && (flags & CLOTHING_HAT_FOLLOWS_SHIRT) && have_shirt && (variety || picker)) { rgb = shirt; use = 1; }
    else rgb = 0;
    if (part == CLOTHING_SHIRT && use) { shirt = rgb; have_shirt = 1; }
    if (use) { clothing_rgb_ramp(palette + first[part] * 3, rgb); changed = 1; }
  }
  return changed;
}

#ifndef __EMSCRIPTEN__
static int g_writing;
static void sidecar_path(const char *save, char *out, size_t n) { snprintf(out, n, "%s.clothing.txt", save); }

void clothing_save_field(int fd, int reading) {
  if (!reading) { g_writing = 1; return; }
  clothing_reset();
  const char *path = crt_real_path((unsigned)fd);
  if (!path) return;
  uint32_t size, crc;
  char side[600];
  sidecar_path(path, side, sizeof side);
  FILE *f = fopen(side, "rb");
  if (!f) return;
  char line[160];
  uint32_t want_size = 0, want_crc = 0;
  int have_size = 0, have_crc = 0, n = 0, bound = 0;
  struct { int profile, part; uint32_t rgb; } rows[CLOTHING_MAX_PROFILES * CLOTHING_PARTS];
  while (fgets(line, sizeof line, f)) {
    unsigned a, b; int p; char name[16];
    if (sscanf(line, "save_size %u", &a) == 1) { want_size = a; have_size = 1; }
    else if (sscanf(line, "save_crc32 %x", &b) == 1) { want_crc = b; have_crc = 1; }
    else if (sscanf(line, "%d %15s #%x", &p, name, &b) == 3 && b <= 0xffffff && n < (int)(sizeof rows / sizeof *rows)) {
      for (int part = 0; part < CLOTHING_PARTS; part++)
        if (!strcmp(name, part_name[part]) && valid(p, part)) { rows[n].profile = p; rows[n].part = part; rows[n].rgb = b; n++; }
    }
  }
  fclose(f);
  bound = have_size && have_crc && mods_file_crc(path, &size, &crc) && size == want_size && crc == want_crc;
  if (!bound) { fprintf(stderr, "clothing: companion does not match the save; colors reset\n"); return; }
  for (int i = 0; i < n; i++) clothing_rgb_set(rows[i].profile, rows[i].part, rows[i].rgb, 1);
  fprintf(stderr, "clothing: restored %d chosen colors\n", n);
}

void clothing_written(const char *path) {
  size_t len = strlen(path);
  if (!g_writing || len < 4 || _stricmp(path + len - 4, ".sve")) return;
  g_writing = 0;
  uint32_t size, crc;
  char side[600], tmp[620];
  sidecar_path(path, side, sizeof side);
  int any = 0;
  for (int p = 0; p < CLOTHING_MAX_PROFILES; p++)
    for (int part = 0; part < CLOTHING_PARTS; part++) any |= g_set[p][part];
  if (!any) { remove(side); return; }   // nothing chosen: no stale companion
  if (!mods_file_crc(path, &size, &crc)) return;
  snprintf(tmp, sizeof tmp, "%s.tmp", side);
  FILE *f = fopen(tmp, "wb");
  if (!f) return;
  fprintf(f, "# Golfer clothing colors chosen for this save (the .sve itself is unchanged).\n"
             "format simgolf-clothing 1\nsave_size %u\nsave_crc32 %08x\n", (unsigned)size, (unsigned)crc);
  for (int p = 0; p < CLOTHING_MAX_PROFILES; p++)
    for (int part = 0; part < CLOTHING_PARTS; part++)
      if (g_set[p][part]) fprintf(f, "%d %s #%06X\n", p, part_name[part], (unsigned)g_rgb[p][part]);
  int ok = !ferror(f);
  if (fclose(f) != 0) ok = 0;
  if (!ok || !MoveFileExA(tmp, side, MOVEFILE_REPLACE_EXISTING)) { remove(tmp); return; }
  fprintf(stderr, "clothing: saved colors beside %s\n", path);
}
#else
void clothing_save_field(int fd, int reading) { (void)fd; (void)reading; clothing_reset(); }
void clothing_written(const char *path) { (void)path; }
#endif
