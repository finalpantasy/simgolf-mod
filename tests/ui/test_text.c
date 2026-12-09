// Text fitting and forced atlas rollover, with no window or audio device.
#pragma clang diagnostic error "-Wimplicit-function-declaration"
#define SDL_MAIN_HANDLED
#include "port/ui/ui_text.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int checks, failures;
static volatile unsigned long long sink;
#define CHECK(x) do { checks++; if (!(x)) { failures++; printf("FAIL line %d: %s\n", __LINE__, #x); } } while (0)

// Reference algorithms from before the optimization, intentionally independent.
static int old_fit(UiText *t, int weight, float px, const char *s, float tracking, float width) {
  int n = (int)strlen(s), best = 0, space = -1;
  char b[1024];
  for (int i = 1; i <= n && i < 1024; i++) {
    memcpy(b, s, i); b[i] = 0;
    if (uit_measure(t, weight, px, b, tracking) > width) break;
    best = i;
    if (s[i] == ' ' || s[i] == 0) space = i;
  }
  return best < n && space > 0 ? space : best;
}

static int old_prefix(UiText *t, int weight, float px, const char *s, float tracking, float width, int cap, float suffix) {
  char b[2048];
  int n = (int)strlen(s);
  if (n > cap) n = cap;
  while (n > 0) {
    memcpy(b, s, n); b[n] = 0;
    if (uit_measure(t, weight, px, b, tracking) + suffix <= width) break;
    n--;
  }
  return n > 0 ? n : 0;
}

static void fitting(UiText *t) {
  const char *texts[] = {"", "A", "  AVATAR To Wa  ", "0123456789 $1,234.56", "Course name with several words", "AnUnbrokenVeryLongName"};
  const int weights[] = {400, 450, 500, 600, 700, 800};
  const float sizes[] = {11, 14.49f, 14.5f, 48};
  const float tracks[] = {0, .02f, -.03f, -.6f};
  for (int w = 0; w < 6; w++) for (int z = 0; z < 4; z++) for (int k = 0; k < 4; k++) for (int j = 0; j < 6; j++) {
    const char *s = texts[j];
    float ell = uit_measure(t, weights[w], sizes[z], "\xe2\x80\xa6", tracks[k]);
    float measured = uit_measure(t, weights[w], sizes[z], s, tracks[k]);
    float widths[] = {-1, 0, 1, 30, measured, nextafterf(measured, -INFINITY), measured + ell, nextafterf(measured + ell, -INFINITY), 10000};
    for (int i = 0; i < 9; i++) {
      CHECK(uit_fit(t, weights[w], sizes[z], s, tracks[k], widths[i]) == old_fit(t, weights[w], sizes[z], s, tracks[k], widths[i]));
      CHECK(uit_prefix(t, weights[w], sizes[z], s, tracks[k], widths[i], 250, ell) == old_prefix(t, weights[w], sizes[z], s, tracks[k], widths[i], 250, ell));
    }
  }
  const char *u = "A\xc3\xa9\xe2\x80\xa6\xf0\x9f\x98\x80Z";
  const int bounds[] = {0, 1, 3, 6, 10, 11};
  for (int cap = 0; cap <= 12; cap++) {
    int expected = 0;
    for (int i = 0; i < 6; i++) if (bounds[i] <= cap) expected = bounds[i];
    CHECK(uit_prefix(t, 400, 24, u, 0, 10000, cap, 0) == expected);
  }
  for (int width = 0; width < 180; width++) {
    int n = uit_fit(t, 400, 24, u, 0, (float)width), valid = 0;
    for (int i = 0; i < 6; i++) if (n == bounds[i]) valid = 1;
    CHECK(valid);
    char joined[32]; memcpy(joined, u, n); strcpy(joined + n, u + n);
    CHECK(!strcmp(joined, u));
  }
  char long_text[1100]; memset(long_text, 'a', sizeof long_text); long_text[1099] = 0;
  CHECK(uit_fit(t, 400, 16, long_text, 0, 100000) == 1023);
  memcpy(long_text + 249, "\xc3\xa9", 2);
  CHECK(uit_prefix(t, 400, 16, long_text, 0, 100000, 250, 0) == 249);
  memcpy(long_text + 1022, "\xc3\xa9", 2);
  CHECK(uit_fit(t, 400, 16, long_text, 0, 100000) == 1022);
  const char *legacy = "\x80 \x91Hi\x92 \x96 caf\xe9";
  const char *utf8 = "\xe2\x82\xac \xe2\x80\x98Hi\xe2\x80\x99 \xe2\x80\x93 caf\xc3\xa9";
  CHECK(fabsf(uit_measure(t, 400, 20, legacy, 0) - uit_measure(t, 400, 20, utf8, 0)) < .001f);
  for (int cap = 0; cap <= (int)strlen(legacy); cap++) CHECK(uit_prefix(t, 400, 20, legacy, 0, 10000, cap, 0) == cap);
}

static void atlas(const char *fonts) {
  SDL_Surface *surface = SDL_CreateRGBSurfaceWithFormat(0, 160, 80, 32, SDL_PIXELFORMAT_ARGB8888);
  SDL_Renderer *r = SDL_CreateSoftwareRenderer(surface);
  CHECK(surface && r);
  if (!surface || !r) return;
  unsigned char reference[160 * 80 * 4], actual[160 * 80 * 4];
  for (int mode = 0; mode < 3; mode++) {
    UiText *t = calloc(1, sizeof *t);
    CHECK(uit_init(t, r, fonts, 1) == 5);
    UiColor white = {255,255,255,255};
    if (mode) uit_draw(t, 10, 50, 400, 36, "A", 0, white);
    SDL_SetRenderDrawColor(r, 0, 0, 0, 255); SDL_RenderClear(r);
    if (mode == 1) { t->shelf_x = t->aw - 1; t->shelf_y = t->ah - 1; t->shelf_h = 1; }
    if (mode == 2) t->nglyphs = UIT_CACHE * 3 / 4 + 1;
    float pen = uit_draw(t, 10, 50, 400, 36, "AB", 0, white);
    CHECK(fabsf(pen - 10 - uit_measure(t, 400, 36, "AB", 0)) < .001f);
    CHECK(SDL_RenderReadPixels(r, NULL, SDL_PIXELFORMAT_ARGB8888, actual, 160 * 4) == 0);
    if (!mode) memcpy(reference, actual, sizeof actual);
    else { CHECK(t->resets == 1); CHECK(!memcmp(reference, actual, sizeof actual)); }
    CHECK(t->nv == 0 && t->ni == 0);
    // Repeated device loss must restore cached glyphs, not leave a blank menu.
    for(int reset=0;reset<3;reset++) {
      unsigned char *font=t->f[0].data;
      int glyphs=t->nglyphs;
      // Lose GPU pixels while retaining the owner handle and its CPU glyph cache.
      uint32_t *blank=calloc((size_t)t->aw*t->ah,sizeof *blank);
      CHECK(blank!=NULL);
      CHECK(SDL_UpdateTexture(t->atlas,NULL,blank,t->aw*4)==0);
      free(blank);
      uit_device_reset(t);
      CHECK(!t->atlas && t->f[0].data==font && t->nglyphs==glyphs);
      SDL_SetRenderDrawColor(r,0,0,0,255);SDL_RenderClear(r);
      uit_draw(t,10,50,400,36,"AB",0,white);
      CHECK(SDL_RenderReadPixels(r,NULL,SDL_PIXELFORMAT_ARGB8888,actual,160*4)==0);
      CHECK(!memcmp(reference,actual,sizeof actual));
    }
    uit_free(t); free(t);
  }
  SDL_DestroyRenderer(r); SDL_FreeSurface(surface);
}

static int compare_double(const void *a, const void *b) { double x = *(const double *)a, y = *(const double *)b; return (x > y) - (x < y); }
static void benchmark(UiText *t) {
  char s[251]; for (int i = 0; i < 250; i++) s[i] = "Golf resort visitors and course names "[i % 37]; s[250] = 0;
  double times[2][7]; unsigned long long sums[2] = {0,0};
  for (int warm = 0; warm < 10; warm++) { sink += old_fit(t, 500, 16, s, 0, 1800); sink += uit_fit(t, 500, 16, s, 0, 1800); }
  for (int b = 0; b < 7; b++) for (int order = 0; order < 2; order++) {
    int mode = (b + order) % 2; Uint64 begin = SDL_GetPerformanceCounter();
    for (int i = 0; i < 40; i++) {
      float width = (i % 3) * 700.0f + 100;
      sums[mode] += mode ? uit_fit(t, 500, 16, s, 0, width) : old_fit(t, 500, 16, s, 0, width);
      sums[mode] += mode ? uit_prefix(t, 500, 16, s, 0, width, 250, 12) : old_prefix(t, 500, 16, s, 0, width, 250, 12);
    }
    times[mode][b] = 1000.0 * (SDL_GetPerformanceCounter() - begin) / SDL_GetPerformanceFrequency();
  }
  CHECK(sums[0] == sums[1]); sink += sums[0] + sums[1];
  for (int mode = 0; mode < 2; mode++) qsort(times[mode], 7, sizeof(double), compare_double);
  printf("text benchmark: 560 calls per implementation, checksum %llu/%llu; old median %.3f ms range %.3f..%.3f; new median %.3f ms range %.3f..%.3f; %.2fx\n", sums[0], sums[1], times[0][3], times[0][0], times[0][6], times[1][3], times[1][0], times[1][6], times[0][3] / times[1][3]);
}

int main(int argc, char **argv) {
  if (argc != 2) { puts("usage: ui_text_tests <font-directory>"); return 3; }
  UiText *t = calloc(1, sizeof *t);
  CHECK(t && uit_init(t, NULL, argv[1], 1) == 5);
  if (!t || failures) return 3;
  fitting(t); atlas(argv[1]); benchmark(t);
  uit_free(t); free(t);
  printf("ui text: %d checks, %d failures\n", checks, failures);
  return failures ? 1 : 0;
}
