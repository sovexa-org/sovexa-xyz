"""Generate every Sovexa brand asset from the traced emblem.

`trace_emblem.py` owns the mark's geometry; nothing here draws the emblem itself,
so there is exactly one definition of it. This script emits every consumer of
that geometry:

  src/lib/emblem.ts           path data + mark grid, for the terminal sampler
  public/icon.svg             page icon on the phosphor black square
  public/icon-light.svg       the same icon for a light surface
  public/emblem.svg           the bare mark, currentColor
  glyphs/logos/emblem-*.svg   the mark in each palette ink
  glyphs/logos/wordmark-*.svg the mark beside the VovaWare letterforms
  glyphs/specimen.svg         type specimen, glyphs as paths (no font install)

The VovaWare display faces are not used inside the terminal grid. That is a
measured decision, not a preference: their advance is 0.78em, so at the 24px size
the glyph atlas draws with, one character is 18.7px wide inside a 12px cell. The
terminal keeps a cell-metric face; VovaWare appears through these wordmark paths.
"""
import json
from pathlib import Path

from build_fonts import G, contours

ROOT = Path(__file__).parent
REPO = ROOT.parent
EMBLEM = json.loads((ROOT / "sovexa-emblem.json").read_text(encoding="utf-8"))
VIEW_W, VIEW_H = EMBLEM["view"]
PATH = EMBLEM["d"]
MARK_COLS = EMBLEM["trace"]["cols"]
MARK_ROWS = EMBLEM["trace"]["rows"]

INK = {
    "white": "#E7ECEE",
    "black": "#0B0E11",
    "graphite": "#79848B",
    "silver": "#C6CDD2",
}


def glyph_path(char, weight=0.82):
    """Build the outline for one VovaWare character as SVG path data.
    @param char str single character present in the font table
    @param weight float stroke weight in grid units
    @returns str path data
    """
    return " ".join(
        "M " + " L ".join(f"{x} {-y}" for x, y in points) + " Z"
        for points in contours(G[char], weight)
    )


def emblem_ts():
    """Emit the TypeScript module the terminal samples the mark from.
    @returns str module source
    """
    trace = EMBLEM["trace"]
    lines = [
        "/** The Sovexa emblem, traced from the org avatar by `glyphs/trace_emblem.py`.",
        " *",
        " * Generated from `glyphs/sovexa-emblem.json`; do not edit by hand. The trace",
        f" * reports an IoU of {trace['iou']} against the source raster and an exact match",
        f" * on the {MARK_COLS}x{MARK_ROWS} half-block grid the sampler uses.",
        " *",
        f" * The mark occupies {MARK_COLS} character columns and {MARK_ROWS} raster rows,",
        f" * which pack into {MARK_ROWS // 2} glyph rows of U+2580/U+2584/U+2588 cells.",
        " */",
        "",
        f"export const EMBLEM_VIEW = {{ width: {VIEW_W}, height: {VIEW_H} }} as const;",
        "",
        "export const EMBLEM_PATH =",
        f"  {json.dumps(PATH)};",
        "",
        f"export const MARK_COLS = {MARK_COLS};",
        f"export const MARK_ROWS = {MARK_ROWS};",
        "",
        "/** The emblem reduced to half-block cells, gated against the source raster.",
        " *",
        " * This is the verified reduction, not a second derivation: the trace reports",
        " * zero differing cells against the artwork at this size. The browser draws",
        " * these cells directly instead of re-sampling the path, which is what let a",
        " * second implementation drift from the first.",
        " */",
        "export const EMBLEM_CELLS: readonly string[] = [",
        ",\n".join(f"  {json.dumps(line)}" for line in EMBLEM["trace"]["halfBlocks"]),
        "];",
        "",
    ]
    return "\n".join(lines)


def emblem_svg(color, width=None, height=None):
    """Wrap the emblem path in a standalone SVG.
    @param color str fill colour or `currentColor`
    @param width int | None rendered width in pixels
    @param height int | None rendered height in pixels
    @returns str complete SVG document
    """
    dims = f' width="{width}" height="{height}"' if width and height else ""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {VIEW_W} {VIEW_H}"{dims}>'
        f'<path fill="{color}" d="{PATH}"/></svg>'
    )


def wordmark_svg(color):
    """Set the emblem beside the VovaWare letterforms.
    @param color str fill colour
    @returns str complete SVG document
    """
    scale = 0.086
    advance = 780 * scale
    mark_scale = 96 / VIEW_H
    parts = [
        f'<path transform="translate(0 {96 - VIEW_H * mark_scale:.1f}) scale({mark_scale:.4f})" '
        f'fill="{color}" d="{PATH}"/>'
    ]
    start = VIEW_W * mark_scale + 34
    for index, char in enumerate("SOVEXA"):
        parts.append(
            f'<path transform="translate({start + index * advance:.1f} 97) scale({scale})" '
            f'fill="{color}" d="{glyph_path(char)}"/>'
        )
    width = round(start + 6 * advance + 4, 1)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} 128">{"".join(parts)}</svg>'


# The icon places the emblem on a rounded square with padding derived from the
# mark's own aspect, so the mark is never squashed into a square view box.
MARK_W = 216
MARK_H = round(MARK_W * VIEW_H / VIEW_W, 1)
icon = (
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300">'
    f'<rect width="300" height="300" rx="66" fill="{INK["black"]}"/>'
    f'<g transform="translate(42 {150 - MARK_H / 2:.1f}) scale({MARK_W / VIEW_W:.6f})">'
    f'<path fill="{INK["white"]}" d="{PATH}"/></g></svg>'
)
(REPO / "public" / "icon.svg").write_text(icon, encoding="utf-8")
(REPO / "public" / "icon-light.svg").write_text(
    icon.replace(f'fill="{INK["black"]}"', 'fill="#EFF1F2"').replace(
        f'fill="{INK["white"]}"', f'fill="{INK["black"]}"'
    ),
    encoding="utf-8",
)
(REPO / "public" / "emblem.svg").write_text(emblem_svg("currentColor"), encoding="utf-8")

logos = ROOT / "logos"
logos.mkdir(exist_ok=True)
for name, color in INK.items():
    (logos / f"emblem-{name}.svg").write_text(emblem_svg(color), encoding="utf-8")
    for edge in (16, 24, 32, 64):
        (logos / f"emblem-{name}-{edge}.svg").write_text(
            emblem_svg(color, width=edge, height=max(1, round(edge * VIEW_H / VIEW_W, 1))),
            encoding="utf-8",
        )
    (logos / f"wordmark-{name}.svg").write_text(wordmark_svg(color), encoding="utf-8")

# Specimen: every glyph is a path, so it renders with no font installed.
rows = [
    "SOVEXA",
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    "abcdefghijklmnopqrstuvwxyz",
    "0123456789",
    "!?#@%&+-=[]{}<>",
]
parts = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 600">'
    f'<rect width="1200" height="600" fill="{INK["black"]}"/>'
]
parts.append(f'<path transform="translate(40 34) scale(0.78)" fill="{INK["silver"]}" d="{PATH}"/>')
for index, row in enumerate(rows):
    scale = 0.14 if index == 0 else 0.05
    x = 470 if index == 0 else 40
    y = 130 if index == 0 else 220 + (index - 1) * 88
    for column, char in enumerate(row):
        parts.append(
            f'<path fill="{INK["white"]}" transform="translate({x + column * 780 * scale:.1f} {y}) '
            f'scale({scale})" d="{glyph_path(char)}"/>'
        )
parts.append("</svg>")
(ROOT / "specimen.svg").write_text("".join(parts), encoding="utf-8")
WORDMARK = json.loads((ROOT / "sovexa-wordmark.json").read_text(encoding="utf-8"))
LOCKUP = json.loads((ROOT / "sovexa-lockup.json").read_text(encoding="utf-8"))


def wordmark_ts():
    """Emit the TypeScript module carrying the sampled SOVEXA lettering.
    @returns str module source
    """
    pattern = ",\n".join(f"  {json.dumps(line)}" for line in WORDMARK["pattern"])
    lines = [
        "/** The SOVEXA wordmark as terminal cells, sampled by `glyphs/trace_wordmark.py`.",
        " *",
        f" * Source artwork: {WORDMARK['source']}",
        f" * ({WORDMARK['raster'][0]}x{WORDMARK['raster'][1]}), reduced to {WORDMARK['cols']} columns",
        f" * and {WORDMARK['rows'] // 2} glyph rows of U+2580/U+2584/U+2588 cells. That size was",
        " * measured: below it the counters in O and A close, above it the mark outgrows",
        " * the header band.",
        " */",
        "",
        f"export const WORDMARK_COLS = {WORDMARK['cols']};",
        "",
        "export const WORDMARK_ROWS_ART: readonly string[] = [",
        pattern,
        "];",
        "",
        "/** The emblem sampled at the width the lockup uses.",
        " *",
        " * The header mark is 14 cells because that is what the header band has room",
        " * for. In the lab's own artwork the wings sit at 0.725 of the wordmark's",
        " * width, and drawing the intro mark any wider than that thins every stroke",
        " * below one cell. So the intro uses this sampling, not the header's.",
        " */",
        "",
        "export const LOCKUP_EMBLEM_ART: readonly string[] = [",
        ",\n".join(f"  {json.dumps(line)}" for line in LOCKUP["pattern"]),
        "];",
        "",
    ]
    return "\n".join(lines)

(REPO / "src" / "lib" / "emblem.ts").write_text(emblem_ts(), encoding="utf-8")
(REPO / "src" / "lib" / "wordmark.ts").write_text(wordmark_ts(), encoding="utf-8")

print(f"emblem {VIEW_W}x{VIEW_H}, {len(PATH)} chars of path data")
print(f"mark grid {MARK_COLS}x{MARK_ROWS} raster rows -> {MARK_ROWS // 2} glyph rows")
print("wrote src/lib/emblem.ts, src/lib/wordmark.ts, public/icon.svg, public/icon-light.svg, public/emblem.svg")
print(f"wrote {len(INK) * 5} emblem SVGs, {len(INK)} wordmarks, specimen.svg")
