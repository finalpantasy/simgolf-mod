// The mod browser, presenter side, see modbrowser.h.
#pragma clang diagnostic error "-Wimplicit-function-declaration"

#include "port/modbrowser.h"

#define WIN32_LEAN_AND_MEAN
#include <windows.h>

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "mods/modrepo.h"
#include "port/hd_art.h"
#include "port/update_check.h"

#ifndef SIMGOLF_VERSION
#define SIMGOLF_VERSION "dev"
#endif

#define INDEX_URL "https://raw.githubusercontent.com/finalpantasy/simgolf-mod/main/mods/index.json"
#define INDEX_MAX (1 << 20)
#define SHOT_MAX (3 << 20)
#define NET_TIMEOUT_MS 15000

static CRITICAL_SECTION g_cs;
static int g_cs_ready;
static void lock(void) {
  if (!g_cs_ready) {
    InitializeCriticalSection(&g_cs);
    g_cs_ready = 1;
  }
  EnterCriticalSection(&g_cs);
}
static void unlock(void) { LeaveCriticalSection(&g_cs); }

static const char *index_url(int *allow_local) {
  const char *e = getenv("SIMGOLF_MODS_INDEX");
  if (e && *e) {
    *allow_local = 1;
    return e;
  }
  *allow_local = 0;
  return INDEX_URL;
}

static void host_of(const char *url, char *out, size_t n) {
  const char *h = strstr(url, "://");
  if (!h) {
    snprintf(out, n, "a local file");
    return;
  }
  h += 3;
  size_t l = strcspn(h, "/");
  if (!l) snprintf(out, n, "a local file");
  else snprintf(out, n, "%.*s", (int)(l < n - 1 ? l : n - 1), h);
}

void mb_setup(ModBrowse *b, const char *mods_dir) {
  int local;
  const char *u = index_url(&local);
  snprintf(b->game_version, sizeof b->game_version, "%s", SIMGOLF_VERSION);
  snprintf(b->mods_dir, sizeof b->mods_dir, "%s", mods_dir ? mods_dir : "");
  host_of(u, b->index_host, sizeof b->index_host);
}

// ------------------------------------------------------------------ the index

static struct {
  volatile LONG running, done;
  int ok;
  RepoIndex idx;
  char err[240];
} g_ix;

static DWORD WINAPI index_thread(LPVOID arg) {
  (void)arg;
  int local;
  const char *url = index_url(&local);
  char *body = NULL;
  size_t n = 0;
  RepoIndex x;
  memset(&x, 0, sizeof x);
  char err[240] = "";
  int ok = 0;
  if (!local && !modrepo_url_ok(url, 0)) snprintf(err, sizeof err, "The index address is not https.");
  else if (!upd_fetch_memory(url, &body, &n, INDEX_MAX, NET_TIMEOUT_MS)) snprintf(err, sizeof err, "No answer from %s. Check your connection and try Refresh.", url);
  else if (!modrepo_parse(body, url, local, &x, err, sizeof err)) {
    char tmp[240];
    snprintf(tmp, sizeof tmp, "The index is not usable: %.200s", err);
    snprintf(err, sizeof err, "%s", tmp);
  } else ok = 1;
  free(body);
  fprintf(stderr, "modbrowser: index %s: %s (%d mods%s%s)\n", url, ok ? "loaded" : err, ok ? x.n : 0, ok && x.skipped ? ", skipped: " : "", ok && x.skipped ? x.skipped_note : "");
  lock();
  modrepo_free(&g_ix.idx);
  g_ix.idx = x;
  g_ix.ok = ok;
  snprintf(g_ix.err, sizeof g_ix.err, "%s", err);
  unlock();
  InterlockedExchange(&g_ix.done, 1);
  InterlockedExchange(&g_ix.running, 0);
  return 0;
}

// ------------------------------------------------------------------ install

static struct {
  volatile LONG running, done;
  RepoMod mod;
  char mods_dir[500];
  int ok;
  char text[160];
  char msg[260];
} g_in;

static void in_text(const char *fmt, const char *a) {
  lock();
  snprintf(g_in.text, sizeof g_in.text, fmt, a);
  unlock();
}

static DWORD WINAPI install_thread(LPVOID arg) {
  (void)arg;
  RepoMod m = g_in.mod;
  char err[240] = "", *zip = NULL;
  size_t n = 0;
  int ok = 0;
  in_text("Downloading %s", m.name);
  if (!upd_fetch_memory(m.url, &zip, &n, (size_t)m.size, NET_TIMEOUT_MS)) snprintf(err, sizeof err, "The download did not work or was not the size the index lists. Nothing was changed.");
  else {
    in_text("Checking and installing %s", m.name);
    ok = modrepo_install(g_in.mods_dir, &m, (const unsigned char *)zip, n, err, sizeof err);
  }
  free(zip);
  fprintf(stderr, "modbrowser: install %s %s: %s\n", m.id, ok ? "ok" : "FAILED", ok ? m.version : err);
  lock();
  g_in.ok = ok;
  if (ok) snprintf(g_in.msg, sizeof g_in.msg, "Installed %s %s. Turn it on and restart the game to use it.", m.name, m.version);
  else {
    if (err[0] >= 'a' && err[0] <= 'z') err[0] = (char)(err[0] - 32);
    snprintf(g_in.msg, sizeof g_in.msg, "%s was not installed. %.200s", m.name, err);
  }
  unlock();
  InterlockedExchange(&g_in.done, 1);
  InterlockedExchange(&g_in.running, 0);
  return 0;
}

// ------------------------------------------------------------------ screenshot

static struct {
  volatile LONG running, done;
  int idx;
  RepoMod mod;
  char *data;
  size_t n;
} g_sh;

static DWORD WINAPI shot_thread(LPVOID arg) {
  (void)arg;
  char *d = NULL;
  size_t n = 0;
  if (!upd_fetch_memory(g_sh.mod.screenshot, &d, &n, SHOT_MAX, NET_TIMEOUT_MS)) {
    free(d);
    d = NULL;
    n = 0;
  }
  lock();
  g_sh.data = d;
  g_sh.n = n;
  unlock();
  InterlockedExchange(&g_sh.done, 1);
  InterlockedExchange(&g_sh.running, 0);
  return 0;
}

static void drop_pictures(ModBrowse *b) {
  for (int i = 0; i < MODREPO_MAX_MODS; i++) {
    if (b->shot[i]) SDL_DestroyTexture(b->shot[i]);
    b->shot[i] = NULL;
    b->shot_state[i] = 0;
  }
}

static SDL_Texture *texture_from_file(SDL_Renderer *r, const char *path) {
  int w = 0, h = 0;
  uint32_t *px = hd_art_load_png(path, &w, &h);
  if (!px) return NULL;
  SDL_Texture *t = NULL;
  if (w >= 4 && h >= 4 && w <= 2048 && h <= 2048 && (t = SDL_CreateTexture(r, SDL_PIXELFORMAT_ARGB8888, SDL_TEXTUREACCESS_STATIC, w, h))) {
    SDL_UpdateTexture(t, NULL, px, w * 4);
    SDL_SetTextureBlendMode(t, SDL_BLENDMODE_BLEND);
    SDL_SetTextureScaleMode(t, SDL_ScaleModeLinear);
  }
  free(px);
  return t;
}

// ------------------------------------------------------------------ per frame

int mb_poll(ModBrowse *b, SDL_Renderer *r, double now) {
  int changed = 0;
  if (!b->mods_dir[0]) return 0;

  if (b->req_refresh && !g_ix.running) {
    b->req_refresh = 0;
    b->state = MB_LOADING;
    b->err[0] = 0;
    InterlockedExchange(&g_ix.done, 0);
    InterlockedExchange(&g_ix.running, 1);
    HANDLE h = CreateThread(NULL, 0, index_thread, NULL, 0, NULL);
    if (h) CloseHandle(h);
    else {
      InterlockedExchange(&g_ix.running, 0);
      b->state = MB_FAILED;
      snprintf(b->err, sizeof b->err, "Could not start the download.");
    }
  }
  if (g_ix.done) {
    InterlockedExchange(&g_ix.done, 0);
    lock();
    if (g_ix.ok) {
      modrepo_free(&b->idx);
      b->idx = g_ix.idx;
      memset(&g_ix.idx, 0, sizeof g_ix.idx);
      b->state = MB_READY;
      b->err[0] = 0;
      drop_pictures(b);
      b->selected = b->idx.n ? 0 : -1;
    } else {
      b->state = MB_FAILED;
      snprintf(b->err, sizeof b->err, "%s", g_ix.err);
    }
    unlock();
    changed = 1;
  }

  if (b->req_install[0]) {
    const RepoMod *m = modrepo_find(&b->idx, b->req_install);
    b->req_install[0] = 0;
    if (!m || g_in.running) {
      b->busy = 0;
    } else if (!modrepo_game_ok(b->game_version, m->min_game)) {
      b->busy = 0;
      snprintf(b->msg, sizeof b->msg, "%s needs SimGolf Remastered %s or newer.", m->name, m->min_game);
      b->msg_bad = 1, b->msg_until = now + 9000;
    } else {
      g_in.mod = *m;
      snprintf(g_in.mods_dir, sizeof g_in.mods_dir, "%s", b->mods_dir);
      g_in.text[0] = 0;
      InterlockedExchange(&g_in.done, 0);
      InterlockedExchange(&g_in.running, 1);
      b->busy = 1;
      snprintf(b->busy_id, sizeof b->busy_id, "%s", m->id);
      snprintf(b->busy_text, sizeof b->busy_text, "Starting");
      HANDLE h = CreateThread(NULL, 0, install_thread, NULL, 0, NULL);
      if (h) CloseHandle(h);
      else {
        InterlockedExchange(&g_in.running, 0);
        b->busy = 0;
      }
    }
  }
  if (g_in.running) {
    lock();
    if (g_in.text[0]) snprintf(b->busy_text, sizeof b->busy_text, "%s", g_in.text);
    unlock();
  }
  if (g_in.done) {
    InterlockedExchange(&g_in.done, 0);
    lock();
    snprintf(b->msg, sizeof b->msg, "%s", g_in.msg);
    b->msg_bad = !g_in.ok;
    unlock();
    b->msg_until = now + 12000;
    b->busy = 0;
    changed = 1;
  }

  if (b->req_uninstall[0]) {
    char err[200] = "", id[48];
    snprintf(id, sizeof id, "%s", b->req_uninstall);
    b->req_uninstall[0] = 0;
    const RepoMod *m = modrepo_find(&b->idx, id);
    int ok = modrepo_uninstall(b->mods_dir, id, err, sizeof err);
    fprintf(stderr, "modbrowser: uninstall %s %s%s%s\n", id, ok ? "ok" : "FAILED", ok ? "" : ": ", ok ? "" : err);
    if (ok) snprintf(b->msg, sizeof b->msg, "Uninstalled %s.", m ? m->name : id);
    else snprintf(b->msg, sizeof b->msg, "%s", err);
    b->msg_bad = !ok;
    b->msg_until = now + 9000;
    changed = 1;
  }

  // the picture of the selected entry
  if (g_sh.done) {
    InterlockedExchange(&g_sh.done, 0);
    int i = g_sh.idx;
    char *d;
    size_t n;
    lock();
    d = g_sh.data;
    n = g_sh.n;
    g_sh.data = NULL;
    unlock();
    int got = 0;
    if (d && n && i >= 0 && i < b->idx.n && !strcmp(b->idx.mods[i].id, g_sh.mod.id)) {
      char dir[600], path[700];
      snprintf(dir, sizeof dir, "%s/.mb-cache", b->mods_dir);
      CreateDirectoryA(dir, NULL);
      snprintf(path, sizeof path, "%s/%s.png", dir, g_sh.mod.id);
      FILE *f = fopen(path, "wb");
      if (f && fwrite(d, 1, n, f) == n && fclose(f) == 0) {
        b->shot[i] = texture_from_file(r, path);
        got = b->shot[i] != NULL;
      } else if (f) fclose(f);
      remove(path);
      RemoveDirectoryA(dir);   // only succeeds while empty
    }
    free(d);
    if (i >= 0 && i < MODREPO_MAX_MODS) b->shot_state[i] = got ? 2 : 3;
  }
  if (b->state == MB_READY && b->idx.n > 0 && !g_sh.running && !g_sh.done) {
    // the selected entry first, then the rest in list order, one picture at a time
    int i = (b->selected >= 0 && b->selected < b->idx.n && !b->shot_state[b->selected]) ? b->selected : -1;
    for (int k = 0; i < 0 && k < b->idx.n; k++)
      if (!b->shot_state[k]) i = k;
    if (i < 0) return changed;
    if (!b->shot_state[i] && b->idx.mods[i].screenshot[0]) {
      b->shot_state[i] = 1;
      g_sh.idx = i;
      g_sh.mod = b->idx.mods[i];
      InterlockedExchange(&g_sh.running, 1);
      HANDLE h = CreateThread(NULL, 0, shot_thread, NULL, 0, NULL);
      if (h) CloseHandle(h);
      else {
        InterlockedExchange(&g_sh.running, 0);
        b->shot_state[i] = 3;
      }
    } else if (!b->shot_state[i]) b->shot_state[i] = 3;
  }
  return changed;
}

void mb_shutdown(ModBrowse *b) {
  drop_pictures(b);
  modrepo_free(&b->idx);
}
