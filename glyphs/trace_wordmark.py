"""Sample the SOVEXA wordmark into the terminal's half-block cell grid.

The wordmark is the lab's own artwork (`sovaware/assets/branding/
sovexa-wordmark.png`): six heavy geometric letterforms, ink #E7E7EB on black.
It is 480x27, so it cannot be typed into the grid as text without losing the
one thing that makes it a wordmark - the letterforms themselves.

Instead the artwork is reduced to the same U+2580/U+2584/U+2588 cells the emblem
uses, at the size where the letters stay legible. That size was measured, not
guessed: below 36 columns the counters in O and A close up, and above it the
mark outgrows the header band.

Writes `glyphs/sovexa-wordmark.json`, which `make_assets.py` folds into the
runtime module.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image

# The artwork travels with the repo so the trace does not depend on a path
# outside the checkout; the original location is kept as a fallback for a fresh
# machine that has the design folder but not the copy.
CANDIDATES = [
    Path(__file__).parent / "branding" / "sovexa-wordmark.png",
    Path("G:/sovaware/assets/branding/sovexa-wordmark.png"),
]
SOURCE = next((path for path in CANDIDATES if path.exists()), CANDIDATES[0])
OUT = Path("glyphs/sovexa-wordmark.json")
COLS = 36
ROWS = 8
THRESHOLD = 0.30

image = Image.open(SOURCE).convert("RGBA")
data = np.array(image).astype(float)
ink = (data[:, :, 3] / 255.0) * (data[:, :, :3].mean(axis=2) / 255.0)
mask = ink > 0.30
height, width = mask.shape
print(f"source {width}x{height}, aspect {width / height:.2f}")

def sample(cols, rows):
    """Reduce the artwork to half-block rows at a given cell size.
    @param cols int cell columns
    @param rows int raster rows, paired two at a time into glyph rows
    @returns list[str] one string per glyph row
    """
    cells = np.zeros((rows, cols), bool)
    for row in range(rows):
        y0 = int(row * height / rows)
        y1 = max(y0 + 1, int((row + 1) * height / rows))
        for column in range(cols):
            x0 = int(column * width / cols)
            x1 = max(x0 + 1, int((column + 1) * width / cols))
            cells[row, column] = mask[y0:y1, x0:x1].mean() > THRESHOLD
    lines = []
    for row in range(0, rows, 2):
        line = ""
        for column in range(cols):
            top = cells[row, column]
            bottom = cells[min(row + 1, rows - 1), column]
            line += "\u2588" if top and bottom else "\u2580" if top else "\u2584" if bottom else " "
        lines.append(line)
    return lines


def preview(label, cols, rows):
    """Print one sampling and return it.
    @param label str heading for the report
    @param cols int cell columns
    @param rows int raster rows
    @returns list[str] glyph rows
    """
    art = sample(cols, rows)
    lit = sum(1 for line in art for char in line if char != " ")
    print(f"\n{label}: {cols} cols x {rows // 2} glyph rows, {lit} lit cells")
    for line in art:
        print("  |" + line + "|")
    return art


rows = preview("lockup", COLS, ROWS)

ink_cells = sum(1 for line in rows for char in line if char != " ")
print(f"\n{COLS} cols x {ROWS // 2} glyph rows = {COLS * 13}x{ROWS // 2 * 18}px, {ink_cells} lit cells")
for line in rows:
    print("  |" + line + "|")

payload = {
    "source": str(SOURCE).replace("\\", "/"),
    "raster": [width, height],
    "cols": COLS,
    "rows": ROWS,
    "threshold": THRESHOLD,
    "litCells": ink_cells,
    "pattern": rows,
}
OUT.write_text(json.dumps(payload, indent=1) + "\n", encoding="utf-8")
print(f"\nwrote {OUT}")
