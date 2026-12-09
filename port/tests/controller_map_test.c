// Run with port/tests/controller_map.sh. Checks the stick-to-cursor mapping and dead zones of
// port/src/port/controller_map.h; no SDL, no game files.
#include <stdio.h>
#include <string.h>

#include "port/controller_map.h"

static int failed, checks;

static void expect(int ok, const char *what) {
  checks++;
  if (!ok) {
    fprintf(stderr, "FAIL: %s\n", what);
    failed++;
  }
}

static int near(float a, float b, float eps) { return fabsf(a - b) <= eps; }

int main(void) {
  float x, y;
  const PadCursorCfg cfg = {0.18f, 2.0f, 1000.0f, 0.25f};

  // dead zone: inside it nothing, on both axes and diagonally
  pad_stick(0, 0, 0.18f, &x, &y);
  expect(x == 0 && y == 0, "centre is 0");
  pad_stick(4000, -4000, 0.18f, &x, &y);   // length 0.17
  expect(x == 0 && y == 0, "inside the dead zone is 0");
  pad_stick(5897, 0, 0.18f, &x, &y);       // 0.17998 of travel: still 0
  expect(x == 0, "exactly the dead zone is 0");
  // a hair outside grows from 0 (no jump)
  pad_stick(6200, 0, 0.18f, &x, &y);
  expect(x > 0 && x < 0.03f, "just outside the dead zone starts near 0");
  // the rim is 1, any direction
  pad_stick(32767, 0, 0.18f, &x, &y);
  expect(near(x, 1.0f, 1e-5f) && y == 0, "full right is 1");
  pad_stick(-32768, 0, 0.18f, &x, &y);
  expect(near(x, -1.0f, 1e-5f), "full left is -1");
  pad_stick(32767, 32767, 0.18f, &x, &y);   // the corner of the square gate is length > 1
  expect(near(sqrtf(x * x + y * y), 1.0f, 1e-5f), "the corner is clamped to length 1");
  expect(near(x, y, 1e-5f), "the diagonal keeps its direction");
  // direction kept at partial tilt
  pad_stick(16000, 8000, 0.18f, &x, &y);
  expect(near(y / x, 0.5f, 1e-3f), "direction kept after the dead zone");
  // dead zone bounds
  pad_stick(30000, 0, 5.0f, &x, &y);
  expect(x == 0 || x > 0, "an absurd dead zone is clamped");
  pad_stick(100, 0, 0.0f, &x, &y);
  expect(x > 0, "dead zone 0 passes tiny tilts");

  // curve
  expect(near(pad_curve(0.5f, 2.0f), 0.25f, 1e-6f), "quadratic curve at half tilt");
  expect(near(pad_curve(1.0f, 3.0f), 1.0f, 1e-6f), "every curve ends at 1");
  expect(pad_curve(0.5f, 1.0f) > pad_curve(0.5f, 2.0f), "a steeper curve is slower at half tilt");
  expect(near(pad_curve(2.0f, 2.0f), 1.0f, 1e-6f), "over range clamps");

  // speed: scales with window height, slow mode
  expect(near(pad_cursor_speed(1, 0, &cfg, 0, 800), 1000.0f, 1e-3f), "full tilt is the configured speed at 800 lines");
  expect(near(pad_cursor_speed(1, 0, &cfg, 0, 1600), 2000.0f, 1e-3f), "speed follows the window height");
  expect(near(pad_cursor_speed(0.5f, 0, &cfg, 0, 800), 250.0f, 1e-3f), "half tilt is a quarter speed with curve 2");
  expect(near(pad_cursor_speed(1, 0, &cfg, 1, 800), 250.0f, 1e-3f), "precision mode is a quarter of the speed");

  // cursor stepping
  float cx = 640, cy = 400;
  pad_cursor_step(&cx, &cy, 1, 0, &cfg, 0, 0.1f, 1280, 800);
  expect(near(cx, 740.0f, 1e-3f) && near(cy, 400.0f, 1e-3f), "full right for 100 ms moves 100 px");
  cx = 640; cy = 400;
  pad_cursor_step(&cx, &cy, 0, -1, &cfg, 0, 0.05f, 1280, 800);
  expect(near(cx, 640.0f, 1e-3f) && near(cy, 350.0f, 1e-3f), "stick up moves the cursor up");
  cx = 1270; cy = 790;
  pad_cursor_step(&cx, &cy, 0.7f, 0.7f, &cfg, 0, 1.0f, 1280, 800);
  expect(cx == 1279 && cy == 799, "the cursor stops at the window edge");
  cx = 5; cy = 5;
  pad_cursor_step(&cx, &cy, -1, -1, &cfg, 0, 1.0f, 1280, 800);
  expect(cx == 0 && cy == 0, "and at the top left");
  cx = 100; cy = 100;
  for (int i = 0; i < 60; i++) pad_cursor_step(&cx, &cy, 0.3f, 0, &cfg, 1, 1.0f / 60.0f, 1280, 800);   // 0.3^2*1000*0.25 = 22.5 px/s
  expect(near(cx, 122.5f, 0.1f), "slow creep adds up over many small steps");
  cx = 300; cy = 300;
  pad_cursor_step(&cx, &cy, 0, 0, &cfg, 0, 1.0f, 1280, 800);
  expect(cx == 300 && cy == 300, "no stick, no motion");
  pad_cursor_step(&cx, &cy, 1, 1, &cfg, 0, 0.0f, 1280, 800);
  expect(cx == 300 && cy == 300, "no time, no motion");
  float d = 0;
  cx = 100; cy = 100;
  pad_cursor_step(&cx, &cy, 0.707107f, 0.707107f, &cfg, 0, 0.1f, 1280, 800);
  d = sqrtf((cx - 100) * (cx - 100) + (cy - 100) * (cy - 100));
  expect(near(d, 100.0f * pad_curve(1.0f, 2.0f), 0.5f), "a diagonal is as fast as a straight push of the same tilt");

  // triggers
  expect(pad_trigger(0, 20000, 0.5f, 0.3f) == 1, "trigger past half is down");
  expect(pad_trigger(0, 10000, 0.5f, 0.3f) == 0, "trigger under half stays up");
  expect(pad_trigger(1, 12000, 0.5f, 0.3f) == 1, "hysteresis: still down between the two levels");
  expect(pad_trigger(1, 5000, 0.5f, 0.3f) == 0, "released under the low level");

  // easing (camera glide)
  expect(pad_ease(0, 1, 0.1f, 0) == 1, "no glide follows the stick");
  float e = pad_ease(0, 1, 0.18f, 0.18f);
  expect(near(e, 1.0f - expf(-1.0f), 1e-5f), "glide reaches 63 percent after one time constant");
  expect(pad_ease(0.5f, 0.5f, 0.1f, 0.2f) == 0.5f, "easing at the target stays");

  // buttons
  expect(pad_btn_from_name("a") == PAD_A && pad_btn_from_name("rt") == PAD_RT && pad_btn_from_name("paddle4") == PAD_P4,
         "button names");
  expect(pad_btn_from_name("nope") == -1, "unknown name");
  expect(pad_btn_from_sdl(0) == PAD_A && pad_btn_from_sdl(6) == PAD_START && pad_btn_from_sdl(14) == PAD_RIGHT &&
             pad_btn_from_sdl(20) == PAD_TOUCH, "SDL button numbers");
  expect(pad_btn_from_sdl(21) == -1 && pad_btn_from_sdl(-1) == -1, "out of range SDL buttons");
  for (int i = 0; i < PAD_BTN_N; i++) {
    expect(k_pad_btn_name[i] && k_pad_btn_face[i] && k_pad_default_action[i], "every button has a name, face and default");
    expect(pad_btn_from_name(k_pad_btn_name[i]) == i, "names round-trip");
  }
  expect(!strcmp(k_pad_default_action[PAD_A], "left_click") && !strcmp(k_pad_default_action[PAD_B], "cancel"),
         "A clicks and B cancels");

  printf("controller map: %d checks, %d failed\n", checks, failed);
  return failed ? 1 : 0;
}
