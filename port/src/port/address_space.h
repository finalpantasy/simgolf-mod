// Free address space of this process (issue 112). golf.exe is 32-bit; until
// 0.1.39 it was not large-address aware and the game, SDL and the graphics
// driver shared 2 GB. Since 0.1.40 it is (cmake/native.cmake): 4 GB on 64-bit
// Windows, 2 GB on 32-bit Windows. On integrated GPUs the driver maps texture
// memory into this same space; when it runs out, drivers fail inside their own
// allocation paths (issue 112: Intel igd10umt32xe.dll, null read while unwinding).
// address_space_scan: VirtualQuery only, no allocation, so the crash record
// can call it too. address_space_texture_cap: the HD art texture budget cap
// for the free space measured, 0 = no cap.
#ifndef SIMGOLF_ADDRESS_SPACE_H
#define SIMGOLF_ADDRESS_SPACE_H
#include <windows.h>
#include <stddef.h>
#include <stdint.h>

typedef struct {
  size_t free, largest;   // bytes free in total, and the largest free block
  unsigned regions;       // regions walked
} AddressSpace;

static inline AddressSpace address_space_scan(void) {
  AddressSpace s = {0, 0, 0};
  SYSTEM_INFO si;
  GetSystemInfo(&si);
  uintptr_t a = (uintptr_t)si.lpMinimumApplicationAddress, top = (uintptr_t)si.lpMaximumApplicationAddress;
  MEMORY_BASIC_INFORMATION m;
  while (a < top && VirtualQuery((const void *)a, &m, sizeof m)) {
    uintptr_t base = (uintptr_t)m.BaseAddress, end = base + m.RegionSize;
    if (end > top) end = top + 1;
    if (end <= a) break;
    if (m.State == MEM_FREE) {
      size_t n = end - base;
      s.free += n;
      if (n > s.largest) s.largest = n;
    }
    s.regions++;
    a = end;
  }
  return s;
}

// Caps tighten as free space falls; a cap is relaxed only once free space is
// 128 MB above the threshold that set it, so a level does not flap.
enum { ADDRESS_SPACE_HYSTERESIS_MB = 128 };
static const struct { int below_mb, cap_mb; } k_address_space_levels[] = {
  {320, 64}, {448, 128}, {640, 256},
};

static inline int address_space_texture_cap(size_t free_mb, int current_cap) {
  const int n = (int)(sizeof k_address_space_levels / sizeof k_address_space_levels[0]);
  int target = 0, current_level = n;
  for (int i = n - 1; i >= 0; i--)
    if (free_mb < (size_t)k_address_space_levels[i].below_mb) target = k_address_space_levels[i].cap_mb;
  for (int i = 0; i < n; i++)
    if (k_address_space_levels[i].cap_mb == current_cap) { current_level = i; break; }
  if (current_cap && (target == 0 || target > current_cap)) {
    // Relaxing: hold the current cap until there is room above its threshold.
    if (current_level < n &&
        free_mb < (size_t)k_address_space_levels[current_level].below_mb + ADDRESS_SPACE_HYSTERESIS_MB)
      return current_cap;
    // Relax to the strictest level whose threshold plus the margin is still above the free space.
    for (int i = current_level + 1; i < n; i++)
      if (free_mb < (size_t)k_address_space_levels[i].below_mb + ADDRESS_SPACE_HYSTERESIS_MB)
        return k_address_space_levels[i].cap_mb;
    return 0;
  }
  return target;
}
#endif
