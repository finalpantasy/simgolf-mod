// Unit tests of the mod data layer (task-19): JSON with lines, the schema
// subset, table definitions on a fake image, every operation, conflicts
// through the registry, validation errors with file:line, writing back.
//   data_tests.exe tests/mods/data
// Exit code 0 when every check passes.

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "mods/data.h"

static int g_fail, g_checks;
#define CHECK(c, ...) do { g_checks++; if (!(c)) { g_fail++; printf("FAIL %s:%d: ", __FILE__, __LINE__); printf(__VA_ARGS__); printf("\n"); } } while (0)

static const char *g_root;

// ------------------------------------------------------------------ fake image

static unsigned char g_mem[0x400];   // 0x401000..0x401400

static unsigned char *fake_at(void *ctx, uint32_t addr, uint32_t len) {
  (void)ctx;
  if (addr < 0x401000u || addr + len > 0x401400u) return NULL;
  return g_mem + (addr - 0x401000u);
}

static void put_row(int r, const char *name, int size, int cost, const char *label) {
  unsigned char *p = g_mem + r * 16;
  memset(p, 0, 16);
  strcpy((char *)p, name);
  p[8] = (unsigned char)size;
  p[10] = (unsigned char)(cost & 0xff);
  p[11] = (unsigned char)(cost >> 8);
  uint32_t a = 0x401100u + (uint32_t)r * 32u;
  strcpy((char *)g_mem + (a - 0x401000u), label);
  memcpy(p + 12, &a, 4);
}

static void fake_image(void) {
  memset(g_mem, 0, sizeof g_mem);
  put_row(0, "Alpha", 2, 200, "First");
  put_row(1, "Beta", 1, 40, "Second");
  put_row(2, "Gamma", 3, 10, "Third");
}

// ------------------------------------------------------------------ touches

typedef struct {
  char mod[32], key[128], op[16];
} Touch;
static Touch g_t[200];
static int g_nt;

static int touch(void *ctx, const char *mod, const char *key, const char *op) {
  (void)ctx;
  if (g_nt < 200) {
    snprintf(g_t[g_nt].mod, 32, "%s", mod);
    snprintf(g_t[g_nt].key, 128, "%s", key);
    snprintf(g_t[g_nt].op, 16, "%s", op);
    g_nt++;
  }
  return 1;
}

static int touched(const char *mod, const char *key, const char *op) {
  for (int i = 0; i < g_nt; i++)
    if (!strcmp(g_t[i].mod, mod) && !strcmp(g_t[i].key, key) && !strcmp(g_t[i].op, op)) return 1;
  return 0;
}

static int has_msg(const DataSet *ds, const char *a, const char *b) {
  for (int i = 0; i < ds->diags.n; i++)
    if (strstr(ds->diags.d[i].msg, a) && (!b || strstr(ds->diags.d[i].msg, b))) return 1;
  return 0;
}

static double num(const DataSet *ds, const char *t, const char *row, const char *field) {
  const DataTable *tb = data_table(ds, t);
  const JsonVal *v = data_value(tb, data_row_index(tb, row), data_field_index(tb, field));
  return v && v->type == JS_NUM ? v->n : -999;
}

static const char *str(const DataSet *ds, const char *t, const char *row, const char *field) {
  const DataTable *tb = data_table(ds, t);
  const JsonVal *v = data_value(tb, data_row_index(tb, row), data_field_index(tb, field));
  return v && v->type == JS_STR ? v->s : "(none)";
}

static void load(DataSet *ds) {
  char dir[600];
  memset(ds, 0, sizeof *ds);
  snprintf(dir, sizeof dir, "%s/tables", g_root);
  fake_image();
  data_load_defs(ds, dir);
  DataImage img = {fake_at, NULL};
  data_build_base(ds, &img);
}

static int apply(DataSet *ds, const char *mod) {
  char dir[600];
  snprintf(dir, sizeof dir, "%s/mods/%s", g_root, mod);
  return data_apply_mod(ds, mod, dir, touch, NULL);
}

// ------------------------------------------------------------------ tests

static void test_json(void) {
  char err[200];
  JsonVal *v = json_parse("{\n \"a\": [1, 2.5, \"x\\u00e9\"],\n \"b\": {\"c\": true}\n}", err, sizeof err);
  CHECK(v && v->type == JS_OBJ && v->len == 2, "parse object");
  CHECK(json_get(v, "b")->line == 3, "line of b is %d", json_get(v, "b")->line);
  CHECK(json_get(v, "a")->items[1]->n == 2.5, "number");
  CHECK(!strcmp(json_get(v, "a")->items[2]->s, "x\xc3\xa9"), "unicode escape to UTF-8");
  char *s = json_write_compact(v);
  CHECK(!strcmp(s, "{\"a\": [1, 2.5, \"x\xc3\xa9\"], \"b\": {\"c\": true}}"), "write: %s", s);
  free(s);
  json_free(v);
  CHECK(!json_parse("{\"a\": 1,\n}", err, sizeof err) && strstr(err, "line 2") && strstr(err, "trailing comma"), "%s", err);
  CHECK(!json_parse("{\"a\": 1, \"a\": 2}", err, sizeof err) && strstr(err, "duplicate key"), "%s", err);
  CHECK(!json_parse("{'a': 1}", err, sizeof err) && strstr(err, "double quotes"), "%s", err);
  // task-114o: the number grammar is JSON's, not strtod's
  CHECK(!json_parse("[0x10]", err, sizeof err), "hex number refused");
  CHECK(!json_parse("[1.]", err, sizeof err) && strstr(err, "digit"), "%s", err);
  CHECK(!json_parse("[1e]", err, sizeof err) && strstr(err, "exponent"), "%s", err);
  CHECK(!json_parse("[1e999]", err, sizeof err) && strstr(err, "range"), "%s", err);
  CHECK(!json_parse("[.5]", err, sizeof err), ".5 refused");
  CHECK(!json_parse("[+1]", err, sizeof err), "+1 refused");
  JsonVal *nums = json_parse("[0, -2.5e2, 1E+2, 3.25]", err, sizeof err);
  CHECK(nums != NULL, "valid numbers parse: %s", err);
  CHECK(!json_parse("[1, 2", err, sizeof err) && strstr(err, "ends"), "%s", err);
  CHECK(!json_parse("01", err, sizeof err), "leading zero");
}

static void test_schema(void) {
  char err[200], msg[300];
  JsonVal *s = json_parse("{\"type\":\"integer\",\"minimum\":0,\"maximum\":10}", err, sizeof err);
  JsonVal *a = json_num(5), *b = json_num(11), *c = json_num(2.5), *d = json_str("x");
  CHECK(data_schema_check(s, a, NULL, msg, sizeof msg), "5 ok");
  CHECK(!data_schema_check(s, b, NULL, msg, sizeof msg) && strstr(msg, "above the maximum 10"), "%s", msg);
  CHECK(!data_schema_check(s, c, NULL, msg, sizeof msg) && strstr(msg, "expected an integer"), "%s", msg);
  CHECK(!data_schema_check(s, d, NULL, msg, sizeof msg) && strstr(msg, "got string"), "%s", msg);
  json_free(s); json_free(a); json_free(b); json_free(c); json_free(d);
  s = json_parse("{\"type\":\"object\",\"required\":[\"n\"],\"properties\":{\"n\":{\"type\":\"string\",\"maxLength\":3},"
                 "\"l\":{\"type\":\"array\",\"items\":{\"enum\":[\"x\",\"y\"]}}},\"additionalProperties\":false}",
                 err, sizeof err);
  a = json_parse("{\"n\":\"abc\",\"l\":[\"x\",\"y\"]}", err, sizeof err);
  b = json_parse("{\"n\":\"abcd\"}", err, sizeof err);
  c = json_parse("{\"l\":[]}", err, sizeof err);
  d = json_parse("{\"n\":\"a\",\"l\":[\"z\"]}", err, sizeof err);
  JsonVal *e = json_parse("{\"n\":\"a\",\"q\":1}", err, sizeof err);
  CHECK(data_schema_check(s, a, NULL, msg, sizeof msg), "record ok: %s", msg);
  CHECK(!data_schema_check(s, b, NULL, msg, sizeof msg) && strstr(msg, "n: ") && strstr(msg, "at most 3"), "%s", msg);
  CHECK(!data_schema_check(s, c, NULL, msg, sizeof msg) && strstr(msg, "\"n\" is required"), "%s", msg);
  CHECK(!data_schema_check(s, d, NULL, msg, sizeof msg) && strstr(msg, "l[0]") && strstr(msg, "not one of"), "%s", msg);
  CHECK(!data_schema_check(s, e, NULL, msg, sizeof msg) && strstr(msg, "unknown field \"q\""), "%s", msg);
  json_free(s); json_free(a); json_free(b); json_free(c); json_free(d); json_free(e);
}

static void test_base(void) {
  DataSet ds;
  load(&ds);
  CHECK(ds.n == 4 && ds.diags.n == 0, "4 tables, no problems (%d, %d: %s)", ds.n, ds.diags.n,
        ds.diags.n ? ds.diags.d[0].msg : "");
  CHECK(!strcmp(str(&ds, "things", "alpha", "name"), "Alpha"), "name from the image");
  CHECK(num(&ds, "things", "beta", "cost") == 40, "cost from the image");
  CHECK(num(&ds, "things", "gamma", "size") == 3, "u8 from the image");
  CHECK(!strcmp(str(&ds, "things", "beta", "label"), "Second"), "strptr from the image");
  CHECK(num(&ds, "things", "alpha", "income") == 5, "code value from the definition");
  CHECK(num(&ds, "things", "beta", "income") == -999, "no code value for beta");
  CHECK(num(&ds, "rules", "game", "divisor") == 50, "single row");
  CHECK(data_table(&ds, "people")->nrows == 0, "people starts empty");
  // Zero mods: nothing written, the image is byte for byte the same.
  unsigned char before[sizeof g_mem];
  memcpy(before, g_mem, sizeof g_mem);
  DataImage img = {fake_at, NULL};
  CHECK(data_write_image(&ds, &img, NULL, NULL) == 0, "zero mods write nothing");
  CHECK(!memcmp(before, g_mem, sizeof g_mem), "zero mods: image unchanged");
  JsonVal *cov = data_coverage_json(&ds);
  CHECK(cov->len == 4, "coverage lists every table");
  json_free(cov);
  data_free(&ds);
}

static void test_mods(void) {
  DataSet ds;
  load(&ds);
  g_nt = 0;
  apply(&ds, "a");
  apply(&ds, "b");
  CHECK(ds.diags.n == 0, "no problems (%s)", ds.diags.n ? ds.diags.d[0].msg : "");
  // set, then the other mod's set wins; the mul of mod a applied in between
  CHECK(num(&ds, "things", "alpha", "cost") == 300, "alpha.cost %g", num(&ds, "things", "alpha", "cost"));
  CHECK(num(&ds, "things", "beta", "cost") == 20, "wildcard mul: beta.cost %g", num(&ds, "things", "beta", "cost"));
  CHECK(num(&ds, "things", "gamma", "cost") == 5, "wildcard mul: gamma.cost");
  CHECK(num(&ds, "things", "alpha", "income") == 7, "add");
  CHECK(num(&ds, "things", "gamma", "income") == 22, "mul rounds (7 x 1.5 = 11), then x2: %g", num(&ds, "things", "gamma", "income"));
  CHECK(!strcmp(str(&ds, "things", "beta", "name"), "Bee"), "set string");
  CHECK(num(&ds, "rules", "game", "upkeep") == 3, "single-row shorthand");
  CHECK(num(&ds, "rules", "game", "divisor") == 80, "max");
  // rows
  const DataTable *p = data_table(&ds, "people");
  int g = data_row_index(p, "grump");
  CHECK(g >= 0 && data_row_index(p, "sunny") < 0, "grump added, sunny added then removed");
  CHECK(num(&ds, "people", "grump", "share") == 30, "new row field");
  const JsonVal *lines = data_value(p, g, data_field_index(p, "lines"));
  CHECK(lines && json_get(lines, "bad") && json_get(lines, "good"), "deep merge of an object field");
  const JsonVal *tags = data_value(p, g, data_field_index(p, "tags"));
  CHECK(tags && tags->len == 2 && !strcmp(tags->items[1]->s, "active"), "append");
  // registry
  CHECK(touched("a", "things.alpha.cost", "set") && touched("b", "things.alpha.cost", "set"), "both sets registered");
  CHECK(touched("a", "things.beta.cost", "mul"), "wildcard registers each row");
  CHECK(touched("a", "people.grump", "add") && touched("b", "people.grump", "merge"), "row add and merge");
  CHECK(touched("b", "people.grump.lines.good", "set"), "merge of a map registers each key");
  CHECK(touched("b", "people.sunny", "remove"), "remove");
  // writing back: only what changed
  DataImage img = {fake_at, NULL};
  int w = data_write_image(&ds, &img, NULL, NULL);
  CHECK(w == 5, "5 image values written (3 costs, a name, a label): %d", w);
  CHECK(g_mem[10] == (300 & 0xff) && g_mem[11] == (300 >> 8), "alpha.cost in the image");
  CHECK(!strcmp((char *)g_mem + 16, "Bee") && g_mem[16 + 4] == 0, "beta.name in the image, zero padded");
  uint32_t ptr;
  memcpy(&ptr, g_mem + 32 + 12, 4);
  CHECK(!strcmp((const char *)(uintptr_t)ptr, "Gamma ray"), "strptr points at the new text");
  CHECK(g_mem[8] == 2, "untouched field kept");
  data_free(&ds);
}

static void test_errors(void) {
  DataSet ds;
  load(&ds);
  g_nt = 0;
  apply(&ds, "bad");
  apply(&ds, "broken");
  for (int i = 0; i < ds.diags.n; i++) printf("  (expected) %s\n", ds.diags.d[i].msg);
  CHECK(has_msg(&ds, "things.json:3:", "70000 is above the maximum 30000"), "range error with line");
  CHECK(has_msg(&ds, "things.json:4:", "read only"), "read only");
  CHECK(has_msg(&ds, "things.json:5:", "no row \"delta\""), "unknown row");
  CHECK(has_msg(&ds, "things.json:6:", "no field \"colour\""), "unknown field");
  CHECK(has_msg(&ds, "things.json:7:", "at most 7 fit"), "string too long");
  CHECK(has_msg(&ds, "things.json:9:", "is not a number"), "mul on text");
  CHECK(has_msg(&ds, "things.json:10:", "cannot be removed"), "game rows stay");
  CHECK(has_msg(&ds, "things.json:11:", "unknown operation \"frobnicate\""), "unknown operation");
  CHECK(has_msg(&ds, "people.json:3:", "\"name\" is required"), "required field of a new row");
  CHECK(has_msg(&ds, "people.json:4:", "\"shouting\" is not a row of events"), "x-keys-from");
  CHECK(has_msg(&ds, "nosuch.json:1:", "no table \"nosuch\""), "unknown table");
  CHECK(has_msg(&ds, "broken/data/things.json:4:", "trailing comma"), "JSON error with file and line");
  CHECK(mdiags_count(&ds.diags, MD_ERROR) == 12, "12 errors: %d", mdiags_count(&ds.diags, MD_ERROR));
  CHECK(num(&ds, "things", "alpha", "cost") == 200, "rejected changes leave the value");
  CHECK(ds.diags.d[0].mod && !strcmp(ds.diags.d[0].mod, "bad"), "errors name the mod");
  CHECK(g_nt == 0, "nothing rejected is registered (%d)", g_nt);
  data_free(&ds);
}

int main(int argc, char **argv) {
  g_root = argc > 1 ? argv[1] : "tests/mods/data";
  test_json();
  test_schema();
  test_base();
  test_mods();
  test_errors();
  printf("%s: %d checks, %d failed\n", g_fail ? "FAIL" : "ok", g_checks, g_fail);
  return g_fail ? 1 : 0;
}
