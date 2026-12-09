// Course sharing core, see sgcourse.h.
#include "share/sgcourse.h"

#include <ctype.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "mods/json.h"
#include "zlib.h"

// ------------------------------------------------------------------ small helpers

static void say(char *err, size_t n, const char *fmt, const char *a, int b) {
  if (err && n) snprintf(err, n, fmt, a ? a : "", b);
}

static uint16_t rd16(const uint8_t *p) { return (uint16_t)(p[0] | p[1] << 8); }
static uint32_t rd32(const uint8_t *p) { return (uint32_t)p[0] | (uint32_t)p[1] << 8 | (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24; }
static void wr16(uint8_t *p, unsigned v) { p[0] = (uint8_t)v; p[1] = (uint8_t)(v >> 8); }
static void wr32(uint8_t *p, uint32_t v) { for (int i = 0; i < 4; i++) p[i] = (uint8_t)(v >> (8 * i)); }

// ------------------------------------------------------------------ pack

void sc_pack_free(ScPack *p) {
  for (int i = 0; i < p->n; i++) free(p->f[i].data);
  memset(p, 0, sizeof *p);
}

int sc_pack_add(ScPack *p, const char *path, const void *data, uint32_t size) {
  if (p->n >= SC_MAX_FILES || strlen(path) >= sizeof p->f[0].path) return 0;
  uint8_t *c = (uint8_t *)malloc(size ? size : 1);
  if (!c) return 0;
  if (size) memcpy(c, data, size);
  ScFile *f = &p->f[p->n++];
  snprintf(f->path, sizeof f->path, "%s", path);
  f->data = c;
  f->size = size;
  return 1;
}

const ScFile *sc_pack_find(const ScPack *p, const char *path) {
  for (int i = 0; i < p->n; i++)
    if (!strcmp(p->f[i].path, path)) return &p->f[i];
  return NULL;
}

// ------------------------------------------------------------------ hashes

uint32_t sc_crc32(uint32_t crc, const void *data, size_t n) {
  static uint32_t table[256];
  if (!table[1]) {
    for (uint32_t i = 0; i < 256; i++) {
      uint32_t c = i;
      for (int k = 0; k < 8; k++) c = c & 1 ? 0xedb88320u ^ (c >> 1) : c >> 1;
      table[i] = c;
    }
  }
  const uint8_t *p = (const uint8_t *)data;
  crc = ~crc;
  while (n--) crc = table[(crc ^ *p++) & 255] ^ (crc >> 8);
  return ~crc;
}

typedef struct { uint32_t h[8]; uint8_t buf[64]; uint64_t len; size_t fill; } Sha;
static const uint32_t K256[64] = {
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be,
  0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa,
  0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85,
  0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
  0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f,
  0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2};
#define ROR(x, n) (((x) >> (n)) | ((x) << (32 - (n))))
static void sha_block(Sha *s, const uint8_t *b) {
  uint32_t w[64], a, bb, c, d, e, f, g, h;
  for (int i = 0; i < 16; i++) w[i] = (uint32_t)b[4 * i] << 24 | (uint32_t)b[4 * i + 1] << 16 | (uint32_t)b[4 * i + 2] << 8 | b[4 * i + 3];
  for (int i = 16; i < 64; i++) {
    uint32_t s0 = ROR(w[i - 15], 7) ^ ROR(w[i - 15], 18) ^ (w[i - 15] >> 3);
    uint32_t s1 = ROR(w[i - 2], 17) ^ ROR(w[i - 2], 19) ^ (w[i - 2] >> 10);
    w[i] = w[i - 16] + s0 + w[i - 7] + s1;
  }
  a = s->h[0]; bb = s->h[1]; c = s->h[2]; d = s->h[3]; e = s->h[4]; f = s->h[5]; g = s->h[6]; h = s->h[7];
  for (int i = 0; i < 64; i++) {
    uint32_t t1 = h + (ROR(e, 6) ^ ROR(e, 11) ^ ROR(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i];
    uint32_t t2 = (ROR(a, 2) ^ ROR(a, 13) ^ ROR(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c));
    h = g; g = f; f = e; e = d + t1; d = c; c = bb; bb = a; a = t1 + t2;
  }
  s->h[0] += a; s->h[1] += bb; s->h[2] += c; s->h[3] += d; s->h[4] += e; s->h[5] += f; s->h[6] += g; s->h[7] += h;
}
static void sha_init(Sha *s) {
  static const uint32_t iv[8] = {0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19};
  memcpy(s->h, iv, sizeof iv);
  s->len = 0;
  s->fill = 0;
}
static void sha_add(Sha *s, const void *data, size_t n) {
  const uint8_t *p = (const uint8_t *)data;
  s->len += n;
  while (n) {
    size_t k = 64 - s->fill < n ? 64 - s->fill : n;
    memcpy(s->buf + s->fill, p, k);
    s->fill += k; p += k; n -= k;
    if (s->fill == 64) { sha_block(s, s->buf); s->fill = 0; }
  }
}
static void sha_hex(Sha *s, char out[65]) {
  uint64_t bits = s->len * 8;
  uint8_t pad = 0x80;
  sha_add(s, &pad, 1);
  pad = 0;
  while (s->fill != 56) sha_add(s, &pad, 1);
  uint8_t l[8];
  for (int i = 0; i < 8; i++) l[i] = (uint8_t)(bits >> (56 - 8 * i));
  sha_add(s, l, 8);
  for (int i = 0; i < 8; i++) snprintf(out + 8 * i, 9, "%08x", s->h[i]);
}
void sc_sha256_hex(const void *data, size_t n, char out[65]) {
  Sha s;
  sha_init(&s);
  sha_add(&s, data, n);
  sha_hex(&s, out);
}

// ------------------------------------------------------------------ names

static int device_name(const char *part, size_t n) {
  char b[8];
  size_t k = 0;
  while (k < n && part[k] != '.' && k < 7) { b[k] = (char)toupper((unsigned char)part[k]); k++; }
  if (k < n && part[k] != '.') return 0;   // longer than any device name
  b[k] = 0;
  if (!strcmp(b, "CON") || !strcmp(b, "PRN") || !strcmp(b, "AUX") || !strcmp(b, "NUL") || !strcmp(b, "CONIN$") || !strcmp(b, "CONOUT$")) return 1;
  if ((!strncmp(b, "COM", 3) || !strncmp(b, "LPT", 3)) && k == 4 && b[3] >= '0' && b[3] <= '9') return 1;
  return 0;
}

int sc_path_safe(const char *path) {
  size_t n = path ? strlen(path) : 0;
  if (n == 0 || n >= 96) return 0;
  size_t start = 0;
  for (size_t i = 0; i <= n; i++) {
    unsigned char c = (unsigned char)path[i];
    if (i < n) {
      if (c < 0x20 || c >= 0x7f) return 0;
      if (strchr("\\:*?\"<>|", c)) return 0;
    }
    if (i == n || c == '/') {
      size_t len = i - start;
      if (len == 0) return 0;   // leading, trailing or doubled slash
      const char *part = path + start;
      if ((len == 1 && part[0] == '.') || (len == 2 && part[0] == '.' && part[1] == '.')) return 0;
      if (part[len - 1] == '.' || part[len - 1] == ' ' || part[0] == ' ') return 0;
      if (device_name(part, len)) return 0;
      start = i + 1;
    }
  }
  return 1;
}

int sc_entry_allowed(const char *path) {
  if (!path) return 0;
  if (!strcmp(path, "manifest.json") || !strcmp(path, "thumbnail.png") || !strcmp(path, "course/course.sve")) return 1;
  static const char base[] = "course/course.sve.";
  if (strncmp(path, base, sizeof base - 1)) return 0;
  const char *s = path + sizeof base - 1;
  size_t n = strlen(s);
  if (n == 0 || n > 32) return 0;
  for (size_t i = 0; i < n; i++) {
    char c = s[i];
    int ok = (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-' || (c == '.' && i > 0 && i + 1 < n && s[i - 1] != '.');
    if (!ok) return 0;
  }
  return 1;
}

int sc_clean_text(const char *in, char *out, size_t max) {
  size_t k = 0;
  int space = 1;   // leading spaces dropped, runs collapsed
  for (const unsigned char *p = (const unsigned char *)in; p && *p && k + 1 < max; p++) {
    int ok = *p < 0x80 && isalnum(*p);
    if (ok || strchr("-_().'", *p)) { out[k++] = (char)*p; space = 0; }
    else if ((*p == ' ' || *p == '\t') && !space) { out[k++] = ' '; space = 1; }
  }
  while (k && out[k - 1] == ' ') k--;
  out[k] = 0;
  return k > 0;
}

int sc_file_stem(const char *in, char *out, size_t max) {
  if (!sc_clean_text(in, out, max)) return 0;
  size_t k = strlen(out);
  while (k && (out[k - 1] == '.' || out[k - 1] == ' ')) out[--k] = 0;
  while (out[0] == '.') memmove(out, out + 1, strlen(out) + 1);
  if (!out[0] || device_name(out, strlen(out))) return 0;
  return 1;
}

// ------------------------------------------------------------------ zip

int sc_zip_pack(const ScPack *p, uint8_t **out, size_t *outn) {
  size_t total = 22;
  for (int i = 0; i < p->n; i++) total += 30 + 46 + 2 * strlen(p->f[i].path) + p->f[i].size;
  uint8_t *b = (uint8_t *)malloc(total);
  if (!b) return 0;
  size_t at = 0;
  uint32_t lho[SC_MAX_FILES];
  for (int i = 0; i < p->n; i++) {
    const ScFile *f = &p->f[i];
    size_t nl = strlen(f->path);
    lho[i] = (uint32_t)at;
    uint8_t *h = b + at;
    wr32(h, 0x04034b50); wr16(h + 4, 20); wr16(h + 6, 0x0800); wr16(h + 8, 0); wr16(h + 10, 0); wr16(h + 12, 0x5c21);
    wr32(h + 14, sc_crc32(0, f->data, f->size)); wr32(h + 18, f->size); wr32(h + 22, f->size);
    wr16(h + 26, (unsigned)nl); wr16(h + 28, 0);
    memcpy(h + 30, f->path, nl);
    if (f->size) memcpy(h + 30 + nl, f->data, f->size);
    at += 30 + nl + f->size;
  }
  size_t cd = at;
  for (int i = 0; i < p->n; i++) {
    const ScFile *f = &p->f[i];
    size_t nl = strlen(f->path);
    uint8_t *h = b + at;
    wr32(h, 0x02014b50); wr16(h + 4, 20); wr16(h + 6, 20); wr16(h + 8, 0x0800); wr16(h + 10, 0); wr16(h + 12, 0); wr16(h + 14, 0x5c21);
    wr32(h + 16, sc_crc32(0, f->data, f->size)); wr32(h + 20, f->size); wr32(h + 24, f->size);
    wr16(h + 28, (unsigned)nl); wr16(h + 30, 0); wr16(h + 32, 0); wr16(h + 34, 0); wr16(h + 36, 0); wr32(h + 38, 0); wr32(h + 42, lho[i]);
    memcpy(h + 46, f->path, nl);
    at += 46 + nl;
  }
  uint8_t *e = b + at;
  wr32(e, 0x06054b50); wr16(e + 4, 0); wr16(e + 6, 0); wr16(e + 8, (unsigned)p->n); wr16(e + 10, (unsigned)p->n);
  wr32(e + 12, (uint32_t)(at - cd)); wr32(e + 16, (uint32_t)cd); wr16(e + 20, 0);
  at += 22;
  *out = b;
  *outn = at;
  return 1;
}

static int ci_equal(const char *a, const char *b) {
  for (; *a && *b; a++, b++)
    if (tolower((unsigned char)*a) != tolower((unsigned char)*b)) return 0;
  return *a == *b;
}

int sc_zip_unpack(const uint8_t *buf, size_t n, ScPack *out, char *err, size_t errn) {
  memset(out, 0, sizeof *out);
  if (n > SC_MAX_PACKAGE) { say(err, errn, "The file is too big to be a course.", 0, 0); return 0; }
  if (n < 22) { say(err, errn, "This is not a zip file.", 0, 0); return 0; }
  size_t e = n - 22;
  size_t lowest = n > 22 + 65535 ? n - 22 - 65535 : 0;
  for (;; e--) {
    if (rd32(buf + e) == 0x06054b50 && e + 22 + rd16(buf + e + 20) == n) break;   // the comment must end the file exactly
    if (e == lowest) { say(err, errn, "This is not a zip file (no end record).", 0, 0); return 0; }
  }
  const uint8_t *eo = buf + e;
  unsigned count = rd16(eo + 10);
  if (rd16(eo + 4) || rd16(eo + 6) || rd16(eo + 8) != count) { say(err, errn, "Split zip files are not supported.", 0, 0); return 0; }
  uint32_t cdsize = rd32(eo + 12), cdoff = rd32(eo + 16);
  if (count == 0xffff || cdsize == 0xffffffffu || cdoff == 0xffffffffu) { say(err, errn, "Zip64 files are not supported.", 0, 0); return 0; }
  if (count > SC_MAX_FILES + 8) { say(err, errn, "The zip holds too many entries.", 0, 0); return 0; }
  if ((uint64_t)cdoff + cdsize > e) { say(err, errn, "The zip directory is damaged.", 0, 0); return 0; }
  size_t at = cdoff;
  uint64_t total = 0;
  for (unsigned i = 0; i < count; i++) {
    if (at + 46 > (size_t)cdoff + cdsize || rd32(buf + at) != 0x02014b50) { say(err, errn, "The zip directory is damaged.", 0, 0); goto fail; }
    const uint8_t *c = buf + at;
    unsigned flags = rd16(c + 8), method = rd16(c + 10), nl = rd16(c + 28), xl = rd16(c + 30), cl = rd16(c + 32);
    uint32_t crc = rd32(c + 16), csize = rd32(c + 20), usize = rd32(c + 24), off = rd32(c + 42);
    if (rd16(c + 34)) { say(err, errn, "Split zip files are not supported.", 0, 0); goto fail; }
    if (at + 46 + nl + xl + cl > (size_t)cdoff + cdsize) { say(err, errn, "The zip directory is damaged.", 0, 0); goto fail; }
    char name[96];
    if (nl == 0 || nl >= sizeof name) { say(err, errn, "A file name in the zip is too long.", 0, 0); goto fail; }
    memcpy(name, c + 46, nl);
    name[nl] = 0;
    at += 46 + nl + xl + cl;
    if (strlen(name) != nl) { say(err, errn, "A file name in the zip is invalid.", 0, 0); goto fail; }
    if (flags & 1 || flags & 0x40) { say(err, errn, "Encrypted zip files are not supported.", 0, 0); goto fail; }
    if (method != 0 && method != 8) { say(err, errn, "Unsupported zip compression (method %d).", 0, (int)method); goto fail; }
    int dir = name[nl - 1] == '/';
    if (dir) {
      name[nl - 1] = 0;
      if (usize || !sc_path_safe(name)) { say(err, errn, "A folder name in the zip is not allowed.", 0, 0); goto fail; }
      continue;
    }
    if (!sc_path_safe(name)) { say(err, errn, "The zip holds a file name that is not allowed: %s", name, 0); goto fail; }
    for (int k = 0; k < out->n; k++)
      if (ci_equal(out->f[k].path, name)) { say(err, errn, "The zip lists %s twice.", name, 0); goto fail; }
    if (usize > SC_MAX_ENTRY || csize > SC_MAX_ENTRY || (method == 0 && csize != usize)) { say(err, errn, "%s is too big or its sizes disagree.", name, 0); goto fail; }
    total += usize;
    if (total > SC_MAX_TOTAL) { say(err, errn, "The zip unpacks to too much data.", 0, 0); goto fail; }
    if ((uint64_t)off + 30 > cdoff || rd32(buf + off) != 0x04034b50) { say(err, errn, "%s has a damaged header.", name, 0); goto fail; }
    unsigned lnl = rd16(buf + off + 26), lxl = rd16(buf + off + 28);
    uint64_t data = (uint64_t)off + 30 + lnl + lxl;
    if (lnl != nl || data > cdoff || memcmp(buf + off + 30, name, nl) || data + csize > cdoff) { say(err, errn, "%s has a damaged header.", name, 0); goto fail; }
    if (out->n >= SC_MAX_FILES) { say(err, errn, "The zip holds too many files.", 0, 0); goto fail; }
    uint8_t *d = (uint8_t *)malloc(usize ? usize : 1);
    if (!d) { say(err, errn, "Out of memory.", 0, 0); goto fail; }
    if (method == 0) {
      if (usize) memcpy(d, buf + data, usize);
    } else {
      z_stream z;
      memset(&z, 0, sizeof z);
      int ok = inflateInit2(&z, -15) == Z_OK;
      if (ok) {
        z.next_in = (Bytef *)(buf + data); z.avail_in = csize; z.next_out = d; z.avail_out = usize;
        int r = inflate(&z, Z_FINISH);
        ok = r == Z_STREAM_END && z.total_out == usize;
        inflateEnd(&z);
      }
      if (!ok) { free(d); say(err, errn, "%s cannot be unpacked.", name, 0); goto fail; }
    }
    if (sc_crc32(0, d, usize) != crc) { free(d); say(err, errn, "%s is damaged (checksum).", name, 0); goto fail; }
    ScFile *f = &out->f[out->n++];
    snprintf(f->path, sizeof f->path, "%s", name);
    f->data = d;
    f->size = usize;
  }
  return 1;
fail:
  sc_pack_free(out);
  return 0;
}

// ------------------------------------------------------------------ manifest

static int by_path(const void *a, const void *b) { return strcmp(((const ScManifestFile *)a)->path, ((const ScManifestFile *)b)->path); }

static void content_hash(ScManifest *m) {
  ScManifestFile sorted[SC_MAX_FILES];
  memcpy(sorted, m->files, sizeof(ScManifestFile) * (size_t)m->nfiles);
  qsort(sorted, (size_t)m->nfiles, sizeof sorted[0], by_path);
  Sha s;
  sha_init(&s);
  for (int i = 0; i < m->nfiles; i++) {
    char line[200];
    int k = snprintf(line, sizeof line, "%s:%u:%s\n", sorted[i].path, (unsigned)sorted[i].size, sorted[i].sha256);
    sha_add(&s, line, (size_t)k);
  }
  sha_hex(&s, m->content_sha256);
}

void sc_manifest_hash(ScManifest *m, const ScPack *p) {
  m->nfiles = 0;
  for (int i = 0; i < p->n; i++) {
    if (!strcmp(p->f[i].path, "manifest.json")) continue;
    ScManifestFile *f = &m->files[m->nfiles++];
    snprintf(f->path, sizeof f->path, "%s", p->f[i].path);
    f->size = p->f[i].size;
    sc_sha256_hex(p->f[i].data, p->f[i].size, f->sha256);
  }
  qsort(m->files, (size_t)m->nfiles, sizeof m->files[0], by_path);
  content_hash(m);
}

char *sc_manifest_json(const ScManifest *m) {
  JsonVal *o = json_new(JS_OBJ);
  json_set(o, "format", json_num(m->format));
  json_set(o, "name", json_str(m->name));
  json_set(o, "designer", json_str(m->designer));
  json_set(o, "holes", json_num(m->holes));
  json_set(o, "par", json_num(m->par));
  json_set(o, "width", json_num(m->width));
  json_set(o, "height", json_num(m->height));
  json_set(o, "site", json_str(m->site));
  json_set(o, "site_index", json_num(m->site_index));
  json_set(o, "region", json_str(m->region));
  json_set(o, "game_version", json_str(m->game_version));
  json_set(o, "created", json_str(m->created));
  JsonVal *files = json_new(JS_ARR);
  for (int i = 0; i < m->nfiles; i++) {
    JsonVal *f = json_new(JS_OBJ);
    json_set(f, "path", json_str(m->files[i].path));
    json_set(f, "size", json_num(m->files[i].size));
    json_set(f, "sha256", json_str(m->files[i].sha256));
    json_push(files, f);
  }
  json_set(o, "files", files);
  json_set(o, "content_sha256", json_str(m->content_sha256));
  char *text = json_write(o);
  json_free(o);
  return text;
}

static int get_text(const JsonVal *o, const char *key, char *dst, size_t cap, int required, char *err, size_t errn) {
  const JsonVal *v = json_get(o, key);
  if (!v) {
    if (required) say(err, errn, "The manifest has no \"%s\".", key, 0);
    dst[0] = 0;
    return !required;
  }
  if (v->type != JS_STR || strlen(v->s) >= cap) { say(err, errn, "The manifest \"%s\" is not valid text (or too long).", key, 0); return 0; }
  for (const unsigned char *p = (const unsigned char *)v->s; *p; p++)
    if (*p < 0x20 || *p == 0x7f) { say(err, errn, "The manifest \"%s\" has control characters.", key, 0); return 0; }
  strcpy(dst, v->s);
  if (required && !dst[0]) { say(err, errn, "The manifest \"%s\" is empty.", key, 0); return 0; }
  return 1;
}

static int get_int(const JsonVal *o, const char *key, int lo, int hi, int *dst, char *err, size_t errn) {
  const JsonVal *v = json_get(o, key);
  if (!v || v->type != JS_NUM || !json_is_int(v) || v->n < lo || v->n > hi) {
    say(err, errn, "The manifest \"%s\" is missing or out of range.", key, 0);
    return 0;
  }
  *dst = (int)v->n;
  return 1;
}

static int hex64(const char *s) {
  if (strlen(s) != 64) return 0;
  for (int i = 0; i < 64; i++)
    if (!((s[i] >= '0' && s[i] <= '9') || (s[i] >= 'a' && s[i] <= 'f'))) return 0;
  return 1;
}

int sc_manifest_parse(const char *text, size_t n, ScManifest *m, char *err, size_t errn) {
  memset(m, 0, sizeof *m);
  if (n > (256u << 10)) { say(err, errn, "The manifest is too big.", 0, 0); return 0; }
  char *copy = (char *)malloc(n + 1);
  if (!copy) return 0;
  memcpy(copy, text, n);
  copy[n] = 0;
  char perr[160] = "";
  JsonVal *o = json_parse(copy, perr, sizeof perr);
  free(copy);
  if (!o || o->type != JS_OBJ) {
    say(err, errn, "The manifest is not valid JSON (%s).", perr, 0);
    json_free(o);
    return 0;
  }
  int ok = 1;
  if (!get_int(o, "format", 1, 1 << 20, &m->format, err, errn)) ok = 0;
  else if (m->format > SC_FORMAT) {
    say(err, errn, "This course was shared by a newer version of the game (format %d).", 0, m->format);
    ok = 0;
  }
  ok = ok && get_text(o, "name", m->name, sizeof m->name, 1, err, errn) && get_text(o, "designer", m->designer, sizeof m->designer, 0, err, errn) &&
       get_text(o, "site", m->site, sizeof m->site, 0, err, errn) && get_text(o, "region", m->region, sizeof m->region, 0, err, errn) &&
       get_text(o, "game_version", m->game_version, sizeof m->game_version, 1, err, errn) &&
       get_text(o, "created", m->created, sizeof m->created, 1, err, errn) && get_text(o, "content_sha256", m->content_sha256, sizeof m->content_sha256, 1, err, errn) &&
       get_int(o, "holes", 0, 18, &m->holes, err, errn) && get_int(o, "par", 0, 18 * 6, &m->par, err, errn) &&
       get_int(o, "width", 1, 160, &m->width, err, errn) && get_int(o, "height", 1, 160, &m->height, err, errn) &&
       get_int(o, "site_index", -1, 255, &m->site_index, err, errn);
  if (ok && !hex64(m->content_sha256)) { say(err, errn, "The manifest content hash is not valid.", 0, 0); ok = 0; }
  for (const char *p = m->game_version; ok && *p; p++)
    if (!isalnum((unsigned char)*p) && !strchr(".+-_", *p)) { say(err, errn, "The manifest game version is not valid.", 0, 0); ok = 0; }
  for (const char *p = m->created; ok && *p; p++)
    if (!isdigit((unsigned char)*p) && !strchr("TZ:-", *p)) { say(err, errn, "The manifest date is not valid.", 0, 0); ok = 0; }
  const JsonVal *files = ok ? json_get(o, "files") : NULL;
  if (ok && (!files || files->type != JS_ARR || files->len < 1 || files->len > SC_MAX_FILES)) { say(err, errn, "The manifest file list is missing or too long.", 0, 0); ok = 0; }
  for (int i = 0; ok && i < files->len; i++) {
    const JsonVal *f = files->items[i];
    int obj = f && f->type == JS_OBJ;
    const JsonVal *pa = obj ? json_get(f, "path") : NULL, *sz = obj ? json_get(f, "size") : NULL, *sh = obj ? json_get(f, "sha256") : NULL;
    if (!pa || pa->type != JS_STR || strlen(pa->s) >= sizeof m->files[0].path || !sc_entry_allowed(pa->s) || !strcmp(pa->s, "manifest.json")) {
      say(err, errn, "The manifest lists a file name that is not allowed.", 0, 0);
      ok = 0;
    } else if (!sz || sz->type != JS_NUM || !json_is_int(sz) || sz->n < 0 || sz->n > SC_MAX_ENTRY || !sh || sh->type != JS_STR || !hex64(sh->s)) {
      say(err, errn, "The manifest lists %s with a bad size or hash.", pa->s, 0);
      ok = 0;
    } else {
      for (int k = 0; k < m->nfiles; k++)
        if (!strcmp(m->files[k].path, pa->s)) ok = 0;
      if (!ok) say(err, errn, "The manifest lists %s twice.", pa->s, 0);
      else {
        ScManifestFile *mf = &m->files[m->nfiles++];
        strcpy(mf->path, pa->s);
        mf->size = (uint32_t)sz->n;
        strcpy(mf->sha256, sh->s);
      }
    }
  }
  json_free(o);
  return ok;
}

int sc_png_size(const uint8_t *d, size_t n, int *w, int *h) {
  static const uint8_t sig[8] = {0x89, 'P', 'N', 'G', 13, 10, 26, 10};
  if (n < 33 || memcmp(d, sig, 8) || memcmp(d + 12, "IHDR", 4)) return 0;
  uint32_t len = (uint32_t)d[8] << 24 | (uint32_t)d[9] << 16 | (uint32_t)d[10] << 8 | d[11];
  uint32_t pw = (uint32_t)d[16] << 24 | (uint32_t)d[17] << 16 | (uint32_t)d[18] << 8 | d[19];
  uint32_t ph = (uint32_t)d[20] << 24 | (uint32_t)d[21] << 16 | (uint32_t)d[22] << 8 | d[23];
  if (len != 13 || pw < 16 || ph < 16 || pw > 2048 || ph > 2048) return 0;
  if (w) *w = (int)pw;
  if (h) *h = (int)ph;
  return 1;
}

int sc_pack_check(const ScPack *p, ScManifest *m, char *err, size_t errn) {
  const ScFile *mf = sc_pack_find(p, "manifest.json");
  if (!mf) { say(err, errn, "This file is not a course package (no manifest).", 0, 0); return 0; }
  for (int i = 0; i < p->n; i++)
    if (!sc_entry_allowed(p->f[i].path)) { say(err, errn, "The package holds a file it should not: %s", p->f[i].path, 0); return 0; }
  if (!sc_manifest_parse((const char *)mf->data, mf->size, m, err, errn)) return 0;
  if (p->n - 1 != m->nfiles) { say(err, errn, "The package and its manifest list different files.", 0, 0); return 0; }
  for (int i = 0; i < m->nfiles; i++) {
    const ScFile *f = sc_pack_find(p, m->files[i].path);
    char hash[65];
    if (!f) { say(err, errn, "%s is listed but missing.", m->files[i].path, 0); return 0; }
    if (f->size != m->files[i].size) { say(err, errn, "%s has the wrong size.", m->files[i].path, 0); return 0; }
    sc_sha256_hex(f->data, f->size, hash);
    if (strcmp(hash, m->files[i].sha256)) { say(err, errn, "%s does not match its hash.", m->files[i].path, 0); return 0; }
  }
  ScManifest again = *m;
  content_hash(&again);
  if (strcmp(again.content_sha256, m->content_sha256)) { say(err, errn, "The package content hash does not match.", 0, 0); return 0; }
  const ScFile *sve = sc_pack_find(p, "course/course.sve");
  if (!sve || sve->size < 1024) { say(err, errn, "The package has no course save.", 0, 0); return 0; }
  const ScFile *th = sc_pack_find(p, "thumbnail.png");
  if (th) {
    int tw, tn;
    uint32_t *px = sc_png_decode(th->data, th->size, &tw, &tn);
    if (!px) { say(err, errn, "The thumbnail is not a valid picture (8-bit RGB or RGBA PNG).", 0, 0); return 0; }
    free(px);
  }
  return 1;
}

// ------------------------------------------------------------------ thumbnail

typedef struct { uint8_t r, g, b; } Rgb;

static Rgb thumb_color(const uint8_t *tiles, const uint8_t *path, int w, int h, int i, int j) {
  static const Rgb out = {217, 224, 204}, pal[10] = {{0, 0, 0}, {126, 168, 115}, {185, 210, 136}, {104, 184, 133}, {234, 215, 169},
                                                      {149, 157, 140}, {57, 112, 85}, {94, 165, 179}, {126, 146, 126}, {219, 220, 194}};
  if (i < 0 || j < 0 || i >= w || j >= h) return out;
  int k = i * h + j, t = tiles[k], cat;
  if (t == 0 || t == 1) cat = 3;
  else if (t == 2 || t == 3) cat = 2;
  else if (t >= 7 && t <= 9) cat = 4;
  else if (t == 10 || t == 12) cat = 5;
  else if (t == 11 || (t >= 13 && t <= 16)) cat = 6;
  else if (t >= 17 && t <= 19) cat = 7;
  else if (t == 21 || t == 22) cat = 8;
  else if (t == 20 || t > 22) cat = 0;
  else cat = 1;
  if (!cat) return out;
  if (path && path[k]) return pal[9];
  return pal[cat];
}

static void thumb_point(int w, int h, int iw, int ih, float x, float y, float *px, float *py) {
  float span = (float)(w + h);
  *px = (x + y + 1) * (float)iw / span;
  *py = (y - x + (float)w) * (float)ih / span;
}

static void plot(uint8_t *rgb, int w, int h, int x, int y, Rgb c, int a) {   // a: 0..255 coverage
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  uint8_t *p = rgb + ((size_t)y * w + x) * 3;
  p[0] = (uint8_t)((p[0] * (255 - a) + c.r * a) / 255);
  p[1] = (uint8_t)((p[1] * (255 - a) + c.g * a) / 255);
  p[2] = (uint8_t)((p[2] * (255 - a) + c.b * a) / 255);
}

static void thumb_line(uint8_t *rgb, int w, int h, float ax, float ay, float bx, float by, float radius, Rgb c) {
  float dx = bx - ax, dy = by - ay, len = sqrtf(dx * dx + dy * dy);
  int steps = (int)(len * 2) + 1;
  for (int s = 0; s <= steps; s++) {
    float cx = ax + dx * s / steps, cy = ay + dy * s / steps;
    for (int y = (int)(cy - radius - 1); y <= (int)(cy + radius + 1); y++)
      for (int x = (int)(cx - radius - 1); x <= (int)(cx + radius + 1); x++) {
        float d = sqrtf(((float)x + .5f - cx) * ((float)x + .5f - cx) + ((float)y + .5f - cy) * ((float)y + .5f - cy));
        float cover = radius + .5f - d;
        if (cover > 0) plot(rgb, w, h, x, y, c, cover >= 1 ? 255 : (int)(cover * 255));
      }
  }
}

void sc_thumb_render(const uint8_t *tiles, const uint8_t *path, int width, int height, const ScHole *holes, int nholes, uint8_t *rgb, int w, int h) {
  float span = (float)(width + height);
  for (int py = 0; py < h; py++)
    for (int px = 0; px < w; px++) {
      int r = 0, g = 0, b = 0;
      for (int sy = 0; sy < 2; sy++)
        for (int sx = 0; sx < 2; sx++) {
          float u = ((float)px + .25f + .5f * (float)sx) / (float)w * span, v = ((float)py + .25f + .5f * (float)sy) / (float)h * span;
          float xt = (u - 1 - v + (float)width) / 2, yt = (u - 1 + v - (float)width) / 2;
          Rgb c = thumb_color(tiles, path, width, height, (int)floorf(xt + .5f), (int)floorf(yt + .5f));
          r += c.r; g += c.g; b += c.b;
        }
      uint8_t *o = rgb + ((size_t)py * w + px) * 3;
      o[0] = (uint8_t)(r / 4); o[1] = (uint8_t)(g / 4); o[2] = (uint8_t)(b / 4);
    }
  float scale = (float)w / 400.0f;
  for (int i = 0; i < nholes; i++) {
    if (!holes[i].active || holes[i].n < 2) continue;
    for (int pass = 0; pass < 2; pass++)
      for (int j = 1; j < holes[i].n; j++) {
        float ax, ay, bx, by;
        thumb_point(width, height, w, h, holes[i].x[j - 1], holes[i].y[j - 1], &ax, &ay);
        thumb_point(width, height, w, h, holes[i].x[j], holes[i].y[j], &bx, &by);
        if (pass == 0) thumb_line(rgb, w, h, ax, ay, bx, by, 1.8f * scale, (Rgb){23, 58, 45});
        else thumb_line(rgb, w, h, ax, ay, bx, by, .8f * scale, (Rgb){247, 252, 239});
      }
    float gx, gy;   // the green: a dot
    int n = holes[i].n - 1;
    thumb_point(width, height, w, h, holes[i].x[n], holes[i].y[n], &gx, &gy);
    thumb_line(rgb, w, h, gx, gy, gx, gy, 3.2f * scale, (Rgb){23, 58, 45});
    thumb_line(rgb, w, h, gx, gy, gx, gy, 2.2f * scale, (Rgb){250, 240, 120});
  }
}

// ------------------------------------------------------------------ PNG

typedef struct { uint8_t *b; size_t n, cap; uint32_t acc; int bits; } Bits;
static void bits_put(Bits *s, uint32_t v, int n) {   // LSB first
  s->acc |= v << s->bits;
  s->bits += n;
  while (s->bits >= 8) {
    if (s->n == s->cap) {
      size_t cap = s->cap ? s->cap * 2 : 4096;
      uint8_t *nb = (uint8_t *)realloc(s->b, cap);
      if (!nb) { s->bits = 0; s->acc = 0; return; }
      s->b = nb;
      s->cap = cap;
    }
    s->b[s->n++] = (uint8_t)s->acc;
    s->acc >>= 8;
    s->bits -= 8;
  }
}
static void huff(Bits *s, unsigned code, int len) {   // Huffman codes go most significant bit first
  unsigned r = 0;
  for (int i = 0; i < len; i++) r |= ((code >> i) & 1u) << (len - 1 - i);
  bits_put(s, r, len);
}
static void lit(Bits *s, unsigned v) {
  if (v < 144) huff(s, 0x30 + v, 8);
  else if (v < 256) huff(s, 0x190 + v - 144, 9);
  else if (v < 280) huff(s, v - 256, 7);
  else huff(s, 0xc0 + v - 280, 8);
}

static int deflate_fixed(const uint8_t *in, size_t n, uint8_t **out, size_t *outn) {
  static const int lbase[29] = {3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258};
  static const int lext[29] = {0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0};
  static const int dbase[30] = {1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577};
  static const int dext[30] = {0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13};
  Bits s = {0};
  int32_t *head = (int32_t *)malloc(sizeof(int32_t) * 32768);
  if (!head) return 0;
  for (int i = 0; i < 32768; i++) head[i] = -1;
  bits_put(&s, 1, 1);   // final block
  bits_put(&s, 1, 2);   // fixed Huffman
  size_t i = 0;
  while (i < n) {
    int best = 0;
    size_t dist = 0;
    if (i + 3 <= n) {
      unsigned hsh = (unsigned)((in[i] << 10) ^ (in[i + 1] << 5) ^ in[i + 2]) & 32767u;
      int32_t cand = head[hsh];
      head[hsh] = (int32_t)i;
      if (cand >= 0 && i - (size_t)cand <= 32768) {
        size_t k = 0, max = n - i < 258 ? n - i : 258;
        while (k < max && in[(size_t)cand + k] == in[i + k]) k++;
        if (k >= 3) { best = (int)k; dist = i - (size_t)cand; }
      }
    }
    if (best) {
      int lc = 28;
      while (lbase[lc] > best) lc--;
      lit(&s, 257 + (unsigned)lc);
      if (lext[lc]) bits_put(&s, (uint32_t)(best - lbase[lc]), lext[lc]);
      int dc = 29;
      while (dbase[dc] > (int)dist) dc--;
      huff(&s, (unsigned)dc, 5);
      if (dext[dc]) bits_put(&s, (uint32_t)((int)dist - dbase[dc]), dext[dc]);
      for (int k = 1; k < best && i + (size_t)k + 3 <= n; k++) {   // keep the hash table current inside the match
        size_t q = i + (size_t)k;
        head[(unsigned)((in[q] << 10) ^ (in[q + 1] << 5) ^ in[q + 2]) & 32767u] = (int32_t)q;
      }
      i += (size_t)best;
    } else {
      lit(&s, in[i]);
      i++;
    }
  }
  lit(&s, 256);
  if (s.bits) bits_put(&s, 0, 8 - s.bits);
  free(head);
  *out = s.b;
  *outn = s.n;
  return s.b != NULL;
}

static void put_chunk(uint8_t *dst, const char *type, const uint8_t *data, uint32_t n) {
  dst[0] = (uint8_t)(n >> 24); dst[1] = (uint8_t)(n >> 16); dst[2] = (uint8_t)(n >> 8); dst[3] = (uint8_t)n;
  memcpy(dst + 4, type, 4);
  if (n) memcpy(dst + 8, data, n);
  uint32_t crc = sc_crc32(sc_crc32(0, type, 4), data, n);
  dst[8 + n] = (uint8_t)(crc >> 24); dst[9 + n] = (uint8_t)(crc >> 16); dst[10 + n] = (uint8_t)(crc >> 8); dst[11 + n] = (uint8_t)crc;
}

int sc_png_encode(const uint8_t *rgb, int w, int h, uint8_t **out, size_t *outn) {
  if (w < 1 || h < 1 || w > 4096 || h > 4096) return 0;
  size_t raw_n = (size_t)h * ((size_t)w * 3 + 1);
  uint8_t *raw = (uint8_t *)malloc(raw_n);
  if (!raw) return 0;
  for (int y = 0; y < h; y++) {
    raw[(size_t)y * ((size_t)w * 3 + 1)] = 0;
    memcpy(raw + (size_t)y * ((size_t)w * 3 + 1) + 1, rgb + (size_t)y * (size_t)w * 3, (size_t)w * 3);
  }
  uint8_t *def = NULL;
  size_t defn = 0;
  int ok = deflate_fixed(raw, raw_n, &def, &defn);
  if (ok) {
    uint32_t a = 1, b = 0;   // Adler-32
    for (size_t i = 0; i < raw_n; i++) { a = (a + raw[i]) % 65521u; b = (b + a) % 65521u; }
    size_t zn = 2 + defn + 4;
    uint8_t *z = (uint8_t *)malloc(zn);
    uint8_t *png = (uint8_t *)malloc(8 + 25 + 12 + zn + 12);
    if (z && png) {
      z[0] = 0x78; z[1] = 0x01;
      memcpy(z + 2, def, defn);
      uint32_t ad = b << 16 | a;
      z[2 + defn] = (uint8_t)(ad >> 24); z[3 + defn] = (uint8_t)(ad >> 16); z[4 + defn] = (uint8_t)(ad >> 8); z[5 + defn] = (uint8_t)ad;
      static const uint8_t sig[8] = {0x89, 'P', 'N', 'G', 13, 10, 26, 10};
      memcpy(png, sig, 8);
      uint8_t ihdr[13] = {0};
      ihdr[0] = (uint8_t)(w >> 24); ihdr[1] = (uint8_t)(w >> 16); ihdr[2] = (uint8_t)(w >> 8); ihdr[3] = (uint8_t)w;
      ihdr[4] = (uint8_t)(h >> 24); ihdr[5] = (uint8_t)(h >> 16); ihdr[6] = (uint8_t)(h >> 8); ihdr[7] = (uint8_t)h;
      ihdr[8] = 8; ihdr[9] = 2;   // 8 bit RGB
      put_chunk(png + 8, "IHDR", ihdr, 13);
      put_chunk(png + 33, "IDAT", z, (uint32_t)zn);
      put_chunk(png + 33 + 12 + zn, "IEND", NULL, 0);
      *out = png;
      *outn = 33 + 12 + zn + 12;
      png = NULL;
    } else ok = 0;
    free(z);
    free(png);
  }
  free(def);
  free(raw);
  return ok;
}

// ------------------------------------------------------------------ PNG decoding (thumbnails)

static int paeth(int a, int b, int c) {
  int p = a + b - c, pa = abs(p - a), pb = abs(p - b), pc = abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

uint32_t *sc_png_decode(const uint8_t *d, size_t n, int *w, int *h) {
  int pw, ph;
  if (!sc_png_size(d, n, &pw, &ph) || d[24] != 8 || (d[25] != 2 && d[25] != 6) || d[26] != 0 || d[27] != 0 || d[28] != 0) return NULL;
  int bpp = d[25] == 6 ? 4 : 3;
  size_t stride = (size_t)pw * bpp, rawn = (size_t)ph * (stride + 1);
  uint8_t *idat = NULL;
  size_t idn = 0;
  for (size_t at = 33; at + 12 <= n;) {
    uint32_t len = (uint32_t)d[at] << 24 | (uint32_t)d[at + 1] << 16 | (uint32_t)d[at + 2] << 8 | d[at + 3];
    if (len > n || at + 12 + len > n) break;
    if (!memcmp(d + at + 4, "IDAT", 4)) {
      uint8_t *nb = (uint8_t *)realloc(idat, idn + len + 1);
      if (!nb) { free(idat); return NULL; }
      idat = nb;
      memcpy(idat + idn, d + at + 8, len);
      idn += len;
    }
    if (!memcmp(d + at + 4, "IEND", 4)) break;
    at += 12 + len;
  }
  uint8_t *raw = idn ? (uint8_t *)malloc(rawn) : NULL;
  uint32_t *out = NULL;
  if (raw) {
    z_stream z;
    memset(&z, 0, sizeof z);
    if (inflateInit(&z) == Z_OK) {
      z.next_in = idat; z.avail_in = (uInt)idn; z.next_out = raw; z.avail_out = (uInt)rawn;
      int r = inflate(&z, Z_FINISH);
      int ok = r == Z_STREAM_END && z.total_out == rawn;
      inflateEnd(&z);
      if (ok) {
        for (int y = 0; y < ph && ok; y++) {
          uint8_t *row = raw + (size_t)y * (stride + 1) + 1;
          const uint8_t *up = y ? row - (stride + 1) : NULL;
          int f = row[-1];
          if (f > 4) { ok = 0; break; }
          for (size_t x = 0; x < stride; x++) {
            int a = x >= (size_t)bpp ? row[x - bpp] : 0, b = up ? up[x] : 0, c = up && x >= (size_t)bpp ? up[x - bpp] : 0;
            int add = f == 0 ? 0 : f == 1 ? a : f == 2 ? b : f == 3 ? (a + b) / 2 : paeth(a, b, c);
            row[x] = (uint8_t)(row[x] + add);
          }
        }
      }
      if (ok && (out = (uint32_t *)malloc((size_t)pw * ph * 4))) {
        for (int y = 0; y < ph; y++) {
          const uint8_t *row = raw + (size_t)y * (stride + 1) + 1;
          for (int x = 0; x < pw; x++) {
            const uint8_t *p = row + (size_t)x * bpp;
            out[(size_t)y * pw + x] = (uint32_t)(bpp == 4 ? p[3] : 255) << 24 | (uint32_t)p[0] << 16 | (uint32_t)p[1] << 8 | p[2];
          }
        }
        *w = pw;
        *h = ph;
      }
    }
  }
  free(raw);
  free(idat);
  return out;
}
