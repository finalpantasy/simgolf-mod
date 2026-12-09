// Indexed still shadows preserve colored pixels and remain reversible when
// the art-pack path is disabled.
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "port/hd_art_pixels.h"

static int fails;

static void check(const char *what, const uint8_t *got, const uint8_t *want, size_t n) {
  int ok = memcmp(got, want, n) == 0;
  printf("%s %s\n", ok ? "ok  " : "FAIL", what);
  if (!ok) {
    for (size_t i = 0; i < n; i++)
      if (got[i] != want[i]) {
        printf("  byte %zu: got %u, want %u\n", i, got[i], want[i]);
        break;
      }
    fails++;
  }
}

static void check_effect(const char *what, int got, int want) {
  int ok = got == want;
  printf("%s %s\n", ok ? "ok  " : "FAIL", what);
  if (!ok) {
    printf("  got %d, want %d\n", got, want);
    fails++;
  }
}

static void check_indexed_conversion(const char *what, const uint8_t *indices, const uint8_t *original,
                                     const uint8_t *expected, const uint16_t *levels, int max_index) {
  uint8_t got[72];
  memcpy(got, original, sizeof got);
  int applied = hd_art_shadow_indexed(got, 18, 1, indices, 9, 1, 0, 0, 9, 1, levels, max_index, 1);
  if (!applied) {
    printf("FAIL %s: indexed shadow conversion rejected valid sheet\n", what);
    fails++;
  } else {
    check(what, got, expected, sizeof got);
  }
}

int main(void) {
  check_effect("course1 stills keep indexed shadows in slot 27",
               hd_art_still_effect(27, "course1.pcx", 1), HD_ART_STILL_INDEXED_SHADOW);
  check_effect("course1 stills keep indexed shadows in slot 30",
               hd_art_still_effect(30, "course1.pcx", 1), HD_ART_STILL_INDEXED_SHADOW);
  check_effect("course_shadow off preserves the original course1 shade behavior",
               hd_art_still_effect(30, "course1.pcx", 0), HD_ART_STILL_SHADE);
  check_effect("course1 draw slot 27 converts only index 0xf8",
               hd_art_still_shadow_max_index(27, "course1.pcx"), 0xf8);
  check_effect("course1 draw slot 30 converts all seven LUT planes",
               hd_art_still_shadow_max_index(30, "course1.pcx"), 0xfe);
  check_effect("holemark retains its four indexed shadow colors",
               hd_art_still_shadow_max_index(30, "holemark.pcx"), 0xfb);
  check_effect("other sprite slots keep their normal still art",
               hd_art_still_effect(21, "course1.pcx", 1), HD_ART_STILL_NORMAL);
  check_effect("ordinary shade sheets keep their existing effect",
               hd_art_still_effect(27, "bldg.pcx", 1), HD_ART_STILL_SHADE);
  check_effect("cliff rock art stays colored",
               hd_art_still_effect(30, "cliffs01.pcx", 1), HD_ART_STILL_NORMAL);
  check_effect("holemark shadow remains switchable",
               hd_art_still_effect(30, "holemark.pcx", 1), HD_ART_STILL_OPTIONAL_INDEXED_SHADOW);

  const uint16_t dark0[3] = {0, 7399, 15855};
  const uint16_t dark1[3] = {0, 9513, 20083};
  const uint16_t dark2[3] = {0, 11627, 24311};
  const uint16_t dark3[3] = {0, 13741, 28539};
  const uint16_t light4[3] = {4228, 20083, 32767};
  check_effect("observed slot-30 plane 4 is recognized as additive light",
               hd_art_lut_plane_is_additive(light4[0], light4[1], light4[2]), 1);
  check_effect("observed slot-30 dark planes remain dark conversions",
               hd_art_lut_plane_is_additive(dark0[0], dark0[1], dark0[2]) ||
                   hd_art_lut_plane_is_additive(dark1[0], dark1[1], dark1[2]) ||
                   hd_art_lut_plane_is_additive(dark2[0], dark2[1], dark2[2]) ||
                   hd_art_lut_plane_is_additive(dark3[0], dark3[1], dark3[2]),
               0);
  check_effect("only the active course target crop with additive light keeps its original draw",
               hd_art_course_target_cue_original(30, "course1.pcx", 549, 215, 43, 21,
                                                  hd_art_lut_plane_is_additive(light4[0], light4[1], light4[2])),
               1);
  check_effect("ordinary course1 indexed shadows keep the HD conversion path",
               hd_art_course_target_cue_original(30, "course1.pcx", 539, 167, 10, 12,
                                                  hd_art_lut_plane_is_additive(light4[0], light4[1], light4[2])),
               0);
  check_effect("the active crop stays in HD when its LUT has only dark planes",
               hd_art_course_target_cue_original(30, "course1.pcx", 549, 215, 43, 21,
                                                  hd_art_lut_plane_is_additive(dark0[0], dark0[1], dark0[2]) ||
                                                      hd_art_lut_plane_is_additive(dark1[0], dark1[1], dark1[2]) ||
                                                      hd_art_lut_plane_is_additive(dark2[0], dark2[1], dark2[2]) ||
                                                      hd_art_lut_plane_is_additive(dark3[0], dark3[1], dark3[2])),
               0);

  const uint8_t indices[9] = {0x17, 0xf8, 0xf9, 0xfa, 0xfb, 0xfc, 0xfd, 0xfe, 0xff};
  uint16_t levels[256] = {0};
  levels[0xf8] = 128;
  levels[0xf9] = 64;
  levels[0xfa] = 0;
  levels[0xfb] = 255;
  levels[0xfc] = 32;
  levels[0xfd] = 160;
  levels[0xfe] = 192;

  // Two RGBA pixels per source index verify both the 2x upscale mapping and
  // alpha multiplication for opaque, partial-alpha, and transparent art.
  const uint8_t original[72] = {
    205, 71, 39, 255, 205, 71, 39, 255,
    30, 220, 65, 255, 30, 220, 65, 128,
    45, 80, 230, 255, 45, 80, 230, 0,
    80, 210, 240, 255, 80, 210, 240, 255,
    230, 190, 35, 255, 230, 190, 35, 255,
    67, 131, 0, 255, 67, 131, 0, 255,
    145, 70, 36, 255, 145, 70, 36, 255,
    120, 55, 180, 255, 120, 55, 180, 255,
    70, 128, 0, 255, 70, 128, 0, 128,
  };
  const uint8_t slot27_expected[72] = {
    205, 71, 39, 255, 205, 71, 39, 255,
    0, 0, 0, 128, 0, 0, 0, 64,
    45, 80, 230, 255, 45, 80, 230, 0,
    80, 210, 240, 255, 80, 210, 240, 255,
    230, 190, 35, 255, 230, 190, 35, 255,
    67, 131, 0, 255, 67, 131, 0, 255,
    145, 70, 36, 255, 145, 70, 36, 255,
    120, 55, 180, 255, 120, 55, 180, 255,
    0, 0, 0, 0, 0, 0, 0, 0,
  };
  const uint8_t slot30_expected[72] = {
    205, 71, 39, 255, 205, 71, 39, 255,
    0, 0, 0, 128, 0, 0, 0, 64,
    0, 0, 0, 64, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 255, 0, 0, 0, 255,
    0, 0, 0, 32, 0, 0, 0, 32,
    0, 0, 0, 160, 0, 0, 0, 160,
    0, 0, 0, 192, 0, 0, 0, 192,
    0, 0, 0, 0, 0, 0, 0, 0,
  };
  const uint8_t holemark_expected[72] = {
    205, 71, 39, 255, 205, 71, 39, 255,
    0, 0, 0, 128, 0, 0, 0, 64,
    0, 0, 0, 64, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 255, 0, 0, 0, 255,
    67, 131, 0, 255, 67, 131, 0, 255,
    145, 70, 36, 255, 145, 70, 36, 255,
    120, 55, 180, 255, 120, 55, 180, 255,
    0, 0, 0, 0, 0, 0, 0, 0,
  };

  check_indexed_conversion("slot 27 shades only 0xf8 and preserves palette colors", indices, original,
                           slot27_expected, levels, hd_art_still_shadow_max_index(27, "course1.pcx"));
  check_indexed_conversion("slot 30 shades 0xf8..0xfe with their own plane alpha", indices, original,
                           slot30_expected, levels, hd_art_still_shadow_max_index(30, "course1.pcx"));
  check_indexed_conversion("holemark still shades only 0xf8..0xfb", indices, original,
                           holemark_expected, levels, hd_art_still_shadow_max_index(30, "holemark.pcx"));

  uint8_t rollback[sizeof original];
  memcpy(rollback, original, sizeof rollback);
  int applied = hd_art_shadow_indexed(rollback, 18, 1, indices, 9, 1, 0, 0, 9, 1, levels,
                                      hd_art_still_shadow_max_index(30, "course1.pcx"), 0);
  if (!applied) {
    puts("FAIL disabled art path rejected valid source");
    fails++;
  } else {
    check("disabled art path leaves the original still unchanged", rollback, original, sizeof rollback);
  }

  if (hd_art_shadow_indexed(rollback, 18, 1, indices, 9, 1, 8, 0, 2, 1, levels, 0xfe, 1)) {
    puts("FAIL out-of-bounds source rectangle accepted");
    fails++;
  } else {
    puts("ok   out-of-bounds source rectangle rejected");
  }
  return fails ? 1 : 0;
}
