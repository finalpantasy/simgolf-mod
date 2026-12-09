#include <stdio.h>
#include "port/golf/place_repeat.h"

int main(void) {
  const int original[] = {0, 1, 2, 3, -1, 5, -1, -1, -1, -1,
                          -1, -1, -1, -1, -1, -1, 16, -1, -1, -1};
  int checks = 0;
  for (int tool = 0; tool < 20; tool++) {
    for (int enabled = 0; enabled <= 1; enabled++) {
      int want = enabled && (tool == 4 || tool == 19) ? tool : original[tool];
      if (place_tool_after(tool, enabled) != want) {
        printf("FAIL tool %d enabled %d\n", tool, enabled);
        return 1;
      }
      checks++;
    }
  }
  if (place_tool_after(-1, 1) != -1 || place_tool_after(20, 1) != -1) return 1;
  printf("PASS repeat placement: %d tool and toggle cases, cancel and unknown guards\n", checks);
  return 0;
}
