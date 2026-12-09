// Unit test for golf/career.c: stats, records, Hall of Fame, seasons, aging helpers and the save companion.
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include "../src/port/golf/career.h"

static char g_news[16][240];
static int g_news_n, g_news_profile[16];
static void on_news(const char *text, int profile) {
  if (g_news_n < 16) { snprintf(g_news[g_news_n], sizeof g_news[0], "%s", text); g_news_profile[g_news_n] = profile; }
  g_news_n++;
}
#define CHECK(c) do { if (!(c)) { fprintf(stderr, "FAIL line %d: %s\n", __LINE__, #c); return 1; } } while (0)

static int crc_of(const char *path, uint32_t *size, uint32_t *crc) {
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

int main(void) {
  career_reset();
  career_set_news(on_news);
  career_rules = (CareerRules){5, 3, 1, 1};
  // dates and seasons
  char d[32];
  career_date(0, d, sizeof d); CHECK(!strcmp(d, "Mar 2001"));
  career_date(8192 + 3 * 1024 + 5, d, sizeof d); CHECK(!strcmp(d, "Jun 2002"));
  CHECK(career_year(8191) == 2001 && career_year(8192) == 2002);

  // a golfer's first rounds: stats, no Hall yet
  career_arrival(7, 100);
  CHECK(career_golfer[7].visits == 1 && career_golfer[7].first_tick == 101 && career_golfer[7].last_tick == 101);
  career_hole(7, "Al Dewey", 1, 4, 4, 110);
  career_hole(7, "Al Dewey", 2, 4, 3, 120);     // birdie
  career_hole(7, "Al Dewey", 3, 5, 3, 130);     // eagle
  CHECK(career_golfer[7].birdies == 1 && career_golfer[7].eagles == 1 && career_golfer[7].aces == 0 && career_golfer[7].holes == 3);
  career_round(7, "Al Dewey", 80, 72, 18, 200);
  CHECK(g_news_n == 0);                                  // the first record is silent
  career_round(7, "Al Dewey", 76, 72, 18, 300);
  CHECK(career_golfer[7].rounds == 2 && career_golfer[7].strokes == 156 && career_golfer[7].par == 144);
  CHECK(career_golfer[7].best_strokes == 76 && career_golfer[7].best_par == 72);
  CHECK(career_avg_x10(&career_golfer[7]) == 60);
  CHECK(career_records.lowest.strokes == 76 && !strcmp(career_records.lowest.name, "Al Dewey"));
  CHECK(g_news_n == 1);                                  // 76 beat 80
  career_round(7, "Al Dewey", 74, 72, 18, 400);          // a better round: a news item
  CHECK(g_news_n == 2 && strstr(g_news[1], "New course record") && strstr(g_news[1], "74 (+2)") && g_news_profile[1] == 7);
  career_round(9, "Bea Line", 74, 72, 18, 410);          // equal, not better
  CHECK(g_news_n == 2 && !strcmp(career_records.lowest.name, "Al Dewey"));
  CHECK(career_hof_n == 0);

  // a hole in one inducts, once, with news; the record count follows
  career_hole(9, "Bea Line", 7, 3, 1, 450);
  CHECK(career_golfer[9].aces == 1 && career_hof_n == 1 && career_hof[0].reason == HOF_ACE && career_hof[0].profile == 9);
  CHECK(g_news_n == 3 && strstr(g_news[2], "Hall of Fame: Bea Line") && strstr(g_news[2], "hole-in-one") && strstr(g_news[2], "on hole 7"));
  career_hole(9, "Bea Line", 12, 3, 1, 460);
  CHECK(career_golfer[9].aces == 2 && career_hof_n == 1 && g_news_n == 3);
  CHECK(career_records.aces.count == 2 && !strcmp(career_records.aces.name, "Bea Line"));
  CHECK(career_golfer[9].hof_reason == HOF_ACE && career_golfer[9].hof_tick == 451);

  // rounds milestone (5 here) and an under-par round
  for (int i = 0; i < 3; i++) career_round(7, "Al Dewey", 80, 72, 18, 500 + i);
  CHECK(career_golfer[7].rounds == 6 && career_hof_n == 2 && career_hof[1].reason == HOF_ROUNDS);
  career_round(11, "Gus Socket", 68, 72, 18, 600);
  CHECK(career_hof_n == 3 && career_hof[2].reason == HOF_UNDER_PAR && strstr(g_news[g_news_n - 1], "4 under par"));
  CHECK(career_records.lowest.strokes == 68 && g_news_n >= 4);
  // eagles and tournaments
  for (int i = 0; i < 3; i++) career_hole(12, "Ruth Ruler", 2 + i, 5, 3, 700 + i);
  CHECK(career_hof_n == 4 && career_hof[3].reason == HOF_EAGLES && career_golfer[12].eagles == 3);
  career_tournament(13, "Otis Oar", 0, 800);
  career_tournament(14, "Nina Bloom", 1, 800);
  career_champion("Nina Bloom", 800);
  CHECK(career_golfer[13].tournaments == 1 && career_golfer[13].wins == 0 && career_golfer[14].wins == 1);
  CHECK(career_hof_n == 5 && career_hof[4].reason == HOF_CHAMPION && career_records.wins.count == 1);
  CHECK(career_season_n == 1 && career_season[0].year == 2001 && career_season[0].tournaments == 1 && !strcmp(career_season[0].champion, "Nina Bloom"));
  CHECK(career_season[0].inducted == 5 && career_season[0].aces == 2 && career_season[0].eagles == 4);
  // invalid input is ignored
  career_hole(-1, "x", 1, 4, 4, 1); career_hole(129, "x", 1, 4, 4, 1); career_round(5, "x", 0, 72, 18, 1); career_hole(5, "x", 1, 0, 4, 1);
  CHECK(career_golfer[5].holes == 0);
  // seasons roll over and keep the order; a ninth-year golfer lands in a new row
  career_round(7, "Al Dewey", 79, 72, 18, 8192 + 10);
  CHECK(career_season_n == 2 && career_season[1].year == 2002 && career_season[1].rounds == 1 && career_season[0].rounds == 8);
  career_retired(7, "Al Dewey", 8192 + 20);
  CHECK(career_season[1].retired == 1);

  // aging helpers are stable and ordered
  for (int p = 0; p < CAREER_PROFILES; p++) {
    int y = career_initial_age(p, 1), m = career_initial_age(p, 2), o = career_initial_age(p, 4);
    CHECK(y >= 21 && y < 37 && m >= 37 && m < 55 && o >= 55 && o < 71);
    CHECK(career_bracket_for_age(y) == 1 && career_bracket_for_age(m) == 2 && career_bracket_for_age(o) == 4);
    int r = career_retire_age(p, 72);
    CHECK(r >= 72 && r < 81 && r == career_retire_age(p, 72));
  }

  // the companion: round trip, mismatch rejected, nothing to keep removes it
  const char *sve = "build/tmp/career_test.sve";
  FILE *f = fopen(sve, "wb");
  CHECK(f);
  fputs("a pretend save file", f);
  fclose(f);
  uint32_t size, crc;
  CHECK(crc_of(sve, &size, &crc));
  CHECK(career_write(sve, size, crc) == 1);
  CareerGolfer keep[CAREER_PROFILES];
  CareerRecords krec = career_records;
  CareerSeason kseason[CAREER_SEASONS];
  CareerHof khof[CAREER_HOF];
  int kns = career_season_n, knh = career_hof_n;
  memcpy(keep, career_golfer, sizeof keep); memcpy(kseason, career_season, sizeof kseason); memcpy(khof, career_hof, sizeof khof);
  career_reset();
  CHECK(career_golfer[7].rounds == 0 && career_hof_n == 0);
  CHECK(career_read(sve, size, crc + 1) == 0 && career_golfer[7].rounds == 0);    // another save: nothing restored
  CHECK(career_read(sve, size, crc) == 1);
  CHECK(!memcmp(keep, career_golfer, sizeof keep));
  CHECK(!memcmp(&krec, &career_records, sizeof krec));
  CHECK(career_season_n == kns && !memcmp(kseason, career_season, sizeof kseason));
  CHECK(career_hof_n == knh && !memcmp(khof, career_hof, sizeof khof));
  CHECK(!strcmp(career_hof[1].name, "Al Dewey") && !strcmp(career_season[0].champion, "Nina Bloom"));
  career_reset();
  CHECK(career_write(sve, size, crc) == 0);       // empty: the stale companion goes away
  CHECK(career_read(sve, size, crc) == 0);

  // the Hall keeps the newest 64
  career_reset();
  career_rules = (CareerRules){0, 0, 1, 1};
  for (int p = 0; p < CAREER_PROFILES; p++) { career_hole(p, "Name", 1, 3, 1, 1000 + p); }
  CHECK(career_hof_n == CAREER_HOF && career_hof[CAREER_HOF - 1].profile == 128);
  printf("career_test: ok\n");
  return 0;
}
