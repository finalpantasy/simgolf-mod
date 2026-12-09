// Course sharing, the file side, see share_files.h.
#pragma clang diagnostic error "-Wimplicit-function-declaration"

#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "port/fs.h"
#include "port/share_files.h"

static void fail(char *err, size_t n, const char *fmt, const char *a) {
  if (err && n) snprintf(err, n, fmt, a ? a : "");
}

int share_saves_dir(char *out, size_t n) {
  char p[800];
  if (!fs_resolve("Saved Games\\x.sve", p, sizeof p, 1)) return 0;
  char *s = strrchr(p, '/');
  char *b = strrchr(p, '\\');
  if (b > s) s = b;
  if (!s) return 0;
  *s = 0;
  if (strlen(p) >= n) return 0;
  strcpy(out, p);
  return 1;
}

int share_dir(char *out, size_t n) {
  char saves[800];
  if (!share_saves_dir(saves, sizeof saves)) return 0;
  char *s = strrchr(saves, '/');
  char *b = strrchr(saves, '\\');
  if (b > s) s = b;
  if (!s) return 0;
  *s = 0;
  char p[860];
  snprintf(p, sizeof p, "%s\\Shared Courses", saves);
  CreateDirectoryA(p, NULL);
  DWORD at = GetFileAttributesA(p);
  if (at == INVALID_FILE_ATTRIBUTES || !(at & FILE_ATTRIBUTE_DIRECTORY) || strlen(p) >= n) return 0;
  strcpy(out, p);
  return 1;
}

static uint8_t *read_all(const char *path, size_t max, size_t *n, char *err, size_t errn) {
  HANDLE h = CreateFileA(path, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
  if (h == INVALID_HANDLE_VALUE) { fail(err, errn, "Cannot open %s.", path); return NULL; }
  LARGE_INTEGER sz;
  if (!GetFileSizeEx(h, &sz) || sz.QuadPart < 0 || (unsigned long long)sz.QuadPart > max) {
    CloseHandle(h);
    fail(err, errn, "%s is too big.", path);
    return NULL;
  }
  uint8_t *b = (uint8_t *)malloc((size_t)sz.QuadPart + 1);
  DWORD got = 0;
  if (!b || !ReadFile(h, b, (DWORD)sz.QuadPart, &got, NULL) || got != (DWORD)sz.QuadPart) {
    free(b);
    CloseHandle(h);
    fail(err, errn, "Cannot read %s.", path);
    return NULL;
  }
  CloseHandle(h);
  *n = (size_t)sz.QuadPart;
  return b;
}

// Creates a new file; fails if the name is taken, so nothing is ever replaced.
static int write_new(const char *path, const void *data, size_t n) {
  HANDLE h = CreateFileA(path, GENERIC_WRITE, 0, NULL, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, NULL);
  if (h == INVALID_HANDLE_VALUE) return 0;
  DWORD put = 0;
  int ok = n == 0 || (WriteFile(h, data, (DWORD)n, &put, NULL) && put == (DWORD)n);
  if (ok) FlushFileBuffers(h);
  CloseHandle(h);
  if (!ok) DeleteFileA(path);
  return ok;
}

int share_read(const char *file, ScPack *pack, ScManifest *m, char *err, size_t errn) {
  size_t n = 0;
  uint8_t *b = read_all(file, SC_MAX_PACKAGE, &n, err, errn);
  if (!b) return 0;
  int ok = sc_zip_unpack(b, n, pack, err, errn);
  free(b);
  if (!ok) return 0;
  if (!sc_pack_check(pack, m, err, errn)) { sc_pack_free(pack); return 0; }
  return 1;
}

// ------------------------------------------------------------------ listing

static int newest_first(const void *a, const void *b) {
  const ShareFileInfo *x = (const ShareFileInfo *)a, *y = (const ShareFileInfo *)b;
  return strcmp(y->m.created, x->m.created) ? strcmp(y->m.created, x->m.created) : strcmp(x->file, y->file);
}

static void find_imported(ShareFileInfo *list, int n) {
  char dir[800], pat[860];
  if (!share_saves_dir(dir, sizeof dir)) return;
  snprintf(pat, sizeof pat, "%s\\*.sve.shared.json", dir);
  WIN32_FIND_DATAA fd;
  HANDLE h = FindFirstFileA(pat, &fd);
  if (h == INVALID_HANDLE_VALUE) return;
  do {
    char path[1000];
    size_t len = 0;
    snprintf(path, sizeof path, "%s\\%s", dir, fd.cFileName);
    uint8_t *b = read_all(path, 1 << 18, &len, NULL, 0);
    if (!b) continue;
    ScManifest m;
    if (sc_manifest_parse((const char *)b, len, &m, NULL, 0))
      for (int i = 0; i < n; i++)
        if (list[i].ok && !strcmp(list[i].m.content_sha256, m.content_sha256)) {
          snprintf(list[i].imported_as, sizeof list[i].imported_as, "%.*s", (int)(strlen(fd.cFileName) - strlen(".sve.shared.json")), fd.cFileName);
        }
    free(b);
  } while (FindNextFileA(h, &fd));
  FindClose(h);
}

int share_list(ShareFileInfo **out) {
  *out = NULL;
  char dir[800], pat[860];
  if (!share_dir(dir, sizeof dir)) return 0;
  snprintf(pat, sizeof pat, "%s\\*.sgcourse", dir);
  int cap = 16, n = 0;
  ShareFileInfo *list = (ShareFileInfo *)calloc((size_t)cap, sizeof *list);
  if (!list) return 0;
  WIN32_FIND_DATAA fd;
  HANDLE h = FindFirstFileA(pat, &fd);
  if (h != INVALID_HANDLE_VALUE) {
    do {
      if ((fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) || n >= 64) continue;
      if (n == cap) {
        cap *= 2;
        ShareFileInfo *nl = (ShareFileInfo *)realloc(list, (size_t)cap * sizeof *list);
        if (!nl) break;
        list = nl;
      }
      ShareFileInfo *e = &list[n];
      memset(e, 0, sizeof *e);
      snprintf(e->file, sizeof e->file, "%s\\%s", dir, fd.cFileName);
      e->size_kb = (unsigned)(((unsigned long long)fd.nFileSizeHigh << 32 | fd.nFileSizeLow) / 1024);
      ScPack p;
      e->ok = share_read(e->file, &p, &e->m, e->err, sizeof e->err);
      if (e->ok) {
        const ScFile *t = sc_pack_find(&p, "thumbnail.png");
        if (t && (e->png = (uint8_t *)malloc(t->size))) { memcpy(e->png, t->data, t->size); e->png_n = t->size; }
        sc_pack_free(&p);
      }
      n++;
    } while (FindNextFileA(h, &fd));
    FindClose(h);
  }
  if (n > 1) qsort(list, (size_t)n, sizeof *list, newest_first);
  find_imported(list, n);
  *out = list;
  return n;
}

void share_list_free(ShareFileInfo *list, int n) {
  for (int i = 0; i < n; i++) free(list[i].png);
  free(list);
}

// ------------------------------------------------------------------ import

static int name_taken(const char *dir, const char *stem) {
  char pat[900];
  snprintf(pat, sizeof pat, "%s\\%s.sve*", dir, stem);
  WIN32_FIND_DATAA fd;
  HANDLE h = FindFirstFileA(pat, &fd);
  if (h == INVALID_HANDLE_VALUE) return 0;
  FindClose(h);
  return 1;
}

int share_import(const char *file, char *saved_name, size_t n, char *err, size_t errn) {
  ScPack pack;
  ScManifest m;
  if (!share_read(file, &pack, &m, err, errn)) return 0;
  char dir[800], stem[48], pick[64];
  if (!share_saves_dir(dir, sizeof dir)) { sc_pack_free(&pack); fail(err, errn, "The Saved Games folder is not available.", NULL); return 0; }
  if (!sc_file_stem(m.name, stem, 40)) strcpy(stem, "Shared course");
  snprintf(pick, sizeof pick, "%s", stem);
  for (int k = 2; name_taken(dir, pick); k++) {
    if (k > 99) { sc_pack_free(&pack); fail(err, errn, "Too many saves with this name already.", NULL); return 0; }
    snprintf(pick, sizeof pick, "%s (%d)", stem, k);
  }
  char made[SC_MAX_FILES + 1][900];
  int nmade = 0, ok = 1;
  for (int i = 0; ok && i < pack.n; i++) {
    const char *p = pack.f[i].path;
    if (!strncmp(p, "course/course.sve", 17)) {
      char path[900];
      snprintf(path, sizeof path, "%s\\%s.sve%s", dir, pick, p + 17);
      ok = write_new(path, pack.f[i].data, pack.f[i].size);
      if (ok) strcpy(made[nmade++], path);
    }
  }
  if (ok) {   // the marker: this save came from a shared package (the load rules read it)
    const ScFile *mf = sc_pack_find(&pack, "manifest.json");
    char path[900];
    snprintf(path, sizeof path, "%s\\%s.sve.shared.json", dir, pick);
    ok = write_new(path, mf->data, mf->size);
    if (ok) strcpy(made[nmade++], path);
  }
  if (!ok) {
    for (int i = 0; i < nmade; i++) DeleteFileA(made[i]);   // only files this call created
    fail(err, errn, "Could not write the save into Saved Games.", NULL);
  } else if (saved_name && n) snprintf(saved_name, n, "%s", pick);
  sc_pack_free(&pack);
  return ok;
}

// ------------------------------------------------------------------ export

int share_collect_save(const char *base, ScPack *pack, char *err, size_t errn) {
  char dir[800], pat[900];
  if (!share_saves_dir(dir, sizeof dir)) { fail(err, errn, "The Saved Games folder is not available.", NULL); return 0; }
  snprintf(pat, sizeof pat, "%s\\%s.sve*", dir, base);
  WIN32_FIND_DATAA fd;
  HANDLE h = FindFirstFileA(pat, &fd);
  if (h == INVALID_HANDLE_VALUE) { fail(err, errn, "The course could not be saved.", NULL); return 0; }
  size_t blen = strlen(base) + 4;   // "<base>.sve"
  int have_sve = 0;
  do {
    if (strlen(fd.cFileName) < blen) continue;
    const char *suffix = fd.cFileName + blen;
    if (*suffix && *suffix != '.') continue;
    char entry[96];
    snprintf(entry, sizeof entry, "course/course.sve%s", suffix);
    size_t n = strlen(suffix);
    if (!sc_entry_allowed(entry) || (n >= 4 && !strcmp(suffix + n - 4, ".tmp"))) continue;   // unknown or half-written companions stay behind
    char path[1000];
    size_t len = 0;
    snprintf(path, sizeof path, "%s\\%s", dir, fd.cFileName);
    uint8_t *b = read_all(path, SC_MAX_ENTRY, &len, err, errn);
    if (!b) { FindClose(h); return 0; }
    int added = sc_pack_add(pack, entry, b, (uint32_t)len);
    free(b);
    if (!added) { FindClose(h); fail(err, errn, "Too many files to share.", NULL); return 0; }
    if (!*suffix) have_sve = 1;
  } while (FindNextFileA(h, &fd));
  FindClose(h);
  if (!have_sve) fail(err, errn, "The course could not be saved.", NULL);
  return have_sve;
}

void share_remove_save(const char *base) {
  char dir[800], pat[900];
  if (!share_saves_dir(dir, sizeof dir)) return;
  snprintf(pat, sizeof pat, "%s\\%s.sve*", dir, base);
  WIN32_FIND_DATAA fd;
  HANDLE h = FindFirstFileA(pat, &fd);
  if (h == INVALID_HANDLE_VALUE) return;
  size_t blen = strlen(base) + 4;
  do {
    if (strlen(fd.cFileName) < blen || (fd.cFileName[blen] && fd.cFileName[blen] != '.')) continue;
    char path[1000];
    snprintf(path, sizeof path, "%s\\%s", dir, fd.cFileName);
    DeleteFileA(path);
  } while (FindNextFileA(h, &fd));
  FindClose(h);
}

int share_write_package(const ScPack *pack, const char *stem, char *out, size_t outn, char *err, size_t errn) {
  char dir[800];
  if (!share_dir(dir, sizeof dir)) { fail(err, errn, "The Shared Courses folder is not available.", NULL); return 0; }
  uint8_t *z = NULL;
  size_t zn = 0;
  if (!sc_zip_pack(pack, &z, &zn) || zn > SC_MAX_PACKAGE) { free(z); fail(err, errn, "The course is too big to share.", NULL); return 0; }
  char path[900];
  int ok = 0;
  for (int k = 1; k < 100 && !ok; k++) {
    if (k == 1) snprintf(path, sizeof path, "%s\\%s.sgcourse", dir, stem);
    else snprintf(path, sizeof path, "%s\\%s (%d).sgcourse", dir, stem, k);
    ok = write_new(path, z, zn);   // never replaces a file
  }
  free(z);
  if (!ok) { fail(err, errn, "Could not write the file into Shared Courses.", NULL); return 0; }
  snprintf(out, outn, "%s", path);
  return 1;
}

int share_is_imported_save(const char *save_path) {
  char p[900];
  if (!save_path || strlen(save_path) > 800) return 0;
  snprintf(p, sizeof p, "%s.shared.json", save_path);
  DWORD at = GetFileAttributesA(p);
  return at != INVALID_FILE_ATTRIBUTES && !(at & FILE_ATTRIBUTE_DIRECTORY);
}

int share_open_folder(const char *path, const char *select_file) {
  static int allowed = -1;
  if (allowed < 0) allowed = !(getenv("SIMGOLF_NO_SHELL") || getenv("SIMGOLF_MUTE"));   // automated runs never open windows
  if (!allowed) {
    fprintf(stderr, "share: (automated run) would open %s\n", select_file ? select_file : path);
    return 0;
  }
  if (select_file && *select_file) {
    char args[1100];
    snprintf(args, sizeof args, "/select,\"%s\"", select_file);
    ShellExecuteA(NULL, "open", "explorer.exe", args, NULL, SW_SHOWNORMAL);
  } else ShellExecuteA(NULL, "explore", path, NULL, NULL, SW_SHOWNORMAL);
  return 1;
}
