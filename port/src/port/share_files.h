// Course sharing, the file side (Windows): the Shared Courses folder, listing and checking .sgcourse files,
// importing one as a new save, and reading a save with its companion files into a package. No game memory:
// any thread may call these.
#pragma once

#include <stddef.h>
#include <stdint.h>

#include "share/sgcourse.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef struct ShareFileInfo {
  char file[260];
  int ok;
  char err[160];
  ScManifest m;
  uint8_t *png;        // the thumbnail bytes (malloc'd), or NULL
  size_t png_n;
  unsigned size_kb;
  char imported_as[64];
} ShareFileInfo;

// "<user folder>/Shared Courses" (created). 1 ok.
int share_dir(char *out, size_t n);
// "<user folder>/Saved Games". 1 ok.
int share_saves_dir(char *out, size_t n);
// Every .sgcourse in the folder, newest first, each one fully checked. Free with share_list_free.
int share_list(ShareFileInfo **out);
void share_list_free(ShareFileInfo *list, int n);
// Reads and checks one file. 1 ok; err on failure.
int share_read(const char *file, ScPack *pack, ScManifest *m, char *err, size_t errn);
// Installs the package as a new save "<name>.sve" (+ companions + marker) in Saved Games. Never replaces an existing
// file: a taken name gets " (2)", " (3)" ... Fills saved_name with the name shown in Load Game.
int share_import(const char *file, char *saved_name, size_t n, char *err, size_t errn);
// Reads Saved Games\<base>.sve and each companion into the package as course/course.sve[.suffix].
int share_collect_save(const char *base, ScPack *pack, char *err, size_t errn);
// Deletes Saved Games\<base>.sve and its companions (the export scratch copy).
void share_remove_save(const char *base);
// Writes the package as "<Shared Courses>/<stem>.sgcourse" (a taken name gets " (2)" ...). out: the full path.
int share_write_package(const ScPack *pack, const char *stem, char *out, size_t outn, char *err, size_t errn);
// 1 when "<save>.shared.json" exists next to the save (an imported course).
int share_is_imported_save(const char *save_path);
// Opens the folder in Explorer (not in automated runs). 1 if opened.
int share_open_folder(const char *path, const char *select_file);

#ifdef __cplusplus
}
#endif
