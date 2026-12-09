// tests/ui/test_ui.c: unit tests for the Frosted Mint UI kit (task-26), plain
// C, no window: tokens (defaults, TOML file, overlays, errors), layout (scale,
// anchors, stacks, rounding), hit tests (rounded corners, z order, clipping),
// input routing (UI first, presses and drags keep their owner, modal), the
// immediate-mode interaction (hot, active, click only when released on the
// same control), icon rasterising and the PNG writer.
// Run by tools/check.sh as build/native/ui_tests.exe <repo root>.
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "port/ui/ui_faces.h"
#include "port/ui/ui_hit.h"
#include "port/ui/ui_icons.h"
#include "port/ui/ui_layout.h"
#include "port/ui/ui_dialog_text.h"
#include "port/ui/ui_png.h"
#include "port/ui/ui_rules.h"
#include "port/ui/ui_tokens.h"
#include "port/ui/ui_updates.h"

static int g_fail, g_n;
#define CHECK(c) do { g_n++; if (!(c)) { g_fail++; printf("FAIL %s:%d: %s\n", __FILE__, __LINE__, #c); } } while (0)
#define NEAR(a, b) (fabsf((float)(a) - (float)(b)) < 0.01f)

static int same_color(UiColor c, int r, int g, int b, int a) { return c.r == r && c.g == g && c.b == b && c.a == a; }

static void test_tokens(const char *root) {
  UiTokens t;
  ui_tokens_default(&t);
  CHECK(same_color(t.glass_fill, 214, 255, 232, 168));
  CHECK(NEAR(t.radius_panel, 30));
  CHECK(t.type[UI_TYPE_TITLE].weight == 800 && NEAR(t.type[UI_TYPE_TITLE].size, 24));
  UiColor c;
  CHECK(ui_color_parse("#0E9F6E", &c) && same_color(c, 14, 159, 110, 255));
  CHECK(ui_color_parse("#0E9F6E80", &c) && c.a == 128);
  CHECK(ui_color_parse("rgba(0,60,30,0.25)", &c) && same_color(c, 0, 60, 30, 64));
  CHECK(ui_color_parse("rgb(1, 2, 3)", &c) && same_color(c, 1, 2, 3, 255));
  CHECK(!ui_color_parse("#12345", &c));
  CHECK(!ui_color_parse("rgba(300,0,0,1)", &c));
  CHECK(!ui_color_parse("green", &c));

  // the shipped file holds exactly the built-in values (the data file is the source of truth for mods)
  char path[1024], err[2048] = "";
  snprintf(path, sizeof path, "%s/data/ui/frosted_mint.toml", root);
  UiTokens f;
  ui_tokens_default(&f);
  memset(&f.glass_fill, 0, sizeof f.glass_fill);
  int n = ui_tokens_load(&f, path, err, sizeof err);
  if (err[0]) printf("tokens file: %s", err);
  CHECK(n > 100);
  CHECK(err[0] == 0);
  CHECK(memcmp(&f, &t, sizeof t) == 0);
  int keys = 0;
  while (ui_tokens_key(keys)) keys++;
  CHECK(n == keys);   // every token is in the file

  // overlays: tables, quoted dotted keys and inline tables all reach the same token
  err[0] = 0;
  n = ui_tokens_load_string(&f,
                            "[glass]\nfill = \"#FF000080\"\n\"radius.panel\" = 12\n"
                            "[type]\ntitle = { size = 30, weight = 700 }\n"
                            "[accent]\ngrad = { from = \"#000000\", to = \"#FFFFFF\", angle = 90 }\n",
                            err, sizeof err);
  CHECK(n == 3);   // "radius.panel" inside [glass] is glass.radius.panel: unknown
  CHECK(strstr(err, "glass.radius.panel: unknown token") != NULL);
  CHECK(same_color(f.glass_fill, 255, 0, 0, 128));
  CHECK(NEAR(f.type[UI_TYPE_TITLE].size, 30) && f.type[UI_TYPE_TITLE].weight == 700 && NEAR(f.type[UI_TYPE_TITLE].line, 30));
  CHECK(NEAR(f.accent_grad.angle, 90) && same_color(f.accent_grad.to, 255, 255, 255, 255));
  err[0] = 0;
  CHECK(ui_tokens_load_string(&f, "\"radius.panel\" = 12\nradius.card = 7\n", err, sizeof err) == 2);
  CHECK(NEAR(f.radius_panel, 12) && NEAR(f.radius_card, 7));
  err[0] = 0;
  CHECK(ui_tokens_set(&f, "glass.blur", "0", err, sizeof err) == 1 && NEAR(f.glass_blur, 0));
  err[0] = 0;
  CHECK(ui_tokens_load_string(&f, "[glass]\nfill = \"pink\"\n", err, sizeof err) == 0);
  CHECK(strstr(err, "glass.fill: bad value") != NULL);
  CHECK(same_color(f.glass_fill, 255, 0, 0, 128));   // a bad value keeps the old one
  err[0] = 0;
  CHECK(ui_tokens_load_string(&f, "space = [1, 2]\n", err, sizeof err) == 0);
  err[0] = 0;
  CHECK(ui_tokens_load_string(&f, "this is not toml", err, sizeof err) == -1 && err[0]);
  err[0] = 0;
  CHECK(ui_tokens_load(&f, "no/such/file.toml", err, sizeof err) == -1);
}

static void test_layout(void) {
  CHECK(NEAR(ui_scale_for_height(1080), 1.0f));
  CHECK(NEAR(ui_scale_for_height(1440), 1.25f));   // 1.333 snaps to 1.25 (DESIGN_SYSTEM.md)
  CHECK(NEAR(ui_scale_for_height(2160), 2.0f));
  CHECK(NEAR(ui_scale_for_height(600), 0.75f));    // never below 0.75
  CHECK(NEAR(ui_scale_for_height(4320), 4.0f));
  CHECK(NEAR(ui_px(2, 30), 60) && NEAR(ui_px(1.25f, 30), 38));   // 37.5 rounds to 38
  CHECK(NEAR(ui_text_px(0.75f, 12, 11), 11));                     // the floor
  CHECK(NEAR(ui_text_px(2, 24, 11), 48));

  UiRect s = ui_rect(0, 0, 1920, 1080);
  UiRect a = ui_anchor(s, 100, 50, UI_BOTTOM, 0, 20);
  CHECK(NEAR(a.x, 910) && NEAR(a.y, 1010));
  a = ui_anchor(s, 100, 50, UI_TOP_RIGHT, 24, 22);
  CHECK(NEAR(a.x, 1796) && NEAR(a.y, 22));
  a = ui_anchor(s, 100, 50, UI_CENTER, 0, 0);
  CHECK(NEAR(a.x, 910) && NEAR(a.y, 515));
  a = ui_anchor(s, 44, 200, UI_RIGHT, 24, 0);
  CHECK(NEAR(a.x, 1852) && NEAR(a.y, 440));
  UiRect in = ui_inset(ui_rect(10, 10, 100, 40), 5, 6, 7, 8);
  CHECK(NEAR(in.x, 15) && NEAR(in.y, 16) && NEAR(in.w, 88) && NEAR(in.h, 26));
  CHECK(NEAR(ui_inset_all(ui_rect(0, 0, 10, 10), 8).w, 0));   // never negative

  UiStack st = ui_stack(ui_rect(100, 0, 500, 80), 1, 8);
  UiRect c1 = ui_stack_next(&st, 84), c2 = ui_stack_next(&st, 84);
  CHECK(NEAR(c1.x, 100) && NEAR(c2.x, 192) && NEAR(c2.h, 80));
  UiRect c3 = ui_stack_next_sized(&st, 62, 62, 1);
  CHECK(NEAR(c3.x, 284) && NEAR(c3.y, 18) && NEAR(c3.h, 62));
  CHECK(NEAR(ui_stack_left(&st), 500 - (84 + 8 + 84 + 8 + 62) - 8));
  CHECK(NEAR(ui_row_length(8, 108, 8), 920) && NEAR(ui_row_length(0, 108, 8), 0));
  UiRect r = ui_rect_round(ui_rect(10.4f, 10.6f, 20.2f, 5.0f));
  CHECK(NEAR(r.x, 10) && NEAR(r.y, 11) && NEAR(r.w, 21) && NEAR(r.h, 5));
  UiRect u = ui_rect_union(ui_rect(0, 0, 10, 10), ui_rect(20, 5, 10, 10));
  CHECK(NEAR(u.w, 30) && NEAR(u.h, 15));
  UiRect x = ui_rect_intersect(ui_rect(0, 0, 10, 10), ui_rect(20, 5, 10, 10));
  CHECK(NEAR(x.w, 0));
}

static void test_hits(void) {
  static UiHitList h;
  ui_hits_clear(&h);
  // rounded corners: a 100x60 pill (radius 30) does not contain its bounding box corner
  UiRect pill = ui_rect(100, 100, 200, 60);
  CHECK(ui_rrect_contains(pill, 30, 200, 130));
  CHECK(!ui_rrect_contains(pill, 30, 102, 102));
  CHECK(ui_rrect_contains(pill, 30, 130, 101));
  CHECK(ui_rrect_contains(pill, 0, 102, 102));
  CHECK(!ui_rrect_contains(pill, 30, 300, 130));   // right edge is exclusive
  CHECK(ui_rrect_contains(pill, 500, 200, 130));   // radius clamps to half the short side

  int panel = ui_hits_add(&h, ui_rect(0, 0, 400, 300), 30, 0, UI_HIT_BLOCK);
  int btn = ui_hits_add(&h, ui_rect(20, 20, 100, 40), 12, 42, UI_HIT_BLOCK | UI_HIT_INTERACT);
  CHECK(panel == 0 && btn == 1);
  CHECK(ui_hits_test(&h, 30, 30, UI_HIT_BLOCK) == btn);           // later = on top
  CHECK(ui_hits_test(&h, 200, 200, UI_HIT_BLOCK) == panel);
  CHECK(ui_hits_test(&h, 200, 200, UI_HIT_INTERACT) == -1);
  CHECK(ui_hits_test(&h, 2, 2, UI_HIT_BLOCK) == -1);              // the panel's rounded corner
  CHECK(ui_hits_test(&h, 500, 500, UI_HIT_BLOCK) == -1);
  CHECK(ui_hits_add(&h, ui_rect(0, 0, 0, 10), 0, 1, UI_HIT_BLOCK) == -1);   // empty
  // clipping: a scrolling row cuts its tiles
  ui_hits_clip(&h, ui_rect(0, 400, 300, 100));
  int t1 = ui_hits_add(&h, ui_rect(250, 400, 108, 100), 18, 7, UI_HIT_BLOCK | UI_HIT_INTERACT);
  int t2 = ui_hits_add(&h, ui_rect(400, 400, 108, 100), 18, 8, UI_HIT_BLOCK | UI_HIT_INTERACT);
  ui_hits_unclip(&h);
  CHECK(t1 >= 0 && NEAR(h.v[t1].r.w, 50));
  CHECK(t2 == -1);
  CHECK(ui_hits_test(&h, 320, 450, UI_HIT_BLOCK) == -1);
  CHECK(!ui_hits_modal(&h));
  // capacity
  static UiHitList full;
  ui_hits_clear(&full);
  int last = 0;
  for (int i = 0; i < UI_HIT_MAX + 10; i++) last = ui_hits_add(&full, ui_rect(0, 0, 1, 1), 0, 1, UI_HIT_BLOCK);
  CHECK(full.n == UI_HIT_MAX && last == -1);
  CHECK(ui_id("hud.dock") != 0 && ui_id("hud.dock") == ui_id("hud.dock") && ui_id("a") != ui_id("b"));
  CHECK(ui_idi(5, 0) != ui_idi(5, 1));
}

static UiEvent ev(UiEvKind k, float x, float y, int b) {
  UiEvent e = {k, x, y, b, 0, 0, 0};
  return e;
}

static void test_routing(void) {
  static UiRouter r;
  ui_router_init(&r);
  ui_hits_clear(&r.published);
  ui_hits_add(&r.published, ui_rect(100, 900, 600, 120), 30, 0, UI_HIT_BLOCK);   // the dock
  ui_hits_add(&r.published, ui_rect(120, 910, 84, 100), 18, 11, UI_HIT_BLOCK | UI_HIT_INTERACT);
  UiEvent e;
  // over the course: the game gets everything, the UI still sees moves (hover off)
  e = ev(UI_EV_MOVE, 500, 300, 0);
  CHECK(ui_route(&r, &e) == UI_ROUTE_BOTH);
  e = ev(UI_EV_DOWN, 500, 300, 1);
  CHECK(ui_route(&r, &e) == UI_ROUTE_GAME);
  // a drag that started on the course stays the game's when it crosses the dock
  e = ev(UI_EV_MOVE, 150, 950, 0);
  CHECK(ui_route(&r, &e) == UI_ROUTE_BOTH);
  e = ev(UI_EV_UP, 150, 950, 1);
  CHECK(ui_route(&r, &e) == UI_ROUTE_GAME);
  // over the dock: the UI takes moves, presses and releases; the game never sees them
  e = ev(UI_EV_MOVE, 150, 950, 0);
  CHECK(ui_route(&r, &e) == UI_ROUTE_UI && r.over);
  e = ev(UI_EV_DOWN, 150, 950, 1);
  CHECK(ui_route(&r, &e) == UI_ROUTE_UI);
  // a press that began on the UI keeps its release even off the UI
  e = ev(UI_EV_MOVE, 500, 300, 0);
  CHECK(ui_route(&r, &e) == UI_ROUTE_UI);
  e = ev(UI_EV_DOWN, 500, 300, 3);
  CHECK(ui_route(&r, &e) == UI_ROUTE_UI);   // second button follows the first
  e = ev(UI_EV_UP, 500, 300, 3);
  CHECK(ui_route(&r, &e) == UI_ROUTE_UI);
  e = ev(UI_EV_UP, 500, 300, 1);
  CHECK(ui_route(&r, &e) == UI_ROUTE_UI);
  e = ev(UI_EV_DOWN, 500, 300, 1);
  CHECK(ui_route(&r, &e) == UI_ROUTE_GAME);
  e = ev(UI_EV_UP, 500, 300, 1);
  CHECK(ui_route(&r, &e) == UI_ROUTE_GAME);
  // the dock's rounded corner is the course
  e = ev(UI_EV_DOWN, 101, 901, 1);
  CHECK(ui_route(&r, &e) == UI_ROUTE_GAME);
  e = ev(UI_EV_UP, 101, 901, 1);
  ui_route(&r, &e);
  // the wheel goes where the pointer is
  e = ev(UI_EV_MOVE, 150, 950, 0);
  ui_route(&r, &e);
  e = ev(UI_EV_WHEEL, 0, 0, 0);
  CHECK(ui_route(&r, &e) == UI_ROUTE_UI);
  e = ev(UI_EV_MOVE, 500, 300, 0);
  ui_route(&r, &e);
  CHECK(ui_route(&r, &(UiEvent){UI_EV_WHEEL}) == UI_ROUTE_GAME);
  // keys are the game's unless the UI has focus or a modal is up
  CHECK(ui_route(&r, &(UiEvent){UI_EV_KEY_DOWN, 0, 0, 0, 0, 'w'}) == UI_ROUTE_GAME);
  r.keyboard = 1;
  CHECK(ui_route(&r, &(UiEvent){UI_EV_KEY_DOWN, 0, 0, 0, 0, 'w'}) == UI_ROUTE_UI);
  r.keyboard = 0;
  ui_hits_add(&r.published, ui_rect(0, 0, 1920, 1080), 0, 0, UI_HIT_BLOCK | UI_HIT_MODAL);
  e = ev(UI_EV_DOWN, 500, 300, 1);
  CHECK(ui_route(&r, &e) == UI_ROUTE_UI);
  CHECK(ui_route(&r, &(UiEvent){UI_EV_KEY_DOWN, 0, 0, 0, 0, 27}) == UI_ROUTE_UI);
  e = ev(UI_EV_UP, 500, 300, 1);
  CHECK(ui_route(&r, &e) == UI_ROUTE_UI);
  CHECK(ui_route(&r, &(UiEvent){UI_EV_LEAVE}) == UI_ROUTE_BOTH && !r.over);
}

static void test_utf8_cut(void) {
  const char *t = "ab" "\xc3\xa9" "\xe2\x82\xac" "!";   // a b e-acute (2 bytes) euro sign (3 bytes) !
  CHECK(ui_utf8_cut(t, 100) == 8);
  CHECK(ui_utf8_cut(t, 3) == 2);   // 3 would end inside the e-acute
  CHECK(ui_utf8_cut(t, 4) == 4);
  CHECK(ui_utf8_cut(t, 5) == 4);   // 5 and 6 would end inside the euro sign
  CHECK(ui_utf8_cut(t, 6) == 4);
  CHECK(ui_utf8_cut(t, 7) == 7);
  CHECK(ui_utf8_cut(t, 0) == 0);
}

static void test_evq(void) {
  UiEvent q[8]; int n = 0;
  UiEvent mv = {UI_EV_MOVE}, dn = {UI_EV_DOWN}, up = {UI_EV_UP}, wh = {UI_EV_WHEEL};
  for (int i = 0; i < 8; i++) { mv.x = (float)i; CHECK(ui_evq_push(q, &n, 8, &mv)); }
  mv.x = 99;
  CHECK(ui_evq_push(q, &n, 8, &mv) && n == 8 && NEAR(q[7].x, 99));   // full: a move replaces the newest move
  CHECK(ui_evq_push(q, &n, 8, &up) && n == 8 && q[7].kind == UI_EV_UP);   // a release is kept, a move makes room
  CHECK(q[0].kind == UI_EV_MOVE && NEAR(q[0].x, 1));
  for (int i = 0; i < 6; i++) ui_evq_push(q, &n, 8, &dn);   // fill with presses
  int downs = 0; for (int i = 0; i < n; i++) downs += q[i].kind == UI_EV_DOWN;
  CHECK(downs >= 6 && n == 8);
  CHECK(ui_evq_push(q, &n, 8, &wh) || 1);   // may go either way once only presses are left
  int ups = 0; for (int i = 0; i < n; i++) ups += q[i].kind == UI_EV_UP;
  CHECK(ups == 1);   // the release was not lost
  n = 0; mv.x = 5; for (int i = 0; i < 8; i++) ui_evq_push(q, &n, 8, &wh);
  CHECK(ui_evq_push(q, &n, 8, &dn) && q[7].kind == UI_EV_DOWN);   // a press pushes out the oldest wheel
}

static void test_interact(void) {
  static UiHitList h;
  ui_hits_clear(&h);
  ui_hits_add(&h, ui_rect(0, 0, 300, 100), 20, 0, UI_HIT_BLOCK);
  ui_hits_add(&h, ui_rect(10, 10, 80, 80), 18, 1, UI_HIT_BLOCK | UI_HIT_INTERACT);
  ui_hits_add(&h, ui_rect(110, 10, 80, 80), 18, 2, UI_HIT_BLOCK | UI_HIT_INTERACT);
  ui_hits_add(&h, ui_rect(200, 0, 100, 100), 0, 3, UI_HIT_BLOCK | UI_HIT_WHEEL);
  UiInteract s;
  ui_interact_init(&s);
  UiEvent e1[] = {ev(UI_EV_MOVE, 50, 50, 0)};
  ui_interact_frame(&s, &h, e1, 1, 1000);
  CHECK(s.hot == 1 && s.hot_since == 1000 && !s.nclicked);
  UiEvent e2[] = {ev(UI_EV_DOWN, 50, 50, 1), ev(UI_EV_UP, 52, 52, 1)};
  ui_interact_frame(&s, &h, e2, 2, 1016);
  CHECK(ui_interact_clicked(&s, 1) && !ui_interact_clicked(&s, 2) && s.active == 0);
  CHECK(s.hot_since == 1000);   // still the same control: the tooltip clock keeps running
  // press on 1, release on 2: no click
  UiEvent e3[] = {ev(UI_EV_DOWN, 50, 50, 1), ev(UI_EV_MOVE, 150, 50, 0)};
  ui_interact_frame(&s, &h, e3, 2, 1032);
  CHECK(s.active == 1 && s.hot == 2 && s.down);
  UiEvent e4[] = {ev(UI_EV_UP, 150, 50, 1)};
  ui_interact_frame(&s, &h, e4, 1, 1048);
  CHECK(s.nclicked == 0 && s.active == 0 && !s.down);
  // press on the panel body: nothing becomes active
  UiEvent e5[] = {ev(UI_EV_DOWN, 100, 95, 1), ev(UI_EV_UP, 100, 95, 1)};
  ui_interact_frame(&s, &h, e5, 2, 1064);
  CHECK(s.nclicked == 0 && s.hot == 0);
  // two clicks in one frame both count
  UiEvent e6[] = {ev(UI_EV_DOWN, 50, 50, 1), ev(UI_EV_UP, 50, 50, 1), ev(UI_EV_DOWN, 150, 50, 1), ev(UI_EV_UP, 150, 50, 1)};
  ui_interact_frame(&s, &h, e6, 4, 1080);
  CHECK(s.nclicked == 2 && ui_interact_clicked(&s, 1) && ui_interact_clicked(&s, 2));
  // right click
  UiEvent e7[] = {ev(UI_EV_DOWN, 50, 50, 3), ev(UI_EV_UP, 50, 50, 3)};
  ui_interact_frame(&s, &h, e7, 2, 1096);
  CHECK(s.right_clicked == 1 && s.nclicked == 0);
  // wheel over the scroll row
  UiEvent e8[] = {ev(UI_EV_MOVE, 250, 50, 0), {UI_EV_WHEEL, 0, 0, 0, -2}};
  ui_interact_frame(&s, &h, e8, 2, 1112);
  CHECK(s.wheel_id == 3 && NEAR(s.wheel, -2));
  // leaving the window drops hover
  UiEvent e9[] = {{UI_EV_LEAVE}};
  ui_interact_frame(&s, &h, e9, 1, 1128);
  CHECK(s.hot == 0 && s.wheel == 0);
}

static void test_icons(void) {
  static uint8_t a[64 * 64];
  for (int i = 1; i < UI_ICON_COUNT; i++) {
    int n = ui_icon_raster((UiIcon)i, 48, 1.8f, a);
    long sum = 0;
    for (int k = 0; k < 48 * 48; k++) sum += a[k];
    if (n <= 0 || sum < 255 * 30) printf("icon %s: %d segments, ink %ld\n", ui_icon_name((UiIcon)i), n, sum);
    CHECK(n > 0 && sum >= 255 * 30);
  }
  CHECK(ui_icon_by_name("gear") == UI_ICON_GEAR && ui_icon_by_name("nope") == UI_ICON_NONE);
  // the minus is a horizontal stroke across the middle, 1.8/24 of the size thick, round caps
  ui_icon_raster(UI_ICON_MINUS, 48, 1.8f, a);
  CHECK(a[24 * 48 + 24] == 255 && a[23 * 48 + 24] == 255);
  CHECK(a[10 * 48 + 24] == 0 && a[24 * 48 + 2] == 0);
  CHECK(a[24 * 48 + 8] > 0 && a[24 * 48 + 8] < 255);   // the anti-aliased end of the cap
  // drawn at the final size: the 4K icon is not the 1080p one scaled
  static uint8_t b[96 * 96];
  ui_icon_raster(UI_ICON_PLUS, 96, 1.8f, b);
  long s1 = 0, s2 = 0;
  ui_icon_raster(UI_ICON_PLUS, 48, 1.8f, a);
  for (int k = 0; k < 48 * 48; k++) s1 += a[k];
  for (int k = 0; k < 96 * 96; k++) s2 += b[k];
  CHECK(s2 > s1 * 3 && s2 < s1 * 5);   // area grows with the square of the size
}

// task-60: the ten golfer mood faces (golf's sprites 1..10, redrawn): every size draws, the disc is round and
// anti-aliased, every mood is a different picture, bad is warm and good is green, and the size is the real size.
static void test_faces(void) {
  static uint32_t a[96 * 96], b[96 * 96];
  uint32_t first[UI_FACE_COUNT] = {0};
  for (int m = 0; m < UI_FACE_COUNT; m++) {
    for (int sz = 16; sz <= 96; sz += 40) {
      CHECK(ui_face_raster(m, sz, a));
      int solid = 0, clear_corner = a[0] >> 24 == 0 && a[sz * sz - 1] >> 24 == 0, partial = 0;
      for (int i = 0; i < sz * sz; i++) {
        uint32_t al = a[i] >> 24;
        solid += al == 255;
        partial += al > 0 && al < 255;
      }
      CHECK(clear_corner);                                  // a disc: the corners are empty
      CHECK(solid > sz * sz / 2 && partial > 0);            // mostly filled, anti-aliased edge
      CHECK((a[(sz / 2) * sz + 3] >> 24) > 0);   // the disc reaches the left edge
    }
    ui_face_raster(m, 48, a);
    uint32_t h = 2166136261u;
    for (int i = 0; i < 48 * 48; i++) h = (h ^ a[i]) * 16777619u;
    first[m] = h;
    for (int o = 0; o < m; o++) CHECK(first[o] != first[m]);   // every mood is its own picture
  }
  // meaning: furious is red, delighted is green, flat is yellow; the colour runs from warm to green
  uint32_t bad = ui_face_colour(1), flat = ui_face_colour(5), good = ui_face_colour(10);
  CHECK(((bad >> 16) & 255) > ((bad >> 8) & 255) + 60);
  CHECK(((good >> 8) & 255) > ((good >> 16) & 255) + 60);
  CHECK(((flat >> 16) & 255) > 200 && ((flat >> 8) & 255) > 180 && (flat & 255) < 120);
  // drawn at the final size, not scaled: the 96 px face is not the 48 px one
  ui_face_raster(7, 96, b);
  ui_face_raster(7, 48, a);
  int same = 0;
  for (int y = 0; y < 48; y++)
    for (int x = 0; x < 48; x++) same += a[y * 48 + x] == b[(y * 2) * 96 + x * 2];
  CHECK(same < 48 * 48 * 9 / 10);
  CHECK(!ui_face_raster(3, 2, a) && !ui_face_raster(3, 48, NULL));
}

static void test_png(void) {
  uint32_t px[16 * 8];
  for (int i = 0; i < 16 * 8; i++) px[i] = 0xff000000u | (uint32_t)(i * 2) << 16 | 0x80u;
  const char *path = "build/tmp/ui_test.png";
  CHECK(ui_png_write(path, px, 16, 8, 16));
  FILE *f = fopen(path, "rb");
  unsigned char hdr[24] = {0};
  if (f) {
    fread(hdr, 1, 24, f);
    fclose(f);
  }
  CHECK(hdr[0] == 137 && hdr[1] == 'P' && hdr[12] == 'I' && hdr[19] == 16 && hdr[23] == 8);
}

// WCAG contrast of the readable glass (the HUD stats cluster, task-26c): the
// text colours on glass.solid over the darkest and the brightest picture
static float lin(float v) { v /= 255.0f; return v <= 0.03928f ? v / 12.92f : powf((v + 0.055f) / 1.055f, 2.4f); }
static float lum(float r, float g, float b) { return 0.2126f * lin(r) + 0.7152f * lin(g) + 0.0722f * lin(b); }
static float contrast(UiColor fg, UiColor glass, float backdrop) {
  float a = glass.a / 255.0f;
  float bg = lum(glass.r * a + backdrop * (1 - a), glass.g * a + backdrop * (1 - a), glass.b * a + backdrop * (1 - a));
  float f = lum(fg.r, fg.g, fg.b);
  return bg > f ? (bg + 0.05f) / (f + 0.05f) : (f + 0.05f) / (bg + 0.05f);
}

static void test_contrast(void) {
  UiTokens t;
  ui_tokens_default(&t);
  for (int b = 0; b <= 255; b += 255) {
    CHECK(contrast(t.text_primary, t.glass_solid, (float)b) >= 7.0f);
    CHECK(contrast(t.text_secondary, t.glass_solid, (float)b) >= 7.0f);
  }
  // the normal fill is not enough over a dark picture (why the cluster uses the readable glass)
  CHECK(contrast(t.text_secondary, t.glass_fill, 0) < 7.0f);
}

// the building lot rule of golf.exe (card task-93): the upgrade of a built lot at the edge of the unlock range
static void test_lot_rule(void) {
  CHECK(ui_lot_enabled(0, 6, 0, 0) == 0);     // the lot with id 6 is closed while unlock is 6
  CHECK(ui_lot_enabled(0, 7, 0, 0) == 1);     // open, never built
  CHECK(ui_lot_enabled(0, 7, 1, 11) == 1);    // built once: upgrade at the edge of the unlock range (was greyed)
  CHECK(ui_lot_enabled(0, 7, 1, 10) == 0);    // an upgrade needs more than 10 holes
  CHECK(ui_lot_enabled(0, 7, 2, 18) == 0);    // fully upgraded
  CHECK(ui_lot_enabled(8, 15, 0, 0) == 1 && ui_lot_enabled(8, 14, 0, 0) == 0);
}

// the Updates panel's data and the update check (card task-80)
static void test_updates(const char *root) {
  CHECK(upd_version_cmp("0.1.3", "0.1.4") == 1);
  CHECK(upd_version_cmp("0.1.3", "0.1.3") == 0);
  CHECK(upd_version_cmp("0.1.4", "0.1.3") == -1);
  CHECK(upd_version_cmp("v0.1.9", "0.1.10") == 1);   // numbers, not text
  CHECK(upd_version_cmp("0.9.0", "1.0.0") == 1);
  CHECK(upd_version_cmp("0.1", "0.1.0") == 0);
  CHECK(upd_version_cmp("dev", "0.1.0") == 1);
  UpdState s;
  memset(&s, 0, sizeof s);
  char err[160] = "";
  const char *js = "{\"format\":1,\"releases\":[{\"version\":\"0.1.0\",\"date\":\"2026-10-12\",\"name\":\"First\",\"notes\":[\"a\"]},"
                   "{\"version\":\"0.1.1\",\"date\":\"2026-10-13\",\"name\":\"Second\",\"notes\":[\"b\",\"c\"]}]}";
  CHECK(upd_parse_news(&s, js, err, sizeof err));
  CHECK(s.n_rel == 2 && !strcmp(s.rel[0].version, "0.1.1") && !strcmp(s.rel[1].name, "First"));   // newest first
  CHECK(s.rel[0].n == 2 && !strcmp(s.rel[0].note[1], "c"));
  upd_free(&s);
  CHECK(!upd_parse_news(&s, "{\"releases\": 3}", err, sizeof err));
  CHECK(!upd_parse_news(&s, "not json", err, sizeof err));
  char path[600];
  snprintf(path, sizeof path, "%s/data/updates.json", root);
  CHECK(upd_load_news(&s, path, err, sizeof err) && s.n_rel >= 4 && !strcmp(s.rel[s.n_rel - 1].version, "0.1.0"));
  upd_free(&s);
  char v[32], z[256], h[256];
  const char *feed = "{\"tag_name\":\"v0.2.0\",\"assets\":[{\"name\":\"SimGolf-Remastered-v0.2.0-windows.zip\",\"browser_download_url\":\"https://x/z.zip\"},"
                     "{\"name\":\"SimGolf-Remastered-v0.2.0-windows.zip.sha256\",\"browser_download_url\":\"https://x/z.sha\"}]}";
  CHECK(upd_parse_feed(feed, v, sizeof v, z, sizeof z, h, sizeof h) && !strcmp(v, "0.2.0") && !strcmp(z, "https://x/z.zip") && !strcmp(h, "https://x/z.sha"));
  CHECK(!upd_parse_feed("{\"tag_name\":\"v0.2.0\",\"assets\":[]}", v, sizeof v, z, sizeof z, h, sizeof h));   // no zip: no notice
  CHECK(!upd_parse_feed("garbage", v, sizeof v, z, sizeof z, h, sizeof h));
}

static void test_dialog_text(void) {
  char date[64] = "unchanged";
  CHECK(ui_dialog_format_date_hint("7'24'2001", date, sizeof date));
  CHECK(!strcmp(date, "July 24, 2001"));
  CHECK(ui_dialog_format_date_hint(" 2/29/2000\t", date, sizeof date));
  CHECK(!strcmp(date, "February 29, 2000"));
  strcpy(date, "unchanged");
  CHECK(!ui_dialog_format_date_hint("2'29'1900", date, sizeof date));
  CHECK(!strcmp(date, "unchanged"));
  CHECK(!ui_dialog_format_date_hint("Date: 7'24'2001", date, sizeof date));
  CHECK(!strcmp(date, "unchanged"));
  CHECK(!ui_dialog_format_date_hint("7'24'2001", date, 8));
  CHECK(!strcmp(date, "unchanged"));

  const char *const exit_items[] = {"Wait, I don't want to quit yet!", "I'd like to save this game first.", "So long for now."};
  const char *label = ui_dialog_choice_label(exit_items, 3, 2);
  CHECK(label && !strcmp(label, "Return to Main Menu"));
  CHECK(ui_dialog_choice_label(exit_items, 3, 0) == NULL);
  CHECK(ui_dialog_choice_label(exit_items, 3, 1) == NULL);
  const char *const other_items[] = {"Wait, I don't want to quit yet!", "Save", "Cancel"};
  CHECK(ui_dialog_choice_label(other_items, 3, 2) == NULL);
  CHECK(ui_dialog_choice_label(exit_items, 2, 2) == NULL);

  CHECK(NEAR(ui_dialog_hint_width(120, 28, 0, 0, 360, 640, 1880), 360));
  CHECK(NEAR(ui_dialog_hint_width(200, 28, 112, 20, 360, 640, 1880), 388));
  CHECK(NEAR(ui_dialog_hint_width(800, 28, 0, 0, 360, 640, 600), 600));
}

int main(int argc, char **argv) {
  const char *root = argc > 1 ? argv[1] : ".";
  test_tokens(root);
  test_layout();
  test_hits();
  test_routing();
  test_evq();
  test_utf8_cut();
  test_interact();
  test_icons();
  test_faces();
  test_png();
  test_contrast();
  test_lot_rule();
  test_updates(root);
  test_dialog_text();
  printf("%s: %d checks, %d failed\n", g_fail ? "FAIL" : "ok", g_n, g_fail);
  return g_fail ? 1 : 0;
}
