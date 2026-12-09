// Golfer careers, course records and the Hall of Fame (see career.h).
#include "career.h"
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#ifndef __EMSCRIPTEN__
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#endif
#endif

CareerGolfer career_golfer[CAREER_PROFILES];
CareerRecords career_records;
CareerSeason career_season[CAREER_SEASONS];
int career_season_n;
CareerHof career_hof[CAREER_HOF];
int career_hof_n;
CareerRules career_rules = {50, 3, 1, 1};
static CareerNews g_news;

void career_set_news(CareerNews fn) { g_news = fn; }
void career_reset(void) {
  memset(career_golfer, 0, sizeof career_golfer);
  memset(&career_records, 0, sizeof career_records);
  memset(career_season, 0, sizeof career_season);
  memset(career_hof, 0, sizeof career_hof);
  career_season_n = career_hof_n = 0;
}
static int valid(int p) { return p >= 0 && p < CAREER_PROFILES; }
static void copy_name(char *dst, const char *src) {
  size_t i = 0;
  for (; src && src[i] && i + 1 < CAREER_NAME; i++) dst[i] = (src[i] == '\n' || src[i] == '\r' || src[i] == '|') ? ' ' : src[i];
  dst[i] = 0;
}
static void news(int profile, const char *fmt, ...) __attribute__((format(printf, 2, 3)));
#include <stdarg.h>
static void news(int profile, const char *fmt, ...) {
  char text[240];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(text, sizeof text, fmt, ap);
  va_end(ap);
  if (g_news) g_news(text, profile);
}

int career_year(int tick) { return 2001 + (tick < 0 ? 0 : tick / CAREER_TICKS_PER_SEASON); }
void career_date(int tick, char *out, size_t n) {
  static const char *const month[8] = {"Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct"};
  if (tick < 0) tick = 0;
  snprintf(out, n, "%s %d", month[(tick >> 10) & 7], career_year(tick));
}

static CareerSeason *season_for(int tick) {
  int year = career_year(tick);
  for (int i = career_season_n - 1; i >= 0; i--)
    if (career_season[i].year == year) return &career_season[i];
  if (career_season_n == CAREER_SEASONS) {
    memmove(career_season, career_season + 1, sizeof career_season[0] * (CAREER_SEASONS - 1));
    career_season_n--;
  }
  CareerSeason *s = &career_season[career_season_n++];
  memset(s, 0, sizeof *s);
  s->year = year;
  return s;
}

const char *career_reason_text(int reason) {
  switch (reason) {
    case HOF_ACE: return "a hole-in-one";
    case HOF_CHAMPION: return "winning a tournament";
    case HOF_EAGLES: return "eagles";
    case HOF_ROUNDS: return "years of loyal rounds";
    case HOF_UNDER_PAR: return "a round far under par";
  }
  return "";
}

static void induct(int profile, const char *name, int reason, int tick, const char *detail) {
  CareerGolfer *g = &career_golfer[profile];
  if (g->hof_tick) return;
  g->hof_tick = tick + 1;
  g->hof_reason = reason;
  if (career_hof_n == CAREER_HOF) {   // the oldest entries stay on the golfers; the list keeps the newest
    memmove(career_hof, career_hof + 1, sizeof career_hof[0] * (CAREER_HOF - 1));
    career_hof_n--;
  }
  CareerHof *h = &career_hof[career_hof_n++];
  memset(h, 0, sizeof *h);
  h->profile = profile; h->tick = tick; h->reason = reason;
  h->rounds = g->rounds; h->aces = g->aces; h->eagles = g->eagles; h->wins = g->wins;
  h->best_strokes = g->best_strokes; h->best_par = g->best_par;
  copy_name(h->name, name);
  season_for(tick)->inducted++;
  news(profile, "Hall of Fame: %s is inducted for %s%s%s.", h->name, career_reason_text(reason), detail && *detail ? ", " : "", detail ? detail : "");
}

static void record_count(CareerCount *r, int value, const char *name, int tick) {
  if (value > r->count) { r->count = value; r->tick = tick; copy_name(r->name, name); }
}

void career_arrival(int profile, int tick) {
  if (!valid(profile)) return;
  CareerGolfer *g = &career_golfer[profile];
  g->visits++;
  if (!g->first_tick) g->first_tick = tick + 1;
  g->last_tick = tick + 1;
}

void career_hole(int profile, const char *name, int hole, int par, int strokes, int tick) {
  if (!valid(profile) || strokes <= 0 || par <= 0) return;
  CareerGolfer *g = &career_golfer[profile];
  g->holes++;
  if (!g->first_tick) g->first_tick = tick + 1;
  g->last_tick = tick + 1;
  if (strokes == 1) {
    g->aces++;
    season_for(tick)->aces++;
    record_count(&career_records.aces, g->aces, name, tick);
    char d[48];
    snprintf(d, sizeof d, "on hole %d", hole);
    if (career_rules.hof_ace) induct(profile, name, HOF_ACE, tick, d);
  } else if (strokes - par <= -2) {
    g->eagles++;
    season_for(tick)->eagles++;
    record_count(&career_records.eagles, g->eagles, name, tick);
    if (career_rules.hof_eagles > 0 && g->eagles >= career_rules.hof_eagles) {
      char d[48];
      snprintf(d, sizeof d, "%d career eagles", g->eagles);
      induct(profile, name, HOF_EAGLES, tick, d);
    }
  } else if (strokes - par == -1) {
    g->birdies++;
  }
}

void career_round(int profile, const char *name, int strokes, int par, int holes, int tick) {
  if (!valid(profile) || strokes <= 0 || par <= 0 || holes <= 0) return;
  CareerGolfer *g = &career_golfer[profile];
  g->rounds++;
  g->strokes += strokes;
  g->par += par;
  g->last_tick = tick + 1;
  CareerSeason *s = season_for(tick);
  s->rounds++; s->strokes += strokes; s->par += par;
  int rel = strokes - par;
  if (!g->best_strokes || rel < g->best_strokes - g->best_par) { g->best_strokes = strokes; g->best_par = par; }
  if (holes >= 9) {
    if (!s->best.strokes || rel < s->best.strokes - s->best.par) {
      s->best.strokes = strokes; s->best.par = par; s->best.holes = holes; s->best.tick = tick;
      copy_name(s->best.name, name);
    }
    CareerLow *l = &career_records.lowest;
    if (!l->strokes || rel < l->strokes - l->par || (rel == l->strokes - l->par && holes > l->holes)) {
      int had = l->strokes != 0;
      l->strokes = strokes; l->par = par; l->holes = holes; l->tick = tick;
      copy_name(l->name, name);
      if (had) news(profile, "New course record: %s shoots %d (%+d).", l->name, strokes, rel);
    }
  }
  record_count(&career_records.rounds, g->rounds, name, tick);
  if (-rel * 9 >= holes * 2 && -rel > 0 && holes >= 9) {
    char d[48];
    snprintf(d, sizeof d, "%d, %d under par", strokes, -rel);
    induct(profile, name, HOF_UNDER_PAR, tick, d);
  }
  if (career_rules.hof_rounds > 0 && g->rounds >= career_rules.hof_rounds) {
    char d[48];
    snprintf(d, sizeof d, "%d rounds at the club", g->rounds);
    induct(profile, name, HOF_ROUNDS, tick, d);
  }
}

void career_tournament(int profile, const char *name, int won, int tick) {
  if (!valid(profile)) return;
  CareerGolfer *g = &career_golfer[profile];
  g->tournaments++;
  g->last_tick = tick + 1;
  if (won) {
    g->wins++;
    record_count(&career_records.wins, g->wins, name, tick);
    if (career_rules.hof_champion) induct(profile, name, HOF_CHAMPION, tick, "");
  }
}

void career_champion(const char *name, int tick) {
  CareerSeason *s = season_for(tick);
  s->tournaments++;
  copy_name(s->champion, name);
}

static uint32_t mix32(uint32_t x) { x ^= x >> 16; x *= 0x7feb352dU; x ^= x >> 15; x *= 0x846ca68bU; x ^= x >> 16; return x; }
int career_initial_age(int profile, int bracket) {
  uint32_t h = mix32((uint32_t)profile * 2654435761u + 0x51ed27u);
  if (bracket & 1) return 21 + (int)(h % 16);
  if (bracket & 2) return 37 + (int)(h % 18);
  return 55 + (int)(h % 16);
}
int career_bracket_for_age(int age) { return age < 37 ? 1 : age < 55 ? 2 : 4; }
int career_retire_age(int profile, int base) {
  uint32_t h = mix32((uint32_t)profile * 2246822519u + 0x9e3779b9u);
  return base + (int)(h % 9);
}
void career_retired(int profile, const char *name, int tick) {
  (void)profile; (void)name;
  season_for(tick)->retired++;
}

int career_avg_x10(const CareerGolfer *g) {
  if (g->rounds <= 0) return 0;
  int d = g->strokes - g->par;
  return (d * 20 + (d < 0 ? -g->rounds : g->rounds)) / (2 * g->rounds);
}

// ------------------------------------------------------------------ the companion file
static void side_path(const char *save, char *out, size_t n) { snprintf(out, n, "%s.career.txt", save); }

int career_write(const char *sve_path, uint32_t size, uint32_t crc) {
  char side[700], tmp[720];
  side_path(sve_path, side, sizeof side);
  int any = career_hof_n || career_season_n || career_records.lowest.strokes;
  for (int p = 0; p < CAREER_PROFILES && !any; p++) {
    static const CareerGolfer zero;
    any = memcmp(&career_golfer[p], &zero, sizeof zero) != 0;
  }
  if (!any) { remove(side); return 0; }
  snprintf(tmp, sizeof tmp, "%s.tmp", side);
  FILE *f = fopen(tmp, "wb");
  if (!f) return 0;
  fprintf(f, "# Golfer careers, course records and the Hall of Fame for this save (the .sve itself is unchanged).\n"
             "format simgolf-career 1\nsave_size %u\nsave_crc32 %08x\n", (unsigned)size, (unsigned)crc);
  for (int p = 0; p < CAREER_PROFILES; p++) {
    const CareerGolfer *g = &career_golfer[p];
    static const CareerGolfer zero;
    if (!memcmp(g, &zero, sizeof zero)) continue;
    fprintf(f, "g %d %d %d %d %d %d %d %d %d %d %d %d %d %d %d %d %d %d %d %d\n", p, g->visits, g->rounds, g->holes, g->strokes, g->par, g->best_strokes,
            g->best_par, g->aces, g->eagles, g->birdies, g->tournaments, g->wins, g->first_tick, g->last_tick, g->age, g->generation, g->hof_tick, g->hof_reason, 0);
  }
  const CareerRecords *r = &career_records;
  fprintf(f, "low %d %d %d %d | %s\n", r->lowest.strokes, r->lowest.par, r->lowest.holes, r->lowest.tick, r->lowest.name);
  const CareerCount *c[4] = {&r->aces, &r->eagles, &r->rounds, &r->wins};
  static const char *const cn[4] = {"aces", "eagles", "rounds", "wins"};
  for (int i = 0; i < 4; i++) fprintf(f, "rec %s %d %d | %s\n", cn[i], c[i]->count, c[i]->tick, c[i]->name);
  for (int i = 0; i < career_season_n; i++) {
    const CareerSeason *s = &career_season[i];
    fprintf(f, "season %d %d %d %d %d %d %d %d %d %d %d %d %d | %s | %s\n", s->year, s->rounds, s->strokes, s->par, s->aces, s->eagles, s->tournaments, s->inducted,
            s->retired, s->best.strokes, s->best.par, s->best.holes, s->best.tick, s->best.name, s->champion);
  }
  for (int i = 0; i < career_hof_n; i++) {
    const CareerHof *h = &career_hof[i];
    fprintf(f, "hof %d %d %d %d %d %d %d %d %d | %s\n", h->profile, h->tick, h->reason, h->rounds, h->aces, h->eagles, h->wins, h->best_strokes, h->best_par, h->name);
  }
  int ok = !ferror(f);
  if (fclose(f) != 0) ok = 0;
#ifdef _WIN32
  if (!ok || !MoveFileExA(tmp, side, MOVEFILE_REPLACE_EXISTING)) { remove(tmp); return 0; }
#else
  if (!ok || rename(tmp, side) != 0) { remove(tmp); return 0; }
#endif
  return 1;
}

static void trim(char *s) { size_t n = strlen(s); while (n && (s[n - 1] == '\n' || s[n - 1] == '\r' || s[n - 1] == ' ')) s[--n] = 0; }
static const char *after_bar(const char *line) {
  const char *b = strchr(line, '|');
  if (!b) return "";
  b++;
  while (*b == ' ') b++;
  return b;
}

int career_read(const char *sve_path, uint32_t size, uint32_t crc) {
#ifndef __EMSCRIPTEN__
  char side[700], line[400];
  side_path(sve_path, side, sizeof side);
  FILE *f = fopen(side, "rb");
  if (!f) return 0;
  uint32_t want_size = 0, want_crc = 0;
  int have_size = 0, have_crc = 0;
  CareerGolfer *tmp_g = calloc(CAREER_PROFILES, sizeof *tmp_g);
  CareerSeason *tmp_s = calloc(CAREER_SEASONS, sizeof *tmp_s);
  CareerHof *tmp_h = calloc(CAREER_HOF, sizeof *tmp_h);
  CareerRecords rec;
  memset(&rec, 0, sizeof rec);
  int ns = 0, nh = 0;
  while (fgets(line, sizeof line, f)) {
    unsigned a; int v[20];
    if (sscanf(line, "save_size %u", &a) == 1) { want_size = a; have_size = 1; }
    else if (sscanf(line, "save_crc32 %x", &a) == 1) { want_crc = a; have_crc = 1; }
    else if (line[0] == 'g' && line[1] == ' ') {
      if (sscanf(line + 2, "%d %d %d %d %d %d %d %d %d %d %d %d %d %d %d %d %d %d %d %d", &v[0], &v[1], &v[2], &v[3], &v[4], &v[5], &v[6], &v[7], &v[8], &v[9], &v[10],
                 &v[11], &v[12], &v[13], &v[14], &v[15], &v[16], &v[17], &v[18], &v[19]) >= 19 && valid(v[0])) {
        CareerGolfer *g = &tmp_g[v[0]];
        g->visits = v[1]; g->rounds = v[2]; g->holes = v[3]; g->strokes = v[4]; g->par = v[5]; g->best_strokes = v[6]; g->best_par = v[7];
        g->aces = v[8]; g->eagles = v[9]; g->birdies = v[10]; g->tournaments = v[11]; g->wins = v[12]; g->first_tick = v[13]; g->last_tick = v[14];
        g->age = v[15]; g->generation = v[16]; g->hof_tick = v[17]; g->hof_reason = v[18];
      }
    } else if (!strncmp(line, "low ", 4)) {
      if (sscanf(line + 4, "%d %d %d %d", &v[0], &v[1], &v[2], &v[3]) == 4) {
        rec.lowest.strokes = v[0]; rec.lowest.par = v[1]; rec.lowest.holes = v[2]; rec.lowest.tick = v[3];
        char nm[80]; snprintf(nm, sizeof nm, "%s", after_bar(line)); trim(nm); copy_name(rec.lowest.name, nm);
      }
    } else if (!strncmp(line, "rec ", 4)) {
      char key[16];
      if (sscanf(line + 4, "%15s %d %d", key, &v[0], &v[1]) == 3) {
        CareerCount *c = !strcmp(key, "aces") ? &rec.aces : !strcmp(key, "eagles") ? &rec.eagles : !strcmp(key, "rounds") ? &rec.rounds : !strcmp(key, "wins") ? &rec.wins : NULL;
        if (c) { char nm[80]; c->count = v[0]; c->tick = v[1]; snprintf(nm, sizeof nm, "%s", after_bar(line)); trim(nm); copy_name(c->name, nm); }
      }
    } else if (!strncmp(line, "season ", 7) && ns < CAREER_SEASONS) {
      if (sscanf(line + 7, "%d %d %d %d %d %d %d %d %d %d %d %d %d", &v[0], &v[1], &v[2], &v[3], &v[4], &v[5], &v[6], &v[7], &v[8], &v[9], &v[10], &v[11], &v[12]) == 13) {
        CareerSeason *s = &tmp_s[ns++];
        s->year = v[0]; s->rounds = v[1]; s->strokes = v[2]; s->par = v[3]; s->aces = v[4]; s->eagles = v[5]; s->tournaments = v[6]; s->inducted = v[7]; s->retired = v[8];
        s->best.strokes = v[9]; s->best.par = v[10]; s->best.holes = v[11]; s->best.tick = v[12];
        const char *b1 = strchr(line, '|');
        if (b1) {
          char nm[80], ch[80];
          const char *b2 = strchr(b1 + 1, '|');
          snprintf(nm, sizeof nm, "%.*s", b2 ? (int)(b2 - b1 - 1) : 0, b1 + 1);
          trim(nm);
          const char *p = nm; while (*p == ' ') p++;
          copy_name(s->best.name, p);
          snprintf(ch, sizeof ch, "%s", b2 ? b2 + 1 : "");
          trim(ch);
          p = ch; while (*p == ' ') p++;
          copy_name(s->champion, p);
        }
      }
    } else if (!strncmp(line, "hof ", 4) && nh < CAREER_HOF) {
      if (sscanf(line + 4, "%d %d %d %d %d %d %d %d %d", &v[0], &v[1], &v[2], &v[3], &v[4], &v[5], &v[6], &v[7], &v[8]) == 9) {
        CareerHof *h = &tmp_h[nh++];
        h->profile = v[0]; h->tick = v[1]; h->reason = v[2]; h->rounds = v[3]; h->aces = v[4]; h->eagles = v[5]; h->wins = v[6]; h->best_strokes = v[7]; h->best_par = v[8];
        char nm[80]; snprintf(nm, sizeof nm, "%s", after_bar(line)); trim(nm); copy_name(h->name, nm);
      }
    }
  }
  fclose(f);
  int bound = have_size && have_crc && size == want_size && crc == want_crc;
  if (bound) {
    memcpy(career_golfer, tmp_g, CAREER_PROFILES * sizeof *tmp_g);
    memcpy(career_season, tmp_s, CAREER_SEASONS * sizeof *tmp_s);
    memcpy(career_hof, tmp_h, CAREER_HOF * sizeof *tmp_h);
    career_records = rec;
    career_season_n = ns;
    career_hof_n = nh;
  }
  free(tmp_g); free(tmp_s); free(tmp_h);
  return bound;
#else
  (void)sve_path; (void)size; (void)crc;
  return 0;
#endif
}
