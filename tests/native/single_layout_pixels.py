from pathlib import Path
from PIL import Image
import json

root = Path(__file__).resolve().parents[2]
base = root / "evidence/single-layout"
failures = []
checks = 0
for label in ("candidate-1080", "candidate-4k"):
    for shot, visible in (("tray-open", False), ("tray-reopened", False), ("tray-collapsed", True)):
        image = Image.open(base / label / (shot + ".png")).convert("RGB")
        k = image.width / 1920
        box = tuple(round(v * k) for v in (730, 842, 1190, 915))
        crop = image.crop(box)
        # Flat pastel glass in the duplicate card's centre. Turf remains dark/varied.
        pixels = list(crop.getdata())
        glass = sum(r >= 145 and g >= 175 and b >= 145 and 5 <= g-r <= 75 and abs(b-r) <= 45 for r,g,b in pixels) / len(pixels)
        ok = glass > .65 if visible else glass < .10
        checks += 1
        print(("ok   " if ok else "FAIL ") + f"{label} {shot}: standalone card {'returns' if visible else 'absent'}, glass {glass:.3f}")
        if not ok: failures.append(f"{label}/{shot}")
print(f"{'FAIL' if failures else 'PASS'}: {checks} actual placement-card pixel checks")
raise SystemExit(bool(failures))
