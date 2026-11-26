"""Tile screenshots into one labelled contact sheet: sheet.py out.jpg width file1 [file2 ...]"""
import sys
from PIL import Image, ImageDraw

out, width, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
cols = 2
cell = width // cols
tiles = []
for f in files:
    im = Image.open(f).convert("RGB")
    h = int(im.height * cell / im.width)
    tiles.append((f.split("/")[-1], im.resize((cell, h))))
rows = [tiles[i:i + cols] for i in range(0, len(tiles), cols)]
H = sum(max(t[1].height for t in r) + 18 for r in rows)
sheet = Image.new("RGB", (width, H), "white")
d = ImageDraw.Draw(sheet)
y = 0
for r in rows:
    rh = max(t[1].height for t in r)
    for i, (name, im) in enumerate(r):
        sheet.paste(im, (i * cell, y + 18))
        d.text((i * cell + 4, y + 3), name, fill="black")
    y += rh + 18
sheet.save(out, quality=82)
