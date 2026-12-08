"""Sample the emblem at the wordmark's width, so the intro lockup is proportional.

In the lab's own logo the wings and the lettering are the same width: the avatar
has the mark at 348px across and the wordmark directly beneath at about 348px.
The header mark is sampled at 14 cells because that is all the header band has
room for, so it cannot serve the intro: at 14 cells the emblem is a third of the
wordmark's 36 and the lockup reads lopsided.

This samples the same traced path at the wordmark's own width and the aspect that
implies, which is the one number the header sampler cannot give.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).parent
EMBLEM = json.loads((ROOT / "sovexa-emblem.json").read_text(encoding="utf-8"))
WORDMARK = json.loads((ROOT / "sovexa-wordmark.json").read_text(encoding="utf-8"))

# In the lab's own artwork the mark is narrower than the lettering: 348px of ink
# above a 480px wordmark, a ratio of 0.725. Matching that ratio keeps the strokes
# at the same weight as the letterforms; drawing the emblem as wide as the
# wordmark thins every stroke below one cell and the blades dissolve.
COLS = round(WORDMARK["cols"] * 0.725)
SUPERSAMPLE = 6
THRESHOLD = 0.34
VIEW_W, VIEW_H = EMBLEM["view"]

# Raster rows that keep the emblem's own aspect at this width. Wordmark cells are
# 13x18, so one glyph row is two raster rows of 9px.
target_px_w = COLS * 13
ideal_rows = round(target_px_w * (VIEW_H / VIEW_W) / 18)
ROWS = max(4, ideal_rows) * 2
print(f"wordmark {COLS} cols = {target_px_w}px; emblem aspect {VIEW_W / VIEW_H:.2f}")
print(f"emblem at that width needs {ideal_rows} glyph rows -> sampling {ROWS // 2}")

width = COLS * SUPERSAMPLE
height = ROWS * SUPERSAMPLE
scene = json.loads((ROOT / "sovexa-emblem.json").read_text(encoding="utf-8"))

# Rasterise the committed path with Pillow's polygon fill (nonzero), preserving
# the emblem's aspect inside the target box.
image = Image.new("L", (width, height), 0)
draw = ImageDraw.Draw(image)
span_scale = min(width / VIEW_W, height / VIEW_H)
offset_x = (width - VIEW_W * span_scale) / 2
offset_y = (height - VIEW_H * span_scale) / 2
for subpath in scene["subpaths"]:
    points = [(x * span_scale + offset_x, y * span_scale + offset_y) for x, y in subpath]
    draw.polygon(points, fill=255)
pixels = np.array(image).astype(float) / 255.0

cells = np.zeros((ROWS, COLS), bool)
for row in range(ROWS):
    y0 = int(row * height / ROWS)
    y1 = max(y0 + 1, int((row + 1) * height / ROWS))
    for column in range(COLS):
        x0 = int(column * width / COLS)
        x1 = max(x0 + 1, int((column + 1) * width / COLS))
        cells[row, column] = pixels[y0:y1, x0:x1].mean() > THRESHOLD

rows = []
for row in range(0, ROWS, 2):
    line = ""
    for column in range(COLS):
        top = cells[row, column]
        bottom = cells[min(row + 1, ROWS - 1), column]
        line += "\u2588" if top and bottom else "\u2580" if top else "\u2584" if bottom else " "
    rows.append(line)

ink_cells = sum(1 for line in rows for char in line if char != " ")
print(f"\n{COLS} cols x {ROWS // 2} glyph rows, {ink_cells} lit cells")
for line in rows:
    print("  |" + line + "|")

payload = {
    "cols": COLS,
    "rows": ROWS,
    "threshold": THRESHOLD,
    "litCells": ink_cells,
    "pattern": rows,
}
(ROOT / "sovexa-lockup.json").write_text(json.dumps(payload, indent=1) + "\n", encoding="utf-8")
print("\nwrote glyphs/sovexa-lockup.json")
