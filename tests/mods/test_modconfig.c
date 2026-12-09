#include "mods/modconfig.h"
#include "mods/mods.h"
#include <stdio.h>
#include <string.h>

static int checks, fails;
#define CHECK(c) do { checks++; if (!(c)) { printf("FAIL line %d: %s\n", __LINE__, #c); fails++; } } while (0)

int main(int argc, char **argv) {
  if (argc < 2) return 3;
  if (!strcmp(argv[1], "catalog")) {
    char err[300];
    JsonVal *v = modconfig_load("data/ui/mod_settings.json", err, sizeof err);
    CHECK(v != NULL);
    if (!v) { puts(err); return 1; }
    JsonVal *a = json_get(v, "settings");
    CHECK(a && a->len >= 40);
    for (int i = 0; i < a->len; i++) {
      JsonVal *s = a->items[i];
      CHECK(modconfig_choice(s, modconfig_text(s, "default")) >= 0);
      CHECK(modconfig_choice(s, "unrecognized-custom-value") == -1);
    }
    JsonVal *s = a->items[0];
    json_set(s, "key", json_str("mods.ui_golfers"));
    CHECK(!modconfig_validate(v, err, sizeof err));
    json_set(s, "key", json_str("ui.golfers"));
    json_set(s, "timing", json_str("someday"));
    CHECK(!modconfig_validate(v, err, sizeof err));
    json_set(s, "timing", json_str("live"));
    JsonVal *choices = json_get(s, "choices");
    json_set(choices->items[0], "value", json_str("bad\n[injected]"));
    CHECK(!modconfig_validate(v, err, sizeof err));
    json_set(choices->items[0], "value", json_str("frosted_mint"));
    json_set(choices->items[1], "value", json_str("frosted_mint"));
    CHECK(!modconfig_validate(v, err, sizeof err));
    json_set(choices->items[1], "value", json_str("original"));
    CHECK(modconfig_validate(v, err, sizeof err));
    CHECK(!modconfig_validate(NULL, err, sizeof err));
    json_free(v);
  } else {
    mods_init(argc, argv);
    if (!strcmp(argv[1], "write")) {
      CHECK(mods_enabled("camera_controls"));
      CHECK(mods_config_set("camera_controls", "camera.pan_speed", "1500"));
      CHECK(!strcmp(mods_get("camera.pan_speed"), "1500"));
      CHECK(mods_option_set("camera.pan_speed", "600"));
      CHECK(!strcmp(mods_get("camera.pan_speed"), "600"));
      CHECK(!mods_config_set("disabled_mod", "camera.pan_speed", "900"));
      CHECK(!mods_config_set("camera_controls", "mods.ui_hud", "0"));
      mods_set("camera.pan_speed", "2400");
      CHECK(mods_config_set("camera_controls", "camera.pan_speed", "1500"));
      CHECK(!strcmp(mods_get("camera.pan_speed"), "1500"));
      CHECK(mods_option_set("camera.pan_speed", "600"));
    } else if (!strcmp(argv[1], "read")) {
      CHECK(mods_enabled("camera_controls"));
      CHECK(mods_get("camera.pan_speed") && !strcmp(mods_get("camera.pan_speed"), "600"));
    } else if (!strcmp(argv[1], "off")) {
      CHECK(!mods_enabled("camera_controls"));
      CHECK(mods_get("camera.pan_speed") == NULL);
      CHECK(!mods_config_set("camera_controls", "camera.pan_speed", "900"));
    } else if (!strcmp(argv[1], "nosave")) {
      CHECK(!mods_config_set("camera_controls", "camera.pan_speed", "1500"));
      CHECK(mods_get("camera.pan_speed") && !strcmp(mods_get("camera.pan_speed"), "1500"));
    } else return 3;
  }
  printf("modconfig_tests: %d checks, %d failed\n", checks, fails);
  return fails ? 1 : 0;
}
