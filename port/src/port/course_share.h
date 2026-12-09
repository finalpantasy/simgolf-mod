// Course sharing, the game side (game thread only): reads the running course, saves it and writes the .sgcourse.
#pragma once

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define CS_THUMB_W 400
#define CS_THUMB_H 200

typedef struct CourseLive {
  int ok, holes, par, width, height;
  char name[64], site[48], region[24];
  uint8_t rgb[CS_THUMB_W * CS_THUMB_H * 3];
} CourseLive;

// What the running course looks like and what would be shared. ok = 0 when no course is open.
void course_share_live(CourseLive *out);
// Saves the course, packs it and writes "Shared Courses/<name>.sgcourse". 1 ok; msg is the full path, else the reason.
int course_share_export(const char *name, const char *designer, char *msg, size_t n);
// After a save has been loaded: an imported (shared) course opens as a sandbox visit. save_path: the .sve that was read.
void course_share_loaded(const char *save_path);

#ifdef __cplusplus
}
#endif
