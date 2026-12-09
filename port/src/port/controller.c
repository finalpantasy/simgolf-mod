// Controller support (simgolf mod, aimed at the Steam Deck), native build only. See controller.h.
//
// How it fits in. SDL_GameController (its built-in database, SDL_GAMECONTROLLERCONFIG and an optional
// gamecontrollerdb.txt next to the exe; Steam Input and Proton present the Deck as an Xbox style pad) sends
// button and axis events. win32.c's pump hands them to controller_event() first, and calls controller_tick()
// once per yield. The tick moves a virtual cursor in WINDOW pixels and pushes the very events a real mouse
// makes (motion, buttons, wheel, carrying the window's id), so the presenter maps them to the picture, golf
// and the Frosted Mint screens see a mouse, and nothing else needs to know a controller exists. Buttons that
// are not clicks run the game's own actions by their key binding id (keymap.c km_press), so Options > Controls
// rebinds them too. The right stick pans through the camera's own path (camera_input_pan_analog), so the
// camera.glide setting and the smooth camera apply as they do for W A S D.
//
// The cursor and the button hints are one presenter overlay (hd_ui_set_overlay), drawn after every other
// layer. They show while a controller was the last input used and hide as soon as a real mouse event comes.
//
// Settings, mods.ini [controller] (defaults in brackets; docs/CONTROLLER.md):
//   enabled=1            0 leaves the controller subsystem off (read at start)
//   hints=auto           auto | on | off: the button list
//   hints_pos=bottom     bottom | top (the list hops to the other edge when the cursor comes near it)
//   hints_max=9          how many entries the list shows (3 to 14)
//   deadzone=0.18        left stick dead zone, 0 to 0.9 of its travel
//   curve=2              left stick response: 1 linear, 2 gentle start, 3 gentler
//   cursor_speed=1000    px per second at a full push on an 800 pixel tall window (scales with the height)
//   precision=0.25       the speed fraction while a button mapped to "slow" is held
//   pan_deadzone=0.15    right stick dead zone; pan_curve=1.5; pan_glide_ms=180 (with camera.glide on)
//   btn_a=left_click     one entry per button: a b x y back guide start ls rs lb rb up down left right
//                        misc paddle1..4 touchpad lt rt. Values: left_click right_click cancel slow
//                        speed_up speed_down zoom_in zoom_out none, or any key action id of Options >
//                        Controls (pause, rotate_left, clear_tool, toggle_names, opt_page, ...)
#pragma clang diagnostic error "-Wimplicit-function-declaration"

#include "port/controller.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>

#include "mods/mods.h"
#include "port/controller_map.h"
#include "port/golf/camera_input.h"
#include "port/golf/keymap.h"
#include "port/hd_native.h"
#include "port/options_frosted.h"
#include "port/host.h"
#include "port/runtime.h"
#include "port/ui/ui_draw.h"
#include "port/ui/ui_layout.h"
#include "port/ui/ui_text.h"

void win_cursor_refresh(void);   // win32.c: shows or hides the system cursor

#define PAD_MOUSE_ID 0x5c0a7d01u   // "which" of the mouse events the cursor makes
#define MAX_PADS 4
#define MAX_HINTS 14

// ------------------------------------------------------------------ settings

typedef struct {
  int enabled;
  int hints;       // 0 off, 1 auto, 2 on
  int hints_top;
  PadCursorCfg cursor;
  float pan_dead, pan_curve, pan_glide_s;
  char act[PAD_BTN_N][32];
} Cfg;

typedef struct {
  char label[24];
  int n, btn[3];
} Hint;

static struct {
  int init;
  Cfg cfg;
  unsigned cfg_serial;
  int cfg_loaded;
  SDL_GameController *pad[MAX_PADS];
  SDL_JoystickID pad_id[MAX_PADS];
  int npads;
  // input state
  int raw_lx, raw_ly, raw_rx, raw_ry;
  int down[PAD_BTN_N];
  int act_ok[PAD_BTN_N];            // the action took the press (so the release belongs to it)
  int cancel_right[PAD_BTN_N];      // cancel went out as a right click (else as Escape)
  double repeat_at[PAD_BTN_N];
  volatile int active;
  int injected;                     // events came without a device (the bridge's pad command)
  int mouse_moved;                  // a real mouse moved since the cursor was last placed
  // the cursor, in window pixels
  float cx, cy;
  int cursor_ready;
  int sent_x, sent_y;
  int left_down, right_down;        // the mouse buttons the controller holds
  Uint32 win_id;
  int ww, wh;
  double win_check;
  double last_t;
  float pan_x, pan_y, wheel_acc;
  float left_x, left_y, right_x, right_y;
  int hint_flip;                    // the hints sit on the other edge, out of the cursor's way (render thread)
  volatile int modal;               // a dialog or menu has the course view: the hints stay off its way (game thread sets)
  Hint hint[MAX_HINTS];
  int nhint;
  // render side
  int ui_ready, ui_failed;
  UiDraw d;
  UiText t;
} g;

static double num(const char *key, double def, double lo, double hi) {
  double v = mods_get_num(key, def);
  return v < lo ? lo : v > hi ? hi : v;
}

// short names for the hints
static const struct {
  const char *label;
  const char *act[2];
} k_groups[] = {
    {"Select", {"left_click", NULL}},
    {"Back", {"cancel", "right_click"}},
    {"Pause", {"pause", NULL}},
    {"Zoom", {"zoom_out", "zoom_in"}},
    {"Rotate", {"rotate_left", "rotate_right"}},
    {"Speed", {"speed_down", "speed_up"}},
    {"Precise", {"slow", NULL}},
    {"Options", {"opt_page", NULL}},
    {"Names", {"toggle_names", NULL}},
    {"Shape", {"next_shape", NULL}},
    {"Tool away", {"clear_tool", NULL}},
    {"Clubhouse", {"clubhouse", NULL}},
    {"Report", {"course_report", NULL}},
};
#define NGROUPS ((int)(sizeof k_groups / sizeof k_groups[0]))

static void build_hints(void) {
  g.nhint = 0;
  int used[PAD_BTN_N] = {0};
  int maxh = mods_get_int("controller.hints_max", 9);   // the list stays short: the first nine, by usefulness
  if (maxh < 3) maxh = 3;
  if (maxh > MAX_HINTS) maxh = MAX_HINTS;
  for (int gi = 0; gi < NGROUPS && g.nhint < maxh; gi++) {
    Hint h = {0};
    snprintf(h.label, sizeof h.label, "%s", k_groups[gi].label);
    for (int ai = 0; ai < 2 && k_groups[gi].act[ai]; ai++)
      for (int b = 0; b < PAD_BTN_N && h.n < 3; b++)
        if (!strcmp(g.cfg.act[b], k_groups[gi].act[ai])) h.btn[h.n++] = b, used[b] = 1;
    if (h.n) g.hint[g.nhint++] = h;
  }
  for (int b = 0; b < PAD_BTN_N && g.nhint < maxh; b++) {   // anything else the player mapped
    const char *a = g.cfg.act[b];
    if (used[b] || !*a || !strcmp(a, "none")) continue;
    Hint h = {0};
    const char *l = km_label_of(a);
    snprintf(h.label, sizeof h.label, "%.20s", l ? l : a);
    h.n = 1;
    h.btn[0] = b;
    g.hint[g.nhint++] = h;
  }
}

static void load_cfg(void) {
  Cfg *c = &g.cfg;
  c->enabled = mods_get_int("controller.enabled", 1) != 0;
  const char *h = mods_get("controller.hints");
  c->hints = h && !strcasecmp(h, "off") ? 0 : h && !strcasecmp(h, "on") ? 2 : 1;
  const char *p = mods_get("controller.hints_pos");
  c->hints_top = p && !strcasecmp(p, "top");
  c->cursor.deadzone = (float)num("controller.deadzone", 0.18, 0, 0.9);
  c->cursor.curve = (float)num("controller.curve", 2.0, 1, 4);
  c->cursor.speed = (float)num("controller.cursor_speed", 1000, 100, 6000);
  c->cursor.slow = (float)num("controller.precision", 0.25, 0.05, 1);
  c->pan_dead = (float)num("controller.pan_deadzone", 0.15, 0, 0.9);
  c->pan_curve = (float)num("controller.pan_curve", 1.5, 1, 4);
  c->pan_glide_s = (float)num("controller.pan_glide_ms", 180, 0, 1000) / 1000.0f;
  for (int b = 0; b < PAD_BTN_N; b++) {
    char key[48];
    snprintf(key, sizeof key, "controller.btn_%s", k_pad_btn_name[b]);
    const char *v = mods_get(key);
    snprintf(c->act[b], sizeof c->act[b], "%s", v && *v ? v : k_pad_default_action[b]);
  }
  build_hints();
  g.cfg_serial = mods_serial();
  g.cfg_loaded = 1;
}

static void refresh_cfg(void) {
  if (!g.cfg_loaded || g.cfg_serial != mods_serial()) load_cfg();
}

// ------------------------------------------------------------------ window and events out

static SDL_Window *find_window(void) {
  for (Uint32 i = 1; i < 16; i++) {
    SDL_Window *w = SDL_GetWindowFromID(i);
    if (w) {
      g.win_id = i;
      return w;
    }
  }
  return NULL;
}

static void check_window(double now) {
  if (g.ww > 0 && now - g.win_check < 500) return;
  g.win_check = now;
  SDL_Window *w = find_window();
  if (w) SDL_GetWindowSize(w, &g.ww, &g.wh);
}

static void push_motion(int x, int y) {
  SDL_Event e;
  memset(&e, 0, sizeof e);
  e.type = SDL_MOUSEMOTION;
  e.motion.windowID = g.win_id;
  e.motion.which = PAD_MOUSE_ID;
  e.motion.x = x;
  e.motion.y = y;
  e.motion.xrel = x - g.sent_x;
  e.motion.yrel = y - g.sent_y;
  e.motion.state = (g.left_down ? SDL_BUTTON_LMASK : 0) | (g.right_down ? SDL_BUTTON_RMASK : 0);
  SDL_PushEvent(&e);
  g.sent_x = x;
  g.sent_y = y;
}

static void push_button(int right, int down) {
  SDL_Event e;
  memset(&e, 0, sizeof e);
  e.type = down ? SDL_MOUSEBUTTONDOWN : SDL_MOUSEBUTTONUP;
  e.button.windowID = g.win_id;
  e.button.which = PAD_MOUSE_ID;
  e.button.button = right ? SDL_BUTTON_RIGHT : SDL_BUTTON_LEFT;
  e.button.state = down ? SDL_PRESSED : SDL_RELEASED;
  e.button.clicks = 1;
  e.button.x = g.sent_x;
  e.button.y = g.sent_y;
  SDL_PushEvent(&e);
}

static void push_wheel(int notches) {
  SDL_Event e;
  memset(&e, 0, sizeof e);
  e.type = SDL_MOUSEWHEEL;
  e.wheel.windowID = g.win_id;
  e.wheel.which = PAD_MOUSE_ID;
  e.wheel.y = notches;
  SDL_PushEvent(&e);
}

static void push_key(SDL_Keycode k, int down) {
  SDL_Event e;
  memset(&e, 0, sizeof e);
  e.type = down ? SDL_KEYDOWN : SDL_KEYUP;
  e.key.state = down ? SDL_PRESSED : SDL_RELEASED;
  e.key.keysym.sym = k;
  e.key.keysym.scancode = SDL_GetScancodeFromKey(k);
  SDL_PushEvent(&e);
}

// Puts the game's pointer where the cursor is, once the cursor has moved a whole pixel.
static void sync_cursor(void) {
  int x = (int)lroundf(g.cx), y = (int)lroundf(g.cy);
  if (x != g.sent_x || y != g.sent_y) push_motion(x, y);
}

static void click(int right, int down) {
  if (down) sync_cursor();
  if (right) g.right_down = down;
  else g.left_down = down;
  push_button(right, down);
}

// ------------------------------------------------------------------ activation

static void set_active(int on) {
  if (g.active == on) return;
  g.active = on;
  if (on) {
    SDL_Window *w = find_window();
    if (w) SDL_GetWindowSize(w, &g.ww, &g.wh);
    if (!g.ww) g.ww = 1280, g.wh = 800;
    if (!g.cursor_ready || g.mouse_moved) {   // start where the mouse pointer was (first time: the middle)
      int mx = 0, my = 0;
      SDL_GetMouseState(&mx, &my);
      if (g.mouse_moved && (mx || my)) g.cx = (float)mx, g.cy = (float)my;
      else if (!g.cursor_ready) g.cx = g.ww / 2.0f, g.cy = g.wh / 2.0f;
      g.cursor_ready = 1;
      g.mouse_moved = 0;
      g.sent_x = (int)lroundf(g.cx);
      g.sent_y = (int)lroundf(g.cy);
    }
  } else {
    // back to the mouse: let go of everything the controller held
    if (g.left_down) click(0, 0);
    if (g.right_down) click(1, 0);
    camera_input_pan_analog(0, 0);
    g.pan_x = g.pan_y = 0;
    for (int b = 0; b < PAD_BTN_N; b++) {
      if (g.down[b] && g.act_ok[b]) km_press(g.cfg.act[b], 0);
      g.down[b] = g.act_ok[b] = 0;
    }
  }
  win_cursor_refresh();
}

static void wake(void) {
  refresh_cfg();
  if (g.cfg.enabled) set_active(1);
}

// ------------------------------------------------------------------ actions

static const char *const k_speeds[] = {"1", "2", "3", "4", "5", "10"};

static void change_speed(int dir) {
  int cur = mods_get_int("gameplay.speed", 1), at = 0;
  for (int i = 0; i < 6; i++)
    if (atoi(k_speeds[i]) <= cur) at = i;
  at += dir;
  if (at < 0) at = 0;
  if (at > 5) at = 5;
  mods_option_set("gameplay.speed", k_speeds[at]);
}

static void zoom(int dir) {
  if (camera_input_active()) camera_input_zoom_steps(dir);
}

static void run_action(int btn, int down) {
  const char *a = g.cfg.act[btn];
  if (!*a || !strcmp(a, "none")) return;
  if (!strcmp(a, "left_click") || !strcmp(a, "right_click")) {
    int right = a[0] == 'r';
    if (down) {
      click(right, 1);
      g.act_ok[btn] = 1;
    } else if (g.act_ok[btn]) {
      click(right, 0);
      g.act_ok[btn] = 0;
    }
  } else if (!strcmp(a, "cancel")) {
    if (down) {
      g.cancel_right[btn] = camera_input_active();   // on the course: a right click puts the tool away; elsewhere Escape backs out
      if (g.cancel_right[btn]) click(1, 1);
      else push_key(SDLK_ESCAPE, 1);
      g.act_ok[btn] = 1;
    } else if (g.act_ok[btn]) {
      if (g.cancel_right[btn]) click(1, 0);
      else push_key(SDLK_ESCAPE, 0);
      g.act_ok[btn] = 0;
    }
  } else if (!strcmp(a, "slow")) {
    // read from the held buttons each tick
  } else if (!strcmp(a, "speed_up") || !strcmp(a, "speed_down")) {
    if (down) change_speed(a[6] == 'u' ? 1 : -1);
  } else if (!strcmp(a, "zoom_in") || !strcmp(a, "zoom_out")) {
    if (down) {
      zoom(a[5] == 'i' ? 1 : -1);
      g.repeat_at[btn] = host_now_ms() + 420;
    }
  } else if (down) {
    g.act_ok[btn] = km_press(a, 1);
  } else if (g.act_ok[btn]) {
    km_press(a, 0);
    g.act_ok[btn] = 0;
  }
}

static void button(int btn, int down) {
  if (btn < 0 || btn >= PAD_BTN_N || g.down[btn] == down) return;
  if (down) wake();
  if (!g.active) return;   // a press while the controller is off (enabled=0) or after the mouse took over: nothing
  g.down[btn] = down;
  run_action(btn, down);
}

// ------------------------------------------------------------------ SDL events

static void open_pad(int index) {
  if (g.npads >= MAX_PADS || !SDL_IsGameController(index)) return;
  SDL_JoystickID id = SDL_JoystickGetDeviceInstanceID(index);
  for (int i = 0; i < g.npads; i++)
    if (g.pad_id[i] == id) return;
  SDL_GameController *c = SDL_GameControllerOpen(index);
  if (!c) return;
  g.pad[g.npads] = c;
  g.pad_id[g.npads++] = id;
  fprintf(stderr, "controller: %s connected\n", SDL_GameControllerName(c));
}

static void close_pad(SDL_JoystickID id) {
  for (int i = 0; i < g.npads; i++) {
    if (g.pad_id[i] != id) continue;
    fprintf(stderr, "controller: %s removed\n", SDL_GameControllerName(g.pad[i]));
    SDL_GameControllerClose(g.pad[i]);
    g.pad[i] = g.pad[g.npads - 1];
    g.pad_id[i] = g.pad_id[g.npads - 1];
    g.npads--;
    if (!g.npads && !g.injected) set_active(0);
    return;
  }
}

static void axis(int which, int value) {
  switch (which) {
    case SDL_CONTROLLER_AXIS_LEFTX: g.raw_lx = value; break;
    case SDL_CONTROLLER_AXIS_LEFTY: g.raw_ly = value; break;
    case SDL_CONTROLLER_AXIS_RIGHTX: g.raw_rx = value; break;
    case SDL_CONTROLLER_AXIS_RIGHTY: g.raw_ry = value; break;
    case SDL_CONTROLLER_AXIS_TRIGGERLEFT:
    case SDL_CONTROLLER_AXIS_TRIGGERRIGHT: {
      int b = which == SDL_CONTROLLER_AXIS_TRIGGERLEFT ? PAD_LT : PAD_RT;
      button(b, pad_trigger(g.down[b], value, 0.5f, 0.3f));
      return;
    }
    default: return;
  }
  float sx, sy;   // a stick pushed past its dead zone wakes the controller
  float lx, ly;
  pad_stick(g.raw_lx, g.raw_ly, g.cfg.cursor.deadzone, &lx, &ly);
  pad_stick(g.raw_rx, g.raw_ry, g.cfg.pan_dead, &sx, &sy);
  if (!g.active && (lx * lx + ly * ly > 0.0025f || sx * sx + sy * sy > 0.0025f)) wake();
}

int controller_event(SDL_Event *e) {
  switch (e->type) {
    case SDL_CONTROLLERDEVICEADDED:
      open_pad(e->cdevice.which);
      return 1;
    case SDL_CONTROLLERDEVICEREMOVED:
      close_pad(e->cdevice.which);
      return 1;
    case SDL_CONTROLLERDEVICEREMAPPED:
      return 1;
    case SDL_CONTROLLERAXISMOTION:
      if (e->caxis.which < 0) g.injected = 1;   // the bridge's pad command has no device
      refresh_cfg();
      if (g.cfg.enabled) axis(e->caxis.axis, e->caxis.value);
      return 1;
    case SDL_CONTROLLERBUTTONDOWN:
    case SDL_CONTROLLERBUTTONUP:
      if (e->cbutton.which < 0) g.injected = 1;
      refresh_cfg();
      if (g.cfg.enabled) button(pad_btn_from_sdl(e->cbutton.button), e->type == SDL_CONTROLLERBUTTONDOWN);
      return 1;
    case SDL_MOUSEMOTION:
      if (e->motion.windowID && e->motion.which != PAD_MOUSE_ID) {
        g.mouse_moved = 1;
        if (g.active) set_active(0);
      }
      return 0;
    case SDL_MOUSEBUTTONDOWN:
    case SDL_MOUSEBUTTONUP:
      if (e->button.windowID && e->button.which != PAD_MOUSE_ID) {
        g.mouse_moved = 1;
        if (g.active) set_active(0);
      }
      return 0;
    case SDL_MOUSEWHEEL:
      if (e->wheel.windowID && e->wheel.which != PAD_MOUSE_ID && g.active) set_active(0);
      return 0;
  }
  return 0;
}

int controller_active(void) { return g.active; }

void controller_state(ControllerState *s) {
  memset(s, 0, sizeof *s);
  s->active = g.active;
  s->pads = g.npads;
  s->cursor_x = (int)lroundf(g.cx);
  s->cursor_y = (int)lroundf(g.cy);
  s->window_w = g.ww;
  s->window_h = g.wh;
  s->left_x = g.left_x;
  s->left_y = g.left_y;
  s->right_x = g.right_x;
  s->right_y = g.right_y;
  for (int b = 0; b < PAD_BTN_N; b++)
    if (g.down[b]) s->buttons |= 1u << b;
  s->hints_visible = g.active ? g.cfg.hints != 0 : g.cfg.hints == 2;
}

// ------------------------------------------------------------------ tick

void controller_tick(void) {
  if (!g.init) return;
  double now = host_now_ms();
  float dt = g.last_t > 0 ? (float)((now - g.last_t) / 1000.0) : 0;
  g.last_t = now;
  if (dt > 0.1f) dt = 0.1f;
  refresh_cfg();
  if (!g.active) {
    g.left_x = g.left_y = g.right_x = g.right_y = 0;
    return;
  }
  check_window(now);
  // left stick: the cursor
  float sx, sy;
  pad_stick(g.raw_lx, g.raw_ly, g.cfg.cursor.deadzone, &sx, &sy);
  g.left_x = sx;
  g.left_y = sy;
  int slow = 0;
  for (int b = 0; b < PAD_BTN_N; b++)
    if (g.down[b] && !strcmp(g.cfg.act[b], "slow")) slow = 1;
  if (g.ww > 0 && g.wh > 0) {
    pad_cursor_step(&g.cx, &g.cy, sx, sy, &g.cfg.cursor, slow, dt, g.ww, g.wh);
    sync_cursor();
  }
  // right stick: pans the course, or scrolls a list where there is no course view
  float rx, ry;
  pad_stick(g.raw_rx, g.raw_ry, g.cfg.pan_dead, &rx, &ry);
  float rl = sqrtf(rx * rx + ry * ry);
  if (rl > 0) {
    float k = pad_curve(rl, g.cfg.pan_curve) / rl;
    rx *= k;
    ry *= k;
  }
  g.right_x = rx;
  g.right_y = ry;
  int on_course = camera_input_active();
  g.modal = hd_ui_course_shown() && !on_course;
  float tx = on_course ? rx : 0, ty = on_course ? ry : 0;
  float tau = mods_get_int("camera.glide", 0) ? g.cfg.pan_glide_s : 0;   // camera.glide on: speed up and slow down softly
  float px = pad_ease(g.pan_x, tx, dt, tau), py = pad_ease(g.pan_y, ty, dt, tau);
  if (tx == 0 && fabsf(px) < 0.01f) px = 0;
  if (ty == 0 && fabsf(py) < 0.01f) py = 0;
  if (px != g.pan_x || py != g.pan_y) {
    g.pan_x = px;
    g.pan_y = py;
    camera_input_pan_analog(px, py);
  }
  if (!on_course && ry != 0) {   // menus and lists: the stick is the wheel, up is up
    g.wheel_acc += -ry * 9.0f * dt;
    int n = (int)g.wheel_acc;
    if (n) {
      g.wheel_acc -= (float)n;
      push_wheel(n);
    }
  } else {
    g.wheel_acc = 0;
  }
  // held zoom buttons repeat
  for (int b = 0; b < PAD_BTN_N; b++) {
    if (!g.down[b] || now < g.repeat_at[b]) continue;
    const char *a = g.cfg.act[b];
    if (!strcmp(a, "zoom_in") || !strcmp(a, "zoom_out")) {
      zoom(a[5] == 'i' ? 1 : -1);
      g.repeat_at[b] = now + 380;
    }
  }
}

// ------------------------------------------------------------------ drawing (render thread)

static const UiColor C_PANEL = {16, 22, 28, 214};
static const UiColor C_TEXT = {241, 245, 249, 255};
static const UiColor C_PILL = {74, 84, 96, 255};
static const UiColor C_GREEN = {64, 168, 82, 255};
static const UiColor C_RED = {222, 64, 56, 255};
static const UiColor C_BLUE = {58, 126, 232, 255};
static const UiColor C_YELLOW = {240, 184, 36, 255};

static UiColor face_color(int btn) {
  switch (btn) {
    case PAD_A: return C_GREEN;
    case PAD_B: return C_RED;
    case PAD_X: return C_BLUE;
    case PAD_Y: return C_YELLOW;
  }
  return C_PILL;
}

static float pill_w(float h, float tw) { return tw + h * 0.7f > h ? tw + h * 0.7f : h; }

// One button face; returns its width. draw=0 only measures.
static float face(float x, float y, float h, int btn, int draw) {
  const char *s = k_pad_btn_face[btn];
  float px = h * 0.56f;
  float w = pill_w(h, uit_measure(&g.t, 700, px, s, 0));
  if (draw) {
    uid_rrect(&g.d, ui_rect(x, y, w, h), h / 2, face_color(btn));
    float asc = 0, desc = 0;
    uit_metrics(&g.t, 700, px, &asc, &desc);
    UiColor ink = btn == PAD_Y ? (UiColor){30, 24, 8, 255} : (UiColor){255, 255, 255, 255};
    uit_draw(&g.t, x + (w - uit_measure(&g.t, 700, px, s, 0)) / 2, y + (h + asc - desc) / 2, 700, px, s, 0, ink);
  }
  return w;
}

static float hint_w(const Hint *h, float fh, float gap, int draw, float x, float y) {
  float cur = x;
  for (int i = 0; i < h->n; i++) {
    cur += face(cur, y, fh, h->btn[i], draw);
    if (i + 1 < h->n) cur += gap * 0.5f;
  }
  cur += gap;
  float px = fh * 0.6f, asc = 0, desc = 0;
  uit_metrics(&g.t, 600, px, &asc, &desc);
  if (draw) uit_draw(&g.t, cur, y + (fh + asc - desc) / 2, 600, px, h->label, 0, C_TEXT);
  cur += uit_measure(&g.t, 600, px, h->label, 0);
  return cur - x;
}

static void draw_hints(int tw, int th, float sc) {
  if (!g.nhint) return;
  float fh = 24 * sc, gap = 7 * sc, between = 16 * sc, pad = 10 * sc, margin = 12 * sc;
  float max_w = tw * 0.62f - 2 * pad;   // the middle of the screen: the toolbars in the corners stay clear
  float widths[MAX_HINTS];
  int row_of[MAX_HINTS], rows = 1;
  float row_w[4] = {0};
  for (int i = 0; i < g.nhint; i++) {
    widths[i] = hint_w(&g.hint[i], fh, gap, 0, 0, 0);
    float add = widths[i] + (row_w[rows - 1] > 0 ? between : 0);
    if (row_w[rows - 1] + add > max_w && rows < 3 && row_w[rows - 1] > 0) {
      rows++;
      add = widths[i];
    }
    row_of[i] = rows - 1;
    row_w[rows - 1] += add;
  }
  float panel_h = rows * fh + (rows - 1) * 6 * sc + 2 * pad;
  float panel_w = 0;
  for (int r = 0; r < rows; r++)
    if (row_w[r] > panel_w) panel_w = row_w[r];
  panel_w += 2 * pad;
  float px = (tw - panel_w) / 2;
  // The panel sits on one edge; when the cursor comes into it, it hops to the other edge, so whatever
  // is under it (the toolbar) can still be reached.
  float top_y = margin, bottom_y = th - margin - panel_h;
  float cy = g.wh > 0 ? g.cy * th / g.wh : -1e9f, cx = g.ww > 0 ? g.cx * tw / g.ww : -1e9f;
  int at_top = g.cfg.hints_top != g.hint_flip;
  float near_m = 24 * sc;
  float cur_y = at_top ? top_y : bottom_y;
  if (g.active && cx >= px - near_m && cx <= px + panel_w + near_m && cy >= cur_y - near_m && cy <= cur_y + panel_h + near_m) {
    g.hint_flip = !g.hint_flip;
    at_top = !at_top;
  }
  float py = at_top ? top_y : bottom_y;
  uid_rrect_shadow(&g.d, ui_rect(px, py, panel_w, panel_h), 14 * sc, 0, 3 * sc, 14 * sc, (UiColor){0, 0, 0, 90});
  uid_rrect(&g.d, ui_rect(px, py, panel_w, panel_h), 14 * sc, C_PANEL);
  uid_rrect_stroke(&g.d, ui_rect(px, py, panel_w, panel_h), 14 * sc, 1, (UiColor){255, 255, 255, 36});
  float x[4];
  for (int r = 0; r < rows; r++) x[r] = px + (panel_w - row_w[r]) / 2;
  for (int i = 0; i < g.nhint; i++) {
    int r = row_of[i];
    float y = py + pad + r * (fh + 6 * sc);
    hint_w(&g.hint[i], fh, gap, 1, x[r], y);
    x[r] += widths[i] + between;
  }
}

static void arrow(float x, float y, float s, UiColor c, float ox, float oy) {
  static const float p[7][2] = {{0, 0}, {0, 17}, {4.2f, 13.2f}, {7.4f, 20.5f}, {10, 19.4f}, {6.9f, 12.3f}, {12.5f, 12.3f}};
  static const int tri[5][3] = {{0, 1, 2}, {0, 2, 5}, {0, 5, 6}, {2, 3, 4}, {2, 4, 5}};
  for (int i = 0; i < 5; i++) {
    float v[3][2];
    for (int k = 0; k < 3; k++) {
      v[k][0] = x + ox + p[tri[i][k]][0] * s;
      v[k][1] = y + oy + p[tri[i][k]][1] * s;
    }
    uid_triangle(&g.d, v[0][0], v[0][1], v[1][0], v[1][1], v[2][0], v[2][1], c);
  }
}

static void draw_cursor(float x, float y, float sc) {
  float s = 1.15f * sc;
  UiColor shadow = {0, 0, 0, 70}, ink = {14, 18, 24, 255}, fill = {255, 255, 255, 255};
  arrow(x, y, s, shadow, 2 * sc, 3 * sc);
  float o = 1.3f * sc;
  for (int i = 0; i < 8; i++) {   // a dark outline: the arrow shifted a little in 8 directions
    static const float dx[8] = {-1, 0, 1, -1, 1, -1, 0, 1}, dy[8] = {-1, -1, -1, 0, 0, 1, 1, 1};
    arrow(x, y, s, ink, dx[i] * o, dy[i] * o);
  }
  arrow(x, y, s, fill, 0, 0);
}

static void draw(const HdUiFrame *f, void *user) {
  (void)user;
  int show_cursor = g.active;
  int show_hints = g.cfg_loaded && (g.active ? g.cfg.hints != 0 : g.cfg.hints == 2);
  if (g.modal || opt_is_open()) show_hints = 0;   // never over a dialog or the Options page
  if ((!show_cursor && !show_hints) || g.ui_failed) return;
  SDL_Renderer *r = f->renderer;
  int tw = 0, th = 0;
  if (f->target) SDL_QueryTexture(f->target, NULL, NULL, &tw, &th);
  else SDL_GetRendererOutputSize(r, &tw, &th);
  if (tw <= 0 || th <= 0) return;
  if (!g.ui_ready) {
    uid_init(&g.d, r);
    char fonts[1024];
    snprintf(fonts, sizeof fonts, "%s", port_host_path("/fonts/plus-jakarta-sans"));
    if (uit_init(&g.t, r, fonts, 1.0f) <= 0) {
      g.ui_failed = 1;
      return;
    }
    g.ui_ready = 1;
  }
  double ui = mods_get_num("ui.scale", 0);
  float sc = ui >= 0.5 && ui <= 4 ? (float)ui : ui_scale_for_height(th);
  uid_begin(&g.d, f->target, tw, th);
  if (show_hints) draw_hints(tw, th, sc);
  if (show_cursor && g.ww > 0 && g.wh > 0)
    draw_cursor(g.cx * tw / g.ww, g.cy * th / g.wh, sc);
}

// ------------------------------------------------------------------ start

void controller_init(void) {
  if (g.init) return;
  refresh_cfg();
  g.init = 1;
  hd_ui_set_overlay(draw, NULL);   // the overlay draws only while a controller is in use
  if (!g.cfg.enabled || getenv("SIMGOLF_NO_CONTROLLER")) return;
  SDL_SetHint(SDL_HINT_JOYSTICK_ALLOW_BACKGROUND_EVENTS, "1");   // gamescope and the hidden test desktop do not focus us
  SDL_SetHint(SDL_HINT_GAMECONTROLLER_USE_BUTTON_LABELS, "1");   // A is the bottom face button on every pad, as the hints say
  if (SDL_InitSubSystem(SDL_INIT_GAMECONTROLLER) != 0) {
    fprintf(stderr, "controller: SDL game controller subsystem failed: %s\n", SDL_GetError());
    return;
  }
  char db[1100];
  char *base = SDL_GetBasePath();
  snprintf(db, sizeof db, "%sgamecontrollerdb.txt", base ? base : "");
  if (base) SDL_free(base);
  int n = SDL_GameControllerAddMappingsFromFile(db);   // optional: a newer database dropped next to the exe
  if (n > 0) fprintf(stderr, "controller: %d mappings from gamecontrollerdb.txt\n", n);
  for (int i = 0; i < SDL_NumJoysticks(); i++) open_pad(i);
}

void controller_set_cursor(int x, int y) {
  wake();
  if (!g.active) return;
  check_window(host_now_ms());
  g.cx = pad_clampf((float)x, 0, (float)(g.ww > 0 ? g.ww - 1 : 0));
  g.cy = pad_clampf((float)y, 0, (float)(g.wh > 0 ? g.wh - 1 : 0));
  g.cursor_ready = 1;
  sync_cursor();
}
