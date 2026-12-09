# Controller support

Aimed at the Steam Deck (1280x800), works with any pad SDL knows (Xbox, PlayStation, Switch, Steam
Input). Native build only. Code: `port/src/port/controller.c`, pure math in
`port/src/port/controller_map.h`.

## How it works

- SDL_GameController supplies the buttons and sticks (its built-in database,
  `SDL_GAMECONTROLLERCONFIG`, and an optional `gamecontrollerdb.txt` next to the exe). Under Proton,
  Steam Input presents the Deck as an Xbox style pad.
- The left stick moves a virtual cursor in window pixels. Each tick the game pushes the events a real
  mouse makes (motion, buttons, wheel, carrying the window id), so the presenter maps them to the
  picture and both the original UI and the Frosted Mint screens see a mouse. Nothing else needs to
  know a controller exists.
- Buttons that are not clicks run the game's actions by their key binding id (`km_press` in
  `golf/keymap.c`), so Options > Controls rebinding applies to them too.
- The right stick pans through the camera's own path (`camera_input_pan_analog`), so `camera.glide`
  and the sub-tile camera apply as they do for W A S D. With Camera glide on, the pan speeds up and
  slows down softly (`pan_glide_ms`). Where there is no course view (menus, lists) the right stick
  scrolls like a mouse wheel.
- The cursor and the button hints are one presenter overlay (`hd_ui_set_overlay`), drawn after every
  other layer. They show while a controller was the last thing used and hide on the first real mouse
  or touch event. The system cursor hides while the controller is in charge.
- The hint list sits at the bottom centre and hops to the top when the cursor comes near it, so the
  toolbars under it stay reachable.

## Defaults

| Button | Does | Button | Does |
| --- | --- | --- | --- |
| Left stick | cursor | Right stick | pan the course |
| A | left click | B | right click on the course, Escape elsewhere (`cancel`) |
| X | pause | Y | golfer names on or off |
| LT / RT | zoom out / in | LB / RB | rotate left / right |
| D-pad up / down | game speed up / down | D-pad left | next shape (Tab) |
| D-pad right | put the tool away | Left stick click (L3) | hold for the slow precision cursor |
| Right stick click (R3) | camera to the clubhouse | Menu | Options |
| View | course report | | |

## Settings

Options > Controls > Controller has support on or off, button hints, and cursor speed. The rest is the
`[controller]` section of `mods.ini` (keys `controller.<name>`; defaults in brackets):

```
[controller]
enabled=1            ; 0 leaves the controller subsystem off (read at start)
hints=auto           ; auto | on | off
hints_pos=bottom     ; bottom | top
hints_max=9          ; entries in the list, 3 to 14
deadzone=0.18        ; left stick dead zone, 0 to 0.9
curve=2              ; left stick response: 1 linear, 2 gentle start, 3 gentler
cursor_speed=1000    ; px per second at a full push on an 800 pixel tall window; scales with the height
precision=0.25       ; speed fraction while a button mapped to slow is held
pan_deadzone=0.15
pan_curve=1.5
pan_glide_ms=180     ; used while camera.glide is on
btn_a=left_click     ; one line per button, see below
```

Buttons: `a b x y back guide start ls rs lb rb up down left right misc paddle1 paddle2 paddle3 paddle4
touchpad lt rt` (`ls` and `rs` are the stick clicks, `up down left right` the D-pad; the Deck's back
grips arrive as `paddle1..4` when Steam Input maps them).

Actions: `left_click`, `right_click`, `cancel`, `slow`, `speed_up`, `speed_down`, `zoom_in`,
`zoom_out`, `none`, or any key action id of Options > Controls (`pause`, `rotate_left`,
`clear_tool`, `toggle_names`, `next_shape`, `clubhouse`, `course_report`, `opt_page`, `tool_path`, ...).
Hotkey actions only work on the course view, never inside a dialog or text entry.

Example: Y opens the clubhouse view, the right bumper puts the tool away:

```
[controller]
btn_y=clubhouse
btn_rb=clear_tool
```

## Interface size on a handheld screen

`display.ui_scale=auto` now picks 1.25 on a screen 840 lines tall or less (the Deck's 1280x800 was 1.0,
a 12 pixel label on a 7 inch panel; the Frosted Mint screens were 0.75). `display.ui_scale=deck`
(Options > Graphics > Interface size > Handheld) asks for at least 1.25 on any screen. The
Frosted Mint screens follow through `ui_scale_for_height`; dialogs still shrink to fit the window.

## Testing without a pad

The bridge can inject the SDL events a pad sends (`sgctl bridge ...`):

```
sgctl bridge pad lx=1 ly=0.3 ms=400      # axes lx ly rx ry lt rt, -1..1, held ms, then released (hold=1 keeps them)
sgctl bridge pad button=a                # a b x y lb rb ls rs up down left right start back; state=down|up|tap
sgctl bridge pad_cursor x=1138 y=43      # put the cursor at a window pixel
sgctl bridge pad_state                   # active, cursor, sticks, held buttons, hints visible
```

`port/tests/sgctl/controller.sg` runs them hidden at 1280x800. `bash port/tests/controller_map.sh`
checks the stick mapping and dead zones. `SIMGOLF_NO_CONTROLLER=1` skips the SDL controller subsystem.
