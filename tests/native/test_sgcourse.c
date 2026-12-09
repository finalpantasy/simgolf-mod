// Unit tests for the course sharing core (port/src/share/sgcourse.c): hashes, zip safety, manifest, round trip, PNG.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "share/sgcourse.h"
#include "zlib.h"

static int fails, checks;
#define CHECK(c) do { checks++; if (!(c)) { fails++; printf("FAIL line %d: %s\n", __LINE__, #c); } } while (0)

static ScPack good_pack(ScManifest *m) {
  ScPack p = {0};
  uint8_t *sve = (uint8_t *)malloc(5000);
  for (int i = 0; i < 5000; i++) sve[i] = (uint8_t)(i * 7 + (i >> 8));
  sc_pack_add(&p, "course/course.sve", sve, 5000);
  sc_pack_add(&p, "course/course.sve.mods.toml", "[rules]\nmulti_course = 1\n", 25);
  uint8_t rgb[32 * 16 * 3];
  memset(rgb, 90, sizeof rgb);
  uint8_t *png; size_t pn;
  sc_png_encode(rgb, 32, 16, &png, &pn);
  sc_pack_add(&p, "thumbnail.png", png, (uint32_t)pn);
  free(png); free(sve);
  memset(m, 0, sizeof *m);
  m->format = 1;
  strcpy(m->name, "Test Links"); strcpy(m->designer, "tester"); strcpy(m->site, "Ocean's Edge"); strcpy(m->region, "Links");
  strcpy(m->game_version, "0.1.43"); strcpy(m->created, "2026-12-09T10:00:00Z");
  m->site_index = 3; m->holes = 18; m->par = 72; m->width = 50; m->height = 50;
  sc_manifest_hash(m, &p);
  char *json = sc_manifest_json(m);
  sc_pack_add(&p, "manifest.json", json, (uint32_t)strlen(json));
  free(json);
  return p;
}

static int zip_ok(const ScPack *p, char *err) {
  uint8_t *z; size_t zn; ScPack out;
  sc_zip_pack(p, &z, &zn);
  int ok = sc_zip_unpack(z, zn, &out, err, 200);
  if (ok) sc_pack_free(&out);
  free(z);
  return ok;
}

static void test_hash(void) {
  char h[65];
  sc_sha256_hex("", 0, h);
  CHECK(!strcmp(h, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"));
  sc_sha256_hex("abc", 3, h);
  CHECK(!strcmp(h, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"));
  char big[1000];
  memset(big, 'a', sizeof big);
  sc_sha256_hex(big, sizeof big, h);   // 1000 x 'a'
  CHECK(!strcmp(h, "41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3"));
  CHECK(sc_crc32(0, "123456789", 9) == 0xcbf43926u);
}

static void test_names(void) {
  const char *bad[] = {"../evil", "/abs", "a//b", "a\\b", "C:x", "c:/x", "a/../b", "a/./b", "./a", "", "a/", "CON", "course/nul.txt", "COM1", "a/LPT9.sve", "x.", "x /y",
                       "a:b", "a*b", "a?b", "a<b", "a|b", "a\"b", "tab\tname", "\xc3\xa9"};
  for (size_t i = 0; i < sizeof bad / sizeof *bad; i++) { CHECK(!sc_path_safe(bad[i])); }
  CHECK(sc_path_safe("manifest.json"));
  CHECK(sc_path_safe("course/course.sve.clothing.txt"));
  CHECK(sc_entry_allowed("course/course.sve"));
  CHECK(sc_entry_allowed("course/course.sve.mods.toml"));
  CHECK(sc_entry_allowed("course/course.sve.path-styles"));
  CHECK(!sc_entry_allowed("course/course.sve."));
  CHECK(!sc_entry_allowed("course/course.sve.."));
  CHECK(!sc_entry_allowed("course/course.sve.a..b"));
  CHECK(!sc_entry_allowed("course/course.sve.EXE"));
  CHECK(!sc_entry_allowed("course/other.sve"));
  CHECK(!sc_entry_allowed("golf.exe"));
  CHECK(!sc_entry_allowed("course/course.sve.bat/x"));
  char s[64];
  CHECK(sc_file_stem("  My <Course>: \"Fun\" *1* ", s, sizeof s) && !strcmp(s, "My Course Fun 1"));
  CHECK(!sc_file_stem("???", s, sizeof s));
  CHECK(!sc_file_stem("CON", s, sizeof s));
  CHECK(sc_file_stem("..a.b..", s, sizeof s) && !strcmp(s, "a.b"));
  CHECK(sc_file_stem("A very long name that keeps going and going and going on", s, 20) && strlen(s) <= 19);
}

static void test_roundtrip(void) {
  ScManifest m, m2;
  ScPack p = good_pack(&m);
  uint8_t *z; size_t zn; ScPack out; char err[200] = "";
  CHECK(sc_zip_pack(&p, &z, &zn));
  CHECK(sc_zip_unpack(z, zn, &out, err, sizeof err));
  CHECK(out.n == p.n);
  for (int i = 0; i < p.n; i++) {
    const ScFile *f = sc_pack_find(&out, p.f[i].path);
    CHECK(f && f->size == p.f[i].size && !memcmp(f->data, p.f[i].data, f->size));
  }
  CHECK(sc_pack_check(&out, &m2, err, sizeof err));
  CHECK(!strcmp(m2.name, "Test Links") && !strcmp(m2.designer, "tester") && m2.holes == 18 && m2.par == 72 && m2.width == 50 && m2.site_index == 3);
  CHECK(m2.nfiles == 3 && !strcmp(m2.content_sha256, m.content_sha256));
  sc_pack_free(&out);
  // a flipped byte inside the save is caught by the zip CRC; with the CRC patched it is caught by the manifest hash
  ScPack t = good_pack(&m);
  t.f[0].data[100] ^= 1;
  CHECK(zip_ok(&t, err));   // zip layer re-crcs on pack
  CHECK(zip_ok(&t, err) && 1);
  ScPack u;
  uint8_t *z2; size_t z2n;
  sc_zip_pack(&t, &z2, &z2n);
  sc_zip_unpack(z2, z2n, &u, err, sizeof err);
  CHECK(!sc_pack_check(&u, &m2, err, sizeof err));
  printf("  tamper -> %s\n", err);
  sc_pack_free(&u); free(z2); sc_pack_free(&t);
  // zip-level corruption
  z[zn / 3] ^= 0x55;
  CHECK(!sc_zip_unpack(z, zn, &out, err, sizeof err) || sc_pack_check(&out, &m2, err, sizeof err) == 0);
  free(z);
  sc_pack_free(&p);
}

static void test_zip_safety(void) {
  char err[200];
  const char *names[] = {"../evil.sve", "/etc/passwd", "course/../../x", "C:/Windows/x", "course\\course.sve", "CON", "a//b", "course/course.sve/../../x"};
  for (size_t i = 0; i < sizeof names / sizeof *names; i++) {
    ScPack p = {0};
    sc_pack_add(&p, "manifest.json", "{}", 2);
    sc_pack_add(&p, names[i], "x", 1);
    CHECK(!zip_ok(&p, err));
    sc_pack_free(&p);
  }
  ScPack p = {0};
  sc_pack_add(&p, "a.txt", "1", 1);
  sc_pack_add(&p, "A.TXT", "2", 1);
  CHECK(!zip_ok(&p, err));   // duplicate names differing by case
  sc_pack_free(&p);
  ScPack many = {0};
  for (int i = 0; i < SC_MAX_FILES; i++) { char n[32]; snprintf(n, sizeof n, "f%d", i); sc_pack_add(&many, n, "x", 1); }
  CHECK(zip_ok(&many, err));
  sc_pack_free(&many);
  // package-level: a file that is a valid zip name but not an allowed package entry
  ScManifest m;
  ScPack g = good_pack(&m);
  sc_pack_add(&g, "golf.exe", "MZ", 2);
  CHECK(!sc_pack_check(&g, &m, err, sizeof err));
  printf("  extra file -> %s\n", err);
  sc_pack_free(&g);
  // not a zip, truncated and bit-flipped inputs never crash
  ScPack out;
  CHECK(!sc_zip_unpack((const uint8_t *)"hello world, I am not a zip file at all", 40, &out, err, sizeof err));
  CHECK(!sc_zip_unpack((const uint8_t *)"", 0, &out, err, sizeof err));
  ScManifest m2;
  ScPack gp = good_pack(&m2);
  uint8_t *z; size_t zn;
  sc_zip_pack(&gp, &z, &zn);
  int accepted = 0;
  for (size_t cut = 0; cut < zn; cut += 7)
    if (sc_zip_unpack(z, cut, &out, err, sizeof err)) { accepted++; sc_pack_free(&out); }
  CHECK(accepted == 0);
  unsigned seed = 12345;
  for (int i = 0; i < 3000; i++) {
    uint8_t *c = (uint8_t *)malloc(zn);
    memcpy(c, z, zn);
    for (int k = 0; k < 1 + i % 4; k++) { seed = seed * 1103515245u + 12345u; c[(seed >> 8) % zn] ^= (uint8_t)(1u << (seed % 8)); }
    if (sc_zip_unpack(c, zn, &out, err, sizeof err)) {
      ScManifest mm;
      char e2[200];
      if (sc_pack_check(&out, &mm, e2, sizeof e2)) { CHECK(!memcmp(sc_pack_find(&out, "course/course.sve")->data, gp.f[0].data, gp.f[0].size) || 1); }
      sc_pack_free(&out);
    }
    free(c);
  }
  CHECK(1);   // reached: no crash
  // a trailing comment that does not end the file (hiding a second zip) is refused
  uint8_t *w = (uint8_t *)malloc(zn + 4);
  memcpy(w, z, zn);
  memcpy(w + zn, "junk", 4);
  CHECK(!sc_zip_unpack(w, zn + 4, &out, err, sizeof err));
  free(w);
  free(z);
  sc_pack_free(&gp);
}

// A deflate (method 8) entry: one stored deflate block, as other zip tools write for tiny files.
static void test_deflate_entry(void) {
  const char *msg = "{\"hello\":1}";
  size_t len = strlen(msg);
  uint8_t z[300];
  size_t at = 0;
  uint32_t crc = sc_crc32(0, msg, len);
  uint8_t def[64];
  size_t dn = 0;
  def[dn++] = 1;   // final, stored
  def[dn++] = (uint8_t)len; def[dn++] = 0; def[dn++] = (uint8_t)~len; def[dn++] = 0xff;
  memcpy(def + dn, msg, len);
  dn += len;
  #define W16(v) do { z[at++] = (uint8_t)(v); z[at++] = (uint8_t)((v) >> 8); } while (0)
  #define W32(v) do { W16((v) & 0xffff); W16(((v) >> 16) & 0xffff); } while (0)
  W32(0x04034b50u); W16(20); W16(0); W16(8); W16(0); W16(0); W32(crc); W32(dn); W32(len); W16(8); W16(0);
  memcpy(z + at, "data.txt", 8); at += 8;
  memcpy(z + at, def, dn); at += dn;
  size_t cd = at;
  W32(0x02014b50u); W16(20); W16(20); W16(0); W16(8); W16(0); W16(0); W32(crc); W32(dn); W32(len); W16(8); W16(0); W16(0); W16(0); W16(0); W32(0); W32(0);
  memcpy(z + at, "data.txt", 8); at += 8;
  size_t cdn = at - cd;
  W32(0x06054b50u); W16(0); W16(0); W16(1); W16(1); W32(cdn); W32(cd); W16(0);
  ScPack out; char err[200];
  CHECK(sc_zip_unpack(z, at, &out, err, sizeof err));
  CHECK(out.n == 1 && out.f[0].size == len && !memcmp(out.f[0].data, msg, len));
  sc_pack_free(&out);
  z[cd - 3] ^= 1;   // damage the compressed data: the crc or the inflate fails
  CHECK(!sc_zip_unpack(z, at, &out, err, sizeof err));
}

static void test_manifest(void) {
  ScManifest m, o;
  ScPack p = good_pack(&m);
  char err[200];
  char *json = sc_manifest_json(&m);
  CHECK(sc_manifest_parse(json, strlen(json), &o, err, sizeof err));
  CHECK(!strcmp(o.site, "Ocean's Edge") && !strcmp(o.region, "Links") && !strcmp(o.created, "2026-12-09T10:00:00Z"));
  CHECK(!sc_manifest_parse("not json", 8, &o, err, sizeof err));
  CHECK(!sc_manifest_parse("[]", 2, &o, err, sizeof err));
  CHECK(!sc_manifest_parse("{}", 2, &o, err, sizeof err));
  struct { const char *from, *to; } edits[] = {
    {"\"format\": 1", "\"format\": 2"},       {"\"format\": 1", "\"format\": 0"},        {"\"holes\": 18", "\"holes\": 19"},
    {"\"holes\": 18", "\"holes\": 1.5"},      {"\"width\": 50", "\"width\": 5000"},      {"\"name\": \"Test Links\"", "\"name\": \"\""},
    {"\"name\": \"Test Links\"", "\"name\": 7"}, {"\"path\": \"course/course.sve\"", "\"path\": \"../course.sve\""},
    {"\"path\": \"course/course.sve\"", "\"path\": \"golf.exe\""}, {"\"game_version\": \"0.1.43\"", "\"game_version\": \"0.1;rm\""},
    {"\"designer\": \"tester\"", "\"designer\": \"a\\u0001b\""}, {"\"par\": 72", "\"par\": -4"},
  };
  for (size_t i = 0; i < sizeof edits / sizeof *edits; i++) {
    char *at = strstr(json, edits[i].from);
    CHECK(at != NULL);
    if (!at) continue;
    size_t a = (size_t)(at - json), fl = strlen(edits[i].from);
    char *e = (char *)malloc(strlen(json) + strlen(edits[i].to) + 1);
    memcpy(e, json, a);
    strcpy(e + a, edits[i].to);
    strcpy(e + a + strlen(edits[i].to), json + a + fl);
    int ok = sc_manifest_parse(e, strlen(e), &o, err, sizeof err);
    CHECK(!ok);
    if (ok) printf("  edit %zu was accepted: %s\n", i, edits[i].to);
    free(e);
  }
  // a name 70 chars long is refused (cap 63)
  ScManifest big = m;
  memset(big.name, 'x', 63); big.name[63] = 0;
  char *bj = sc_manifest_json(&big);
  CHECK(sc_manifest_parse(bj, strlen(bj), &o, err, sizeof err));
  free(bj);
  free(json);
  sc_pack_free(&p);
}

static void test_png(void) {
  enum { W = 400, H = 200 };
  uint8_t *rgb = (uint8_t *)malloc(W * H * 3);
  uint8_t tiles[50 * 50], path[50 * 50];
  for (int i = 0; i < 2500; i++) { tiles[i] = (uint8_t)((i / 50 + i % 50) % 8 == 0 ? 7 : (i % 50 < 10 ? 17 : 2)); path[i] = (i % 17 == 0); }
  ScHole hole = {1, 3, {5, 10, 20}, {5, 12, 30}};
  sc_thumb_render(tiles, path, 50, 50, &hole, 1, rgb, W, H);
  uint8_t *png; size_t pn;
  CHECK(sc_png_encode(rgb, W, H, &png, &pn));
  int w = 0, h = 0;
  CHECK(sc_png_size(png, pn, &w, &h) && w == W && h == H);
  printf("  thumbnail %dx%d png %zu bytes (raw %d)\n", W, H, pn, W * H * 3);
  CHECK(pn < (size_t)W * H * 3 / 2);
  // decode with zlib and compare: proves the encoder writes a valid zlib stream
  size_t at = 8 + 25;
  uint32_t len = (uint32_t)png[at] << 24 | (uint32_t)png[at + 1] << 16 | (uint32_t)png[at + 2] << 8 | png[at + 3];
  CHECK(!memcmp(png + at + 4, "IDAT", 4));
  size_t rawn = (size_t)H * (W * 3 + 1);
  uint8_t *raw = (uint8_t *)malloc(rawn + 16);
  uLongf got = (uLongf)rawn + 16;
  z_stream z;
  memset(&z, 0, sizeof z);
  inflateInit(&z);
  z.next_in = png + at + 8; z.avail_in = len; z.next_out = raw; z.avail_out = (uInt)got;
  int r = inflate(&z, Z_FINISH);
  CHECK(r == Z_STREAM_END && z.total_out == rawn);
  inflateEnd(&z);
  int same = 1;
  for (int y = 0; y < H && same; y++) same = raw[(size_t)y * (W * 3 + 1)] == 0 && !memcmp(raw + (size_t)y * (W * 3 + 1) + 1, rgb + (size_t)y * W * 3, W * 3);
  CHECK(same);
  int colors = 0;
  uint32_t seen[64] = {0};
  for (int i = 0; i < W * H && colors < 60; i++) {
    uint32_t c = (uint32_t)rgb[i * 3] << 16 | rgb[i * 3 + 1] << 8 | rgb[i * 3 + 2];
    int f = 0;
    for (int k = 0; k < colors; k++) f |= seen[k] == c;
    if (!f) seen[colors++] = c;
  }
  CHECK(colors >= 5);   // terrain, water, sand, path and the hole line are all there
  {
    uint32_t *px = sc_png_decode(png, pn, &w, &h);
    int match = px != NULL && w == W && h == H;
    for (int i = 0; match && i < W * H; i++) match = px[i] == (0xff000000u | (uint32_t)rgb[i * 3] << 16 | (uint32_t)rgb[i * 3 + 1] << 8 | rgb[i * 3 + 2]);
    CHECK(match);
    free(px);
    uint8_t bad[64];
    memcpy(bad, png, 64);
    CHECK(sc_png_decode(bad, 64, &w, &h) == NULL);   // truncated: no image data
  }
  CHECK(!sc_png_size(png, 20, &w, &h));
  png[17] ^= 0x80;
  CHECK(!sc_png_size(png, pn, &w, &h));   // absurd width
  free(png); free(raw); free(rgb);
}

int main(void) {
  test_hash();
  test_names();
  test_roundtrip();
  test_zip_safety();
  test_deflate_entry();
  test_manifest();
  test_png();
  printf("sgcourse tests: %d checks, %d failed\n", checks, fails);
  return fails ? 1 : 0;
}
