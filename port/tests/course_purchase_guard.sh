#!/usr/bin/env bash
# Course purchase guard (no Ghidra needed): build/gen must hold the
# course_switch_prepare_purchase() call exactly once, inside FUN_0046f550's
# purchase-accepted branch, ahead of "We're off to"; the Frosted click path in
# frontend_game.c must not call it a second time; the stub must exist for
# builds without multi_course. Run after tools/gen_patches.sh.
set -euo pipefail
cd "$(dirname "$0")/../.."
fail() { echo "FAIL: $*"; exit 1; }
gen=build/gen/golf
n=$(grep -rF 'course_switch_prepare_purchase()' "$gen" --include=*.c | wc -l)
[ "$n" = 1 ] || fail "expected 1 guard call in build/gen, found $n"
f=$(grep -rlF 'course_switch_prepare_purchase()' "$gen" --include=*.c)
a=$(grep -nF 'if (!course_switch_prepare_purchase()) {' "$f" | cut -d: -f1)
b=$(grep -nF 'if (((int)uVar6 <= DAT_00571fd4) || (bVar17)) {' "$f" | cut -d: -f1)
[ "$(echo "$b" | wc -l)" = 1 ] || fail "purchase anchor not unique"
[ "$a" = "$((b+1))" ] || fail "guard is not directly under the purchase condition"
sed -n "$((a+1)),$((a+4))p" "$f" | grep -q 'DAT_00822d68 = 0;' || fail "guard does not clear the purchase flag"
sed -n "$((a+1)),$((a+4))p" "$f" | grep -q 'goto LAB_0046f733;' || fail "guard does not leave the map"
sed -n "$((a+4)),$((a+6))p" "$f" | grep -q 'FUN_004762d0' || fail "debit path not after the guard"
! grep -q 'course_switch_prepare_purchase' port/src/port/frontend_game.c || fail "frontend still guards separately"
grep -q 'int course_switch_prepare_purchase(void) { return 1; }' port/src/port/golf/course_switch.c || fail "stub missing"
bash tools/gen_patches.sh >/dev/null 2>&1 && n2=$(grep -rF 'course_switch_prepare_purchase()' "$gen" --include=*.c | wc -l) && [ "$n2" = 1 ] || fail "gen_patches not idempotent"
echo "PASS course purchase guard"
