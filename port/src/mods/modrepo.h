// Mod index and installer (mod browser, first version). Plain C, no game code and no network: the
// presenter (port/modbrowser.c) downloads the index and the zips, this file decides what they may do.
//
//   index    mods/index.json in the repo (docs/modding/SHARING.md, "Publishing to the index"):
//            {"format":1,"mods":[{id,name,author,version,description,download_url,sha256,size,
//             min_game_version,screenshot_url}]}  (a bare JSON array of mods is accepted too)
//   safety   only https URLs (file: and loopback http only when the test switch allows them), a sha256
//            and a size are required, the zip is checked against both before anything is written, every
//            zip entry name is validated (no "..", drive letters, absolute paths, reserved names,
//            symlinks), and every file lands inside mods/<id> and nowhere else.
//   layout   zip: either "<id>/mod.toml ..." (the SHARING.md layout) or "mod.toml ..." at the root.
//            Installed into mods/<id> with a small marker file (.modrepo) so Uninstall only ever
//            removes what the browser installed.
#ifndef SIMGOLF_MODREPO_H
#define SIMGOLF_MODREPO_H

#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

#define MODREPO_MAX_MODS 256
#define MODREPO_MAX_ZIP (64 * 1024 * 1024)     // largest download accepted
#define MODREPO_MAX_FILE (32 * 1024 * 1024)    // largest single file inside a zip
#define MODREPO_MAX_TOTAL (128 * 1024 * 1024)  // largest unpacked size of one mod
#define MODREPO_MAX_ENTRIES 4000

typedef struct {
  char id[48];
  char name[96];
  char author[48];
  char version[24];
  char description[400];
  char url[512];          // absolute, already checked
  char sha256[65];        // lowercase hex
  char min_game[24];      // "" = any
  char screenshot[512];   // "" = none; absolute https (or local in test mode)
  long long size;         // bytes of the zip
} RepoMod;

typedef struct {
  RepoMod *mods;
  int n;
  int skipped;            // entries dropped for being invalid
  char skipped_note[200]; // the first reason, for the log
} RepoIndex;

// 1 when url may be fetched: https://host/..., or with allow_local also file:///... and
// http://127.0.0.1, http://localhost, http://[::1].
int modrepo_url_ok(const char *url, int allow_local);
// Joins a relative download_url to the index URL ("a/b.zip" against "https://h/x/index.json").
// An absolute url (has a scheme) is copied as is. 1 ok.
int modrepo_resolve_url(const char *base, const char *rel, char *out, size_t n);
// Lowercase ids: [a-z0-9][a-z0-9_-]{0,46}
int modrepo_id_ok(const char *id);

// Parses the index text. Invalid entries are skipped (counted); the list itself must parse.
// base_url resolves relative URLs (may be NULL). 1 ok, 0 with err.
int modrepo_parse(const char *text, const char *base_url, int allow_local, RepoIndex *out, char *err, size_t en);
void modrepo_free(RepoIndex *x);
const RepoMod *modrepo_find(const RepoIndex *x, const char *id);

// SimGolf Remastered version check: 1 when game_version satisfies min ("" or NULL = always). A
// "dev" build satisfies everything.
int modrepo_game_ok(const char *game_version, const char *min);
// -1 a older, 0 equal, 1 a newer (semver; unparsable text counts as 0.0.0).
int modrepo_version_cmp(const char *a, const char *b);

void modrepo_sha256_hex(const void *data, size_t n, char out[65]);

// A zip entry name that is safe to create under a folder: relative, no "..", no drive or stream
// colon, no control characters, no reserved device names. 1 ok. A trailing '/' (folder entry) is fine.
int modrepo_zip_name_ok(const char *name);

// Unpacks zip bytes into dest_dir (created) under the rules above. strip_id: the top folder to
// remove from every name (the SHARING.md layout), or NULL. Nothing is written outside dest_dir.
int modrepo_unzip(const unsigned char *zip, size_t n, const char *strip_id, const char *dest_dir, char *err, size_t en);

// Checks size and sha256 of the downloaded bytes against the entry, unpacks into a staging folder,
// checks mod.toml has the entry's id, then swaps it in as mods_dir/<id> (an earlier browser install of
// the same id is replaced; a folder the browser did not install is never touched). 1 ok.
int modrepo_install(const char *mods_dir, const RepoMod *m, const unsigned char *zip, size_t n, char *err, size_t en);
// Removes mods_dir/<id> when the browser installed it (marker present). 1 ok.
int modrepo_uninstall(const char *mods_dir, const char *id, char *err, size_t en);
// 1 when mods_dir/<id> carries the browser's marker; version gets the version it installed.
int modrepo_installed(const char *mods_dir, const char *id, char *version, size_t vn);

// Removes a folder tree (never follows links). 1 ok. Exposed for the tests.
int modrepo_rmtree(const char *dir);

#ifdef __cplusplus
}
#endif
#endif  // SIMGOLF_MODREPO_H
