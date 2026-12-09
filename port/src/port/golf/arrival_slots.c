// Arrival slot allocation (0.1.43), see golf.arrival_slots.json. Kept out of overrides.c, whose
// generated headers clash with <stdio.h>.
#include "port/native.h"
#include "port/runtime.h"
#include <stdio.h>
#include <stdlib.h>

#ifndef __EMSCRIPTEN__
int mods_get_int(const char *key, int fallback);
#else
static int mods_get_int(const char *key, int fallback) { (void)key; return fallback; }
#endif

// 0.1.43 (golf.arrival_slots.json): createGolfer (00421bc0) takes slot (counter mod 152) whether or
// not a golfer still plays there, so once the counter comes round a slow golfer is wiped and
// replaced (listed by OpenSG, description only). For arrivals (param_1 != 0) the counter now skips
// slots still in use (state byte 0x5794d9 + slot*0x100 nonzero). Slots stay paired (s, s ^ 1): a
// new pair starts only on an even slot whose partner is free too, so pairs and the tee queue's
// pairing keep working. Pro matches and event spawns (param_1 == 0) are untouched: practice_start
// and the counter alignment at 0040f190 (groups of four) keep the original allocation. When all
// 152 slots are busy the original slot is used. mods.ini [fixes] arrival_slots=0 restores the original.
static unsigned arrival_slot_pick(unsigned counter, int on) {
  const unsigned char *st = (const unsigned char *)0x5794d9;
  unsigned c = counter;
  if (!on) return counter;
  for (int tries = 0; tries < 152; tries++) {
    unsigned s = c % 152;
    if ((c & 1) == 0) {
      if (st[s * 0x100] == 0 && st[(s ^ 1) * 0x100] == 0) return c;
      c += 2;
    } else {
      if (st[s * 0x100] == 0) return c;
      c += 1;
    }
  }
  return counter;
}

unsigned fix_arrival_slot(unsigned counter, int param_1) {
  if (param_1 == 0) return counter;
  int on = mods_get_int("fixes.arrival_slots", 1);
  unsigned c = arrival_slot_pick(counter, on);
  if (getenv("SIMGOLF_ARRIVAL_LOG")) {  // test aid: one line per arrival that met a busy slot
    const unsigned char *st = (const unsigned char *)0x5794d9;
    if (c != counter) fprintf(stderr, "arrival: skipped slot %u -> %u\n", counter % 152, c % 152);
    else if (st[(c % 152) * 0x100] != 0) fprintf(stderr, "arrival: OVERWRITE slot %u state %d\n", c % 152, st[(c % 152) * 0x100]);
  }
  return c;
}
