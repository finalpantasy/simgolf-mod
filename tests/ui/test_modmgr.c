// Unit tests for the Mods screen's model (simgolf mod, card task-22): search, filters, sorting, load
// order edits, profile edits and writing load_order.toml. The model is port/src/mods/modmgr.c; the
// screen (mods_frosted.c) only draws it.
//
//   modmgr_tests.exe [TEMP_DIR]
// Builds a small mods folder under TEMP_DIR/modmgr_fixture, prints one line per failed check and a
// summary; exit 0 when all pass. tools/check.sh runs it (stage "mod manager").

#include <direct.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "mods/modmgr.h"

static int g_checks, g_fails;
static const char *g_test = "";

static void check(int ok, const char *fmt, ...) {
  g_checks++;
  if (ok) return;
  g_fails++;
  va_list ap;
  va_start(ap, fmt);
  printf("FAIL [%s] ", g_test);
  vprintf(fmt, ap);
  printf("\n");
  va_end(ap);
}
#define CHECK(c, ...) check((c), __VA_ARGS__)

static char g_dir[600];

static void write_file(const char *path, const char *text) {
  FILE *f = fopen(path, "wb");
  if (f) {
    fputs(text, f);
    fclose(f);
  }
}

static void mod(const char *id, const char *toml) {
  char d[700], p[760];
  snprintf(d, sizeof d, "%s/%s", g_dir, id);
  _mkdir(d);
  snprintf(p, sizeof p, "%s/mod.toml", d);
  write_file(p, toml);
}

static void fixture(const char *tmp) {
  snprintf(g_dir, sizeof g_dir, "%s/modmgr_fixture", tmp);
  _mkdir(tmp);
  _mkdir(g_dir);
  char p[700];
  snprintf(p, sizeof p, "%s/builtin", g_dir);
  _mkdir(p);
  mod("alpha", "id=\"alpha\"\nname=\"Alpha Greens\"\nversion=\"1.0.0\"\nauthors=[\"Zed\"]\n"
               "description=\"Cheaper green fees\"\ntags=[\"economy\"]\n[touches.data]\n\"economy.green_fee\"=\"set\"\n");
  mod("beta", "id=\"beta\"\nname=\"beta bar\"\nversion=\"1.2.0\"\nauthors=[\"Ann\"]\n"
              "description=\"A better bar\"\ntags=[\"Economy\",\"visual\"]\n[dependencies]\nalpha=\"^1.0\"\n"
              "[touches.data]\n\"economy.income\"=\"add\"\n");
  mod("gamma", "id=\"gamma\"\nname=\"Gamma Fees\"\nversion=\"0.5.0\"\nauthors=[\"Bob\"]\n"
               "description=\"Sets the same fee as Alpha\"\nchanges_saves=true\n"
               "[touches.data]\n\"economy.green_fee\"=\"set\"\n");
  mod("delta", "id=\"delta\"\nname=\"Delta Menu\"\nversion=\"2.0.0\"\nauthors=[\"Cy\"]\n"
               "description=\"Needs a library\"\n[dependencies]\nnolib=\">=1.0\"\n");
  mod("epsilon", "id=\"epsilon\"\nname=\"Epsilon\"\nversion=\"1.0.0\"\ndescription=\"No author\"\n");
  snprintf(p, sizeof p, "%s/load_order.toml", g_dir);
  write_file(p, "active = \"default\"\n\n[profiles.default]\nmods = [\"alpha\"]\n\n[profiles.other]\nmods = [\"epsilon\"]\n");
}

static void reset_disk(void) {
  char p[700];
  snprintf(p, sizeof p, "%s/load_order.toml", g_dir);
  write_file(p, "active = \"default\"\n\n[profiles.default]\nmods = [\"alpha\"]\n\n[profiles.other]\nmods = [\"epsilon\"]\n");
}

static int idx(ModMgr *m, const char *id) { return modmgr_find(m, id); }

static int view_ids(ModMgr *m, const ModView *v, char (*ids)[16], int max) {
  int out[32];
  int n = modmgr_view(m, v, out, 32);
  for (int i = 0; i < n && i < max; i++) snprintf(ids[i], 16, "%s", modmgr_manifest(m, out[i])->id);
  return n;
}

static int is(char (*ids)[16], int n, const char *csv) {
  char want[200], got[200] = "";
  snprintf(want, sizeof want, "%s", csv);
  for (int i = 0; i < n; i++) snprintf(got + strlen(got), sizeof got - strlen(got), "%s%s", i ? "," : "", ids[i]);
  if (strcmp(want, got)) printf("      got %s, wanted %s\n", got, want);
  return !strcmp(want, got);
}

// ------------------------------------------------------------------ tests

static void test_scan(void) {
  g_test = "scan";
  reset_disk();
  ModMgr *m = modmgr_open(g_dir, NULL, -1);
  CHECK(modmgr_count(m) == 5, "5 mods, got %d", modmgr_count(m));
  const ModInfo *a = modmgr_info(m, idx(m, "alpha"));
  CHECK(a->on && a->pos == 0 && a->load_pos == 0, "alpha is on and first");
  const ModInfo *b = modmgr_info(m, idx(m, "beta"));
  CHECK(!b->on && b->load_pos == -1, "beta is off");
  CHECK(modmgr_info(m, idx(m, "gamma"))->changes_saves, "gamma changes saves");
  CHECK(!modmgr_info(m, idx(m, "alpha"))->changes_saves, "alpha does not");
  CHECK(!modmgr_dirty(m), "fresh model is not dirty");
  CHECK(!strcmp(modmgr_profile(m), "default"), "active profile default");
  modmgr_close(m);
}

static void test_filter_sort(void) {
  g_test = "filter+sort";
  reset_disk();
  ModMgr *m = modmgr_open(g_dir, NULL, -1);
  char ids[32][16];
  ModView v;
  memset(&v, 0, sizeof v);
  int n = view_ids(m, &v, ids, 32);
  CHECK(n == 5 && is(ids, n, "alpha,beta,delta,epsilon,gamma"), "name sort ignores case (beta bar between alpha and delta)");

  v.sort = MM_SORT_AUTHOR;   // Ann beta, Bob gamma, Cy delta, Zed alpha, no author last
  n = view_ids(m, &v, ids, 32);
  CHECK(is(ids, n, "beta,gamma,delta,alpha,epsilon"), "author sort, no author last");

  modmgr_set_enabled(m, idx(m, "gamma"), 1);   // list: alpha, gamma
  modmgr_set_enabled(m, idx(m, "beta"), 1);    // alpha, gamma, beta
  v.sort = MM_SORT_LOAD;
  n = view_ids(m, &v, ids, 32);
  CHECK(is(ids, n, "alpha,gamma,beta,delta,epsilon"), "load order sort: loaded first then the rest by name");

  v.sort = MM_SORT_ENABLED;
  n = view_ids(m, &v, ids, 32);
  CHECK(is(ids, n, "alpha,beta,gamma,delta,epsilon"), "enabled first, each group by name");

  v.sort = MM_SORT_NAME;
  v.only_enabled = 1;
  n = view_ids(m, &v, ids, 32);
  CHECK(is(ids, n, "alpha,beta,gamma"), "filter enabled");
  v.only_enabled = 0;
  v.only_disabled = 1;
  n = view_ids(m, &v, ids, 32);
  CHECK(is(ids, n, "delta,epsilon"), "filter disabled");
  v.only_disabled = 0;

  v.only_conflicts = 1;   // alpha and gamma both set economy.green_fee
  n = view_ids(m, &v, ids, 32);
  CHECK(is(ids, n, "alpha,gamma"), "filter conflicts");
  v.only_conflicts = 0;

  snprintf(v.search, sizeof v.search, "FEE");
  n = view_ids(m, &v, ids, 32);
  CHECK(is(ids, n, "alpha,gamma"), "search finds description words, no case");
  snprintf(v.search, sizeof v.search, "bar better");
  n = view_ids(m, &v, ids, 32);
  CHECK(is(ids, n, "beta"), "all words must match");
  snprintf(v.search, sizeof v.search, "zed");
  n = view_ids(m, &v, ids, 32);
  CHECK(is(ids, n, "alpha"), "search finds authors");
  snprintf(v.search, sizeof v.search, "nothing like this");
  n = view_ids(m, &v, ids, 32);
  CHECK(n == 0, "no match is an empty list");
  v.search[0] = 0;

  snprintf(v.tag, sizeof v.tag, "economy");
  n = view_ids(m, &v, ids, 32);
  CHECK(is(ids, n, "alpha,beta"), "tag filter, no case");
  snprintf(v.tag, sizeof v.tag, "visual");
  v.only_enabled = 1;
  n = view_ids(m, &v, ids, 32);
  CHECK(is(ids, n, "beta"), "tag and enabled filters combine");

  char tags[8][24];
  int nt = modmgr_tags(m, tags, 8);
  CHECK(nt == 2 && !strcmp(tags[0], "economy") && !strcmp(tags[1], "visual"), "tags are lowercase, unique, sorted (%d)", nt);
  modmgr_close(m);
}

static void test_recent(void) {
  g_test = "recent";
  reset_disk();
  // make delta the newest mod.toml: rewrite it last
  mod("delta", "id=\"delta\"\nname=\"Delta Menu\"\nversion=\"2.0.0\"\nauthors=[\"Cy\"]\n"
               "description=\"Needs a library\"\n[dependencies]\nnolib=\">=1.0\"\n");
  ModMgr *m = modmgr_open(g_dir, NULL, -1);
  ModView v;
  memset(&v, 0, sizeof v);
  v.sort = MM_SORT_RECENT;
  char ids[32][16];
  int n = view_ids(m, &v, ids, 32);
  CHECK(n == 5, "all five listed");
  CHECK(modmgr_info(m, idx(m, "delta"))->added > 0, "mod.toml times are read");
  // times are whole seconds: the ones written in the same second tie and fall back to name order
  long newest = 0;
  for (int i = 0; i < 5; i++)
    if (modmgr_info(m, i)->added > newest) newest = modmgr_info(m, i)->added;
  CHECK(modmgr_info(m, idx(m, ids[0]))->added == newest, "the first mod is among the newest");
  modmgr_close(m);
}

static void test_order_edits(void) {
  g_test = "order";
  reset_disk();
  ModMgr *m = modmgr_open(g_dir, NULL, -1);
  const char *ids[8];
  modmgr_set_enabled(m, idx(m, "gamma"), 1);
  modmgr_set_enabled(m, idx(m, "epsilon"), 1);
  int n = modmgr_list(m, ids, 8);
  CHECK(n == 3 && !strcmp(ids[0], "alpha") && !strcmp(ids[1], "gamma") && !strcmp(ids[2], "epsilon"), "enable appends");
  CHECK(modmgr_dirty(m), "dirty after a change");
  CHECK(modmgr_move(m, idx(m, "epsilon"), -2), "move up");
  n = modmgr_list(m, ids, 8);
  CHECK(!strcmp(ids[0], "epsilon") && !strcmp(ids[1], "alpha") && !strcmp(ids[2], "gamma"), "epsilon first");
  CHECK(!modmgr_move(m, idx(m, "epsilon"), -1), "cannot move past the top");
  CHECK(modmgr_move(m, idx(m, "epsilon"), 99), "move clamps to the end");
  n = modmgr_list(m, ids, 8);
  CHECK(!strcmp(ids[2], "epsilon"), "epsilon last");
  CHECK(modmgr_move_to(m, idx(m, "gamma"), 0), "move to the top");
  n = modmgr_list(m, ids, 8);
  CHECK(!strcmp(ids[0], "gamma") && !strcmp(ids[1], "alpha"), "gamma first now");
  CHECK(!modmgr_move(m, idx(m, "beta"), 1), "a disabled mod cannot move");
  // the later mod wins the conflict: gamma is now first, so alpha wins
  char lines[4][320];
  int nl = modmgr_conflict_lines(m, idx(m, "alpha"), lines, 4);
  CHECK(nl == 1 && strstr(lines[0], "economy.green_fee") && strstr(lines[0], "Alpha Greens wins"), "alpha wins after gamma: %s",
        nl ? lines[0] : "(none)");
  modmgr_move(m, idx(m, "gamma"), 1);   // alpha, gamma
  nl = modmgr_conflict_lines(m, idx(m, "gamma"), lines, 4);
  CHECK(nl == 1 && strstr(lines[0], "Gamma Fees wins"), "gamma wins when it loads later: %s", nl ? lines[0] : "(none)");
  CHECK(modmgr_info(m, idx(m, "alpha"))->conflict && modmgr_info(m, idx(m, "gamma"))->conflict, "both flagged");
  CHECK(!modmgr_set_enabled(m, idx(m, "gamma"), 1), "enabling an enabled mod changes nothing");
  CHECK(modmgr_set_enabled(m, idx(m, "gamma"), 0), "disable");
  CHECK(!modmgr_info(m, idx(m, "alpha"))->conflict, "conflict gone with gamma off");
  modmgr_close(m);
}

static void test_deps(void) {
  g_test = "dependencies";
  reset_disk();
  ModMgr *m = modmgr_open(g_dir, NULL, -1);
  modmgr_set_enabled(m, idx(m, "alpha"), 0);   // beta needs alpha
  modmgr_set_enabled(m, idx(m, "beta"), 1);
  const ModInfo *a = modmgr_info(m, idx(m, "alpha"));
  CHECK(!a->on && a->load_pos >= 0 && a->auto_enabled, "alpha loads because beta needs it");
  modmgr_set_enabled(m, idx(m, "delta"), 1);
  const ModInfo *d = modmgr_info(m, idx(m, "delta"));
  CHECK(d->on && d->load_pos == -1 && d->missing_dep, "delta has a missing dependency and does not load");
  ModNote notes[8];
  int n = modmgr_notes(m, idx(m, "delta"), notes, 8);
  CHECK(n >= 1 && notes[0].level == MD_ERROR && strstr(notes[0].msg, "nolib"), "the resolver explains it: %s",
        n ? notes[0].msg : "(none)");
  CHECK(modmgr_resolution_errors(m) >= 1, "errors counted");
  ModView v;
  memset(&v, 0, sizeof v);
  v.only_conflicts = 1;
  char ids[32][16];
  n = view_ids(m, &v, ids, 32);
  CHECK(is(ids, n, "delta"), "the conflicts chip also lists missing dependencies");
  modmgr_close(m);
}

static void test_restart(void) {
  g_test = "restart";
  reset_disk();
  const char *running[] = {"alpha"};
  ModMgr *m = modmgr_open(g_dir, running, 1);
  CHECK(!modmgr_restart_needed(m), "nothing changed, no restart");
  modmgr_set_enabled(m, idx(m, "epsilon"), 1);
  CHECK(modmgr_restart_needed(m) && modmgr_info(m, idx(m, "epsilon"))->needs_restart, "a new mod needs a restart");
  CHECK(!modmgr_info(m, idx(m, "alpha"))->needs_restart, "alpha itself is unchanged");
  modmgr_set_enabled(m, idx(m, "epsilon"), 0);
  CHECK(!modmgr_restart_needed(m), "back to the running set: no restart");
  modmgr_set_enabled(m, idx(m, "alpha"), 0);
  CHECK(modmgr_restart_needed(m) && modmgr_info(m, idx(m, "alpha"))->needs_restart, "turning a running mod off needs one");
  modmgr_close(m);

  const char *run2[] = {"alpha", "gamma"};
  m = modmgr_open(g_dir, run2, 2);   // running has gamma, the profile does not: restart already pending
  CHECK(modmgr_restart_needed(m), "running differs from the file");
  modmgr_close(m);
}

static void test_profiles(void) {
  g_test = "profiles";
  reset_disk();
  ModMgr *m = modmgr_open(g_dir, NULL, -1);
  char err[200] = "";
  CHECK(modmgr_profile_count(m) == 3, "vanilla, default, other (%d)", modmgr_profile_count(m));
  CHECK(!strcmp(modmgr_profile_name(m, 0), "vanilla"), "vanilla first");
  CHECK(modmgr_profile_readonly(m, "vanilla") && !modmgr_profile_readonly(m, "default"), "only vanilla is read only");

  CHECK(modmgr_profile_use(m, "vanilla"), "use vanilla");
  CHECK(!modmgr_set_enabled(m, idx(m, "beta"), 1), "vanilla cannot be edited");
  CHECK(modmgr_info(m, idx(m, "alpha"))->load_pos == -1, "vanilla loads nothing");
  CHECK(!modmgr_profile_rename(m, "x", err, sizeof err) && *err, "vanilla cannot be renamed: %s", err);
  CHECK(!modmgr_profile_delete(m, "vanilla", err, sizeof err), "vanilla cannot be deleted");
  CHECK(!modmgr_profile_use(m, "nope"), "unknown profile");

  CHECK(modmgr_profile_create(m, "My Setup", 0, err, sizeof err), "create from a name with a space: %s", err);
  CHECK(!strcmp(modmgr_profile(m), "My_Setup"), "spaces become _ (%s)", modmgr_profile(m));
  const char *ids[4];
  CHECK(modmgr_list(m, ids, 4) == 0, "new profile is empty");
  modmgr_set_enabled(m, idx(m, "gamma"), 1);

  CHECK(!modmgr_profile_create(m, "my_setup", 0, err, sizeof err) && strstr(err, "already"), "duplicate name refused: %s", err);
  CHECK(!modmgr_profile_create(m, "Vanilla", 0, err, sizeof err), "cannot reuse vanilla");
  CHECK(!modmgr_profile_create(m, "bad/name", 0, err, sizeof err) && *err, "bad characters refused: %s", err);
  CHECK(!modmgr_profile_create(m, "", 0, err, sizeof err), "empty refused");

  CHECK(modmgr_profile_duplicate(m, err, sizeof err), "duplicate");
  CHECK(!strcmp(modmgr_profile(m), "My_Setup_copy"), "copy is named and active (%s)", modmgr_profile(m));
  CHECK(modmgr_list(m, ids, 4) == 1 && !strcmp(ids[0], "gamma"), "the copy has the same mods");
  modmgr_set_enabled(m, idx(m, "epsilon"), 1);
  modmgr_profile_use(m, "My_Setup");
  CHECK(modmgr_list(m, ids, 4) == 1, "the original is untouched by edits to the copy");

  CHECK(modmgr_profile_rename(m, "Renamed", err, sizeof err), "rename: %s", err);
  CHECK(!strcmp(modmgr_profile(m), "Renamed") && modmgr_list(m, ids, 4) == 1, "renamed keeps its mods");
  CHECK(!modmgr_profile_rename(m, "other", err, sizeof err), "rename onto an existing name refused");
  CHECK(modmgr_profile_rename(m, "renamed", err, sizeof err), "changing only the case is fine");

  CHECK(modmgr_profile_count(m) == 5, "5 profiles now (%d)", modmgr_profile_count(m));
  CHECK(modmgr_profile_delete(m, "renamed", err, sizeof err), "delete the active one");
  CHECK(!strcmp(modmgr_profile(m), "vanilla"), "falls back to vanilla");
  CHECK(modmgr_profile_count(m) == 4, "4 left");
  CHECK(!modmgr_profile_delete(m, "renamed", err, sizeof err), "deleting again fails");
  modmgr_close(m);
}

static void test_apply(void) {
  g_test = "apply";
  reset_disk();
  ModMgr *m = modmgr_open(g_dir, NULL, -1);
  char err[200];
  modmgr_set_enabled(m, idx(m, "gamma"), 1);
  modmgr_move(m, idx(m, "gamma"), -1);
  modmgr_profile_create(m, "fun", 0, err, sizeof err);
  modmgr_set_enabled(m, idx(m, "epsilon"), 1);
  CHECK(modmgr_dirty(m), "dirty before apply");
  CHECK(modmgr_apply(m, err, sizeof err), "apply: %s", err);
  CHECK(!modmgr_dirty(m), "clean after apply");
  modmgr_close(m);

  ModLoadOrder lo;
  char p[700];
  snprintf(p, sizeof p, "%s/load_order.toml", g_dir);
  loadorder_read(&lo, p);
  CHECK(lo.active && !strcmp(lo.active, "fun"), "active written (%s)", lo.active ? lo.active : "?");
  ModProfile *d = loadorder_profile(&lo, "default", 0);
  CHECK(d && d->nmods == 2 && !strcmp(d->mods[0], "gamma") && !strcmp(d->mods[1], "alpha"), "default re-ordered on disk");
  ModProfile *f = loadorder_profile(&lo, "fun", 0);
  CHECK(f && f->nmods == 1 && !strcmp(f->mods[0], "epsilon"), "new profile on disk");
  CHECK(loadorder_profile(&lo, "other", 0) != NULL, "untouched profile kept");
  loadorder_free(&lo);

  m = modmgr_open(g_dir, NULL, -1);   // read back
  CHECK(!strcmp(modmgr_profile(m), "fun") && !modmgr_dirty(m), "reopened on the saved state");
  modmgr_set_enabled(m, idx(m, "beta"), 1);
  modmgr_reload(m);
  CHECK(!modmgr_dirty(m) && !modmgr_info(m, idx(m, "beta"))->on, "reload drops the draft (revert)");
  modmgr_close(m);

  // A load order that does not parse is copied aside before a save replaces it.
  const char broken[] = "active = \n[profiles.mine]\nmods = [\"alpha\"\n";
  write_file(p, broken);
  char bak[760];
  snprintf(bak, sizeof bak, "%s.unreadable", p);
  remove(bak);
  m = modmgr_open(g_dir, NULL, -1);
  CHECK(modmgr_error(m, err, sizeof err), "broken file reported");
  modmgr_set_enabled(m, idx(m, "alpha"), 1);
  CHECK(modmgr_apply(m, err, sizeof err), "apply over a broken file: %s", err);
  modmgr_close(m);
  FILE *bf = fopen(bak, "rb");
  char got[100] = "";
  if (bf) {
    got[fread(got, 1, sizeof got - 1, bf)] = 0;
    fclose(bf);
  }
  CHECK(!strcmp(got, broken), "broken file kept as load_order.toml.unreadable");
  CHECK(loadorder_read(&lo, p) && !lo.error, "saved file parses");
  loadorder_free(&lo);
  remove(bak);
}

int main(int argc, char **argv) {
  const char *tmp = argc > 1 ? argv[1] : ".";
  fixture(tmp);
  test_scan();
  test_filter_sort();
  test_recent();
  test_order_edits();
  test_deps();
  test_restart();
  test_profiles();
  test_apply();
  printf("modmgr_tests: %d checks, %d failed\n", g_checks, g_fails);
  return g_fails ? 1 : 0;
}
