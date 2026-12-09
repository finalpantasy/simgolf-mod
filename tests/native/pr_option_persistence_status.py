"""Failure injection for the actual options.ini API and writer.

The fixture compiles the production functions unchanged. It verifies failed
replacement status, retained in-session state, retry, and the --no-mods guard.
"""
import argparse
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def extract(text, name):
    match = re.search(
        r'^(?:static )?(?:int|void) ' + name + r'\([^\n]*\) \{.*?^}',
        text,
        re.M | re.S,
    )
    if not match:
        raise ValueError(name + ' definition missing')
    return match[0] + '\n'


BASE = r'''
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>

#define OPT_MAX 256
#define MS_INI 2
#define MS_LIVE 3
static char *g_okey[OPT_MAX], *g_oval[OPT_MAX];
static int g_nopt;
static int g_no_mods;
static int g_fail_replace;
static int g_option_logs;
static int g_clear_live;
static char g_opt_path[MAX_PATH];

static BOOL test_replace(const char *from, const char *to, DWORD flags) {
  if (g_fail_replace) return FALSE;
  return MoveFileExA(from, to, flags);
}
static int test_fprintf(FILE *f, const char *format, ...) {
  if (f == stderr && strstr(format, "options:")) g_option_logs++;
  va_list args;
  va_start(args, format);
  int result = vfprintf(f, format, args);
  va_end(args);
  return result;
}
#define MoveFileExA test_replace
#define fprintf test_fprintf

static char *mods_strdup(const char *s) {
  size_t n = strlen(s) + 1;
  char *copy = (char *)malloc(n);
  if (copy) memcpy(copy, s, n);
  return copy;
}
static int mods_store_put(int layer, const char *key, const char *value, const char *origin) {
  (void)key; (void)origin;
  if (layer == MS_LIVE && value == NULL) g_clear_live++;
  return 1;
}
'''

TEST = r'''
#undef MoveFileExA
#undef fprintf
static int checks, failures;
#define CHECK(x) do { checks++; if (!(x)) { failures++; printf("FAIL %d %s\n", __LINE__, #x); } } while (0)

static int read_file(const char *path, char *buffer, size_t size) {
  FILE *f = fopen(path, "rb");
  if (!f) return 0;
  size_t n = fread(buffer, 1, size - 1, f);
  buffer[n] = 0;
  int ok = !ferror(f);
  if (fclose(f) != 0) ok = 0;
  return ok;
}
static int write_file(const char *path, const char *text) {
  FILE *f = fopen(path, "wb");
  if (!f) return 0;
  size_t n = strlen(text);
  int ok = fwrite(text, 1, n, f) == n;
  if (fclose(f) != 0) ok = 0;
  return ok;
}

int main(void) {
  char contents[512] = {0};
  const char *old = "; previous options\n[display]\nsmooth=1\n";
  snprintf(g_opt_path, sizeof g_opt_path, "options.ini");
  g_okey[0] = mods_strdup("display.smooth");
  g_oval[0] = mods_strdup("1");
  g_nopt = 1;
  CHECK(write_file(g_opt_path, old));

  g_fail_replace = 1;
  int saved = mods_option_set("display.smooth", "0");
  CHECK(saved == 0);
  CHECK(!strcmp(g_oval[0], "0"));
  CHECK(read_file(g_opt_path, contents, sizeof contents) && !strcmp(contents, old));
  CHECK(GetFileAttributesA("options.ini.tmp") == INVALID_FILE_ATTRIBUTES);
  CHECK(g_option_logs > 0);

  g_fail_replace = 0;
  CHECK(mods_option_flush());
  memset(contents, 0, sizeof contents);
  CHECK(read_file(g_opt_path, contents, sizeof contents));
  CHECK(strstr(contents, "smooth=0") != NULL);
  CHECK(GetFileAttributesA("options.ini.tmp") == INVALID_FILE_ATTRIBUTES);

  const char *no_mods_file = "; no-mods options stay untouched\n[display]\nsmooth=1\n";
  CHECK(write_file(g_opt_path, no_mods_file));
  g_no_mods = 1;
  g_option_logs = 0;
  g_fail_replace = 1;
  CHECK(!mods_option_set("audio.mute", "1"));
  memset(contents, 0, sizeof contents);
  CHECK(read_file(g_opt_path, contents, sizeof contents) && !strcmp(contents, no_mods_file));
  CHECK(GetFileAttributesA("options.ini.tmp") == INVALID_FILE_ATTRIBUTES);
  CHECK(g_option_logs == 0);

  // A regular Options change must update its mod-owned choice, without an
  // unscoped copy that could keep the feature active after its mod is disabled.
  g_no_mods = g_fail_replace = 0;
  int scoped = g_nopt++;
  g_okey[scoped] = mods_strdup("config.camera_controls.camera.pan_speed");
  g_oval[scoped] = mods_strdup("900");
  int old_count = g_nopt;
  CHECK(mods_option_set("camera.pan_speed", "600"));
  CHECK(g_nopt == old_count);
  CHECK(!strcmp(g_oval[scoped], "600"));
  CHECK(g_clear_live == 1);
  CHECK(read_file(g_opt_path, contents, sizeof contents));
  CHECK(strstr(contents, "camera_controls.camera.pan_speed=600") != NULL);
  CHECK(strstr(contents, "[camera]") == NULL);

  printf("option persistence status: %d checks, %d failures\n", checks, failures);
  return failures ? 1 : 0;
}
'''


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('compiler')
    args = ap.parse_args()
    out = ROOT / 'build/pr-option-persistence-status'
    out.mkdir(parents=True, exist_ok=True)
    source = (ROOT / 'port/src/mods/mods_runtime.c').read_text()
    names = ('option_write', 'mods_option_put', 'mods_option_flush', 'mods_option_set')
    code = BASE + ''.join(extract(source, name) for name in names) + TEST
    fixture = out / 'fixture.c'
    fixture.write_text(code)
    exe = out / 'fixture.exe'
    subprocess.run([
        args.compiler, '--target=i686-pc-windows-msvc', '/nologo', '/TC',
        '/D_CRT_SECURE_NO_WARNINGS', str(fixture), '/Fe:' + str(exe),
        '/Fo:' + str(out / 'fixture.obj'),
    ], check=True, cwd=out)
    result = subprocess.run([str(exe)], capture_output=True, text=True, cwd=out)
    print(result.stdout.strip())
    if result.stderr.strip():
        print(result.stderr.strip())
    if result.returncode:
        raise RuntimeError('Options API did not report and recover from persistence failure')


if __name__ == '__main__':
    main()
