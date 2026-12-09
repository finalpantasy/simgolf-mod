// Unit tests of the mod index and installer (mod browser): index parsing, sha256, URL rules,
// zip name safety and path traversal, install / update / uninstall, and the shipped index.
// Usage: modrepo_tests <repo root> <scratch dir>
#include <direct.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <windows.h>

#include "mods/modrepo.h"
#include "zlib/zlib.h"

static int checks, fails;
#define CHECK(x, msg) do { checks++; if (!(x)) { fails++; printf("FAIL line %d: %s\n", __LINE__, msg); } } while (0)

static char g_scratch[400];

static int exists(const char *p) { return GetFileAttributesA(p) != INVALID_FILE_ATTRIBUTES; }
static void put(const char *path, const char *text) { FILE *f = fopen(path, "wb"); if (f) { fputs(text, f); fclose(f); } }
static void dir(const char *p) { _mkdir(p); }

static unsigned char *slurp(const char *p, size_t *n) {
  FILE *f = fopen(p, "rb");
  if (!f) return NULL;
  fseek(f, 0, SEEK_END);
  long l = ftell(f);
  fseek(f, 0, SEEK_SET);
  unsigned char *b = (unsigned char *)malloc((size_t)l + 1);
  *n = fread(b, 1, (size_t)l, f);
  fclose(f);
  return b;
}

// ---- a tiny zip writer (stored entries) for the hostile archives
typedef struct { unsigned char *d; size_t n, cap; unsigned cd_n; unsigned char *cd; size_t cdn, cdcap; } Zw;
static void zb(unsigned char **d, size_t *n, size_t *cap, const void *s, size_t l) {
  if (*n + l > *cap) { *cap = (*n + l) * 2 + 256; *d = (unsigned char *)realloc(*d, *cap); }
  memcpy(*d + *n, s, l); *n += l;
}
static void w16(unsigned char **d, size_t *n, size_t *cap, unsigned v) { unsigned char b[2] = {(unsigned char)v, (unsigned char)(v >> 8)}; zb(d, n, cap, b, 2); }
static void w32(unsigned char **d, size_t *n, size_t *cap, uint32_t v) { w16(d, n, cap, v & 0xFFFF); w16(d, n, cap, v >> 16); }
// flags / madeby / attr let a test forge encryption and symlinks; badcrc breaks the checksum
static void zadd(Zw *z, const char *name, const char *data, unsigned flags, unsigned madeby, uint32_t attr, int badcrc) {
  size_t dl = strlen(data), nl = strlen(name), off = z->n;
  uint32_t crc = (uint32_t)crc32(0, (const Bytef *)data, (uInt)dl) ^ (badcrc ? 1u : 0u);
  w32(&z->d, &z->n, &z->cap, 0x04034b50); w16(&z->d, &z->n, &z->cap, 20); w16(&z->d, &z->n, &z->cap, flags); w16(&z->d, &z->n, &z->cap, 0);
  w16(&z->d, &z->n, &z->cap, 0); w16(&z->d, &z->n, &z->cap, 0x21); w32(&z->d, &z->n, &z->cap, crc); w32(&z->d, &z->n, &z->cap, (uint32_t)dl);
  w32(&z->d, &z->n, &z->cap, (uint32_t)dl); w16(&z->d, &z->n, &z->cap, (unsigned)nl); w16(&z->d, &z->n, &z->cap, 0);
  zb(&z->d, &z->n, &z->cap, name, nl); zb(&z->d, &z->n, &z->cap, data, dl);
  unsigned char **c = &z->cd; size_t *cn = &z->cdn, *cc = &z->cdcap;
  w32(c, cn, cc, 0x02014b50); w16(c, cn, cc, madeby << 8 | 20); w16(c, cn, cc, 20); w16(c, cn, cc, flags); w16(c, cn, cc, 0);
  w16(c, cn, cc, 0); w16(c, cn, cc, 0x21); w32(c, cn, cc, crc); w32(c, cn, cc, (uint32_t)dl); w32(c, cn, cc, (uint32_t)dl);
  w16(c, cn, cc, (unsigned)nl); w16(c, cn, cc, 0); w16(c, cn, cc, 0); w16(c, cn, cc, 0); w16(c, cn, cc, 0); w32(c, cn, cc, attr);
  w32(c, cn, cc, (uint32_t)off); zb(c, cn, cc, name, nl);
  z->cd_n++;
}
static void zfinish(Zw *z) {
  size_t cdoff = z->n;
  zb(&z->d, &z->n, &z->cap, z->cd, z->cdn);
  w32(&z->d, &z->n, &z->cap, 0x06054b50); w16(&z->d, &z->n, &z->cap, 0); w16(&z->d, &z->n, &z->cap, 0);
  w16(&z->d, &z->n, &z->cap, z->cd_n); w16(&z->d, &z->n, &z->cap, z->cd_n); w32(&z->d, &z->n, &z->cap, (uint32_t)z->cdn);
  w32(&z->d, &z->n, &z->cap, (uint32_t)cdoff); w16(&z->d, &z->n, &z->cap, 0);
}
static void zfree(Zw *z) { free(z->d); free(z->cd); memset(z, 0, sizeof *z); }

static const char *TOML = "id = \"evil\"\nname = \"Evil\"\nversion = \"1.0.0\"\nauthors = [\"x\"]\ndescription = \"d\"\nplatform = \"^1.0\"\ngame = \">=1.2.0\"\n";

static RepoMod entry_for(const char *id, const unsigned char *z, size_t n) {
  RepoMod m;
  memset(&m, 0, sizeof m);
  snprintf(m.id, sizeof m.id, "%s", id);
  snprintf(m.name, sizeof m.name, "%s", id);
  snprintf(m.version, sizeof m.version, "1.0.0");
  m.size = (long long)n;
  modrepo_sha256_hex(z, n, m.sha256);
  return m;
}

static void test_sha(void) {
  char h[65];
  modrepo_sha256_hex("", 0, h);
  CHECK(!strcmp(h, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"), "sha256 of empty");
  modrepo_sha256_hex("abc", 3, h);
  CHECK(!strcmp(h, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"), "sha256 of abc");
  modrepo_sha256_hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq", 56, h);
  CHECK(!strcmp(h, "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"), "sha256 two-block vector");
  char *big = (char *)malloc(1000000);
  memset(big, 'a', 1000000);
  modrepo_sha256_hex(big, 1000000, h);
  CHECK(!strcmp(h, "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0"), "sha256 of a million a");
  free(big);
}

static void test_urls(void) {
  CHECK(modrepo_url_ok("https://raw.githubusercontent.com/a/b.zip", 0), "https ok");
  CHECK(!modrepo_url_ok("http://example.com/a.zip", 0), "http refused");
  CHECK(!modrepo_url_ok("file:///C:/x.zip", 0), "file refused by default");
  CHECK(!modrepo_url_ok("ftp://example.com/a.zip", 0), "ftp refused");
  CHECK(!modrepo_url_ok("javascript:alert(1)", 1), "javascript refused even in test mode");
  CHECK(!modrepo_url_ok("https://", 0), "empty host refused");
  CHECK(!modrepo_url_ok("https://a b/c", 0), "space refused");
  CHECK(!modrepo_url_ok("https://a\\b", 0), "backslash refused");
  CHECK(modrepo_url_ok("file:///C:/x.zip", 1), "file ok in test mode");
  CHECK(modrepo_url_ok("http://127.0.0.1:8000/a.zip", 1), "loopback http ok in test mode");
  CHECK(!modrepo_url_ok("http://127.0.0.1.evil.com/a.zip", 1), "lookalike host refused");
  CHECK(!modrepo_url_ok("http://example.com/a.zip", 1), "remote http refused even in test mode");
  char o[600];
  CHECK(modrepo_resolve_url("https://h/x/index.json", "pk/a.zip", o, sizeof o) && !strcmp(o, "https://h/x/pk/a.zip"), "relative url");
  CHECK(modrepo_resolve_url("https://h/x/index.json", "/pk/a.zip", o, sizeof o) && !strcmp(o, "https://h/pk/a.zip"), "origin-relative url");
  CHECK(modrepo_resolve_url("https://h/x/index.json", "https://o/a.zip", o, sizeof o) && !strcmp(o, "https://o/a.zip"), "absolute url kept");
  CHECK(modrepo_game_ok("0.1.43", "0.1.40") && !modrepo_game_ok("0.1.43", "0.2.0") && modrepo_game_ok("dev", "9.0.0") && modrepo_game_ok("0.1.1", ""), "min game version");
  CHECK(modrepo_version_cmp("1.2.0", "1.10.0") < 0 && modrepo_version_cmp("2.0.0", "2.0.0") == 0 && modrepo_version_cmp("1.0.1", "1.0.0") > 0, "version order");
}

static const char *ENTRY = "{\"id\":\"%s\",\"name\":\"N\",\"author\":\"a\",\"version\":\"1.0.0\",\"description\":\"d\",\"download_url\":\"%s\","
                           "\"sha256\":\"%s\",\"size\":%s,\"min_game_version\":\"0.1.40\",\"screenshot_url\":\"%s\"}";
static const char *SHA = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

static void test_parse(void) {
  char buf[4000], e[600], err[200];
  RepoIndex x;
  snprintf(e, sizeof e, ENTRY, "good_mod", "https://h/a.zip", SHA, "100", "https://h/a.png");
  snprintf(buf, sizeof buf, "{\"format\":1,\"mods\":[%s]}", e);
  CHECK(modrepo_parse(buf, NULL, 0, &x, err, sizeof err) && x.n == 1 && x.skipped == 0, "good index parses");
  CHECK(x.n == 1 && !strcmp(x.mods[0].id, "good_mod") && x.mods[0].size == 100 && !strcmp(x.mods[0].screenshot, "https://h/a.png") && !strcmp(x.mods[0].min_game, "0.1.40"), "fields read");
  modrepo_free(&x);
  snprintf(buf, sizeof buf, "[%s]", e);
  CHECK(modrepo_parse(buf, NULL, 0, &x, err, sizeof err) && x.n == 1, "bare array accepted");
  modrepo_free(&x);
  // every kind of bad entry is dropped, the good one stays
  const char *bad[][5] = {
      {"../evil", "https://h/a.zip", SHA, "100", ""},           // path in id
      {"UPPER", "https://h/a.zip", SHA, "100", ""},             // not lowercase
      {"a.b", "https://h/a.zip", SHA, "100", ""},               // dot
      {"no_https", "http://h/a.zip", SHA, "100", ""},           // http
      {"file_url", "file:///C:/a.zip", SHA, "100", ""},         // file in production
      {"no_sha", "https://h/a.zip", "", "100", ""},             // sha missing
      {"short_sha", "https://h/a.zip", "abcd", "100", ""},     // sha short
      {"zero_size", "https://h/a.zip", SHA, "0", ""},           // size
      {"huge_size", "https://h/a.zip", SHA, "99999999999", ""}, // size
      {"good_mod", "https://h/b.zip", SHA, "100", ""},          // duplicate of the good one
  };
  char list[3800] = "";
  strcat(list, e);
  for (size_t i = 0; i < sizeof bad / sizeof bad[0]; i++) {
    char t[600];
    snprintf(t, sizeof t, ENTRY, bad[i][0], bad[i][1], bad[i][2], bad[i][3], bad[i][4]);
    strcat(list, ",");
    strcat(list, t);
  }
  snprintf(buf, sizeof buf, "{\"format\":1,\"mods\":[%s,3,\"x\"]}", list);
  CHECK(modrepo_parse(buf, NULL, 0, &x, err, sizeof err), "mixed index parses");
  CHECK(x.n == 1 && x.skipped == 12, "bad entries dropped");
  printf("  (first skip: %s)\n", x.skipped_note);
  modrepo_free(&x);
  // a http screenshot is dropped but the mod stays
  snprintf(e, sizeof e, ENTRY, "shot", "https://h/a.zip", SHA, "100", "http://h/a.png");
  snprintf(buf, sizeof buf, "{\"mods\":[%s]}", e);
  CHECK(modrepo_parse(buf, NULL, 0, &x, err, sizeof err) && x.n == 1 && !x.mods[0].screenshot[0], "insecure screenshot dropped");
  modrepo_free(&x);
  // relative url + local test mode
  snprintf(e, sizeof e, ENTRY, "rel", "pk/a.zip", SHA, "100", "");
  snprintf(buf, sizeof buf, "{\"mods\":[%s]}", e);
  CHECK(modrepo_parse(buf, "file:///C:/t/index.json", 1, &x, err, sizeof err) && x.n == 1 && !strcmp(x.mods[0].url, "file:///C:/t/pk/a.zip"), "relative url resolved in test mode");
  modrepo_free(&x);
  CHECK(modrepo_parse(buf, "file:///C:/t/index.json", 0, &x, err, sizeof err) && x.n == 0 && x.skipped == 1, "same entry dropped in production");
  modrepo_free(&x);
  {
    char bom[4200], e3[600];
    snprintf(e3, sizeof e3, ENTRY, "bom_mod", "https://h/a.zip", SHA, "100", "");
    snprintf(bom, sizeof bom, "﻿{\"mods\":[%s]}", e3);
    CHECK(modrepo_parse(bom, NULL, 0, &x, err, sizeof err) && x.n == 1, "a byte order mark is skipped");
    modrepo_free(&x);
  }
  CHECK(!modrepo_parse("{\"format\":2,\"mods\":[]}", NULL, 0, &x, err, sizeof err), "newer format refused");
  CHECK(!modrepo_parse("{not json", NULL, 0, &x, err, sizeof err) && err[0], "malformed json refused");
  CHECK(!modrepo_parse("{\"format\":1}", NULL, 0, &x, err, sizeof err), "no mods list refused");
}

static void test_names(void) {
  const char *good[] = {"mod.toml", "id/mod.toml", "id/data/a.json", "id/", "a b/c.txt", "A/B/c.D"};
  const char *bad[] = {"../x", "a/../x", "a/..", "/abs", "\\abs", "C:/x", "a/C:x", "a:b", "..\\x", "a/./b", "a//b", "con", "a/NUL.txt", "COM1", "lpt9.x",
                       "a./b", "a /b", "a<b", "a|b", "a\x01"};
  for (size_t i = 0; i < sizeof good / sizeof *good; i++) CHECK(modrepo_zip_name_ok(good[i]), good[i]);
  for (size_t i = 0; i < sizeof bad / sizeof *bad; i++) CHECK(!modrepo_zip_name_ok(bad[i]), bad[i]);
  CHECK(!modrepo_zip_name_ok(""), "empty name");
}

static void sub(char *out, size_t n, const char *name) { snprintf(out, n, "%s/%s", g_scratch, name); }

static void test_unzip(void) {
  char d[500], outside[500], err[300];
  Zw z;
  // Normal archive, wrapper folder
  sub(d, sizeof d, "u_ok");
  memset(&z, 0, sizeof z);
  zadd(&z, "evil/", "", 0, 0, 0, 0);
  zadd(&z, "evil/mod.toml", TOML, 0, 0, 0, 0);
  zadd(&z, "evil/data/a.json", "{}", 0, 0, 0, 0);
  zfinish(&z);
  char p[600];
  CHECK(modrepo_unzip(z.d, z.n, "evil", d, err, sizeof err), "wrapper layout unpacks");
  snprintf(p, sizeof p, "%s/mod.toml", d);
  CHECK(exists(p), "mod.toml at the folder top");
  snprintf(p, sizeof p, "%s/data/a.json", d);
  CHECK(exists(p), "nested file written");
  zfree(&z);
  // root layout
  sub(d, sizeof d, "u_root");
  zadd(&z, "mod.toml", TOML, 0, 0, 0, 0);
  zfinish(&z);
  CHECK(modrepo_unzip(z.d, z.n, "evil", d, err, sizeof err), "root layout unpacks");
  zfree(&z);
  // hostile names: each must fail, and nothing may appear outside the target
  sub(outside, sizeof outside, "pwned.txt");
  const char *hostile[] = {"../pwned.txt", "evil/../../pwned.txt", "evil/../../../pwned.txt", "..\\pwned.txt", "evil\\..\\..\\pwned.txt", "/pwned.txt",
                           "C:/pwned.txt", "evil/C:/pwned.txt", "evil/mod.toml:stream", "evil/CON", "evil/aux.txt", "evil/a\x01"};
  for (size_t i = 0; i < sizeof hostile / sizeof *hostile; i++) {
    char dd[500];
    snprintf(dd, sizeof dd, "%s/h%u/mod", g_scratch, (unsigned)i);
    memset(&z, 0, sizeof z);
    zadd(&z, "evil/mod.toml", TOML, 0, 0, 0, 0);
    zadd(&z, hostile[i], "owned", 0, 0, 0, 0);
    zfinish(&z);
    err[0] = 0;
    CHECK(!modrepo_unzip(z.d, z.n, "evil", dd, err, sizeof err), hostile[i]);
    CHECK(err[0] != 0, "error text given");
    zfree(&z);
  }
  CHECK(!exists(outside), "no file escaped to the parent folder");
  {
    char up[500];
    snprintf(up, sizeof up, "%s/../pwned.txt", g_scratch);
    CHECK(!exists(up), "no file escaped two levels up");
  }
  // other refusals
  struct { const char *what; unsigned flags, madeby; uint32_t attr; int badcrc; } more[] = {
      {"encrypted", 1, 0, 0, 0}, {"symlink", 0, 3, 0xA1FF0000u, 0}, {"bad crc", 0, 0, 0, 1}};
  for (int i = 0; i < 3; i++) {
    memset(&z, 0, sizeof z);
    zadd(&z, "evil/mod.toml", TOML, 0, 0, 0, 0);
    zadd(&z, "evil/x.txt", "data", more[i].flags, more[i].madeby, more[i].attr, more[i].badcrc);
    zfinish(&z);
    sub(d, sizeof d, "u_more");
    CHECK(!modrepo_unzip(z.d, z.n, "evil", d, err, sizeof err), more[i].what);
    zfree(&z);
  }
  memset(&z, 0, sizeof z);   // wrong wrapper folder and no top-level mod.toml
  zadd(&z, "other-1.0/mod.toml", TOML, 0, 0, 0, 0);
  zfinish(&z);
  CHECK(!modrepo_unzip(z.d, z.n, "evil", d, err, sizeof err), "wrong wrapper folder refused");
  zfree(&z);
  memset(&z, 0, sizeof z);   // reserved marker name
  zadd(&z, "evil/mod.toml", TOML, 0, 0, 0, 0);
  zadd(&z, "evil/.modrepo", "id=x", 0, 0, 0, 0);
  zfinish(&z);
  CHECK(!modrepo_unzip(z.d, z.n, "evil", d, err, sizeof err), "reserved marker refused");
  zfree(&z);
  CHECK(!modrepo_unzip((const unsigned char *)"PK nonsense not a zip file at all", 33, "evil", d, err, sizeof err), "garbage refused");
  CHECK(!modrepo_unzip((const unsigned char *)"", 0, "evil", d, err, sizeof err), "empty refused");
  // truncated real archive
  memset(&z, 0, sizeof z);
  zadd(&z, "evil/mod.toml", TOML, 0, 0, 0, 0);
  zfinish(&z);
  CHECK(!modrepo_unzip(z.d, z.n - 10, "evil", d, err, sizeof err), "truncated zip refused");
  zfree(&z);
}

static void test_install(const char *root) {
  char mods[500], err[300], p[700];
  sub(mods, sizeof mods, "mods");
  dir(mods);
  // forged archive through the install path
  Zw z;
  memset(&z, 0, sizeof z);
  zadd(&z, "evil/mod.toml", TOML, 0, 0, 0, 0);
  zadd(&z, "evil/data/a.json", "{}", 0, 0, 0, 0);
  zfinish(&z);
  RepoMod m = entry_for("evil", z.d, z.n);
  // sha mismatch
  RepoMod wrong = m;
  wrong.sha256[0] = wrong.sha256[0] == '0' ? '1' : '0';
  CHECK(!modrepo_install(mods, &wrong, z.d, z.n, err, sizeof err), "sha mismatch refused");
  CHECK(strstr(err, "checksum") != NULL, "sha mismatch says checksum");
  snprintf(p, sizeof p, "%s/evil", mods);
  CHECK(!exists(p), "sha mismatch leaves no folder");
  snprintf(p, sizeof p, "%s/.mb-new-evil", mods);
  CHECK(!exists(p), "sha mismatch leaves no staging folder");
  // size mismatch
  RepoMod big = m;
  big.size += 1;
  CHECK(!modrepo_install(mods, &big, z.d, z.n, err, sizeof err), "size mismatch refused");
  // no sha at all
  RepoMod nosha = m;
  nosha.sha256[0] = 0;
  CHECK(!modrepo_install(mods, &nosha, z.d, z.n, err, sizeof err), "missing sha refused");
  // good install
  CHECK(modrepo_install(mods, &m, z.d, z.n, err, sizeof err), "install ok");
  char ver[24];
  CHECK(modrepo_installed(mods, "evil", ver, sizeof ver) && !strcmp(ver, "1.0.0"), "installed marker with version");
  snprintf(p, sizeof p, "%s/evil/data/a.json", mods);
  CHECK(exists(p), "files in mods/<id>");
  // update replaces
  RepoMod m2 = m;
  snprintf(m2.version, sizeof m2.version, "1.1.0");
  CHECK(modrepo_install(mods, &m2, z.d, z.n, err, sizeof err), "update ok");
  CHECK(modrepo_installed(mods, "evil", ver, sizeof ver) && !strcmp(ver, "1.1.0"), "marker updated");
  snprintf(p, sizeof p, "%s/.mb-old-evil", mods);
  CHECK(!exists(p), "old copy removed after update");
  CHECK(modrepo_uninstall(mods, "evil", err, sizeof err), "uninstall ok");
  snprintf(p, sizeof p, "%s/evil", mods);
  CHECK(!exists(p), "folder gone");
  // never overwrite a folder the browser did not make
  dir(p);
  snprintf(p, sizeof p, "%s/evil/mod.toml", mods);
  put(p, "mine");
  CHECK(!modrepo_install(mods, &m, z.d, z.n, err, sizeof err), "foreign folder not overwritten");
  size_t n;
  unsigned char *kept = slurp(p, &n);
  CHECK(kept && n == 4 && !memcmp(kept, "mine", 4), "foreign file untouched");
  free(kept);
  CHECK(!modrepo_uninstall(mods, "evil", err, sizeof err), "browser will not delete a hand-made mod");
  CHECK(exists(p), "hand-made mod still there");
  CHECK(!modrepo_uninstall(mods, "../mods", err, sizeof err), "uninstall refuses a path as id");
  zfree(&z);
  // id in mod.toml must match the index id
  memset(&z, 0, sizeof z);
  zadd(&z, "other/mod.toml", TOML, 0, 0, 0, 0);   // id inside is "evil"
  zfinish(&z);
  RepoMod o = entry_for("other", z.d, z.n);
  CHECK(!modrepo_install(mods, &o, z.d, z.n, err, sizeof err), "id mismatch refused");
  snprintf(p, sizeof p, "%s/other", mods);
  CHECK(!exists(p), "id mismatch leaves nothing");
  zfree(&z);
  // an id with a path in it never reaches the disk
  RepoMod pathy = m;
  snprintf(pathy.id, sizeof pathy.id, "../escape");
  CHECK(!modrepo_install(mods, &pathy, (const unsigned char *)"x", 1, err, sizeof err), "path id refused");

  // the shipped index and its zips: sizes and checksums must match, and each installs
  char idx[700];
  snprintf(idx, sizeof idx, "%s/mods/index.json", root);
  size_t tn;
  unsigned char *text = slurp(idx, &tn);
  CHECK(text != NULL, "shipped mods/index.json is readable");
  if (text) {
    text[tn] = 0;
    RepoIndex x;
    CHECK(modrepo_parse((const char *)text, NULL, 0, &x, err, sizeof err), "shipped index parses");
    CHECK(x.n >= 1 && x.skipped == 0, "shipped index has no invalid entries");
    for (int i = 0; i < x.n; i++) {
      const char *slash = strrchr(x.mods[i].url, '/');
      snprintf(p, sizeof p, "%s/mods/index-packages/%s", root, slash + 1);
      size_t zn;
      unsigned char *zip = slurp(p, &zn);
      CHECK(zip != NULL, x.mods[i].id);
      if (!zip) continue;
      CHECK((long long)zn == x.mods[i].size, "shipped zip size matches the index");
      char h[65];
      modrepo_sha256_hex(zip, zn, h);
      CHECK(!strcmp(h, x.mods[i].sha256), "shipped zip sha256 matches the index");
      CHECK(modrepo_install(mods, &x.mods[i], zip, zn, err, sizeof err), "shipped mod installs (deflate)");
      if (!modrepo_installed(mods, x.mods[i].id, ver, sizeof ver)) CHECK(0, "shipped mod marked installed");
      CHECK(modrepo_uninstall(mods, x.mods[i].id, err, sizeof err), "shipped mod uninstalls");
      free(zip);
    }
    modrepo_free(&x);
    free(text);
  }
}

int main(int argc, char **argv) {
  if (argc < 3) {
    printf("usage: modrepo_tests <repo root> <scratch dir>\n");
    return 2;
  }
  snprintf(g_scratch, sizeof g_scratch, "%s", argv[2]);
  modrepo_rmtree(g_scratch);
  dir(g_scratch);
  test_sha();
  test_urls();
  test_parse();
  test_names();
  test_unzip();
  test_install(argv[1]);
  printf("modrepo_tests: %d checks, %d failed\n", checks, fails);
  return fails ? 1 : 0;
}
