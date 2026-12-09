# task-112: contact sheets of the crops around every golfer tag (see golfer_boxes.mjs). python golfer_boxes.py <shots-dir>
import json, sys, os
from PIL import Image
d = sys.argv[1]
j = json.load(open(os.path.join(d, 'crops.json')))
tiles = []
for c in j['crops']:
    im = Image.open(c['png']).convert('RGB')
    s = im.width / j['cw']
    for t in c['tags']:
        x, y = t['x'] * s, t['y'] * s
        box = (int(x - 90 * s), int(y - 20 * s), int(x + 90 * s), int(y + 110 * s))
        tiles.append((c['tag'], im.crop(box).resize((300, 216))))
per = 20
for n in range(0, len(tiles), per):
    sheet = Image.new('RGB', (5 * 300, 4 * 216))
    for i, (tag, t) in enumerate(tiles[n:n + per]):
        sheet.paste(t, ((i % 5) * 300, (i // 5) * 216))
    sheet.save(os.path.join(d, f'sheet{n // per}.png'))
print(len(tiles), 'crops')
