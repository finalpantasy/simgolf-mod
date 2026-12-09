#pragma once
// Golfer careers, course records and the Hall of Fame (the model; career_game.c reads the game).
// Everything here is plain data and rules, so tests can run it without the game. The numbers live
// in a companion file beside each save, "<save>.sve.career.txt" (bound to the save by size and
// CRC-32 like the clothing companion); the .sve itself is never changed.
#include <stdint.h>
#include <stddef.h>

#define CAREER_PROFILES 129
#define CAREER_NAME 20
#define CAREER_SEASONS 24
#define CAREER_HOF 64
#define CAREER_TICKS_PER_SEASON 8192   // 8 game months of 1024 ticks, March to October

enum { HOF_NONE = 0, HOF_ACE, HOF_CHAMPION, HOF_EAGLES, HOF_ROUNDS, HOF_UNDER_PAR, HOF_REASONS };

typedef struct {
  int32_t visits, rounds, holes;     // arrivals, finished rounds, holes holed out
  int32_t strokes, par;              // sums over finished rounds
  int32_t best_strokes, best_par;    // lowest round to par (0 strokes: none yet)
  int32_t aces, eagles, birdies;
  int32_t tournaments, wins;
  int32_t first_tick, last_tick;     // game tick + 1 (0: never seen)
  int32_t age;                       // years (0: unknown), only with aging on
  int32_t generation;                // successors who took this profile
  int32_t hof_tick, hof_reason;      // inducted at tick + 1 (0: not in the Hall)
} CareerGolfer;

typedef struct { int32_t strokes, par, holes, tick; char name[CAREER_NAME]; } CareerLow;
typedef struct { int32_t count, tick; char name[CAREER_NAME]; } CareerCount;
typedef struct {
  CareerLow lowest;                  // lowest round to par, whole course
  CareerCount aces, eagles, rounds, wins;
  int32_t drive_yards;               // longest drive: the game does not say who hit it, so unused
} CareerRecords;

typedef struct {
  int32_t year;                      // 2001 + tick / 8192; 0: unused
  int32_t rounds, strokes, par;      // finished rounds (average to par = (strokes - par) / rounds)
  int32_t aces, eagles, tournaments, inducted, retired;
  CareerLow best;
  char champion[CAREER_NAME];        // tournament winner (last one of the year)
} CareerSeason;

typedef struct {
  int32_t profile, tick, reason, rounds, aces, eagles, wins, best_strokes, best_par;
  char name[CAREER_NAME];
} CareerHof;

typedef struct { int hof_rounds, hof_eagles, hof_ace, hof_champion; } CareerRules;
typedef void (*CareerNews)(const char *text, int profile);

extern CareerGolfer career_golfer[CAREER_PROFILES];
extern CareerRecords career_records;
extern CareerSeason career_season[CAREER_SEASONS];
extern int career_season_n;
extern CareerHof career_hof[CAREER_HOF];
extern int career_hof_n;
extern CareerRules career_rules;

void career_reset(void);
void career_set_news(CareerNews fn);
int career_year(int tick);
// Events from the game (profile 0..128, a name copy for records, ticks of the game clock).
void career_arrival(int profile, int tick);
void career_hole(int profile, const char *name, int hole, int par, int strokes, int tick);
void career_round(int profile, const char *name, int strokes, int par, int holes, int tick);
void career_tournament(int profile, const char *name, int won, int tick);
void career_champion(const char *name, int tick);   // somebody (a pro too) won: for the season line
// Aging helpers (pure; the game layer applies them to the roster).
int career_initial_age(int profile, int bracket);   // bracket bit 1 young, 2 middle aged, 4 mature
int career_bracket_for_age(int age);
int career_retire_age(int profile, int base);
void career_retired(int profile, const char *name, int tick);   // season line + counters
// Companion file.
int career_write(const char *sve_path, uint32_t size, uint32_t crc);   // 1 written (0: nothing to keep, file removed)
int career_read(const char *sve_path, uint32_t size, uint32_t crc);   // 1 restored, 0 absent or not this save
// Text of a handicap-style average (strokes over par per round x10, e.g. 23 = +2.3).
int career_avg_x10(const CareerGolfer *g);
const char *career_reason_text(int reason);
void career_date(int tick, char *out, size_t n);    // "Mar 2001"
