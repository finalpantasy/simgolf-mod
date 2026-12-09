// Unit tests for the mod platform core (simgolf mod, task-11): versions,
// manifests, the resolver (order, cycles, missing dependencies, version
// ranges, incompatibilities), conflicts and merge rules, the settings store,
// save records, load_order.toml and the relocation helper.
//
//   mods_tests.exe [FIXTURES_DIR] [TEMP_DIR]
// Prints one line per failed check and a summary; exit 0 when all pass.
// tools/check.sh runs it (stage "mod platform").

#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "mods/mods.h"
#include "mods/mods_core.h"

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

// ------------------------------------------------------------------ helpers

static void add(ModSet *s, const char *toml, int builtin) {
  char *text = mods_strdup(toml);
  ModManifest m;
  manifest_parse_text(&m, text, "mem", builtin);
  free(text);
  modset_add(s, &m);
}

// A mod from a one-line description: id, version, then TOML lines.
static void addf(ModSet *s, int builtin, const char *fmt, ...) {
  char buf[4096];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(buf, sizeof buf, fmt, ap);
  va_end(ap);
  add(s, buf, builtin);
}

static void resolve(const ModSet *s, const char *profile_csv, ModResolution *r) {
  char buf[1024], *ids[64];
  int n = 0;
  snprintf(buf, sizeof buf, "%s", profile_csv);
  for (char *t = strtok(buf, ","); t && n < 64; t = strtok(NULL, ",")) ids[n++] = t;
  mods_resolve(s, (const char *const *)ids, n, NULL, 0, r);
}

// The load order as "a,b,c".
static const char *order(const ModSet *s, const ModResolution *r) {
  static char out[1024];
  size_t k = 0;
  out[0] = 0;
  for (int i = 0; i < r->norder; i++) k += (size_t)snprintf(out + k, sizeof out - k, "%s%s", i ? "," : "", s->m[r->order[i]].id);
  return out;
}

static const ModDiag *diag(const ModResolution *r, const char *code) {
  for (int i = 0; i < r->diags.n; i++)
    if (!strcmp(r->diags.d[i].code, code)) return &r->diags.d[i];
  return NULL;
}

static const ModKeyUse *key(const ModResolution *r, int kind, const char *k) {
  for (int i = 0; i < r->nkeys; i++)
    if (r->keys[i].kind == kind && !strcmp(r->keys[i].key, k)) return &r->keys[i];
  return NULL;
}

// ------------------------------------------------------------------ versions

static void test_semver(void) {
  g_test = "semver";
  SemVer a, b;
  CHECK(semver_parse("1.2.3", &a) && a.major == 1 && a.minor == 2 && a.patch == 3, "parse 1.2.3");
  CHECK(semver_parse("2", &a) && a.major == 2 && a.minor == 0, "parse 2");
  CHECK(semver_parse("1.0.0-beta.2", &a) && !strcmp(a.pre, "beta.2"), "parse prerelease");
  CHECK(!semver_parse("1.2.3.4", &a) && !semver_parse("abc", &a) && !semver_parse("", &a), "reject bad versions");
  semver_parse("1.10.0", &a), semver_parse("1.9.0", &b);
  CHECK(semver_cmp(&a, &b) > 0, "1.10 > 1.9");
  semver_parse("1.0.0-alpha", &a), semver_parse("1.0.0", &b);
  CHECK(semver_cmp(&a, &b) < 0, "prerelease before release");
  semver_parse("1.0.0-alpha.2", &a), semver_parse("1.0.0-alpha.10", &b);
  CHECK(semver_cmp(&a, &b) < 0, "numeric prerelease parts compare as numbers");
  semver_parse("1.0.0-beta", &a), semver_parse("1.0.0-alpha.1", &b);
  CHECK(semver_cmp(&a, &b) > 0, "beta after alpha");

  static const struct { const char *v, *r; int want; } cases[] = {
      {"1.2.0", "^1.2", 1},       {"1.9.9", "^1.2", 1},          {"2.0.0", "^1.2", 0},
      {"1.1.9", "^1.2", 0},       {"0.2.5", "^0.2", 1},          {"0.3.0", "^0.2", 0},
      {"0.0.3", "^0.0.3", 1},     {"0.0.4", "^0.0.3", 0},        {"1.2.9", "~1.2.3", 1},
      {"1.3.0", "~1.2.3", 0},     {"1.2.2", "~1.2.3", 0},        {"1.5.0", ">=1.0 <2", 1},
      {"2.0.0", ">=1.0 <2", 0},   {"1.5.0", ">=1.0, <2", 1},     {"1.7.3", "1.x", 1},
      {"2.0.0", "1.x", 0},        {"1.2.7", "1.2.x", 1},         {"9.9.9", "*", 1},
      {"1.2.3", "1.2.3", 1},      {"1.2.4", "1.2.3", 0},         {"1.2.3", "=1.2.3", 1},
      {"1.2.7", "<=1.2", 1},      {"1.3.0", "<=1.2", 0},         {"1.2.7", ">1.2", 0},
      {"1.3.0", ">1.2", 1},       {"2.1.0", "1.0 || 2.x", 1},    {"1.0.5", "1.0 || 2.x", 1},
      {"3.0.0", "1.0 || 2.x", 0}, {"1.0.0-beta", ">=0.9", 0},    {"1.0.0-beta", ">=1.0.0-alpha", 1},
      {"1.0.0", "", 1},           {"1.0.0", ">= 1.0", 1},        {"1.0.0", "abc", -1},
      {"1.0.0", ">>1", -1},       {"1.0.0", "1.0 ||", -1},       {"0.9.0", "<1", 1},
  };
  for (size_t i = 0; i < sizeof cases / sizeof cases[0]; i++) {
    int got = semver_satisfies(cases[i].v, cases[i].r);
    CHECK(got == cases[i].want, "%s in \"%s\": got %d, want %d", cases[i].v, cases[i].r, got, cases[i].want);
  }
  CHECK(semver_range_valid("^1.0") && !semver_range_valid("~>1"), "range syntax check");
}

// ------------------------------------------------------------------ manifests

static void test_manifest(void) {
  g_test = "manifest";
  char *text = mods_strdup(
      "id = \"full_mod\"\nname = \"Full\"\nversion = \"1.4.0\"\nauthors = [\"Ann\", \"Bob\"]\n"
      "description = \"All fields\"\nplatform = \"^1.0\"\ngame = \">=1.2\"\n"
      "load_after = [\"a\"]\nload_before = \"b\"\nprovides = [\"x.feature\"]\n"
      "[dependencies]\ndep1 = \">=1.0\"\n[optional_dependencies]\nopt1 = \"*\"\n"
      "[incompatibilities]\nbad1 = \"<2\"\n"
      "[settings]\n\"economy.fee\" = 1.5\nflag = true\n[settings.course]\nname = \"Pines\"\nholes = 36\n"
      "[patch]\n\"economy.tip\" = { op = \"mul\", value = 1.25 }\n[patch.golfers]\nnames = { op = \"append\", value = [\"Al\", \"Bo\"] }\n"
      "[touches.hooks]\nFUN_00412340 = \"before\"\n[touches.assets]\n\"Interface/a.pcx\" = \"replace\"\n"
      "[touches.data]\n\"buildings.clubhouse.cost\" = \"set\"\n");
  ModManifest m;
  int ok = manifest_parse_text(&m, text, "dir", 0);
  free(text);
  CHECK(ok && !m.error, "full manifest parses (%s)", m.error ? m.error : "");
  CHECK(m.nauthors == 2 && !strcmp(m.authors[1], "Bob"), "authors");
  CHECK(m.nafter == 1 && m.nbefore == 1 && !strcmp(m.before[0], "b"), "load_after / load_before (string form)");
  CHECK(m.ndeps == 1 && !strcmp(m.deps[0].range, ">=1.0") && m.nopt == 1 && m.nincompat == 1, "dependency tables");
  CHECK(m.nprovides == 1, "provides");
  int found = 0;
  for (int i = 0; i < m.ntouches; i++) {
    ModTouch *t = &m.touches[i];
    if (t->kind == MT_SETTING && !strcmp(t->key, "economy.fee") && t->op == MO_SET && !strcmp(t->value, "1.5")) found |= 1;
    if (t->kind == MT_SETTING && !strcmp(t->key, "flag") && !strcmp(t->value, "1")) found |= 2;
    if (t->kind == MT_SETTING && !strcmp(t->key, "course.holes") && !strcmp(t->value, "36")) found |= 4;
    if (t->kind == MT_SETTING && !strcmp(t->key, "economy.tip") && t->op == MO_MUL && !strcmp(t->value, "1.25")) found |= 8;
    if (t->kind == MT_SETTING && !strcmp(t->key, "golfers.names") && t->op == MO_APPEND && !strcmp(t->value, "Al,Bo")) found |= 16;
    if (t->kind == MT_HOOK && !strcmp(t->key, "FUN_00412340") && t->op == MO_BEFORE) found |= 32;
    if (t->kind == MT_ASSET && t->op == MO_REPLACE) found |= 64;
    if (t->kind == MT_DATA && t->op == MO_SET) found |= 128;
    if (t->kind == MT_SETTING && !strcmp(t->key, "course.name") && !strcmp(t->value, "Pines")) found |= 256;
  }
  CHECK(found == 511, "settings, patch and touches read (mask %d)", found);
  manifest_free(&m);

  static const struct { const char *toml, *want; } bad[] = {
      {"name = \"x\"\nversion = \"1.0.0\"\n", "id is missing"},
      {"id = \"Bad Id\"\nversion = \"1.0.0\"\n", "id must be"},
      {"id = \"x\"\n", "version is missing"},
      {"id = \"x\"\nversion = \"one\"\n", "not a version"},
      {"id = \"x\"\nversion = \"1.0.0\"\nplatform = \"~>1\"\n", "platform is not"},
      {"id = \"x\"\nversion = \"1.0.0\"\n[dependencies]\ny = \"nope\"\n", "not a version range"},
      {"id = \"x\"\nversion = \"1.0.0\"\n[patch]\n\"a.b\" = { op = \"explode\", value = 1 }\n", "op must be"},
      {"id = \"x\"\nversion = \"1.0.0\"\n[patch]\n\"a.b\" = { op = \"mul\", value = \"lots\" }\n", "needs a number"},
      {"id = \"x\"\nversion = \"1.0.0\"\n[touches.hooks]\nF = \"set\"\n", "not an operation"},
      {"id = \"x\"\nversion = \"1.0.0\"\n[dependencies]\nx = \"*\"\n", "depend on itself"},
      {"id = \"x\"\nversion = = \"1.0.0\"\n", "mod.toml:"},
  };
  for (size_t i = 0; i < sizeof bad / sizeof bad[0]; i++) {
    char *t = mods_strdup(bad[i].toml);
    ok = manifest_parse_text(&m, t, "dir", 0);
    free(t);
    CHECK(!ok && m.error && strstr(m.error, bad[i].want), "bad manifest %d: want \"%s\", got \"%s\"", (int)i, bad[i].want,
          m.error ? m.error : "(no error)");
    manifest_free(&m);
  }
  char *t = mods_strdup("id = \"x\"\nversion = \"1.0.0\"\ncolour = \"red\"\n");
  ok = manifest_parse_text(&m, t, "dir", 0);
  free(t);
  CHECK(ok && m.warns.n == 1 && !strcmp(m.warns.d[0].code, "unknown_key"), "unknown key is a warning, not an error");
  manifest_free(&m);
}

// ------------------------------------------------------------------ resolver

static void test_order(void) {
  g_test = "order";
  ModSet s = {0};
  ModResolution r;
  addf(&s, 0, "id=\"ui\"\nversion=\"1.0.0\"\n[dependencies]\ncore = \"^1\"\n");
  addf(&s, 0, "id=\"core\"\nversion=\"1.3.0\"\n");
  addf(&s, 0, "id=\"art\"\nversion=\"1.0.0\"\nload_after=[\"ui\"]\n");
  addf(&s, 0, "id=\"early\"\nversion=\"1.0.0\"\nload_before=[\"core\"]\n");
  addf(&s, 1, "id=\"zz_builtin\"\nversion=\"1.0.0\"\n");
  addf(&s, 0, "id=\"plain\"\nversion=\"1.0.0\"\n");

  resolve(&s, "plain,ui,art,core,early,zz_builtin", &r);
  CHECK(!strcmp(order(&s, &r), "zz_builtin,plain,early,core,ui,art"), "dependencies, load_after/before, built-ins first: %s",
        order(&s, &r));
  CHECK(mdiags_count(&r.diags, MD_ERROR) == 0, "no errors");
  resolution_free(&r);

  // The profile order breaks ties; constraints still hold.
  resolve(&s, "art,ui,core", &r);
  CHECK(!strcmp(order(&s, &r), "core,ui,art"), "constraints beat the profile order: %s", order(&s, &r));
  resolution_free(&r);
  resolve(&s, "plain,art", &r);
  CHECK(!strcmp(order(&s, &r), "plain,art"), "unrelated mods keep the profile order: %s", order(&s, &r));
  resolution_free(&r);
  resolve(&s, "art,plain", &r);
  CHECK(!strcmp(order(&s, &r), "art,plain"), "profile order reversed: %s", order(&s, &r));
  resolution_free(&r);

  // A dependency that is installed but not in the profile is enabled.
  resolve(&s, "ui", &r);
  CHECK(!strcmp(order(&s, &r), "core,ui"), "dependency enabled automatically: %s", order(&s, &r));
  CHECK(diag(&r, "auto_enabled") && strstr(diag(&r, "auto_enabled")->msg, "core is enabled because ui needs it"),
        "auto_enabled note");
  resolution_free(&r);

  // Determinism: the same input gives the same JSON, every time.
  ModResolution r2;
  resolve(&s, "plain,ui,art,core,early", &r);
  resolve(&s, "plain,ui,art,core,early", &r2);
  char *j1 = mods_report_json(&s, &r, "p"), *j2 = mods_report_json(&s, &r2, "p");
  CHECK(j1 && j2 && !strcmp(j1, j2), "identical reports for identical input");
  free(j1), free(j2);
  resolution_free(&r);
  resolution_free(&r2);

  // provides: a dependency on a virtual id is satisfied by a provider.
  addf(&s, 0, "id=\"hd\"\nversion=\"2.0.0\"\nprovides=[\"renderer\"]\n");
  addf(&s, 0, "id=\"shader\"\nversion=\"1.0.0\"\n[dependencies]\nrenderer=\">=2\"\n");
  resolve(&s, "shader,hd", &r);
  CHECK(!strcmp(order(&s, &r), "hd,shader"), "provides satisfies a dependency and orders it: %s", order(&s, &r));
  resolution_free(&r);
  modset_free(&s);
}

static void test_cycles(void) {
  g_test = "cycles";
  ModSet s = {0};
  ModResolution r;
  addf(&s, 0, "id=\"a\"\nversion=\"1.0.0\"\n[dependencies]\nb=\"*\"\n");
  addf(&s, 0, "id=\"b\"\nversion=\"1.0.0\"\n[dependencies]\na=\"*\"\n");
  resolve(&s, "a,b", &r);
  const ModDiag *d = diag(&r, "cycle");
  CHECK(d && d->level == MD_ERROR, "dependency cycle is an error");
  CHECK(d && strstr(d->msg, "a -> b -> a") && strstr(d->msg, "broken by loading a first"), "cycle path named: %s",
        d ? d->msg : "");
  CHECK(!strcmp(order(&s, &r), "a,b"), "cycle broken deterministically: %s", order(&s, &r));
  resolution_free(&r);
  resolve(&s, "b,a", &r);
  CHECK(!strcmp(order(&s, &r), "b,a"), "cycle broken by the profile order: %s", order(&s, &r));
  resolution_free(&r);
  modset_free(&s);

  // Three mods in a load_after ring, plus one outside it.
  addf(&s, 0, "id=\"x\"\nversion=\"1.0.0\"\nload_after=[\"z\"]\n");
  addf(&s, 0, "id=\"y\"\nversion=\"1.0.0\"\nload_after=[\"x\"]\n");
  addf(&s, 0, "id=\"z\"\nversion=\"1.0.0\"\nload_after=[\"y\"]\n");
  addf(&s, 0, "id=\"w\"\nversion=\"1.0.0\"\nload_after=[\"y\"]\n");
  resolve(&s, "w,y,z,x", &r);
  d = diag(&r, "cycle");
  CHECK(d && strstr(d->msg, "y -> z -> x -> y"), "three-mod cycle: %s", d ? d->msg : "");
  CHECK(!strcmp(order(&s, &r), "y,w,z,x"), "everything still loads: %s", order(&s, &r));
  CHECK(mdiags_count(&r.diags, MD_ERROR) == 1, "one cycle reported once");
  resolution_free(&r);
  modset_free(&s);

  // load_before and load_after that contradict each other.
  addf(&s, 0, "id=\"p\"\nversion=\"1.0.0\"\nload_before=[\"q\"]\n");
  addf(&s, 0, "id=\"q\"\nversion=\"1.0.0\"\nload_before=[\"p\"]\n");
  resolve(&s, "q,p", &r);
  CHECK(diag(&r, "cycle") != NULL && r.norder == 2, "load_before cycle reported, both load");
  resolution_free(&r);
  modset_free(&s);
}

static void test_missing(void) {
  g_test = "missing";
  ModSet s = {0};
  ModResolution r;
  addf(&s, 0, "id=\"top\"\nversion=\"1.0.0\"\n[dependencies]\nmid=\"*\"\n");
  addf(&s, 0, "id=\"mid\"\nversion=\"1.0.0\"\n[dependencies]\nghost=\">=1\"\n");
  addf(&s, 0, "id=\"free\"\nversion=\"1.0.0\"\n[optional_dependencies]\nghost=\"*\"\n");
  resolve(&s, "top,mid,free,nothere", &r);
  const ModDiag *d = diag(&r, "missing_dependency");
  CHECK(d && strstr(d->msg, "mid needs ghost >=1, which is not installed"), "missing dependency named: %s", d ? d->msg : "");
  int top_reported = 0;
  for (int i = 0; i < r.diags.n; i++)
    top_reported |= !strcmp(r.diags.d[i].code, "missing_dependency") && strstr(r.diags.d[i].msg, "top needs mid") != NULL;
  CHECK(top_reported, "the mod that needs the dropped one drops too");
  CHECK(!strcmp(order(&s, &r), "free"), "only the independent mod loads: %s", order(&s, &r));
  CHECK(diag(&r, "missing_mod") && strstr(diag(&r, "missing_mod")->msg, "nothere is enabled but not installed"),
        "unknown id in the profile");
  CHECK(diag(&r, "optional_missing") && diag(&r, "optional_missing")->level == MD_NOTE, "missing optional is a note");
  resolution_free(&r);

  // A dependency switched off in mods.ini is not enabled automatically.
  addf(&s, 0, "id=\"ghost\"\nversion=\"1.0.0\"\n");
  ModSwitch sw[] = {{"ghost", 0}};
  const char *req[] = {"mid"};
  mods_resolve(&s, req, 1, sw, 1, &r);
  d = diag(&r, "missing_dependency");
  CHECK(d && strstr(d->msg, "switched off in mods.ini"), "switched-off dependency explained: %s", d ? d->msg : "");
  CHECK(r.norder == 0, "nothing loads");
  resolution_free(&r);
  // And a switch can turn a mod on that the profile does not list.
  ModSwitch on[] = {{"free", 1}};
  mods_resolve(&s, req, 1, on, 1, &r);
  // ghost is enabled for mid, and free can use it (optional), so it goes first.
  CHECK(!strcmp(order(&s, &r), "ghost,mid,free"), "mods.ini switch on: %s", order(&s, &r));
  resolution_free(&r);
  modset_free(&s);
}

static void test_versions(void) {
  g_test = "versions";
  ModSet s = {0};
  ModResolution r;
  addf(&s, 0, "id=\"lib\"\nversion=\"1.4.2\"\n");
  addf(&s, 0, "id=\"new_user\"\nversion=\"1.0.0\"\n[dependencies]\nlib=\"^2.0\"\n");
  addf(&s, 0, "id=\"ok_user\"\nversion=\"1.0.0\"\n[dependencies]\nlib=\">=1.4, <2\"\n");
  addf(&s, 0, "id=\"future\"\nversion=\"1.0.0\"\nplatform=\"^2.0\"\n");
  addf(&s, 0, "id=\"oldgame\"\nversion=\"1.0.0\"\ngame=\"<1.2\"\n");
  addf(&s, 0, "id=\"opt_user\"\nversion=\"1.0.0\"\n[optional_dependencies]\nlib=\"^3\"\n");
  resolve(&s, "lib,new_user,ok_user,future,oldgame,opt_user", &r);
  const ModDiag *d = diag(&r, "dependency_version");
  CHECK(d && strstr(d->msg, "new_user needs lib ^2.0, but lib is 1.4.2"), "version range mismatch: %s", d ? d->msg : "");
  d = diag(&r, "platform_version");
  CHECK(d && strstr(d->msg, "future needs mod platform ^2.0, this game has 1.0.0"), "platform range: %s", d ? d->msg : "");
  CHECK(diag(&r, "game_version") != NULL, "game range");
  CHECK(diag(&r, "optional_version") && diag(&r, "optional_version")->level == MD_WARN, "optional version is a warning");
  CHECK(!strcmp(order(&s, &r), "lib,ok_user,opt_user"), "only the compatible mods load: %s", order(&s, &r));
  resolution_free(&r);
  modset_free(&s);
}

static void test_incompat(void) {
  g_test = "incompatible";
  ModSet s = {0};
  ModResolution r;
  addf(&s, 0, "id=\"big_maps\"\nversion=\"1.0.0\"\n[incompatibilities]\ntiny_maps=\"*\"\n");
  addf(&s, 0, "id=\"tiny_maps\"\nversion=\"1.0.0\"\n");
  addf(&s, 0, "id=\"needs_tiny\"\nversion=\"1.0.0\"\n[dependencies]\ntiny_maps=\"*\"\n");
  addf(&s, 0, "id=\"old_ui\"\nversion=\"1.0.0\"\n[incompatibilities]\nbig_maps=\"<1.0\"\n");
  resolve(&s, "big_maps,tiny_maps,needs_tiny,old_ui", &r);
  const ModDiag *d = diag(&r, "incompatible");
  CHECK(d && strstr(d->msg, "big_maps and tiny_maps cannot be used together") &&
            strstr(d->msg, "tiny_maps is not loaded because it comes later"),
        "incompatibility, later one gives way: %s", d ? d->msg : "");
  CHECK(!strcmp(order(&s, &r), "big_maps,old_ui"), "the dependent of the dropped mod drops too: %s", order(&s, &r));
  resolution_free(&r);
  resolve(&s, "tiny_maps,big_maps", &r);
  CHECK(!strcmp(order(&s, &r), "tiny_maps"), "profile order decides which one stays: %s", order(&s, &r));
  resolution_free(&r);
  modset_free(&s);
}

// ------------------------------------------------------------------ conflicts and merges

static void test_conflicts(void) {
  g_test = "conflicts";
  ModSet s = {0};
  ModResolution r;
  addf(&s, 0, "id=\"a\"\nversion=\"1.0.0\"\n[settings]\n\"eco.fee\"=1.5\n[patch]\n\"eco.tip\"={op=\"mul\",value=1.2}\n"
              "\"eco.base\"={op=\"add\",value=5}\n[touches.hooks]\nF1=\"replace\"\nF2=\"before\"\n"
              "[touches.assets]\n\"Interface/x.pcx\"=\"replace\"\n");
  addf(&s, 0, "id=\"b\"\nversion=\"1.0.0\"\n[settings]\n\"eco.fee\"=2\n\"eco.base\"=10\n[patch]\n\"eco.tip\"={op=\"mul\",value=1.5}\n"
              "\"eco.mx\"={op=\"max\",value=3}\n[touches.hooks]\nF1=\"replace\"\nF2=\"after\"\n"
              "[touches.assets]\n\"interface/X.PCX\"=\"replace\"\n");
  addf(&s, 0, "id=\"c\"\nversion=\"1.0.0\"\n[settings]\n\"eco.only\"=7\n[patch]\n\"eco.mx\"={op=\"max\",value=9}\n"
              "\"eco.names\"={op=\"append\",value=[\"Al\"]}\n");
  addf(&s, 0, "id=\"d\"\nversion=\"1.0.0\"\n[patch]\n\"eco.names\"={op=\"append\",value=[\"Bo\",\"Cy\"]}\n");
  resolve(&s, "a,b,c,d", &r);
  const ModKeyUse *k = key(&r, MT_SETTING, "eco.fee");
  CHECK(k && k->conflict && k->winner == modset_find(&s, "b") && !strcmp(k->result, "2"), "two sets: conflict, later wins");
  k = key(&r, MT_SETTING, "eco.tip");
  CHECK(k && !k->conflict && k->winner < 0 && !strcmp(k->result, "1.8"), "two muls merge: 1.2 * 1.5 = %s",
        k ? k->result : "?");
  k = key(&r, MT_SETTING, "eco.base");
  CHECK(k && k->conflict && !strcmp(k->result, "10"), "a set after an add overrides it (conflict)");
  k = key(&r, MT_SETTING, "eco.mx");
  CHECK(k && !k->conflict && !strcmp(k->result, "9"), "max merges");
  k = key(&r, MT_SETTING, "eco.names");
  CHECK(k && !k->conflict && !strcmp(k->result, "Al,Bo,Cy"), "append merges: %s", k ? k->result : "?");
  k = key(&r, MT_SETTING, "eco.only");
  CHECK(k && !k->conflict && !strcmp(k->result, "7"), "a key one mod sets is plain");
  k = key(&r, MT_HOOK, "F1");
  CHECK(k && k->conflict && k->winner == modset_find(&s, "b"), "two replace hooks conflict");
  k = key(&r, MT_HOOK, "F2");
  CHECK(k && !k->conflict, "before + after hooks chain");
  k = key(&r, MT_ASSET, "Interface/x.pcx");
  CHECK(k && k->conflict, "asset paths compare case-insensitively");
  int conflicts = 0, merged = 0;
  for (int i = 0; i < r.diags.n; i++) {
    conflicts += !strcmp(r.diags.d[i].code, "conflict");
    merged += !strcmp(r.diags.d[i].code, "merged");
  }
  CHECK(conflicts == 4 && merged == 4, "conflict/merged diagnostics (%d, %d)", conflicts, merged);
  const ModDiag *d = diag(&r, "conflict");
  CHECK(d && strstr(d->msg, "a sets 1.5, b sets 2; b wins (it loads later), value 2"), "conflict message: %s",
        d ? d->msg : "");
  resolution_free(&r);

  // A set followed by a composing op: both apply, no conflict.
  ModSet s2 = {0};
  addf(&s2, 0, "id=\"base\"\nversion=\"1.0.0\"\n[settings]\n\"eco.fee\"=2\n");
  addf(&s2, 0, "id=\"boost\"\nversion=\"1.0.0\"\nload_after=[\"base\"]\n[patch]\n\"eco.fee\"={op=\"mul\",value=1.5}\n");
  resolve(&s2, "boost,base", &r);
  k = key(&r, MT_SETTING, "eco.fee");
  CHECK(k && !k->conflict && !strcmp(k->result, "3"), "set then mul: both apply (2 * 1.5 = %s)", k ? k->result : "?");
  resolution_free(&r);
  modset_free(&s2);
  modset_free(&s);

  g_test = "fold";
  char out[128];
  CHECK(!strcmp(mods_fold(NULL, MO_ADD, "5", out, sizeof out), "5"), "add from unset");
  CHECK(!strcmp(mods_fold(NULL, MO_MUL, "2.5", out, sizeof out), "2.5"), "mul from unset");
  CHECK(!strcmp(mods_fold("3", MO_MIN, "1", out, sizeof out), "1"), "min");
  CHECK(!strcmp(mods_fold("x", MO_SET, "y", out, sizeof out), "y"), "set");
  CHECK(!strcmp(mods_fold("0.1", MO_ADD, "0.2", out, sizeof out), "0.3"), "decimal add prints cleanly: %s", out);
}

// ------------------------------------------------------------------ store

static void test_store(const char *tmp) {
  g_test = "store";
  mods_store_clear();
  char ini[] = "; comment\n[golf]\nmute=1\n[mods]\nfoo = 0\nbar=1\n[economy]\nfee = 2\n";
  CHECK(mods_store_parse_ini(MS_INI, ini) == 4, "ini values");
  mods_store_put(MS_GOLFINI, "golf.mute", "0", NULL);
  mods_store_put(MS_MODS, "economy.fee", "1.5", "pricier");
  mods_store_put(MS_MODS, "economy.tip", "1.8", "tipper");
  CHECK(!strcmp(mods_get("economy.fee"), "2") && !strcmp(mods_origin("economy.fee"), "mods.ini"), "mods.ini beats mods");
  CHECK(!strcmp(mods_get("ECONOMY.TIP"), "1.8") && !strcmp(mods_origin("economy.tip"), "mod tipper"),
        "mods layer, keys case-insensitive");
  CHECK(!strcmp(mods_get("golf.mute"), "1"), "mods.ini beats golf.ini");
  unsigned before = mods_serial();
  mods_set("economy.fee", "3");
  CHECK(!strcmp(mods_get("economy.fee"), "3") && !strcmp(mods_origin("economy.fee"), "live") && mods_serial() != before,
        "live beats all, serial changes");
  CHECK(mods_get_int("economy.fee", 0) == 3 && mods_get_num("economy.tip", 0) == 1.8 && mods_get_int("none", 7) == 7,
        "typed getters");
  const char *keys[8], *vals[8];
  int n = mods_store_layer_keys(MS_INI, "mods.", keys, vals, 8);
  CHECK(n == 2 && !strcmp(keys[0], "mods.foo") && !strcmp(vals[0], "0"), "switch keys of the ini layer");
  char path[600];
  snprintf(path, sizeof path, "%s/store_test.ini", tmp);
  CHECK(mods_store_save_ini(path), "save ini");
  mods_store_clear();
  CHECK(mods_get("economy.fee") == NULL, "cleared");
  CHECK(mods_store_load_ini(MS_INI, path) == 4 && !strcmp(mods_get("economy.fee"), "3") && mods_get("economy.tip") == NULL,
        "saved ini has the ini and live layers only");
  remove(path);
  mods_store_clear();
}

// ------------------------------------------------------------------ save records

static void test_saverec(void) {
  g_test = "saverec";
  CHECK(mods_crc32(0, "123456789", 9) == 0xCBF43926u, "CRC-32 check value");
  ModSaveRec rec, back;
  memset(&rec, 0, sizeof rec);
  rec.format = MODS_SAVEREC_VERSION;
  strcpy(rec.platform, MODS_PLATFORM_VERSION);
  strcpy(rec.profile, "default");
  rec.save_size = 296973;
  rec.save_crc = 0xdeadbeef;
  rec.n = 2;
  strcpy(rec.id[0], "lib"), strcpy(rec.version[0], "1.0.0");
  strcpy(rec.id[1], "gone"), strcpy(rec.version[1], "2.1.0");
  char text[4096];
  CHECK(saverec_format(&rec, text, sizeof text), "format");
  CHECK(saverec_parse(&back, text), "parse what we wrote");
  CHECK(back.format == 1 && back.save_size == 296973 && back.save_crc == 0xdeadbeef && back.n == 2 &&
            !strcmp(back.id[1], "gone") && !strcmp(back.version[1], "2.1.0") && !strcmp(back.profile, "default"),
        "round trip keeps every field");
  char junk[] = "format = \"something-else\"\n";
  CHECK(!saverec_parse(&back, junk), "a foreign file is not a record");
  char newer[] = "format = \"simgolf-save-mods\"\nformat_version = 7\nsave_size = 1\nsave_crc32 = \"0\"\nfuture = 1\n";
  CHECK(saverec_parse(&back, newer) && back.format == 7, "a newer record with unknown fields still reads");

  ModSet s = {0};
  ModResolution r;
  addf(&s, 0, "id=\"lib\"\nversion=\"1.1.0\"\n");
  addf(&s, 0, "id=\"extra\"\nversion=\"1.0.0\"\n");
  resolve(&s, "lib,extra", &r);
  ModDiags ds = {0};
  int w = saverec_check(&rec, &s, &r, &ds);
  int missing = 0, version = 0, added = 0;
  for (int i = 0; i < ds.n; i++) {
    missing += !strcmp(ds.d[i].code, "save_mod_missing") && strstr(ds.d[i].msg, "gone 2.1.0, which is not installed") != NULL;
    version += !strcmp(ds.d[i].code, "save_mod_version") && strstr(ds.d[i].msg, "lib 1.0.0, now lib 1.1.0") != NULL;
    added += !strcmp(ds.d[i].code, "save_mod_added");
  }
  CHECK(w == 2 && missing == 1 && version == 1 && added == 1, "check: missing, version, added (%d %d %d %d)", w, missing,
        version, added);
  mdiags_free(&ds);
  resolution_free(&r);
  modset_free(&s);
}

// ------------------------------------------------------------------ load_order.toml

static void test_loadorder(const char *tmp) {
  g_test = "loadorder";
  ModLoadOrder lo;
  char text[] = "active = \"fun\"\n[profiles.fun]\nmods = [\"a\", \"b\"]\n[profiles.empty]\nmods = []\n";
  CHECK(loadorder_parse_text(&lo, text) && !strcmp(lo.active, "fun") && lo.n == 2, "parse");
  ModProfile *p = loadorder_profile(&lo, "fun", 0);
  CHECK(p && p->nmods == 2 && !strcmp(p->mods[1], "b"), "profile list");
  char path[600];
  snprintf(path, sizeof path, "%s/lo_test.toml", tmp);
  CHECK(loadorder_write(&lo, path), "write");
  loadorder_free(&lo);
  CHECK(loadorder_read(&lo, path) && lo.exists && !strcmp(lo.active, "fun") && loadorder_profile(&lo, "empty", 0) &&
            loadorder_profile(&lo, "fun", 0)->nmods == 2,
        "round trip");
  loadorder_free(&lo);
  // Hand-edited names: spaces, quotes and backslashes survive a save.
  char odd[] = "active = \"my \\\"best\\\" set\"\n[profiles.\"my \\\"best\\\" set\"]\nmods = [\"a\"]\n"
               "[profiles.'C:\\odd path']\nmods = []\n";
  CHECK(loadorder_parse_text(&lo, odd) && !strcmp(lo.active, "my \"best\" set") && lo.n == 2, "parse quoted names");
  CHECK(loadorder_write(&lo, path), "write quoted names");
  loadorder_free(&lo);
  CHECK(loadorder_read(&lo, path) && !lo.error && !strcmp(lo.active, "my \"best\" set") &&
            loadorder_profile(&lo, "my \"best\" set", 0) && loadorder_profile(&lo, "my \"best\" set", 0)->nmods == 1 &&
            loadorder_profile(&lo, "C:\\odd path", 0),
        "round trip quoted names (%s)", lo.error ? lo.error : "ok");
  loadorder_free(&lo);
  remove(path);
  snprintf(path, sizeof path, "%s/does_not_exist.toml", tmp);
  CHECK(loadorder_read(&lo, path) && !lo.exists && !strcmp(lo.active, "vanilla") && lo.n == 0,
        "no file: vanilla, zero mods");
  loadorder_free(&lo);
  char bad[] = "active = \n";
  CHECK(!loadorder_parse_text(&lo, bad) && lo.error && !strcmp(lo.active, "vanilla"), "broken file: vanilla + error");
  loadorder_free(&lo);
}

// ------------------------------------------------------------------ relocation

typedef struct Golfer {
  uint32_t next;   // 32-bit pointer to the next golfer in the group
  int id;
  uint32_t partner;
  char name[8];
} Golfer;

static void test_relocate(void) {
  g_test = "relocate";
  Golfer old[4];
  memset(old, 0, sizeof old);
  uint32_t base = (uint32_t)(uintptr_t)old, size = (uint32_t)sizeof old;
  for (int i = 0; i < 4; i++) {
    old[i].id = 100 + i;
    old[i].next = i < 3 ? (uint32_t)(uintptr_t)&old[i + 1] : 0;
    old[i].partner = (uint32_t)(uintptr_t)&old[3 - i];
    snprintf(old[i].name, sizeof old[i].name, "G%d", i);
  }
  uint32_t head = (uint32_t)(uintptr_t)&old[0], cur = (uint32_t)(uintptr_t)&old[2], outside = 0x12345678;
  Golfer *grown = (Golfer *)mods_grow_array(old, sizeof(Golfer), 4, 16);
  CHECK(grown != NULL, "grow");
  CHECK(grown && grown[3].id == 103 && !strcmp(grown[2].name, "G2") && grown[15].id == 0 && grown[8].next == 0,
        "elements copied, the rest zero");
  uint32_t nb = (uint32_t)(uintptr_t)grown;
  size_t offs[] = {offsetof(Golfer, next), offsetof(Golfer, partner)};
  int n = mods_relocate_fields(grown, sizeof(Golfer), 16, offs, 2, base, size, nb);
  CHECK(n == 7, "7 inner pointers rebased (3 next + 4 partner), got %d", n);
  uint32_t *slots[] = {&head, &cur, &outside, NULL};
  n = mods_relocate_slots(slots, 4, base, size, nb);
  CHECK(n == 2 && head == nb && cur == nb + 2 * sizeof(Golfer) && outside == 0x12345678, "globals rebased, others kept");
  // Walk the list in the new block.
  int ids = 0, steps = 0;
  for (Golfer *g = (Golfer *)(uintptr_t)head; g && steps < 10; g = (Golfer *)(uintptr_t)g->next, steps++) ids += g->id;
  CHECK(steps == 4 && ids == 406, "the linked list walks in the new block");
  CHECK(((Golfer *)(uintptr_t)grown[0].partner)->id == 103, "partner pointer points into the new block");
  CHECK(mods_grow_array(old, sizeof(Golfer), 4, 2) == NULL, "shrinking is refused");
  free(grown);
}

// ------------------------------------------------------------------ fixtures on disk

static void test_fixtures(const char *dir) {
  g_test = "fixtures";
  char path[600];
  snprintf(path, sizeof path, "%s/samples", dir);
  mods_store_clear();
  ModSession ss;
  mods_session_open(&ss, path, NULL, 0);
  CHECK(!strcmp(ss.profile, "samples") && ss.set.n == 2, "sample mods scanned (%d), active profile %s", ss.set.n, ss.profile);
  CHECK(!strcmp(order(&ss.set, &ss.res), "pricier_greens,members_discount"), "sample order: %s", order(&ss.set, &ss.res));
  const ModKeyUse *k = key(&ss.res, MT_SETTING, "economy.green_fee_scale");
  CHECK(k && k->conflict && !strcmp(ss.set.m[k->winner].id, "members_discount") && !strcmp(k->result, "0.8"),
        "conflict reported with the winner (later in load order)");
  k = key(&ss.res, MT_SETTING, "economy.income_scale");
  CHECK(k && !k->conflict && !strcmp(k->result, "1.32"), "merge rule lets both apply: 1.2 * 1.1 = %s", k ? k->result : "?");
  mods_session_close(&ss);
  mods_session_open(&ss, path, "reversed", 0);
  k = key(&ss.res, MT_SETTING, "economy.green_fee_scale");
  CHECK(k && !strcmp(ss.set.m[k->winner].id, "pricier_greens") && !strcmp(k->result, "1.5"),
        "reversed profile: the other mod wins");
  mods_session_close(&ss);
  mods_session_open(&ss, path, NULL, 1);
  CHECK(ss.res.norder == 0 && !strcmp(ss.profile, "vanilla"), "--no-mods: nothing loads");
  mods_session_close(&ss);
  mods_session_open(&ss, path, "nosuch", 0);
  CHECK(ss.missing_profile && ss.res.norder == 0, "unknown profile: reported, nothing loads");
  mods_session_close(&ss);
  // mods.ini switches work through the store's ini layer.
  char ini[] = "[mods]\nmembers_discount=0\n";
  mods_store_parse_ini(MS_INI, ini);
  mods_session_open(&ss, path, NULL, 0);
  CHECK(!strcmp(order(&ss.set, &ss.res), "pricier_greens"), "mods.ini switch off: %s", order(&ss.set, &ss.res));
  mods_session_close(&ss);
  mods_store_clear();

  // The repo's own mods folder: every built-in manifest is valid.
  snprintf(path, sizeof path, "%s/../../../mods", dir);
  mods_session_open(&ss, path, "default", 0);
  int builtins = 0;
  for (int i = 0; i < ss.set.n; i++) builtins += ss.set.m[i].builtin && !ss.set.m[i].error;
  CHECK(builtins >= 3 && mdiags_count(&ss.res.diags, MD_ERROR) == 0 && mdiags_count(&ss.set.diags, MD_ERROR) == 0,
        "built-in mods load without errors (%d)", builtins);
  mods_session_close(&ss);
}

// ------------------------------------------------------------------ the game side (mods_runtime.c)

static void test_runtime(const char *dir) {
  g_test = "runtime";
  char path[600];
  snprintf(path, sizeof path, "%s/samples", dir);
  mods_store_clear();
  char *argv[] = {"mods_tests", "--mods-dir", path, "--profile", "samples", NULL};
  mods_init(5, argv);
  CHECK(mods_count() == 2 && !strcmp(mods_id_at(1), "members_discount") && !strcmp(mods_profile(), "samples"),
        "mods_init resolves the profile");
  CHECK(mods_enabled("pricier_greens") && !mods_enabled("rival") && !strcmp(mods_version("pricier_greens"), "1.0.0"),
        "mods_enabled / mods_version");
  CHECK(mods_dir("members_discount") && strstr(mods_dir("members_discount"), "samples/members_discount"), "mods_dir");
  CHECK(!strcmp(mods_get("economy.green_fee_scale"), "0.8") && !strcmp(mods_origin("economy.green_fee_scale"),
                                                                       "mod members_discount"),
        "the winner's setting is in the store");
  CHECK(!strcmp(mods_get("economy.income_scale"), "1.32"), "the merged setting is in the store");
  // Run-time registry (task-19/20/21 use it).
  CHECK(mods_touch("pricier_greens", "asset", "Interface/TitleBASE.pcx", "replace") == 0,
        "an earlier mod's replace is overridden");
  CHECK(mods_touch("members_discount", "hook", "FUN_00401000", "replace") == 1, "a hook replace by the later mod");
  CHECK(mods_touch("pricier_greens", "hook", "FUN_00401000", "replace") == 0, "the earlier mod loses the hook");
  CHECK(!strcmp(mods_winner("hook", "FUN_00401000"), "members_discount"), "mods_winner names the later mod");
  CHECK(mods_touch("pricier_greens", "hook", "FUN_00402000", "after") == 1 &&
            mods_touch("members_discount", "hook", "FUN_00402000", "before") == 1 &&
            mods_winner("hook", "FUN_00402000") == NULL,
        "before/after hooks chain, nobody wins");
  CHECK(mods_touch("pricier_greens", "setting", "economy.tip", "mul") == 1, "a setting touch");
  CHECK(mods_touch("nobody", "hook", "F", "replace") == -1 && mods_touch("pricier_greens", "bogus", "F", "set") == -1,
        "bad arguments");
  int seen = 0;
  for (int i = 0; i < mods_report_count(); i++)
    seen |= strstr(mods_report_line(i), "conflict on hook FUN_00401000") != NULL;
  CHECK(seen, "a run-time conflict lands in the report");
}

static void test_builtin_defaults(const char *root) {
  g_test = "legacy updater built-in discovery";
  ModSet s = {0};
  modset_scan(&s, root);
  int existing = modset_find(&s, "preserved"), added = modset_find(&s, "new_optional");
  CHECK(s.n == 2 && existing >= 0 && added >= 0, "missing built-in is discovered");
  CHECK(existing >= 0 && !strcmp(s.m[existing].version, "9.0.0"), "installed edit wins over compatibility default");
  CHECK(added >= 0 && s.m[added].builtin, "compatibility entry retains built-in classification");
  CHECK(s.diags.n == 0, "shadowed compatibility ID does not create duplicate diagnostics");
  modset_free(&s);
  ModSession ss;
  mods_session_open(&ss, root, "default", 0);
  added = modset_find(&ss.set, "new_optional");
  CHECK(ss.res.norder == 1 && !resolution_has(&ss.res, added), "discovery leaves optional mod off");
  mods_session_close(&ss);
  mods_session_open(&ss, root, "optional", 0);
  added = modset_find(&ss.set, "new_optional");
  CHECK(ss.res.norder == 2 && resolution_has(&ss.res, added), "explicit profile can enable compatibility mod");
  mods_session_close(&ss);
  mods_session_open(&ss, root, "optional", 1);
  CHECK(ss.res.norder == 0, "vanilla still loads no mods");
  mods_session_close(&ss);
}

int main(int argc, char **argv) {
  if (argc > 2 && !strcmp(argv[1], "--builtin-defaults")) {
    test_builtin_defaults(argv[2]);
    printf("builtin defaults: %d checks, %d failed\n", g_checks, g_fails);
    return g_fails ? 1 : 0;
  }
  const char *fixtures = argc > 1 ? argv[1] : "tests/mods/sets";
  const char *tmp = argc > 2 ? argv[2] : ".";
  test_semver();
  test_manifest();
  test_order();
  test_cycles();
  test_missing();
  test_versions();
  test_incompat();
  test_conflicts();
  test_store(tmp);
  test_saverec();
  test_loadorder(tmp);
  test_relocate();
  test_fixtures(fixtures);
  test_runtime(fixtures);   // last: mods_init runs once per process
  printf("mods_tests: %d checks, %d failed\n", g_checks, g_fails);
  return g_fails ? 1 : 0;
}
