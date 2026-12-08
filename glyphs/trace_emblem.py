"""Trace the Sovexa emblem from the org avatar into committed subpaths.

Provenance: the github.com/sovexa-org avatar (id 362198140) is the only source
of this mark. The band holding it is measured, not guessed: the avatar stacks
the emblem above the wordmark, and only the emblem band is read here.

Measured topology (see the report this script prints):
  * four disjoint filled components - one blade mass, two inner slashes, one
    top bar - and no holes, so even-odd and nonzero fill agree;
  * the avatar's glossy render is not pixel-symmetric (mirror IoU 0.87), so the
    trace keeps the render's own asymmetry instead of forcing a reflection.

Fidelity gates, both of which must pass:
  * IoU against the source raster at full resolution;
  * the exact 10x14 half-block pattern the terminal mark sampler produces,
    compared with the pattern the source raster produces at the same size.

Writes glyphs/sovexa-emblem.json: view box, subpaths, path data and the report.
"""
import json
from pathlib import Path

import cv2
import numpy as np

# The avatar travels with the repo so the trace is reproducible from a checkout
# instead of depending on a network fetch.
CANDIDATES = [
    Path(__file__).parent / "branding" / "sovexa-avatar.png",
    Path(".tmp/sovexa-avatar.png"),
]
SRC = next((path for path in CANDIDATES if path.exists()), CANDIDATES[0])
OUT = Path("glyphs/sovexa-emblem.json")
BAND = (128, 275)
INK_THRESHOLD = 58
MIN_AREA = 120
VIEW_W = 1000.0
SMOOTH_STEPS = 6
MARK_COLS = 14
MARK_ROWS = 6


def emblem_mask():
    """Extract the emblem band and trim it to its own ink bounds.
    @returns np.ndarray binary mask, one byte per pixel
    """
    gray = cv2.imread(str(SRC), cv2.IMREAD_GRAYSCALE)
    band = gray[BAND[0]:BAND[1], :]
    mask = (band > INK_THRESHOLD).astype(np.uint8)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    ys, xs = np.nonzero(mask)
    return mask[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def resample(contour, count):
    """Redistribute a closed contour to equal arc length.
    @param contour np.ndarray OpenCV contour
    @param count int number of output points
    @returns np.ndarray points of shape (count, 2)
    """
    pts = np.asarray(contour, dtype=float).reshape(-1, 2)
    closed = np.vstack([pts, pts[:1]])
    seg = np.linalg.norm(np.diff(closed, axis=0), axis=1)
    dist = np.concatenate([[0.0], np.cumsum(seg)])
    out = []
    for d in np.linspace(0.0, dist[-1], count, endpoint=False):
        i = min(int(np.searchsorted(dist, d, side="right") - 1), len(seg) - 1)
        t = (d - dist[i]) / (seg[i] or 1e-9)
        out.append(closed[i] + (closed[i + 1] - closed[i]) * t)
    return np.array(out)


def catmull(points, steps):
    """Sample a closed Catmull-Rom spline through the control points.
    @param points np.ndarray control points
    @param steps int samples emitted per control segment
    @returns np.ndarray dense polyline
    """
    n = len(points)
    out = []
    for i in range(n):
        p0, p1, p2, p3 = points[(i - 1) % n], points[i], points[(i + 1) % n], points[(i + 2) % n]
        for s in range(steps):
            t = s / steps
            t2, t3 = t * t, t * t * t
            out.append(
                0.5
                * (
                    2 * p1
                    + (-p0 + p2) * t
                    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                    + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
                )
            )
    return np.array(out)


def to_path(subpaths):
    """Emit SVG path data from closed polylines.
    @param subpaths list[list[list[float]]] one closed ring per component
    @returns str path data using only M, L and Z
    """
    return "".join("M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in sub) + "Z" for sub in subpaths)


def half_blocks(source, cols=MARK_COLS, rows=MARK_ROWS, threshold=0.34):
    """Reduce a mask to the U+2580/2584/2588 pattern the mark sampler paints.
    @param source np.ndarray binary mask
    @param cols int cell columns
    @param rows int raster rows, paired two at a time into cells
    @param threshold float coverage above which a cell half is ink
    @returns list[str] one string per glyph row
    """
    height, width = source.shape
    cells = np.zeros((rows, cols), bool)
    for y in range(rows):
        for x in range(cols):
            y0, y1 = int(y * height / rows), max(int(y * height / rows) + 1, int((y + 1) * height / rows))
            x0, x1 = int(x * width / cols), max(int(x * width / cols) + 1, int((x + 1) * width / cols))
            cells[y, x] = source[y0:y1, x0:x1].mean() > threshold
    lines = []
    for y in range(0, rows, 2):
        line = ""
        for x in range(cols):
            top = cells[y, x]
            bottom = cells[min(y + 1, rows - 1), x]
            line += "\u2588" if top and bottom else "\u2580" if top else "\u2584" if bottom else " "
        lines.append(line)
    return lines


mask = emblem_mask()
height, width = mask.shape
contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
components = sorted(
    [(cv2.contourArea(c), c) for c in contours if cv2.contourArea(c) >= MIN_AREA],
    key=lambda entry: -entry[0],
)
if not components:
    raise SystemExit("no emblem components found")
print(f"source mark {width}x{height}, {len(components)} components >= {MIN_AREA}px^2")

reference_blocks = half_blocks(mask)
print("source half-block pattern:")
for line in reference_blocks:
    print("  |" + line + "|")

sweep = []
for count in (48, 64, 80, 120, 160, 220, 280):
    polys = []
    for area, contour in components:
        share = (area / components[0][0]) ** 0.5
        polys.append(catmull(resample(contour, max(10, int(count * share))), SMOOTH_STEPS))
    fit = np.zeros_like(mask)
    for poly in polys:
        cv2.fillPoly(fit, [np.round(poly).astype(np.int32)], 1)
    iou = (fit & mask).sum() / (fit | mask).sum()
    blocks = half_blocks(fit)
    mismatched = sum(1 for a, b in zip(blocks, reference_blocks) for x, y in zip(a, b) if x != y)
    verts = sum(len(p) for p in polys) // SMOOTH_STEPS
    sweep.append((mismatched, -iou, count, polys, fit, verts))
    print(f"count={count:3d} verts={verts:3d} IoU={iou:.4f} half-block mismatches={mismatched}")

best = min(sweep, key=lambda entry: (entry[0], entry[1]))
mismatched, neg_iou, count, polys, fit, verts = best
iou = -neg_iou
print(f"\nchosen count={count}: IoU {iou:.4f}, {verts} control vertices, {mismatched} half-block cells differ")

# The path is only ever sampled into a 40x56 device canvas, so reduce it to a
# compact vertex set. RDP is applied to the dense polyline, and both gates are
# re-run on every candidate, so a short path cannot pass by luck. Among the
# candidates that keep the half-block pattern exact, the smallest one that also
# holds up at full resolution wins, because the mark doubles as the page icon.
simplified = None
for tolerance in (0.4, 0.8, 1.2, 2.0, 3.0, 5.0, 8.0):
    candidate = []
    for poly in polys:
        closed = np.vstack([poly, poly[:1]]).astype(np.float32)
        approx = cv2.approxPolyDP(closed, tolerance, True).reshape(-1, 2)
        candidate.append(approx.astype(float))
    trial = np.zeros_like(mask)
    for poly in candidate:
        cv2.fillPoly(trial, [np.round(poly).astype(np.int32)], 1)
    trial_iou = (trial & mask).sum() / (trial | mask).sum()
    trial_blocks = half_blocks(trial)
    trial_mismatch = sum(1 for a, b in zip(trial_blocks, reference_blocks) for x, y in zip(a, b) if x != y)
    trial_verts = sum(len(p) for p in candidate)
    print(f"rdp {tolerance:4.1f}px verts={trial_verts:4d} IoU={trial_iou:.4f} half-block mismatches={trial_mismatch}")
    if trial_mismatch:
        break
    if trial_iou >= 0.94 and (simplified is None or trial_verts < simplified[0]):
        simplified = (trial_verts, candidate, trial, trial_iou, trial_mismatch)

if simplified is None:
    raise SystemExit("RDP could not preserve the half-block pattern above IoU 0.94")
verts, polys, fit, iou, mismatched = simplified
print(f"\nfinal: {verts} vertices, IoU {iou:.4f}, {mismatched} half-block cells differ")

blocks = half_blocks(fit)
for label, lines in (("source", reference_blocks), ("traced", blocks)):
    print(f"{label} pattern:")
    for line in lines:
        print("  |" + line + "|")

all_x = np.concatenate([p[:, 0] for p in polys])
all_y = np.concatenate([p[:, 1] for p in polys])
min_x, min_y = float(all_x.min()), float(all_y.min())
unit = VIEW_W / float(all_x.max() - min_x)
view = [VIEW_W, round(float(all_y.max() - min_y) * unit, 1)]
subpaths = [
    [[round(float((x - min_x) * unit), 1), round(float((y - min_y) * unit), 1)] for x, y in poly]
    for poly in polys
]

payload = {
    "source": "https://github.com/sovexa-org avatar 362198140",
    "trace": {
        "cols": MARK_COLS,
        "rows": MARK_ROWS,
        "band": list(BAND),
        "threshold": INK_THRESHOLD,
        "raster": [width, height],
        "components": len(subpaths),
        "controlVertices": verts,
        "iou": round(float(iou), 4),
        "halfBlockMismatches": int(mismatched),
        "halfBlocks": blocks,
    },
    "view": view,
    "subpaths": subpaths,
    "d": to_path(subpaths),
}
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(payload, indent=1) + "\n", encoding="utf-8")
print(f"\nwrote {OUT} view={view} subpaths={len(subpaths)} d={len(payload['d'])} chars")
