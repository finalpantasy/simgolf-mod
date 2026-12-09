#pragma once
#include <stdint.h>
// Golfer clothing colors: a full 24-bit RGB choice for shirt, pants and hat per
// roster profile (picked on the golfer's profile page, saved next to the .sve),
// plus deterministic generated outfits for golfers nobody has customised.
enum { CLOTHING_SHIRT, CLOTHING_PANTS, CLOTHING_HAT, CLOTHING_PARTS };
// compose flags for clothing_rgb_tint
enum { CLOTHING_GENERATED = 1, CLOTHING_HAT_FOLLOWS_SHIRT = 2 };
#define CLOTHING_MAX_PROFILES 129
int clothing_rgb_enabled(void);                 // the picker (appearance.rgb_picker, default on)
int clothing_variety_enabled(void);             // generated outfits (appearance.golfer_variety, default on)
int clothing_rgb_get(int profile, int part, uint32_t *rgb);   // 1 when the player chose a color
int clothing_rgb_set(int profile, int part, uint32_t rgb, int enabled);
int clothing_rgb_tint(int profile, uint8_t *palette, int flags);
// The generated outfit for a profile (pure function of the profile number).
uint32_t clothing_generated(int profile, int part);
// Save files: reset and restore on load, write the companion after a save.
void clothing_save_field(int fd, int reading);
void clothing_written(const char *path);
void clothing_reset(void);
// Keep relative fabric shading; leave all other palette ranges untouched.
static inline void clothing_rgb_ramp(uint8_t *ramp, uint32_t rgb) {
  unsigned peak = 1;
  for (int i=0;i<20;i++) {
    unsigned light=54u*ramp[i*3]+183u*ramp[i*3+1]+19u*ramp[i*3+2];
    if(light>peak)peak=light;
  }
  for (int i=0;i<20;i++) {
    unsigned light=54u*ramp[i*3]+183u*ramp[i*3+1]+19u*ramp[i*3+2];
    for(int c=0;c<3;c++)ramp[i*3+c]=(uint8_t)((((rgb>>(16-c*8))&255u)*light+peak/2)/peak);
  }
}
