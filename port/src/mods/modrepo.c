// Mod index and installer, see modrepo.h.
#include "mods/modrepo.h"

#include <ctype.h>
#include <direct.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define WIN32_LEAN_AND_MEAN
#include <windows.h>

#include "mods/json.h"
#include "mods/mods_core.h"
#include "zlib/zlib.h"

static void seterr(char *err, size_t en, const char *fmt, ...) {
  if (!err || !en) return;
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(err, en, fmt, ap);
  va_end(ap);
}

// Copies at most n-1 bytes without cutting a UTF-8 character in half.
static void copy_utf8(char *dst, size_t n, const char *src) {
  size_t len = strlen(src);
  if (len >= n) {
    len = n - 1;
    while (len > 0 && ((unsigned char)src[len] & 0xC0) == 0x80) len--;
  }
  memcpy(dst, src, len);
  dst[len] = 0;
}

// ------------------------------------------------------------------ sha256

static const uint32_t K256[64] = {
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be,
    0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa,
    0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85,
    0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
    0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f,
    0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2};
#define ROR(x, n) (((x) >> (n)) | ((x) << (32 - (n))))

static void sha_block(uint32_t h[8], const unsigned char *p) {
  uint32_t w[64];
  for (int i = 0; i < 16; i++) w[i] = (uint32_t)p[4 * i] << 24 | (uint32_t)p[4 * i + 1] << 16 | (uint32_t)p[4 * i + 2] << 8 | p[4 * i + 3];
  for (int i = 16; i < 64; i++) {
    uint32_t s0 = ROR(w[i - 15], 7) ^ ROR(w[i - 15], 18) ^ (w[i - 15] >> 3);
    uint32_t s1 = ROR(w[i - 2], 17) ^ ROR(w[i - 2], 19) ^ (w[i - 2] >> 10);
    w[i] = w[i - 16] + s0 + w[i - 7] + s1;
  }
  uint32_t a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
  for (int i = 0; i < 64; i++) {
    uint32_t t1 = hh + (ROR(e, 6) ^ ROR(e, 11) ^ ROR(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i];
    uint32_t t2 = (ROR(a, 2) ^ ROR(a, 13) ^ ROR(a, 22)) + ((a & b) ^ (a & c) ^ (b & c));
    hh = g, g = f, f = e, e = d + t1, d = c, c = b, b = a, a = t1 + t2;
  }
  h[0] += a, h[1] += b, h[2] += c, h[3] += d, h[4] += e, h[5] += f, h[6] += g, h[7] += hh;
}

void modrepo_sha256_hex(const void *data, size_t n, char out[65]) {
  uint32_t h[8] = {0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19};
  const unsigned char *p = (const unsigned char *)data;
  size_t full = n / 64;
  for (size_t i = 0; i < full; i++) sha_block(h, p + 64 * i);
  unsigned char tail[128] = {0};
  size_t rest = n - full * 64;
  memcpy(tail, p + full * 64, rest);
  tail[rest] = 0x80;
  size_t tl = rest + 1 + 8 <= 64 ? 64 : 128;
  uint64_t bits = (uint64_t)n * 8;
  for (int i = 0; i < 8; i++) tail[tl - 1 - i] = (unsigned char)(bits >> (8 * i));
  sha_block(h, tail);
  if (tl == 128) sha_block(h, tail + 64);
  for (int i = 0; i < 8; i++) snprintf(out + 8 * i, 9, "%08x", h[i]);
}

// ------------------------------------------------------------------ urls, ids, versions

int modrepo_id_ok(const char *id) {
  if (!id || !*id || strlen(id) > 47) return 0;
  if (!(islower((unsigned char)id[0]) || isdigit((unsigned char)id[0]))) return 0;
  for (const char *p = id; *p; p++)
    if (!(islower((unsigned char)*p) || isdigit((unsigned char)*p) || *p == '_' || *p == '-')) return 0;
  return 1;
}

static int has_prefix_i(const char *s, const char *pre) { return _strnicmp(s, pre, strlen(pre)) == 0; }

int modrepo_url_ok(const char *url, int allow_local) {
  if (!url || !*url || strlen(url) > 511) return 0;
  for (const char *p = url; *p; p++)
    if ((unsigned char)*p <= 0x20 || *p == 0x7f || *p == '\\') return 0;
  if (has_prefix_i(url, "https://")) return url[8] && url[8] != '/' && url[8] != '?' && url[8] != '#';
  if (!allow_local) return 0;
  if (has_prefix_i(url, "file:///")) return url[8] != 0;
  static const char *const hosts[] = {"http://127.0.0.1", "http://localhost", "http://[::1]"};
  for (int i = 0; i < 3; i++) {
    size_t l = strlen(hosts[i]);
    if (has_prefix_i(url, hosts[i]) && (url[l] == 0 || url[l] == ':' || url[l] == '/')) return 1;
  }
  return 0;
}

int modrepo_resolve_url(const char *base, const char *rel, char *out, size_t n) {
  if (!rel || !*rel || !out || !n) return 0;
  if (strstr(rel, "://") || has_prefix_i(rel, "file:")) {
    if (strlen(rel) >= n) return 0;
    strcpy(out, rel);
    return 1;
  }
  if (!base || !*base) return 0;
  const char *start = rel;
  size_t keep;
  if (*rel == '/') {   // origin-relative
    const char *host = strstr(base, "://");
    if (!host) return 0;
    const char *slash = strchr(host + 3, '/');
    keep = slash ? (size_t)(slash - base) : strlen(base);
  } else {
    const char *slash = strrchr(base, '/');
    if (!slash) return 0;
    keep = (size_t)(slash - base) + 1;
  }
  if (keep + strlen(start) >= n) return 0;
  memcpy(out, base, keep);
  strcpy(out + keep, start);
  return 1;
}

int modrepo_version_cmp(const char *a, const char *b) {
  SemVer x, y;
  memset(&x, 0, sizeof x);
  memset(&y, 0, sizeof y);
  if (!a || !semver_parse(a, &x)) memset(&x, 0, sizeof x);
  if (!b || !semver_parse(b, &y)) memset(&y, 0, sizeof y);
  int c = semver_cmp(&x, &y);
  return c < 0 ? -1 : c > 0 ? 1 : 0;
}

int modrepo_game_ok(const char *game_version, const char *min) {
  if (!min || !*min) return 1;
  if (!game_version || !*game_version || !strcmp(game_version, "dev")) return 1;
  return modrepo_version_cmp(game_version, min) >= 0;
}

// ------------------------------------------------------------------ the index

void modrepo_free(RepoIndex *x) {
  if (!x) return;
  free(x->mods);
  memset(x, 0, sizeof *x);
}

const RepoMod *modrepo_find(const RepoIndex *x, const char *id) {
  for (int i = 0; x && id && i < x->n; i++)
    if (!strcmp(x->mods[i].id, id)) return &x->mods[i];
  return NULL;
}

static const char *jstr(const JsonVal *o, const char *key) {
  const JsonVal *v = json_get(o, key);
  return v && v->type == JS_STR && v->s ? v->s : NULL;
}

static int hex64(const char *s) {
  if (!s || strlen(s) != 64) return 0;
  for (int i = 0; i < 64; i++)
    if (!isxdigit((unsigned char)s[i])) return 0;
  return 1;
}

// One entry; returns NULL when fine, else why it was dropped.
static const char *entry_parse(const JsonVal *o, const char *base, int allow_local, RepoMod *m) {
  if (!o || o->type != JS_OBJ) return "an entry is not an object";
  memset(m, 0, sizeof *m);
  const char *id = jstr(o, "id"), *name = jstr(o, "name"), *ver = jstr(o, "version"), *url = jstr(o, "download_url");
  const char *sha = jstr(o, "sha256");
  if (!modrepo_id_ok(id)) return "bad or missing id";
  copy_utf8(m->id, sizeof m->id, id);
  if (!name || !*name) return "missing name";
  copy_utf8(m->name, sizeof m->name, name);
  SemVer sv;
  if (!ver || !semver_parse(ver, &sv)) return "bad or missing version";
  copy_utf8(m->version, sizeof m->version, ver);
  if (!url) return "missing download_url";
  if (!modrepo_resolve_url(base, url, m->url, sizeof m->url) || !modrepo_url_ok(m->url, allow_local)) return "download_url is not https";
  if (!hex64(sha)) return "sha256 is required (64 hex digits)";
  for (int i = 0; i < 64; i++) m->sha256[i] = (char)tolower((unsigned char)sha[i]);
  const JsonVal *size = json_get(o, "size");
  if (!size || size->type != JS_NUM || size->n < 1 || size->n > MODREPO_MAX_ZIP || size->n != (double)(long long)size->n) return "bad or missing size";
  m->size = (long long)size->n;
  const char *s;
  if ((s = jstr(o, "author"))) copy_utf8(m->author, sizeof m->author, s);
  if ((s = jstr(o, "description"))) copy_utf8(m->description, sizeof m->description, s);
  if ((s = jstr(o, "min_game_version")) && *s) {
    if (!semver_parse(s, &sv)) return "bad min_game_version";
    copy_utf8(m->min_game, sizeof m->min_game, s);
  }
  if ((s = jstr(o, "screenshot_url")) && *s) {   // a bad screenshot only drops the picture
    if (!modrepo_resolve_url(base, s, m->screenshot, sizeof m->screenshot) || !modrepo_url_ok(m->screenshot, allow_local)) m->screenshot[0] = 0;
  }
  return NULL;
}

int modrepo_parse(const char *text, const char *base_url, int allow_local, RepoIndex *out, char *err, size_t en) {
  memset(out, 0, sizeof *out);
  if (text && !strncmp(text, "﻿", 3)) text += 3;   // a byte order mark from a Windows editor
  if (text && !strncmp(text, "\xEF\xBB\xBF", 3)) text += 3;   // a byte order mark from a Windows editor
  JsonVal *root = json_parse(text ? text : "", err, en);
  if (!root) return 0;
  const JsonVal *list = root;
  if (root->type == JS_OBJ) {
    const JsonVal *fmt = json_get(root, "format");
    if (fmt && (fmt->type != JS_NUM || fmt->n != 1)) {
      seterr(err, en, "this index needs a newer game (format %g)", fmt->type == JS_NUM ? fmt->n : 0.0);
      json_free(root);
      return 0;
    }
    list = json_get(root, "mods");
  }
  if (!list || list->type != JS_ARR) {
    seterr(err, en, "the index has no \"mods\" list");
    json_free(root);
    return 0;
  }
  out->mods = (RepoMod *)calloc((size_t)(list->len > 0 ? list->len : 1), sizeof(RepoMod));
  if (!out->mods) {
    json_free(root);
    seterr(err, en, "out of memory");
    return 0;
  }
  for (int i = 0; i < list->len; i++) {
    RepoMod m;
    const char *why = entry_parse(list->items[i], base_url, allow_local, &m);
    if (!why && modrepo_find(out, m.id)) why = "duplicate id";
    if (!why && out->n >= MODREPO_MAX_MODS) why = "too many entries";
    if (why) {
      if (!out->skipped++) snprintf(out->skipped_note, sizeof out->skipped_note, "entry %d (%s): %s", i + 1, m.id[0] ? m.id : "?", why);
      continue;
    }
    out->mods[out->n++] = m;
  }
  json_free(root);
  return 1;
}

// ------------------------------------------------------------------ files

static int mkdir_one(const char *p) {
  if (_mkdir(p) == 0) return 1;
  DWORD a = GetFileAttributesA(p);
  return a != INVALID_FILE_ATTRIBUTES && (a & FILE_ATTRIBUTE_DIRECTORY);
}

// Creates every folder of path (all of it when whole). Components were validated by the caller.
static int mkdirs(const char *path, int whole) {
  char tmp[700];
  if (strlen(path) >= sizeof tmp) return 0;
  strcpy(tmp, path);
  size_t len = strlen(tmp);
  if (!whole) {
    char *s = strrchr(tmp, '/');
    if (!s) return 1;
    *s = 0;
    len = strlen(tmp);
  }
  for (size_t i = 1; i <= len; i++)
    if (tmp[i] == '/' || tmp[i] == 0) {
      char c = tmp[i];
      tmp[i] = 0;
      if (i > 2 && tmp[i - 1] != ':' && !mkdir_one(tmp)) return 0;
      tmp[i] = c;
    }
  return 1;
}

static int exists_dir(const char *p) {
  DWORD a = GetFileAttributesA(p);
  return a != INVALID_FILE_ATTRIBUTES && (a & FILE_ATTRIBUTE_DIRECTORY);
}

int modrepo_rmtree(const char *dir) {
  DWORD a = GetFileAttributesA(dir);
  if (a == INVALID_FILE_ATTRIBUTES) return 1;
  if (!(a & FILE_ATTRIBUTE_DIRECTORY)) return 0;
  if (!(a & FILE_ATTRIBUTE_REPARSE_POINT)) {   // never walk through a link: remove only the link
    char pat[800];
    if (snprintf(pat, sizeof pat, "%s/*", dir) >= (int)sizeof pat) return 0;
    WIN32_FIND_DATAA fd;
    HANDLE h = FindFirstFileA(pat, &fd);
    if (h != INVALID_HANDLE_VALUE) {
      do {
        if (!strcmp(fd.cFileName, ".") || !strcmp(fd.cFileName, "..")) continue;
        char child[800];
        if (snprintf(child, sizeof child, "%s/%s", dir, fd.cFileName) >= (int)sizeof child) {
          FindClose(h);
          return 0;
        }
        if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
          if (!modrepo_rmtree(child)) {
            FindClose(h);
            return 0;
          }
        } else {
          SetFileAttributesA(child, FILE_ATTRIBUTE_NORMAL);
          if (!DeleteFileA(child)) {
            FindClose(h);
            return 0;
          }
        }
      } while (FindNextFileA(h, &fd));
      FindClose(h);
    }
  }
  SetFileAttributesA(dir, FILE_ATTRIBUTE_DIRECTORY);
  return RemoveDirectoryA(dir) != 0;
}

// ------------------------------------------------------------------ zip names

static int reserved_name(const char *c, size_t len) {
  char base[16];
  size_t n = 0;
  while (n < len && c[n] != '.' && n < sizeof base - 1) base[n] = (char)toupper((unsigned char)c[n]), n++;
  if (n < len && c[n] != '.') return 0;   // longer than any device name
  base[n] = 0;
  static const char *const dev[] = {"CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"};
  for (int i = 0; i < 6; i++)
    if (!strcmp(base, dev[i])) return 1;
  if ((!strncmp(base, "COM", 3) || !strncmp(base, "LPT", 3)) && base[3] >= '0' && base[3] <= '9' && !base[4]) return 1;
  return 0;
}

int modrepo_zip_name_ok(const char *name) {
  if (!name || !*name || strlen(name) > 240) return 0;
  if (name[0] == '/' || name[0] == '\\') return 0;
  const char *p = name;
  while (*p) {
    const char *e = p;
    while (*e && *e != '/' && *e != '\\') e++;
    size_t len = (size_t)(e - p);
    if (len == 0) {
      if (!*e || !e[1]) break;   // a trailing separator marks a folder entry
      return 0;                  // "a//b"
    }
    if ((len == 1 && p[0] == '.') || (len == 2 && p[0] == '.' && p[1] == '.')) return 0;
    if (p[len - 1] == '.' || p[len - 1] == ' ') return 0;
    if (reserved_name(p, len)) return 0;
    for (size_t i = 0; i < len; i++) {
      unsigned char ch = (unsigned char)p[i];
      if (ch < 0x20 || ch == 0x7f || ch == ':' || ch == '*' || ch == '?' || ch == '"' || ch == '<' || ch == '>' || ch == '|') return 0;
    }
    p = *e ? e + 1 : e;
  }
  return 1;
}

// ------------------------------------------------------------------ unzip

typedef struct {
  char name[256];
  int method, flags, folder;
  uint32_t crc;
  uint64_t csize, usize, lho;
} ZEnt;

static uint16_t u16(const unsigned char *p) { return (uint16_t)(p[0] | p[1] << 8); }
static uint32_t u32(const unsigned char *p) { return (uint32_t)p[0] | (uint32_t)p[1] << 8 | (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24; }

static int starts_with_dir(const char *name, const char *id) {
  size_t l = strlen(id);
  return !strncmp(name, id, l) && name[l] == '/';
}

int modrepo_unzip(const unsigned char *z, size_t n, const char *id, const char *dest, char *err, size_t en) {
  if (n < 22) return seterr(err, en, "this is not a zip file"), 0;
  // end of central directory: the last 22+ bytes
  size_t lo = n > 22 + 65535 ? n - 22 - 65535 : 0, e = 0;
  for (size_t i = n - 22 + 1; i-- > lo;)
    if (u32(z + i) == 0x06054b50) {
      e = i;
      break;
    }
  if (!e && u32(z) != 0x06054b50) return seterr(err, en, "this is not a zip file"), 0;
  const unsigned char *eocd = z + e;
  unsigned count = u16(eocd + 10), cdsize = u32(eocd + 12), cdoff = u32(eocd + 16);
  if (u16(eocd + 4) || u16(eocd + 6) || count == 0xFFFF || cdsize == 0xFFFFFFFFu || cdoff == 0xFFFFFFFFu)
    return seterr(err, en, "split or zip64 archives are not supported"), 0;
  if (count == 0 || count > MODREPO_MAX_ENTRIES) return seterr(err, en, "the zip has %u entries (1 to %d allowed)", count, MODREPO_MAX_ENTRIES), 0;
  if ((uint64_t)cdoff + cdsize > e) return seterr(err, en, "the zip directory is damaged"), 0;

  ZEnt *ents = (ZEnt *)calloc(count, sizeof *ents);
  if (!ents) return seterr(err, en, "out of memory"), 0;
  int ok = 0, all_prefixed = 1, root_toml = 0;
  uint64_t total = 0;
  size_t pos = cdoff;
  for (unsigned i = 0; i < count; i++) {
    if ((uint64_t)pos + 46 > (uint64_t)cdoff + cdsize || u32(z + pos) != 0x02014b50) {
      seterr(err, en, "the zip directory is damaged");
      goto done;
    }
    const unsigned char *c = z + pos;
    unsigned nlen = u16(c + 28), elen = u16(c + 30), clen = u16(c + 32);
    if ((uint64_t)pos + 46 + nlen + elen + clen > (uint64_t)cdoff + cdsize || nlen == 0 || nlen > 250) {
      seterr(err, en, "the zip directory is damaged");
      goto done;
    }
    ZEnt *x = &ents[i];
    memcpy(x->name, c + 46, nlen);
    x->name[nlen] = 0;
    for (char *q = x->name; *q; q++)
      if (*q == '\\') *q = '/';
    x->flags = u16(c + 8);
    x->method = u16(c + 10);
    x->crc = u32(c + 16);
    x->csize = u32(c + 20);
    x->usize = u32(c + 24);
    x->lho = u32(c + 42);
    x->folder = x->name[nlen - 1] == '/';
    unsigned made_by = u16(c + 4) >> 8;
    uint32_t attr = u32(c + 38);
    if (!modrepo_zip_name_ok(x->name) || memchr(c + 46, 0, nlen)) {
      seterr(err, en, "refused: the zip has an unsafe file name (%.60s)", x->name);
      goto done;
    }
    if (x->flags & 1 || x->flags & 0x40) {
      seterr(err, en, "refused: the zip is encrypted");
      goto done;
    }
    if (made_by == 3 && ((attr >> 16) & 0xF000) == 0xA000) {
      seterr(err, en, "refused: the zip contains a symbolic link (%.60s)", x->name);
      goto done;
    }
    if (!x->folder) {
      if (x->method != 0 && x->method != 8) {
        seterr(err, en, "the zip uses an unsupported compression (method %d)", x->method);
        goto done;
      }
      if (x->usize > MODREPO_MAX_FILE || x->csize > MODREPO_MAX_ZIP || (total += x->usize) > MODREPO_MAX_TOTAL) {
        seterr(err, en, "the zip unpacks to more than the allowed size");
        goto done;
      }
    }
    if (!starts_with_dir(x->name, id)) all_prefixed = 0;
    if (!strcmp(x->name, "mod.toml")) root_toml = 1;
    pos += 46 + nlen + elen + clen;
  }
  if (!all_prefixed && !root_toml) {
    seterr(err, en, "the zip must hold %s/mod.toml (or mod.toml at its top)", id);
    goto done;
  }
  if (!mkdirs(dest, 1)) {
    seterr(err, en, "cannot create the mod folder");
    goto done;
  }
  size_t strip = all_prefixed ? strlen(id) + 1 : 0;
  for (unsigned i = 0; i < count; i++) {
    ZEnt *x = &ents[i];
    const char *rel = x->name + strip;
    if (!*rel) continue;   // the "<id>/" folder entry itself
    if (!strcmp(rel, ".modrepo")) {
      seterr(err, en, "refused: the zip contains a reserved file name (.modrepo)");
      goto done;
    }
    char path[700];
    if (snprintf(path, sizeof path, "%s/%s", dest, rel) >= (int)sizeof path || strlen(path) > 250) {
      seterr(err, en, "a file path in the zip is too long");
      goto done;
    }
    if (x->folder) {
      if (!mkdirs(path, 1)) {
        seterr(err, en, "cannot create a folder from the zip");
        goto done;
      }
      continue;
    }
    if (x->lho + 30 > n || u32(z + x->lho) != 0x04034b50) {
      seterr(err, en, "the zip is damaged (%.60s)", x->name);
      goto done;
    }
    uint64_t doff = x->lho + 30 + u16(z + x->lho + 26) + u16(z + x->lho + 28);
    if (doff + x->csize > n) {
      seterr(err, en, "the zip is damaged (%.60s)", x->name);
      goto done;
    }
    unsigned char *buf = NULL;
    size_t blen = (size_t)x->usize;
    if (blen) {
      buf = (unsigned char *)malloc(blen);
      if (!buf) {
        seterr(err, en, "out of memory");
        goto done;
      }
      if (x->method == 0) {
        if (x->csize != x->usize) {
          free(buf);
          seterr(err, en, "the zip is damaged (%.60s)", x->name);
          goto done;
        }
        memcpy(buf, z + doff, blen);
      } else {
        z_stream zs;
        memset(&zs, 0, sizeof zs);
        int rc = inflateInit2(&zs, -15);
        if (rc == Z_OK) {
          zs.next_in = (Bytef *)(z + doff);
          zs.avail_in = (uInt)x->csize;
          zs.next_out = buf;
          zs.avail_out = (uInt)blen;
          rc = inflate(&zs, Z_FINISH);
          int good = rc == Z_STREAM_END && zs.total_out == blen;
          inflateEnd(&zs);
          rc = good ? Z_OK : Z_DATA_ERROR;
        }
        if (rc != Z_OK) {
          free(buf);
          seterr(err, en, "the zip is damaged (%.60s)", x->name);
          goto done;
        }
      }
      if ((uint32_t)crc32(0, buf, (uInt)blen) != x->crc) {
        free(buf);
        seterr(err, en, "the zip is damaged: checksum of %.60s", x->name);
        goto done;
      }
    }
    int wrote = mkdirs(path, 0);
    FILE *f = wrote ? fopen(path, "wb") : NULL;
    if (!f || (blen && fwrite(buf, 1, blen, f) != blen) || fclose(f) != 0) {
      free(buf);
      seterr(err, en, "cannot write %.60s", rel);
      goto done;
    }
    free(buf);
  }
  ok = 1;
done:
  free(ents);
  return ok;
}

// ------------------------------------------------------------------ install and uninstall

static int read_marker(const char *dir, char *version, size_t vn) {
  char p[700], line[160];
  snprintf(p, sizeof p, "%s/.modrepo", dir);
  FILE *f = fopen(p, "rb");
  if (!f) return 0;
  if (version && vn) version[0] = 0;
  while (fgets(line, sizeof line, f))
    if (!strncmp(line, "version=", 8) && version && vn) {
      line[strcspn(line, "\r\n")] = 0;
      copy_utf8(version, vn, line + 8);
    }
  fclose(f);
  return 1;
}

int modrepo_installed(const char *mods_dir, const char *id, char *version, size_t vn) {
  if (!modrepo_id_ok(id)) return 0;
  char dir[700];
  snprintf(dir, sizeof dir, "%s/%s", mods_dir, id);
  if (!exists_dir(dir)) return 0;
  return read_marker(dir, version, vn);
}

int modrepo_install(const char *mods_dir, const RepoMod *m, const unsigned char *zip, size_t n, char *err, size_t en) {
  if (!modrepo_id_ok(m->id)) return seterr(err, en, "refused: bad mod id"), 0;
  if (!hex64(m->sha256) || m->size <= 0) return seterr(err, en, "refused: the index entry has no checksum"), 0;
  if ((long long)n != m->size) return seterr(err, en, "the download is %lld bytes, the index says %lld: not installed", (long long)n, m->size), 0;
  char got[65];
  modrepo_sha256_hex(zip, n, got);
  char want[65];
  for (int i = 0; i < 65; i++) want[i] = (char)tolower((unsigned char)m->sha256[i]);
  if (strcmp(got, want)) return seterr(err, en, "the download does not match its checksum: not installed"), 0;
  if (!exists_dir(mods_dir)) return seterr(err, en, "the mods folder does not exist"), 0;

  char dest[700], stage[700], old[700];
  snprintf(dest, sizeof dest, "%s/%s", mods_dir, m->id);
  snprintf(stage, sizeof stage, "%s/.mb-new-%s", mods_dir, m->id);
  snprintf(old, sizeof old, "%s/.mb-old-%s", mods_dir, m->id);
  int had = exists_dir(dest);
  if (had && !read_marker(dest, NULL, 0)) return seterr(err, en, "a mod folder named %s is already in your mods folder (not from the browser); remove it first", m->id), 0;
  if (!modrepo_rmtree(stage) || !modrepo_rmtree(old)) return seterr(err, en, "cannot clear an earlier install attempt"), 0;

  if (!modrepo_unzip(zip, n, m->id, stage, err, en)) {
    modrepo_rmtree(stage);
    return 0;
  }
  ModManifest mf;
  int good = 0;
  manifest_load(&mf, stage, 0);
  if (mf.error) seterr(err, en, "the mod's mod.toml is not usable: %.120s", mf.error);
  else if (!mf.id || strcmp(mf.id, m->id)) seterr(err, en, "the mod's own id (%s) is not the index id (%s)", mf.id ? mf.id : "none", m->id);
  else good = 1;
  manifest_free(&mf);
  if (!good) {
    modrepo_rmtree(stage);
    return 0;
  }
  char marker[700];
  snprintf(marker, sizeof marker, "%s/.modrepo", stage);
  FILE *f = fopen(marker, "wb");
  if (!f || fprintf(f, "id=%s\nversion=%s\nsha256=%s\n", m->id, m->version, want) < 0 || fclose(f) != 0) {
    seterr(err, en, "cannot write the install record");
    modrepo_rmtree(stage);
    return 0;
  }
  if (had && rename(dest, old) != 0) {
    seterr(err, en, "cannot replace the installed version (is the game using its files?)");
    modrepo_rmtree(stage);
    return 0;
  }
  if (rename(stage, dest) != 0) {
    seterr(err, en, "cannot move the mod into place");
    if (had) rename(old, dest);
    modrepo_rmtree(stage);
    return 0;
  }
  if (had) modrepo_rmtree(old);
  return 1;
}

int modrepo_uninstall(const char *mods_dir, const char *id, char *err, size_t en) {
  if (!modrepo_id_ok(id)) return seterr(err, en, "refused: bad mod id"), 0;
  char dir[700];
  snprintf(dir, sizeof dir, "%s/%s", mods_dir, id);
  if (!exists_dir(dir)) return seterr(err, en, "%s is not installed", id), 0;
  if (GetFileAttributesA(dir) & FILE_ATTRIBUTE_REPARSE_POINT) return seterr(err, en, "refused: %s is a link", id), 0;
  if (!read_marker(dir, NULL, 0)) return seterr(err, en, "%s was not installed by the browser, so the browser will not delete it", id), 0;
  if (!modrepo_rmtree(dir)) return seterr(err, en, "could not remove every file of %s (is the game using them?)", id), 0;
  return 1;
}
