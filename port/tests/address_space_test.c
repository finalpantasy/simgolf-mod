// port/tests/address_space.sh. Issue 112: the address-space scan, the texture cap levels with their
// hysteresis, and the GPU driver version and integrated-GPU rules.
#define SDL_MAIN_HANDLED
#define COBJMACROS
#include <stdio.h>
#include "port/address_space.h"
#include "port/graphics_adapter.h"

static int checks, failures;
static void check(int ok, const char *what) {
  checks++;
  if (!ok) { failures++; fprintf(stderr, "FAIL %s\n", what); }
}

int main(void) {
  // Levels while tightening.
  check(address_space_texture_cap(1100, 0) == 0, "plenty free: no cap");
  check(address_space_texture_cap(639, 0) == 256, "under 640 MB: 256");
  check(address_space_texture_cap(447, 0) == 128, "under 448 MB: 128");
  check(address_space_texture_cap(319, 0) == 64, "under 320 MB: 64");
  check(address_space_texture_cap(300, 256) == 64, "a sharp drop tightens straight to 64");
  // Hysteresis while relaxing: 128 MB above the threshold that set the cap.
  check(address_space_texture_cap(330, 64) == 64, "64 held just above 320");
  check(address_space_texture_cap(447, 64) == 64, "64 held below 448");
  check(address_space_texture_cap(450, 64) == 128, "64 relaxes to 128 at 448+");
  check(address_space_texture_cap(700, 64) == 256, "64 relaxes to 256 when under 768");
  check(address_space_texture_cap(800, 64) == 0, "64 lifted at 768+");
  check(address_space_texture_cap(700, 256) == 256, "256 held below 768");
  check(address_space_texture_cap(768, 256) == 0, "256 lifted at 768");
  check(address_space_texture_cap(500, 128) == 128, "128 held below 576");
  check(address_space_texture_cap(600, 128) == 256, "128 relaxes to 256 at 576+");

  // The scan sees a 256 MB reservation leave the free space.
  AddressSpace a = address_space_scan();
  check(a.free > 0 && a.largest > 0 && a.largest <= a.free && a.regions > 0, "scan finds free space");
  void *p = VirtualAlloc(NULL, 256u << 20, MEM_RESERVE, PAGE_NOACCESS);
  check(p != NULL, "reserve 256 MB");
  AddressSpace b = address_space_scan();
  long long drop = ((long long)a.free - (long long)b.free) >> 20;
  check(drop >= 250 && drop <= 262, "scan free space drops by the reservation");
  if (p) VirtualFree(p, 0, MEM_RELEASE);

  // Driver version: 31.0.101.5178 packed as four 16-bit parts.
  LARGE_INTEGER v;
  v.HighPart = 0x001F0000;
  v.LowPart = 0x0065143A;
  char s[32];
  graphics_driver_version(v, s, sizeof s);
  check(!strcmp(s, "31.0.101.5178"), "driver version unpacked");
  check(graphics_adapter_shares_memory(1, 1, 3072), "unified memory flag: integrated whatever the size");
  check(!graphics_adapter_shares_memory(1, 0, 128), "no unified memory flag: discrete whatever the size");
  check(graphics_adapter_shares_memory(0, 0, 128), "no flag, 128 MB dedicated: integrated");
  check(!graphics_adapter_shares_memory(0, 0, 3072), "no flag, 3 GB (clipped) dedicated: discrete");

  printf("%s address space: %d checks, %d failed (free %u MB, largest %u MB, %u regions)\n",
         failures ? "FAIL" : "PASS", checks, failures, (unsigned)(a.free >> 20), (unsigned)(a.largest >> 20), a.regions);
  return failures != 0;
}
