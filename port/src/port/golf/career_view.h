#pragma once
// What the screens show of the careers (filled on the game thread by career_game.c, drawn by the
// Frosted pages). Plain text and numbers, so a snapshot can be copied between threads.
#include <stdint.h>

#define CAREER_VIEW_SEASONS 8
#define CAREER_VIEW_HOF 24

typedef struct {
  int on;                                  // the stats are being kept (gameplay.career_stats)
  char low_name[20], low_date[16];         // lowest round on the course
  int low_strokes, low_par, low_holes;     // 0: none yet
  char aces_name[20], eagles_name[20], rounds_name[20], wins_name[20];
  int aces, eagles, rounds, wins;          // record counts
  int season_n;                            // newest first
  struct {
    int year, rounds, avg_x10, aces, eagles, tournaments, inducted, retired, best_strokes, best_par;
    char best_name[20], champion[20];
  } season[CAREER_VIEW_SEASONS];
  int hof_n, hof_total;                    // newest first
  struct { char name[20], date[16], reason[44]; int rounds, slot; } hof[CAREER_VIEW_HOF];
  int aging;                               // golfers age and retire (gameplay.career_aging)
  int retired_total;
} CareerHud;

typedef struct {
  int on, valid;                           // valid: the page's golfer is a regular with a record
  int visits, rounds, avg_x10, has_avg, best_strokes, best_par, aces, eagles, birdies, tournaments, wins, age, generation;
  char first[16], last[16];
  int hof;                                 // inducted
  char hof_reason[44], hof_date[16];
} CareerProfileView;

void career_fill_hud(CareerHud *v);
void career_fill_profile(int profile, CareerProfileView *v);
