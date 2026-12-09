/* Synthetic address-space fixture for the actual override, no game bytes. */
#include <windows.h>
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include "re_bounds.h"

signed char *FUN_0043d6f0(int table, int frame, int view);
static int enabled = 1;
static int legacy_enabled;
int fix_table_bounds_on(void) { return legacy_enabled; }
int mods_get_int(const char *key, int fallback) {
  (void)key;
  (void)fallback;
  return enabled;
}

int main(void) {
  int checks = 0;
#define CHECK(e) do { assert(e); ++checks; } while (0)
  void *region = VirtualAlloc((void *)(uintptr_t)0x530000, 0x80000,
                             MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE);
  if (region != (void *)(uintptr_t)0x530000) {
    DWORD error = GetLastError();
    MEMORY_BASIC_INFORMATION info;
    VirtualQuery((void *)(uintptr_t)0x530000, &info, sizeof(info));
    fprintf(stderr, "synthetic mapping failed: error=%lu state=%lu base=%p allocation=%p size=%lu\n",
            error, info.State, info.BaseAddress, info.AllocationBase, info.RegionSize);
  }
  CHECK(region == (void *)(uintptr_t)0x530000);
  int32_t *bases = (int32_t *)(uintptr_t)0x5a9370;
  int32_t *frames = (int32_t *)(uintptr_t)0x53f3e8;
  int32_t *views = (int32_t *)(uintptr_t)0x5a5a2c;
  signed char *empty = (signed char *)(uintptr_t)0x53ba48;
  bases[0] = 100; frames[0] = 3; views[0] = 4;
  CHECK(FUN_0043d6f0(0, 2, 3) == (signed char *)(uintptr_t)(0x5aaa30 + 111 * 44));
  CHECK(FUN_0043d6f0(-1, 0, 0) == empty);
  CHECK(FUN_0043d6f0(590, 0, 0) == empty);
  CHECK(FUN_0043d6f0(0, -1, 0) == empty);
  CHECK(FUN_0043d6f0(0, 3, 0) == empty);
  CHECK(FUN_0043d6f0(0, 0, -1) == empty);
  CHECK(FUN_0043d6f0(0, 0, 4) == empty);
  bases[0] = SG_RE_SPRITE_CELLS - 11;
  CHECK(FUN_0043d6f0(0, 0, 0) == empty);
  bases[0] = -1;
  CHECK(FUN_0043d6f0(0, 0, 0) == empty);
  int8_t curve[20] = { -5 };
  CHECK(re_animation_height(curve, 0) == -5);
  CHECK(re_animation_height((void *)(uintptr_t)1, 20) == 0);
  CHECK(re_animation_height((void *)(uintptr_t)1, 255) == 0);

  int32_t *distances = (int32_t *)(uintptr_t)0x5a47b8;
  int32_t *vertical = (int32_t *)(uintptr_t)0x5685c8;
  uint32_t *next = (uint32_t *)(uintptr_t)0x5a9ce0;
  uint8_t *friction = (uint8_t *)(uintptr_t)0x5783a1;
  re_shot_cache_context(0);
  for (int i = 0; i < 10; ++i) CHECK(distances[i] == -1);
  distances[0] = 8; vertical[0] = 512; *next = 3;
  *friction = 2;
  re_shot_cache_context(0);
  CHECK(distances[0] == 8 && vertical[0] == 512 && *next == 3);
  *friction = 4;
  re_shot_cache_context(0);
  CHECK(distances[0] == 8 && *next == 3);
  re_shot_cache_context(1);
  CHECK(distances[0] == -1 && vertical[0] == 0 && *next == 0);
  distances[0] = 8; *next = 4;
  re_shot_cache_context(7);
  CHECK(distances[0] == 8 && *next == 4);
  *friction = 3;
  re_shot_cache_context(1);
  CHECK(distances[0] == -1 && *next == 0);
  distances[0] = 8; *next = 10;
  re_shot_cache_context(1);
  CHECK(distances[0] == -1 && *next == 0);
  enabled = 0; legacy_enabled = 1;
  CHECK(FUN_0043d6f0(-1, 0, 0) == empty);
  legacy_enabled = 0;
  bases[0] = 100; frames[0] = 3; views[0] = 4;
  CHECK(FUN_0043d6f0(0, 2, 3) == (signed char *)(uintptr_t)(0x5aaa30 + 111 * 44));
  enabled = 1; legacy_enabled = 1;
  CHECK(FUN_0043d6f0(-1, 0, 0) == empty);
  enabled = 0;
  distances[0] = 8; *next = 3;
  re_shot_cache_context(1);
  CHECK(distances[0] == 8 && *next == 3);
  enabled = 1;
  re_shot_cache_context(1);
  CHECK(distances[0] == -1 && *next == 0);
  uint8_t *property_ids = (uint8_t *)(uintptr_t)0x571ff4;
  for (unsigned i = 0; i < 16; ++i) property_ids[i * 46] = (uint8_t)i;
  CHECK(re_course_slot_ids_valid());
  property_ids[15 * 46] = 255;
  CHECK(!re_course_slot_ids_valid());
  property_ids[15 * 46] = 0;
  CHECK(!re_course_slot_ids_valid());
  property_ids[15 * 46] = 15;
  CHECK(re_course_slot_ids_valid());
  void *text_region = VirtualAlloc((void *)(uintptr_t)0x510000, 0x20000,
                                  MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE);
  void *separator_region = VirtualAlloc((void *)(uintptr_t)0x4c0000, 0x10000,
                                       MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE);
  CHECK(text_region == (void *)(uintptr_t)0x510000);
  CHECK(separator_region == (void *)(uintptr_t)0x4c0000);
  char *text = (char *)(uintptr_t)0x51a068;
  char *separator = (char *)(uintptr_t)0x4c8a28;
  separator[0] = ' '; separator[1] = '\n'; separator[2] = 0;
  memset(text, 'x', 4096);
  text[4092] = 0;
  CHECK(re_file_text_append_fits("a"));
  text[4092] = 'x'; text[4093] = 0;
  CHECK(!re_file_text_append_fits("a"));
  text[4093] = 'x';
  CHECK(!re_file_text_append_fits("a"));
  text[4096] = 'q';
  CHECK(!re_file_text_append_fits("a") && text[4096] == 'q');
  CHECK(VirtualFree(text_region, 0, MEM_RELEASE));
  CHECK(VirtualFree(separator_region, 0, MEM_RELEASE));
  CHECK(VirtualFree(region, 0, MEM_RELEASE));
  printf("RE bounds runtime fixture: %d checks PASS\n", checks);
  return 0;
}
