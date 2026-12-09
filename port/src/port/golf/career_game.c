// Golfer careers, game side (see career.h). Each course frame the golfer table is read the way the
// Living Club reads it: a hole is finished when a new stroke count appears on a golfer's card, a round
// when every built hole has one. Nothing in the game's own code is changed, so the original rules,
// random numbers and saves are untouched; the numbers go to the companion file beside the save.
// Aging (off by default, [gameplay] career_aging=1) also touches the roster: see age_roster below.
#include "career.h"
#include "career_view.h"
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "port/roster.h"

#ifndef __EMSCRIPTEN__
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include "mods/mods.h"
#include "port/camera_tiles.h"
int mods_file_crc(const char *path, uint32_t *size, uint32_t *crc);
void hud_career_notice(const char *text, int golfer_slot, int profile);
int hud_on(void);
int FUN_0040cb00(unsigned color, int priority, int subject);

#define G8(a) (*(volatile int8_t *)(uintptr_t)(a))
#define G16(a) (*(volatile int16_t *)(uintptr_t)(a))
#define G32(a) (*(volatile int32_t *)(uintptr_t)(a))
#define SLOTS 152
#define GOLFER(slot) (0x5794b8u + (unsigned)(slot) * 0x100u)
#define HOLE_PAR(h) G8(0x575ab0u + (unsigned)(h) * 0x208u)
#define TICK G32(0x834170)
#define FLAGS (*(volatile uint32_t *)(uintptr_t)0x59e7b8)
#define TOURNAMENT 0x200000u
#define TEXT_BUF 0x51a068u

typedef struct { int profile, active, round_counted; uint8_t card[19]; } Shadow;
static Shadow sh[SLOTS];
typedef struct { int used, kind, profile, strokes, holes; } TourRow;
static TourRow tour[SLOTS];
static int g_baseline = 1, g_tour_on, g_writing, g_pending_import, g_last_month = -1, g_last_season = -1, g_holes_in_course;
static char g_pending[6][240];
static int g_pending_slot[6], g_pending_profile[6], g_pending_n;

static int g_log = -1;
static int log_on(void) { if (g_log < 0) g_log = getenv("SIMGOLF_CAREER_LOG") != NULL; return g_log; }
static int stats_on(void) { return mods_get_int("gameplay.career_stats", 1) != 0; }
static int aging_on(void) { return stats_on() && mods_get_int("gameplay.career_aging", 0) != 0; }

static uint8_t *person(int p) { return (uint8_t *)(uintptr_t)roster_address(0x4d6088u + (unsigned)p * 0x230u); }
static uint8_t *member(int p) { return (uint8_t *)(uintptr_t)roster_address(0x5849e0u + (unsigned)p * 0x2cu); }
static void name_of(int p, char *out, size_t n) {
  const char *s = roster_profile_valid(p) ? (const char *)person(p) + 16 : "";
  size_t i = 0;
  for (; i + 1 < n && i < 15 && s[i]; i++) out[i] = s[i];
  out[i] = 0;
}
static int slot_of(int profile) {
  for (int s = 0; s < SLOTS; s++) {
    int st = G8(GOLFER(s) + 0x21);
    if (st != 0 && st != -1 && G8(GOLFER(s) + 0x18) == 0 && G16(GOLFER(s) + 0xb6) == profile) return s;
  }
  return -1;
}

// ------------------------------------------------------------------ news
static int post_original(const char *text, int slot) {
  char *buf = (char *)(uintptr_t)TEXT_BUF;
  snprintf(buf, 200, "%s", text);
  return FUN_0040cb00(0x80000000u, 0, slot);
}
static void on_news(const char *text, int profile) {
  int slot = slot_of(profile);
  fprintf(stderr, "career: news: %s\n", text);
  if (hud_on()) { hud_career_notice(text, slot, profile); return; }
  if (g_pending_n < 6) {   // the original strip keeps one message at a time: hold the rest
    snprintf(g_pending[g_pending_n], sizeof g_pending[0], "%s", text);
    g_pending_slot[g_pending_n] = slot; g_pending_profile[g_pending_n] = profile;
    g_pending_n++;
  }
}
static void drain_news(void) {
  if (!g_pending_n || hud_on()) return;
  if (post_original(g_pending[0], g_pending_slot[0])) {
    memmove(g_pending[0], g_pending[1], sizeof g_pending[0] * 5);
    memmove(g_pending_slot, g_pending_slot + 1, sizeof g_pending_slot[0] * 5);
    memmove(g_pending_profile, g_pending_profile + 1, sizeof g_pending_profile[0] * 5);
    g_pending_n--;
  }
}

// ------------------------------------------------------------------ rules from the mods store
static void read_rules(void) {
  static unsigned seen = ~0u;
  unsigned serial = mods_serial();
  if (serial == seen) return;
  seen = serial;
  career_rules.hof_rounds = mods_get_int("gameplay.career_hof_rounds", 50);
  career_rules.hof_eagles = mods_get_int("gameplay.career_hof_eagles", 3);
  career_rules.hof_ace = mods_get_int("gameplay.career_hof_ace", 1) != 0;
  career_rules.hof_champion = mods_get_int("gameplay.career_hof_champion", 1) != 0;
}

// ------------------------------------------------------------------ polling the golfers
static int course_par(int *holes) {
  int par = 0, n = 0;
  for (int h = 1; h <= 18; h++) if (HOLE_PAR(h) > 0) { par += HOLE_PAR(h); n++; }
  if (holes) *holes = n;
  return par;
}

static void finish_tournament(int tick) {
  int total = g_holes_in_course, best = -1, best_strokes = 1 << 30;
  for (int s = 0; s < SLOTS; s++)
    if (tour[s].used && tour[s].holes >= total && total > 0 && tour[s].strokes < best_strokes) { best = s; best_strokes = tour[s].strokes; }
  int played = 0;
  char nm[24];
  for (int s = 0; s < SLOTS; s++) {
    if (!tour[s].used || tour[s].kind != 0 || tour[s].holes <= 0 || !roster_profile_valid(tour[s].profile)) continue;
    name_of(tour[s].profile, nm, sizeof nm);
    career_tournament(tour[s].profile, nm, s == best, tick);
    played++;
  }
  if (played || best >= 0) {
    if (best >= 0 && tour[best].kind == 0) { name_of(tour[best].profile, nm, sizeof nm); career_champion(nm, tick); }
    else career_champion("Tour pro", tick);
  }
  fprintf(stderr, "career: tournament over: %d regulars played, winner slot %d (%d strokes, %d holes)\n", played, best, best >= 0 ? best_strokes : 0, total);
  memset(tour, 0, sizeof tour);
}

static void poll_golfers(int tick) {
  int holes_n;
  course_par(&holes_n);
  int in_tour = (FLAGS & TOURNAMENT) != 0;
  if (holes_n) g_holes_in_course = holes_n;
  for (int s = 0; s < SLOTS; s++) {
    unsigned g = GOLFER(s);
    int state = G8(g + 0x21), kind = (uint8_t)G8(g + 0x18), prof = G16(g + 0xb6);
    Shadow *w = &sh[s];
    if (state == 0 || state == -1) { memset(w, 0, sizeof *w); continue; }
    uint8_t card[19];
    for (int h = 1; h <= 18; h++) { int v = G8(g + 0x23 + h); card[h] = v > 0 ? (uint8_t)v : 0; }
    if (in_tour) {   // everyone in the field, pros too, for the winner
      TourRow *t = &tour[s];
      t->used = 1; t->kind = kind; t->profile = prof; t->strokes = 0; t->holes = 0;
      for (int h = 1; h <= 18; h++) if (card[h]) { t->strokes += card[h]; t->holes++; }
    }
    if (kind != 0 || !roster_profile_valid(prof)) { memset(w, 0, sizeof *w); continue; }
    int fresh = !w->active || w->profile != prof;
    for (int h = 1; h <= 18 && !fresh; h++) if (!card[h] && w->card[h]) fresh = 1;   // a new round on the same slot
    if (fresh) {
      memset(w, 0, sizeof *w);
      w->profile = prof; w->active = 1;
      if (!g_baseline) career_arrival(prof, tick);
    }
    if (g_baseline) {   // just loaded: what is on the cards was counted before
      memcpy(w->card, card, sizeof card);
      int all = g_holes_in_course > 0;
      for (int h = 1; h <= 18; h++) if (HOLE_PAR(h) > 0 && !card[h]) all = 0;
      w->round_counted = all;
      continue;
    }
    char nm[24];
    name_of(prof, nm, sizeof nm);
    for (int h = 1; h <= 18; h++)
      if (card[h] && !w->card[h]) {
        w->card[h] = card[h];
        if (log_on()) fprintf(stderr, "career: slot %d profile %d hole %d strokes %d par %d tick %d\n", s, prof, h, card[h], HOLE_PAR(h), tick);
        if (HOLE_PAR(h) > 0) career_hole(prof, nm, h, HOLE_PAR(h), card[h], tick);
      }
    if (!w->round_counted && g_holes_in_course > 0) {
      int strokes = 0, par = 0, n = 0, all = 1;
      for (int h = 1; h <= 18; h++) {
        if (HOLE_PAR(h) <= 0) continue;
        if (!card[h]) { all = 0; break; }
        strokes += card[h]; par += HOLE_PAR(h); n++;
      }
      if (all && n > 0) { w->round_counted = 1; if (log_on()) fprintf(stderr, "career: slot %d profile %d round %d (par %d, %d holes) tick %d\n", s, prof, strokes, par, n, tick); career_round(prof, nm, strokes, par, n, tick); }
    }
  }
  g_baseline = 0;
  if (g_tour_on && !in_tour) finish_tournament(tick);
  g_tour_on = in_tour;
}

// ------------------------------------------------------------------ aging and succession (opt in)
static const char *const first_m[] = {"Walt", "Hank", "Dale", "Ray", "Milo", "Gene", "Cal", "Rex", "Nate", "Abe", "Lou", "Troy", "Ned", "Gus", "Sam", "Vic"};
static const char *const first_f[] = {"Dot", "Peg", "Ada", "Iris", "Fern", "June", "Opal", "Rae", "Tess", "Mae", "Gail", "Ruby", "Nell", "Vera", "Lena", "Cora"};

static int on_course(int profile) { return slot_of(profile) >= 0; }

// A retiring regular's profile is taken over by a young newcomer of the family: same surname and
// portrait, a new first name, the Young age bracket, an empty club record. Because the profile is
// reused, the roster never changes size, roster_monthly_return has nothing special to skip, and a
// slot on the course never loses its golfer (retirement waits until nobody is playing as them).
static void succeed(int p, const char *old_name, int tick) {
  uint8_t *rec = person(p), *m = member(p);
  int female = (rec[33] & 128) != 0;
  const char *old_first = old_name;
  char surname[24], first_old[24];
  const char *sp = strrchr(old_name, ' ');
  snprintf(surname, sizeof surname, "%s", sp ? sp + 1 : old_name);
  snprintf(first_old, sizeof first_old, "%.*s", sp ? (int)(sp - old_name) : 0, old_first);
  unsigned h = (unsigned)p * 2654435761u ^ (unsigned)tick * 40503u;
  h ^= h >> 13;
  const char *first = female ? first_f[h % 16] : first_m[h % 16];
  char name[24];
  snprintf(name, sizeof name, "%s %s", first, surname);
  if (strlen(name) > 15) snprintf(name, sizeof name, "%.1s %s", first, surname);
  name[15] = 0;
  memset(rec + 16, 0, 16);
  memcpy(rec + 16, name, strlen(name));
  snprintf((char *)rec + 48, 512, "%s grew up watching %s play and has finally picked up the clubs. A new face at the club, still learning the course.", first, first_old[0] ? first_old : "the old guard");
  rec[33] = (uint8_t)((rec[33] & ~7) | 1 | 8);   // Young and single
  uint8_t lvl = (roster_identity(p) >= 0 && roster_identity(p) < 25) ? 1 : 0;
  memset(m, 0, 0x2c);
  m[2] = lvl;
  career_golfer[p].generation++;
  CareerGolfer keep = career_golfer[p];
  memset(&career_golfer[p], 0, sizeof career_golfer[p]);
  career_golfer[p].generation = keep.generation;
  career_golfer[p].age = career_initial_age(p, 1);
  career_golfer[p].first_tick = tick + 1;
  char text[240];
  snprintf(text, sizeof text, "%s retires from golf after %d rounds at the club. %s takes over the family tee times.", old_name, keep.rounds, name);
  on_news(text, p);
}

static void age_roster(int tick) {
  if (!aging_on()) return;
  int season = tick / CAREER_TICKS_PER_SEASON;
  unsigned n = roster_regular_count(), p = 1;
  int base = mods_get_int("gameplay.career_retire_age", 72);
  if (base < 40) base = 40;
  if (g_last_season < 0) g_last_season = season;
  int rolled = season != g_last_season;
  g_last_season = season;
  int retired_now = 0;
  for (unsigned i = 0; i < n; i++, p = roster_next_regular(p)) {
    if (!roster_profile_valid((int)p)) continue;
    CareerGolfer *g = &career_golfer[p];
    uint8_t *rec = person((int)p);
    if (!g->age) g->age = career_initial_age((int)p, rec[33] & 7 ? rec[33] & 7 : 2);
    else if (rolled) {
      g->age++;
      int b = career_bracket_for_age(g->age);
      if ((rec[33] & 7) != b) rec[33] = (uint8_t)((rec[33] & ~7) | b);
    }
    if (retired_now || (FLAGS & TOURNAMENT) || g->age < career_retire_age((int)p, base) || on_course((int)p)) continue;
    char nm[24];
    name_of((int)p, nm, sizeof nm);
    career_retired((int)p, nm, tick);
    succeed((int)p, nm, tick);
    retired_now = 1;   // one retirement a month keeps the club's faces changing slowly
  }
}

// ------------------------------------------------------------------ the frame hook
void career_frame(void) {
  if (!stats_on()) return;
  static int hooked;
  if (!hooked) { career_set_news(on_news); hooked = 1; }
  read_rules();
  int tick = TICK;
  poll_golfers(tick);
  drain_news();
  int month = tick >> 10;
  if (month != g_last_month) {
    g_last_month = month;
    age_roster(tick);
  }
}

// ------------------------------------------------------------------ saves
static void import_members(void) {
  int holes, par = course_par(&holes);
  if (!holes) return;
  unsigned n = roster_regular_count(), p = 1;
  for (unsigned i = 0; i < n; i++, p = roster_next_regular(p)) {
    if (!roster_profile_valid((int)p)) continue;
    const uint8_t *m = member((int)p);
    int rounds = (int16_t)(m[42] | m[43] << 8);
    if (rounds <= 0) continue;
    CareerGolfer *g = &career_golfer[p];
    g->rounds = rounds;
    g->par = par * rounds;
    g->strokes = g->par + (int8_t)m[1] * rounds;
    if (m[0]) { g->best_strokes = m[0]; g->best_par = par; }
    char nm[24];
    name_of((int)p, nm, sizeof nm);
    if (rounds > career_records.rounds.count) { career_records.rounds.count = rounds; snprintf(career_records.rounds.name, CAREER_NAME, "%s", nm); }
    CareerLow *l = &career_records.lowest;
    if (m[0] && (!l->strokes || m[0] - par < l->strokes - l->par)) { l->strokes = m[0]; l->par = par; l->holes = holes; snprintf(l->name, CAREER_NAME, "%s", nm); }
  }
  fprintf(stderr, "career: no companion for this save; started from the club's membership book (%d rounds on record)\n", career_records.rounds.count);
}

void career_save_field(int fd, int reading) {
  if (!reading) { g_writing = 1; return; }
  career_reset();
  g_baseline = 1;
  g_tour_on = 0;
  g_last_month = g_last_season = -1;
  memset(sh, 0, sizeof sh);
  memset(tour, 0, sizeof tour);
  g_pending_import = 1;
  const char *path = crt_real_path((unsigned)fd);
  uint32_t size, crc;
  if (path && mods_file_crc(path, &size, &crc) && career_read(path, size, crc)) {
    g_pending_import = 0;
    fprintf(stderr, "career: restored %d Hall of Fame entries, %d seasons\n", career_hof_n, career_season_n);
  }
}

void career_new_game(void) {   // a new course: nothing carries over
  career_reset();
  g_baseline = 1;
  g_tour_on = 0;
  g_pending_import = 0;
  g_pending_n = 0;
  g_last_month = g_last_season = -1;
  memset(sh, 0, sizeof sh);
  memset(tour, 0, sizeof tour);
}

void career_loaded(void) {   // the game's tables are in memory now
  if (g_pending_import) {
    g_pending_import = 0;
    if (stats_on()) import_members();
  }
}

void career_written(const char *path) {
  size_t len = strlen(path);
  if (!g_writing || len < 4 || _stricmp(path + len - 4, ".sve")) return;
  g_writing = 0;
  uint32_t size, crc;
  if (!mods_file_crc(path, &size, &crc)) return;
  if (career_write(path, size, crc)) fprintf(stderr, "career: saved careers beside %s\n", path);
}

// ------------------------------------------------------------------ views for the screens
static void date_of(int tick_plus1, char *out, size_t n) {
  if (tick_plus1 > 0) career_date(tick_plus1 - 1, out, n);
  else snprintf(out, n, "-");
}

void career_fill_hud(CareerHud *v) {
  memset(v, 0, sizeof *v);
  v->on = stats_on();
  v->aging = aging_on();
  if (!v->on) return;
  const CareerRecords *r = &career_records;
  snprintf(v->low_name, sizeof v->low_name, "%s", r->lowest.name);
  v->low_strokes = r->lowest.strokes; v->low_par = r->lowest.par; v->low_holes = r->lowest.holes;
  if (r->lowest.strokes && r->lowest.tick > 0) career_date(r->lowest.tick, v->low_date, sizeof v->low_date);
  snprintf(v->aces_name, sizeof v->aces_name, "%s", r->aces.name); v->aces = r->aces.count;
  snprintf(v->eagles_name, sizeof v->eagles_name, "%s", r->eagles.name); v->eagles = r->eagles.count;
  snprintf(v->rounds_name, sizeof v->rounds_name, "%s", r->rounds.name); v->rounds = r->rounds.count;
  snprintf(v->wins_name, sizeof v->wins_name, "%s", r->wins.name); v->wins = r->wins.count;
  for (int i = career_season_n - 1; i >= 0 && v->season_n < CAREER_VIEW_SEASONS; i--) {
    const CareerSeason *s = &career_season[i];
    int k = v->season_n++;
    v->season[k].year = s->year; v->season[k].rounds = s->rounds;
    v->season[k].avg_x10 = s->rounds ? ((s->strokes - s->par) * 10) / s->rounds : 0;
    v->season[k].aces = s->aces; v->season[k].eagles = s->eagles; v->season[k].tournaments = s->tournaments;
    v->season[k].inducted = s->inducted; v->season[k].retired = s->retired;
    v->season[k].best_strokes = s->best.strokes; v->season[k].best_par = s->best.par;
    snprintf(v->season[k].best_name, sizeof v->season[k].best_name, "%s", s->best.name);
    snprintf(v->season[k].champion, sizeof v->season[k].champion, "%s", s->champion);
    v->retired_total += s->retired;
  }
  for (int i = 0; i < career_season_n - v->season_n; i++) v->retired_total += career_season[i].retired;
  v->hof_total = career_hof_n;
  for (int i = career_hof_n - 1; i >= 0 && v->hof_n < CAREER_VIEW_HOF; i--) {
    const CareerHof *h = &career_hof[i];
    int k = v->hof_n++;
    snprintf(v->hof[k].name, sizeof v->hof[k].name, "%s", h->name);
    career_date(h->tick, v->hof[k].date, sizeof v->hof[k].date);
    snprintf(v->hof[k].reason, sizeof v->hof[k].reason, "%s", career_reason_text(h->reason));
    v->hof[k].rounds = h->rounds;
    v->hof[k].slot = slot_of(h->profile);
  }
}

void career_fill_profile(int profile, CareerProfileView *v) {
  memset(v, 0, sizeof *v);
  v->on = stats_on();
  if (!v->on || profile < 0 || profile >= CAREER_PROFILES || !roster_profile_valid(profile)) return;
  const CareerGolfer *g = &career_golfer[profile];
  v->valid = 1;
  v->visits = g->visits; v->rounds = g->rounds; v->best_strokes = g->best_strokes; v->best_par = g->best_par;
  v->aces = g->aces; v->eagles = g->eagles; v->birdies = g->birdies; v->tournaments = g->tournaments; v->wins = g->wins;
  v->age = g->age; v->generation = g->generation;
  v->has_avg = g->rounds > 0 && g->par > 0;
  v->avg_x10 = career_avg_x10(g);
  date_of(g->first_tick, v->first, sizeof v->first);
  date_of(g->last_tick, v->last, sizeof v->last);
  if (g->hof_tick) {
    v->hof = 1;
    snprintf(v->hof_reason, sizeof v->hof_reason, "%s", career_reason_text(g->hof_reason));
    career_date(g->hof_tick - 1, v->hof_date, sizeof v->hof_date);
  }
}

#else  // browser build: the careers are a desktop feature
void career_frame(void) {}
void career_save_field(int fd, int reading) { (void)fd; (void)reading; career_reset(); }
void career_new_game(void) { career_reset(); }
void career_loaded(void) {}
void career_written(const char *path) { (void)path; }
void career_fill_hud(CareerHud *v) { memset(v, 0, sizeof *v); }
void career_fill_profile(int profile, CareerProfileView *v) { (void)profile; memset(v, 0, sizeof *v); }
#endif
