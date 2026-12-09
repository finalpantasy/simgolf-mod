// Controller support (simgolf mod, aimed at the Steam Deck), native build only. See controller.c.
//
// The left stick drives a virtual mouse cursor, the right stick pans the camera, the buttons run the
// game's actions (click, cancel, pause, game speed, zoom, rotate, ...). The cursor and a list of button
// hints are drawn over everything while a controller is the last thing the player touched.
#ifndef SIMGOLF_PORT_CONTROLLER_H
#define SIMGOLF_PORT_CONTROLLER_H

#include <SDL.h>

#ifdef __cplusplus
extern "C" {
#endif

// Once at start (win32_init): the SDL controller subsystem, SDL's controller database plus the
// optional gamecontrollerdb.txt next to the exe, and the settings of [controller].
void controller_init(void);
// The event pump, game thread, before anything else sees the event: controller events and the
// mouse events that say the player went back to the mouse. 1 when the event was taken.
int controller_event(SDL_Event *e);
// Once per yield of the game loop: moves the cursor, pans, repeats held zoom buttons, pushes the
// mouse events the cursor makes.
void controller_tick(void);
// 1 while a controller is in charge (cursor and hints show, the system cursor hides).
int controller_active(void);
// Test hook (bridge pad_cursor): puts the cursor at a window pixel, as if the stick had taken it there.
void controller_set_cursor(int x, int y);

// Test and bridge hooks: what the controller layer thinks (bridge command pad_state).
typedef struct {
  int active, pads, cursor_x, cursor_y, window_w, window_h;
  float left_x, left_y, right_x, right_y;   // sticks after the dead zone, -1..1
  unsigned buttons;                         // PadBtn bits held
  int hints_visible;
} ControllerState;
void controller_state(ControllerState *out);

#ifdef __cplusplus
}
#endif
#endif  // SIMGOLF_PORT_CONTROLLER_H
