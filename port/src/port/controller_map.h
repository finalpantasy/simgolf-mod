// Controller input mapping (simgolf mod, controller support for handhelds), pure math and names.
// No SDL and no game here, so port/tests/controller_map.sh checks it on its own.
//
// Left stick -> the virtual mouse cursor: a radial dead zone, a response curve (a small tilt
// moves slowly, a full tilt fast) and a slow precision mode. Triggers are analog axes read as
// buttons with a little hysteresis. Button names are the ones used in [controller] btn_<name>.
#ifndef SIMGOLF_PORT_CONTROLLER_MAP_H
#define SIMGOLF_PORT_CONTROLLER_MAP_H

#include <math.h>
#include <string.h>

typedef struct {
  float deadzone;   // 0..0.9 of the stick's travel that does nothing
  float curve;      // response exponent: 1 linear, 2 default (quadratic), 3 very gentle at the start
  float speed;      // cursor speed at full tilt, window pixels per second on an 800 pixel tall window
  float slow;       // precision mode: this fraction of the speed
} PadCursorCfg;

#define PAD_AXIS_MAX 32767.0f

static inline float pad_clampf(float v, float lo, float hi) { return v < lo ? lo : v > hi ? hi : v; }

// An SDL axis value (-32768..32767) as -1..1.
static inline float pad_axis_unit(int raw) { return pad_clampf((float)raw / PAD_AXIS_MAX, -1.0f, 1.0f); }

// Radial dead zone with rescaling: the stick's direction is kept, the length is 0 inside the dead
// zone and grows from 0 to 1 between the dead zone and the rim (no jump when it is left).
static inline void pad_stick(int raw_x, int raw_y, float deadzone, float *out_x, float *out_y) {
  float x = pad_axis_unit(raw_x), y = pad_axis_unit(raw_y);
  float len = sqrtf(x * x + y * y);
  deadzone = pad_clampf(deadzone, 0.0f, 0.9f);
  if (len <= deadzone || len <= 0.0f) {
    *out_x = *out_y = 0.0f;
    return;
  }
  float scaled = pad_clampf((len - deadzone) / (1.0f - deadzone), 0.0f, 1.0f);
  *out_x = x / len * scaled;
  *out_y = y / len * scaled;
}

// The response curve of a stick length 0..1.
static inline float pad_curve(float len, float curve) {
  len = pad_clampf(len, 0.0f, 1.0f);
  return powf(len, pad_clampf(curve, 1.0f, 4.0f));
}

// Cursor speed (window px per second) for a stick at (sx, sy) after the dead zone, on a window
// h pixels tall: the curve, the precision factor, scaled to the window.
static inline float pad_cursor_speed(float sx, float sy, const PadCursorCfg *c, int slow, int h) {
  float len = sqrtf(sx * sx + sy * sy);
  float v = pad_curve(len, c->curve) * c->speed * ((float)h / 800.0f);
  return slow ? v * pad_clampf(c->slow, 0.05f, 1.0f) : v;
}

// One step of the cursor: moves (cx, cy) by the stick over dt seconds and keeps it in the w x h
// window. Sub-pixel motion is carried in the floats, so a slow push still creeps.
static inline void pad_cursor_step(float *cx, float *cy, float sx, float sy, const PadCursorCfg *c, int slow, float dt,
                                   int w, int h) {
  float len = sqrtf(sx * sx + sy * sy);
  if (len > 0.0f) {
    float v = pad_cursor_speed(sx, sy, c, slow, h);
    *cx += sx / len * v * dt;
    *cy += sy / len * v * dt;
  }
  *cx = pad_clampf(*cx, 0.0f, (float)(w > 0 ? w - 1 : 0));
  *cy = pad_clampf(*cy, 0.0f, (float)(h > 0 ? h - 1 : 0));
}

// A trigger (axis 0..32767) as a button: down above `on`, up below `off` (both 0..1).
static inline int pad_trigger(int was_down, int raw, float on, float off) {
  float v = pad_axis_unit(raw);
  return was_down ? v > off : v >= on;
}

// Smoothing of the pan velocity for camera.glide (exponential approach, time constant tau seconds);
// tau 0 follows the stick directly.
static inline float pad_ease(float cur, float target, float dt, float tau) {
  if (tau <= 0.0f || dt <= 0.0f) return target;
  float k = 1.0f - expf(-dt / tau);
  return cur + (target - cur) * k;
}

// ------------------------------------------------------------------ buttons

typedef enum {
  PAD_A, PAD_B, PAD_X, PAD_Y, PAD_BACK, PAD_GUIDE, PAD_START, PAD_LS, PAD_RS, PAD_LB, PAD_RB,
  PAD_UP, PAD_DOWN, PAD_LEFT, PAD_RIGHT, PAD_MISC, PAD_P1, PAD_P2, PAD_P3, PAD_P4, PAD_TOUCH,
  PAD_LT, PAD_RT, PAD_BTN_N
} PadBtn;

// The names used in the config (btn_a, btn_lb, ...), in PadBtn order, and the face used on the hints.
static const char *const k_pad_btn_name[PAD_BTN_N] = {
  "a", "b", "x", "y", "back", "guide", "start", "ls", "rs", "lb", "rb", "up", "down", "left", "right",
  "misc", "paddle1", "paddle2", "paddle3", "paddle4", "touchpad", "lt", "rt"};
static const char *const k_pad_btn_face[PAD_BTN_N] = {
  "A", "B", "X", "Y", "View", "Guide", "Menu", "L3", "R3", "LB", "RB", "D-Up", "D-Down", "D-Left", "D-Right",
  "Share", "L4", "R4", "L5", "R5", "Pad", "LT", "RT"};

// What each button does until [controller] changes it. Action names: left_click, right_click, cancel (a right click on the course, Escape elsewhere), slow (hold for
// the precision cursor), speed_up, speed_down, zoom_in, zoom_out, none, and any key binding id of Options >
// Controls (pause, rotate_left, clear_tool, toggle_names, opt_page, ...).
static const char *const k_pad_default_action[PAD_BTN_N] = {
  "left_click", "cancel", "pause", "toggle_names", "course_report", "none", "opt_page", "slow", "clubhouse",
  "rotate_left", "rotate_right", "speed_up", "speed_down", "next_shape", "clear_tool", "none", "none", "none",
  "none", "none", "none", "zoom_out", "zoom_in"};

static inline int pad_btn_from_name(const char *name) {
  for (int i = 0; i < PAD_BTN_N; i++)
    if (!strcmp(name, k_pad_btn_name[i])) return i;
  return -1;
}

// SDL_CONTROLLER_BUTTON_* values (SDL_gamecontroller.h) in PadBtn order, so the glue and the tests agree
// without including SDL here: A B X Y BACK GUIDE START LEFTSTICK RIGHTSTICK LEFTSHOULDER RIGHTSHOULDER
// DPAD_UP DOWN LEFT RIGHT MISC1 PADDLE1 PADDLE2 PADDLE3 PADDLE4 TOUCHPAD. Triggers are axes, not buttons.
static inline int pad_btn_from_sdl(int sdl_button) {
  static const signed char map[21] = {PAD_A, PAD_B, PAD_X, PAD_Y, PAD_BACK, PAD_GUIDE, PAD_START, PAD_LS, PAD_RS,
                                      PAD_LB, PAD_RB, PAD_UP, PAD_DOWN, PAD_LEFT, PAD_RIGHT, PAD_MISC, PAD_P1,
                                      PAD_P2, PAD_P3, PAD_P4, PAD_TOUCH};
  return sdl_button >= 0 && sdl_button < 21 ? map[sdl_button] : -1;
}

#endif  // SIMGOLF_PORT_CONTROLLER_MAP_H
