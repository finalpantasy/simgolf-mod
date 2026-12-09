// Course sharing core (.sgcourse files). Plain C with no game, SDL or OS code, so the
// unit tests (tests/native/test_sgcourse.c) and the game use the same code.
//
// A .sgcourse file is an ordinary zip (stored or deflate when read, stored when written):
//   manifest.json            what the course is, plus the size and SHA-256 of every other file
//   thumbnail.png            overview picture (optional, at most 2048 x 2048)
//   course/course.sve        the course save
//   course/course.sve.<ext>  its companion files (.mods.toml, .clothing.txt, ...)
// Nothing else is accepted. Import checks the zip, every name, every size and every hash
// before a single byte is written to the player's folder.
#ifndef SIMGOLF_SGCOURSE_H
#define SIMGOLF_SGCOURSE_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define SC_FORMAT 1
#define SC_MAX_FILES 24
#define SC_MAX_PACKAGE (24u << 20)   // the .sgcourse file itself
#define SC_MAX_ENTRY (16u << 20)     // one unpacked file
#define SC_MAX_TOTAL (40u << 20)     // all unpacked files together

typedef struct ScFile {
  char path[96];
  uint8_t *data;
  uint32_t size;
} ScFile;

typedef struct ScPack {
  ScFile f[SC_MAX_FILES];
  int n;
} ScPack;

void sc_pack_free(ScPack *p);
int sc_pack_add(ScPack *p, const char *path, const void *data, uint32_t size);   // copies; 1 ok
const ScFile *sc_pack_find(const ScPack *p, const char *path);

// ---- hashes
void sc_sha256_hex(const void *data, size_t n, char out[65]);
uint32_t sc_crc32(uint32_t crc, const void *data, size_t n);

// ---- zip (stored on write; stored and deflate on read)
int sc_zip_pack(const ScPack *p, uint8_t **out, size_t *outn);   // malloc'd; 1 ok
// Parses and checks a zip held in memory. Rejects: bad or truncated structure, zip64, encryption,
// split archives, more than SC_MAX_FILES files, sizes over the limits, wrong CRC, duplicate names
// (case-insensitive) and every unsafe name (see sc_path_safe). Directory entries are skipped.
int sc_zip_unpack(const uint8_t *buf, size_t n, ScPack *out, char *err, size_t errn);
// A name that cannot leave the destination folder: no drive, no leading or doubled slash, no
// backslash, no "." or ".." part, no control or reserved characters, no Windows device names.
int sc_path_safe(const char *path);

// ---- manifest
typedef struct ScManifestFile {
  char path[96];
  uint32_t size;
  char sha256[65];
} ScManifestFile;

typedef struct ScManifest {
  int format;
  char name[64];
  char designer[40];
  char site[48];       // the property's own name (a place on the world map)
  char region[24];     // Parkland, Desert, Tropical, Links
  char game_version[24];
  char created[24];    // 2026-12-09T14:03:00Z
  int site_index, holes, par, width, height;
  int nfiles;
  ScManifestFile files[SC_MAX_FILES];
  char content_sha256[65];   // over the sorted "path:size:sha256" lines of `files`
} ScManifest;

// Fills files[] and content_sha256 from every file in the pack except manifest.json.
void sc_manifest_hash(ScManifest *m, const ScPack *p);
char *sc_manifest_json(const ScManifest *m);   // malloc'd text
// Parses and range-checks the text. 1 ok; on failure err says what is wrong.
int sc_manifest_parse(const char *text, size_t n, ScManifest *m, char *err, size_t errn);
// Whole-package check of an unpacked zip: allowed names only, a parsable manifest, every listed file
// present with the right size and hash, no unlisted file, course/course.sve present, a real PNG
// thumbnail if there is one. 1 ok.
int sc_pack_check(const ScPack *p, ScManifest *m, char *err, size_t errn);
// True for the names a package may hold (manifest, thumbnail, course save and companions).
int sc_entry_allowed(const char *path);
// "Name!" -> "Name": letters, digits, space, - _ ( ) ' and . only, trimmed, at most max-1 chars. 1 when
// something is left.
int sc_clean_text(const char *in, char *out, size_t max);
// A file name (no folder) for a course: sc_clean_text plus no trailing dots or spaces and no device names.
int sc_file_stem(const char *in, char *out, size_t max);

// ---- picture
// Terrain thumbnail: tiles[x * height + y] are the game's terrain ids, path[x * height + y] non-zero on a
// path tile; holes are polylines in tile units. Writes RGB (w * h * 3) into rgb.
typedef struct ScHole { int active, n; float x[4], y[4]; } ScHole;
void sc_thumb_render(const uint8_t *tiles, const uint8_t *path, int width, int height, const ScHole *holes, int nholes,
                     uint8_t *rgb, int w, int h);
// RGB -> PNG (fixed-Huffman deflate), malloc'd. 1 ok.
int sc_png_encode(const uint8_t *rgb, int w, int h, uint8_t **out, size_t *outn);
// Reads width and height from a PNG header (checks the signature and IHDR). 1 ok.
int sc_png_size(const uint8_t *data, size_t n, int *w, int *h);
// Decodes an 8-bit RGB or RGBA, non-interlaced PNG into ARGB pixels (malloc'd). NULL for anything else.
uint32_t *sc_png_decode(const uint8_t *data, size_t n, int *w, int *h);

#ifdef __cplusplus
}
#endif
#endif
