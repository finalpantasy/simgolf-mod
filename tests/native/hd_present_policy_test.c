#include <stdio.h>

#include "port/hd_present_policy.h"

static int fails;

static void check(const char *name, int got, int want) {
  int ok = got == want;
  printf("%s %s\n", ok ? "ok  " : "FAIL", name);
  fails += !ok;
}

int main(void) {
  check("paused partial redraw retains the lit course",
        hd_present_hold_course(0,1,1,0,0,1,0,0,0,0,1),1);
  check("native Escape menu retains the lit course",
        hd_present_hold_course(0,1,1,0,0,0,1,1,0,0,1),1);
  check("fresh paused course still publishes",
        hd_present_hold_course(1,1,1,0,0,1,0,0,0,0,1),0);
  check("original dialog still publishes",
        hd_present_hold_course(0,1,1,0,0,1,1,0,0,0,1),0);
  check("report under a nested native dialog still publishes",
        hd_present_hold_course(0,1,1,0,0,1,1,1,1,0,1),0);
  check("front end under native dialog still publishes",
        hd_present_hold_course(0,1,1,0,0,1,1,1,0,1,1),0);
  check("missing complete course cannot be held by pause",
        hd_present_hold_course(0,0,1,0,0,1,0,0,0,0,1),0);
  check("off switch restores old pause redraws",
        hd_present_hold_course(0,1,1,0,0,1,1,1,0,0,0),0);
  // Options holds the last complete course even after the short HUD transition expires.
  check("Options holds course without active HUD transition",
        HD_PRESENT_SHOULD_HOLD_COURSE(0, 1, 1, 0, 1, 0, 0, 0, 1), 1);
  check("HUD transition holds course with Options closed",
        HD_PRESENT_SHOULD_HOLD_COURSE(0, 1, 1, 1, 0, 0, 0, 0, 1), 1);
  check("Options closed after transition does not hold",
        HD_PRESENT_SHOULD_HOLD_COURSE(0, 1, 1, 0, 0, 0, 0, 0, 1), 0);
  check("fresh course snapshot is published",
        HD_PRESENT_SHOULD_HOLD_COURSE(1, 1, 1, 0, 1, 0, 0, 0, 1), 0);
  check("incomplete prior frame is not retained",
        HD_PRESENT_SHOULD_HOLD_COURSE(0, 0, 1, 0, 1, 0, 0, 0, 1), 0);
  check("non-course frame is not retained",
        HD_PRESENT_SHOULD_HOLD_COURSE(0, 1, 0, 0, 1, 0, 0, 0, 1), 0);
  check("dialog takes precedence over Options hold",
        HD_PRESENT_SHOULD_HOLD_COURSE(0, 1, 1, 0, 1, 1, 0, 0, 1), 0);
  check("report takes precedence over Options hold",
        HD_PRESENT_SHOULD_HOLD_COURSE(0, 1, 1, 0, 1, 0, 1, 0, 1), 0);
  check("Options cover retains the complete course behind the panel",
        HD_PRESENT_SHOULD_HOLD_COURSE(0, 1, 1, 0, 1, 0, 0, 1, 1), 1);
  check("full-screen cover still wins without Options",
        HD_PRESENT_SHOULD_HOLD_COURSE(0, 1, 1, 1, 0, 0, 0, 1, 1), 0);
  check("Options cover cannot retain a missing complete course",
        HD_PRESENT_SHOULD_HOLD_COURSE(0, 0, 1, 0, 1, 0, 0, 1, 1), 0);
  check("existing fix switch still enables A/B comparison",
        HD_PRESENT_SHOULD_HOLD_COURSE(0, 1, 1, 0, 1, 0, 0, 0, 0), 0);
  // Varying draw cost must not create alternating long/short frame intervals.
  double previous=0, period=1000.0/60;
  const double work[]={2,10,4,12,3,9,1,14};
  for(int i=0;i<800;i++) {
    double next=hd_present_deadline(previous,previous+work[i%8],period);
    double delta=next-previous-period;
    check("completed frame retains the 60Hz presentation period",delta>-0.000001&&delta<0.000001,1);
    previous=next;
  }
  check("over-budget frame presents when ready",hd_present_deadline(100,140,period)==140,1);
  check("next period does not burst after a stall",hd_present_deadline(140,142,period)>156.66,1);
  check("first frame waits for its deadline",hd_present_deadline(0,2,period)>16.66,1);
  check("ready on deadline has no extra delay",hd_present_deadline(0,period,period)==period,1);
  return fails ? 1 : 0;
}
