#!/usr/bin/env bash
# tests/native/hud_messages.sh (card task-62): the jwe HUD's messages in game, hidden desktop, muted.
#   hud_messages.txt (new Sandbox game, messages posted by the harness's "msg" like the game does):
#     the card shows a long message wrapped (cut with "..."), a click opens it in full, a click on the
#     course closes it, the bell opens the history (every message, newest first), the wheel scrolls it,
#     Esc closes it, and the camera button of a hole message asks the game for that hole.
#   hud_messages_load.txt ("Ocean's Edge 12 June 2001" with golfers): the camera button of a golfer message
#     selects that golfer and moves the camera; of a hole message opens the original hole stats and moves it.
# Both at 1920x1080 and 3840x2160 (same window pixels). --evidence copies the 4K shots to evidence/task-62/.
# Exit 0 pass, 1 fail, 3 cannot run.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -f tools/env.sh ] && . tools/env.sh
PY=${PYTHON:-python}
$PY -c "import PIL" 2>/dev/null || { echo "hud messages test: python with PIL missing"; exit 3; }
evidence=${1:-}
mkdir -p build/logs build/tmp
here=$(pwd -W 2>/dev/null || pwd)
ini=$here/tests/native/hud_frontend_original.ini

run() {   # run <label> <size> <script>
  local label=$1 size=$2 script=$3
  local disp="display=windowed;window=1920x1080"
  [ "$size" = 3840x2160 ] && disp="$disp;render=3840x2160"
  rm -rf "build/shots/$label"; mkdir -p "build/shots/$label"
  env SIMGOLF_MUTE=1 SIMGOLF_MODS="$ini" SIMGOLF_DISPLAY="$disp" powershell -NoProfile -File tools/ghost_run.ps1 -Script "$script" \
    -Shots "build/shots/$label" -TimeoutSec 240 -Log "build/logs/$label.log" \
    || { echo "FAIL $label: scripted run (build/logs/$label.log)"; return 1; }
}
for size in 1920x1080 3840x2160; do
  run "msg-new-$size" "$size" tests/native/hud_messages.txt || exit 1
  run "msg-load-$size" "$size" tests/native/hud_messages_load.txt || exit 1
done

rev=$(git rev-parse --short HEAD)
$PY - "$evidence" "$rev" <<'PY'
import re, shutil, sys, os, warnings
warnings.simplefilter("ignore", DeprecationWarning)
from PIL import Image
evidence, rev = sys.argv[1], sys.argv[2]
out, fails = [], []
def check(ok, what):
    out.append(("ok   " if ok else "FAIL ") + what)
    if not ok: fails.append(what)

def sections(log):
    """lines of golf.log after each 'step NAME' marker (until the next one)"""
    d, cur = {}, None
    for line in open(log, encoding="utf-8", errors="replace"):
        m = re.search(r"harness: [\d.]+ s: step (\w+)$", line.strip())
        if m:
            cur = m.group(1)
            d[cur] = []
            continue
        if cur: d[cur].append(line.rstrip())
    return d

def has(sec, step, pat):
    return any(re.search(pat, l) for l in sec.get(step, []))

def changed(a, b, box, tol=60):
    ca, cb = a.crop(box), b.crop(box)
    n = sum(1 for p, q in zip(ca.getdata(), cb.getdata()) if sum(abs(x - y) for x, y in zip(p, q)) > tol)
    return n / max(1, ca.size[0] * ca.size[1])

for size in ("1920x1080", "3840x2160"):
    L = f"{size} new game"
    log = f"build/logs/msg-new-{size}.log"
    s = sections(log)
    txt = open(log, encoding="utf-8", errors="replace").read()
    check(has(s, "quiet", r"hud: message 1 \(no target"), f"{L}: the harness message reaches the HUD (history entry 1)")
    check(has(s, "open", r"hud: message open"), f"{L}: a click on the card opens the message in full")
    check(has(s, "closed", r"hud: message closed"), f"{L}: a click on the course closes it")
    check(len(re.findall(r"hud: message \d+ \(", txt)) >= 14, f"{L}: all 14 messages were recorded for the history")
    check(has(s, "bell", r"hud: history open"), f"{L}: the bell opens the history")
    check(has(s, "hist_esc", r"hud: history closed"), f"{L}: Esc closes the history")
    check(has(s, "show_hole", r"hud: show hole 3"), f"{L}: the camera button of a hole message asks the game for the hole")
    shots = f"build/shots/msg-new-{size}"
    k = Image.open(f"{shots}/m_card.png").size[1] / 1080.0
    box = (int(1330 * k), int(100 * k), int(1900 * k), int(560 * k))
    h = Image.open(f"{shots}/m_history.png").convert("RGB")
    h2 = Image.open(f"{shots}/m_history_scrolled.png").convert("RGB")
    frac = changed(h, h2, box)
    # the log line is the exact test (the share of pixels a scroll changes depends on how the rows line up
    # and was 9% to 22% in runs); the picture only has to differ
    offs = [int(m.group(1)) for l in s.get("scroll", []) for m in [re.search(r"hud: history scroll (\d+) of (\d+) px", l)] if m]
    check(bool(offs) and max(offs) >= 100, f"{L}: the wheel scrolls the history (offset {max(offs) if offs else 0} px)")
    check(frac > 0.03, f"{L}: the scrolled picture differs ({frac:.0%} of its area changed)")
    card = Image.open(f"{shots}/m_card.png").convert("RGB")
    quiet = changed(card, Image.open(f"{shots}/m_open.png").convert("RGB"), (int(1330 * k), int(70 * k), int(1910 * k), int(240 * k)))
    check(quiet > 0.02, f"{L}: the open card differs from the three-line card ({quiet:.0%})")

    L = f"{size} loaded course"
    log = f"build/logs/msg-load-{size}.log"
    s = sections(log)
    txt = open(log, encoding="utf-8", errors="replace").read()
    check(has(s, "loaded", r"hud: message \d+ \(golfer \d+\)"), f"{L}: a message about a golfer carries the golfer")
    m = re.search(r"hud: show golfer (\d+)", txt)
    sel = re.search(r"hud: after show: selection (\d+)", txt)
    check(bool(m and sel and int(sel.group(1)) == int(m.group(1)) + 1), f"{L}: the camera button selects that golfer ({m.group(1) if m else '?'} -> selection {sel.group(1) if sel else '?'})")
    check(has(s, "hole_msg", r"hud: message \d+ \(hole 1\)"), f"{L}: a message that starts with a hole's name carries the hole")
    check("hud: show hole 1" in txt, f"{L}: the camera button of a hole message asks the game for the hole")
    shots = f"build/shots/msg-load-{size}"
    a = Image.open(f"{shots}/l_hole_open.png").convert("RGB")
    b = Image.open(f"{shots}/l_hole_shown.png").convert("RGB")
    k = a.size[1] / 1080.0
    frac = changed(a, b, (0, int(500 * k), int(1300 * k), int(1060 * k)))
    check(frac > 0.2, f"{L}: the hole popup and camera jump changed the picture ({frac:.0%})")
    g1 = Image.open(f"{shots}/l_open.png").convert("RGB")
    g2 = Image.open(f"{shots}/l_golfer_shown.png").convert("RGB")
    frac = changed(g1, g2, (0, int(500 * k), int(1300 * k), int(1060 * k)))
    check(frac > 0.2, f"{L}: the golfer jump changed the picture ({frac:.0%})")
    check("exit 0" in txt or "quit" in txt, f"{L}: the run ended normally")

if evidence == "--evidence":
    os.makedirs("evidence/task-62", exist_ok=True)
    for label, names in (("msg-new-3840x2160", ("m_card", "m_open", "m_history", "m_history_scrolled", "m_show")),
                         ("msg-load-3840x2160", ("l_open", "l_golfer_shown", "l_hole_open", "l_hole_shown"))):
        for n in names:
            src = f"build/shots/{label}/{n}.png"
            if os.path.exists(src): shutil.copy(src, f"evidence/task-62/4k-{n}.png")
    open(f"evidence/ui-messages-{rev}.txt", "w").write("\n".join(out) + "\n")
print("\n".join(out))
sys.exit(1 if fails else 0)
PY
