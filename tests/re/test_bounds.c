#include <assert.h>
#include <limits.h>
#include <stdio.h>
#include "../../port/src/port/golf/re_bounds.h"

int main(void) {
  int checks = 0;
#define CHECK(e) do { assert(e); ++checks; } while (0)
  CHECK(!sg_re_sprite_table_valid(-1));
  CHECK(sg_re_sprite_table_valid(0));
  CHECK(sg_re_sprite_table_valid(589));
  CHECK(!sg_re_sprite_table_valid(590));
  CHECK(!sg_re_sprite_table_valid(INT_MIN));
  CHECK(!sg_re_sprite_table_valid(INT_MAX));

  CHECK(sg_re_sprite_index(100, 3, 4, 0, 0, 200) == 100);
  CHECK(sg_re_sprite_index(100, 3, 4, 2, 3, 200) == 111);
  CHECK(sg_re_sprite_index(188, 3, 4, 2, 3, 200) == 199);
  CHECK(sg_re_sprite_index(189, 3, 4, 0, 0, 200) == -1);
  CHECK(sg_re_sprite_index(-1, 3, 4, 0, 0, 200) == -1);
  CHECK(sg_re_sprite_index(200, 3, 4, 0, 0, 200) == -1);
  CHECK(sg_re_sprite_index(0, 0, 4, 0, 0, 200) == -1);
  CHECK(sg_re_sprite_index(0, 3, 0, 0, 0, 200) == -1);
  CHECK(sg_re_sprite_index(0, -3, 4, 0, 0, 200) == -1);
  CHECK(sg_re_sprite_index(0, 3, -4, 0, 0, 200) == -1);
  CHECK(sg_re_sprite_index(0, 3, 4, -1, 0, 200) == -1);
  CHECK(sg_re_sprite_index(0, 3, 4, 3, 0, 200) == -1);
  CHECK(sg_re_sprite_index(0, 3, 4, 0, -1, 200) == -1);
  CHECK(sg_re_sprite_index(0, 3, 4, 0, 4, 200) == -1);
  CHECK(sg_re_sprite_index(0, INT_MAX, INT_MAX, 0, 0, 200) == -1);
  CHECK(sg_re_sprite_index(0, 1, 1, 0, 0, 0) == -1);

  /* A tiny curve proves invalid frames return without reading another byte. */
  int8_t curve[20] = {-55, -54, -52, -49, -45, -40, -34, -27, -19, -10,
                      0, -4, -7, -8, -7, -4, 0, -2, 0, 0};
  for (unsigned i = 0; i < 20; ++i) CHECK(sg_re_animation_height(curve, i) == curve[i]);
  CHECK(sg_re_animation_height(curve, 20) == 0);
  CHECK(sg_re_animation_height(curve, 255) == 0);
  CHECK(sg_re_animation_height(curve, UINT_MAX) == 0);
  CHECK(sg_re_animation_height(NULL, 0) == 0);

  CHECK(!sg_re_profile_valid(-1));
  CHECK(sg_re_profile_valid(0));
  CHECK(sg_re_profile_valid(83));
  CHECK(!sg_re_profile_valid(84));
  CHECK(!sg_re_profile_valid(INT_MAX));
  CHECK(!sg_re_stock_head_valid(-128));
  CHECK(!sg_re_stock_head_valid(-1));
  CHECK(sg_re_stock_head_valid(0));
  CHECK(sg_re_stock_head_valid(18));
  CHECK(!sg_re_stock_head_valid(19));
  CHECK(!sg_re_stock_head_valid(127));
  sg_re_shot_context context = {0};
  CHECK(sg_re_shot_context_changed(&context, 0, 2));
  CHECK(!sg_re_shot_context_changed(&context, 0, 4));
  CHECK(sg_re_shot_context_changed(&context, 1, 2));
  CHECK(!sg_re_shot_context_changed(&context, 7, 2));
  CHECK(sg_re_shot_context_changed(&context, 1, 3));
  CHECK(!sg_re_shot_context_changed(&context, 1, 35));
  CHECK(sg_re_shot_context_changed(&context, 0, 3));
  CHECK(!sg_re_shot_context_changed(&context, 0, UINT_MAX));
  CHECK(sg_re_shot_context_changed(&context, -1, 4));
  context.initialized = 0;
  CHECK(sg_re_shot_context_changed(&context, -1, 4));
  char name[100];
  for (unsigned i = 0; i < sizeof(name); ++i) name[i] = 'x';
  CHECK(!sg_re_string_fits(name, sizeof(name)));
  name[99] = 0;
  CHECK(sg_re_string_fits(name, sizeof(name)));
  CHECK(!sg_re_string_fits(name, 99));
  name[0] = 0;
  CHECK(sg_re_string_fits(name, sizeof(name)));
  CHECK(!sg_re_string_fits(name, 0));
  CHECK(!sg_re_string_fits(NULL, 100));
  CHECK(sg_re_cut_axis_fits(0, 10, 10));
  CHECK(sg_re_cut_axis_fits(9, 1, 10));
  CHECK(!sg_re_cut_axis_fits(10, 1, 10));
  CHECK(!sg_re_cut_axis_fits(-1, 1, 10));
  CHECK(!sg_re_cut_axis_fits(0, 0, 10));
  CHECK(!sg_re_cut_axis_fits(0, -1, 10));
  CHECK(!sg_re_cut_axis_fits(1, INT_MAX, INT_MAX));
  CHECK(sg_re_cut_axis_fits(0, INT_MAX, INT_MAX));
  CHECK(!sg_re_cut_axis_fits(INT_MAX, INT_MAX, INT_MAX));
  CHECK(!sg_re_cut_axis_fits(0, 1, -1));
  CHECK(sg_re_cut_area_fits(1, 1));
  CHECK(sg_re_cut_area_fits(1, INT_MAX));
  CHECK(sg_re_cut_area_fits(46340, 46340));
  CHECK(!sg_re_cut_area_fits(46341, 46341));
  CHECK(!sg_re_cut_area_fits(2, INT_MAX));
  CHECK(!sg_re_cut_area_fits(0, 1));
  CHECK(!sg_re_cut_area_fits(-1, -1));
  uint8_t ids[16];
  for (unsigned i = 0; i < 16; ++i) ids[i] = (uint8_t)(15 - i);
  CHECK(sg_re_course_ids_valid(ids, 1));
  ids[0] = 16;
  CHECK(!sg_re_course_ids_valid(ids, 1));
  ids[0] = 255;
  CHECK(!sg_re_course_ids_valid(ids, 1));
  ids[0] = ids[1];
  CHECK(!sg_re_course_ids_valid(ids, 1));
  CHECK(!sg_re_course_ids_valid(NULL, 1));
  CHECK(!sg_re_course_ids_valid(ids, 0));
  CHECK(!sg_re_course_ids_valid(ids, UINT_MAX));
  CHECK(sg_re_append_fits("12345678", 16, "abcde", 6, " \n", 3));
  CHECK(!sg_re_append_fits("123456789", 16, "abcde", 6, " \n", 3));
  CHECK(!sg_re_append_fits("1234567890123456", 16, "a", 2, "", 1));
  CHECK(!sg_re_append_fits("", 16, name, 0, "", 1));
  CHECK(!sg_re_append_fits("", 16, "abcde", 5, "", 1));
  CHECK(!sg_re_append_fits("", 16, "a", 2, "xx", 2));
  CHECK(!sg_re_append_fits(NULL, 16, "a", 2, "", 1));
  CHECK(!sg_re_append_fits("", 16, NULL, 2, "", 1));
  CHECK(sg_re_append_fits("", 1, "", 1, "", 1));
  printf("RE bounds: %d checks PASS\n", checks);
  return 0;
}
