"""Render the Sovexa icon set from the traced emblem.

The icons that shipped before this were the ported page's own artwork: the social
card carried its mark and its tagline, and the favicon and touch icon were drawn
from the same source. They are the last borrowed brand assets in the repo.

Every icon here is drawn from `sovexa-emblem.json` - the same subpaths the terminal
and the favicon SVG use - so there is one definition of the mark.
"""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).parent
REPO = ROOT.parent
EMBLEM = json.loads((ROOT / "sovexa-emblem.json").read_text(encoding="utf-8"))
VIEW_W, VIEW_H = EMBLEM["view"]
SUBPATHS = EMBLEM["subpaths"]


def _load_ascii_art(name):
    """Pull one named ASCII array out of src/lib/wordmark.ts.

    The terminal and the embed should print the same rows of U+2580/U+2584/U+2588
    cells; duplicating the strings into Python would mean two sources of one piece
    of art. Instead a tiny regex over the TS source hands the arrays to this file,
    and `npm run build` re-reads them whenever they change.
    @param name str "WORDMARK_ROWS_ART" or "LOCKUP_EMBLEM_ART"
    @returns list[str] the rows as plain strings with half-block glyphs intact
    """
    import re
    src = (REPO / "src" / "lib" / "wordmark.ts").read_text(encoding="utf-8")
    match = re.search(rf"export const {name}: readonly string\[\] = \[(.*?)\];", src, re.DOTALL)
    if not match:
        raise RuntimeError(f"wordmark.ts does not expose {name}")
    rows = re.findall(r'"((?:[^"\\]|\\.)*)"', match.group(1))
    return [bytes(row, "utf-8").decode("unicode_escape") for row in rows]


ASCII_WORDMARK = _load_ascii_art("WORDMARK_ROWS_ART")
ASCII_EMBLEM = _load_ascii_art("LOCKUP_EMBLEM_ART")

INK = (231, 231, 235)
GROUND = (8, 9, 11)


def draw_emblem(draw, width, height):
    """Draw the traced emblem filled into a box, preserving its aspect.
    @param draw ImageDraw target surface
    @param width int box width in pixels
    @param height int box height in pixels
    @returns tuple the drawn box (left, top, right, bottom)
    """
    scale = min(width / VIEW_W, height / VIEW_H)
    span_w = VIEW_W * scale
    span_h = VIEW_H * scale
    left = (width - span_w) / 2
    top = (height - span_h) / 2
    for subpath in SUBPATHS:
        points = [(left + x * scale, top + y * scale) for x, y in subpath]
        draw.polygon(points, fill=INK)
    return (left, top, left + span_w, top + span_h)


def rounded_icon(size, radius_ratio=0.22, padding=0.20):
    """A square app icon: rounded ground with the emblem centred.
    @param size int edge length in pixels
    @param radius_ratio float corner radius as a fraction of the edge
    @param padding float inset as a fraction of the edge
    @returns Image the rendered icon
    """
    image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle(
        [(0, 0), (size - 1, size - 1)], radius=int(size * radius_ratio), fill=GROUND + (255,)
    )
    inset = int(size * padding)
    draw_emblem(draw, size - inset * 2, size - inset * 2)
    return image


def social_card():
    """The 1200x630 card used for link previews.

    Painted as the terminal paints the lockup: ASCII emblem and wordmark from the
    same arrays the site reads, in a monospaced phosphor-silver face, on near-black.
    The whole image is bloomed, scan-lined and barrel-warped so a tweet or a Slack
    unfurl shows the same still the Discord v2 embed carries, rather than two
    different-looking attempts at one brand.
    @returns Image the rendered card
    """
    width, height = 1200, 630
    image = Image.new("RGB", (width, height), GROUND)
    draw = ImageDraw.Draw(image)
    mono = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 26)
    mono_hi = ImageFont.truetype("C:/Windows/Fonts/consolab.ttf", 26)
    small = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 20)

    # Top status row, like the terminal's own.
    draw.text((64, 40), "> SESSION ACTIVE", font=mono_hi, fill=INK_HI)
    status = "TIER READONLY / PY_EXEC +3 HELPERS"
    sw = draw.textlength(status, font=mono)
    draw.text((width - 64 - sw, 40), status, font=mono, fill=INK_MID)

    # Lockup, centred horizontally, upper-middle vertically.
    lockup_cell = 22
    lockup_font = ImageFont.truetype("C:/Windows/Fonts/consolab.ttf", lockup_cell)
    cell_w = max(1, int(round(draw.textlength("\u2588", font=lockup_font))))
    emblem_top = 110
    emblem_left = (width - 26 * cell_w) // 2
    paint_ascii(draw, ASCII_EMBLEM, emblem_left, emblem_top, lockup_font, INK_HI, line_h=lockup_cell)
    word_top = emblem_top + len(ASCII_EMBLEM) * lockup_cell + lockup_cell
    word_left = (width - 36 * cell_w) // 2
    paint_ascii(draw, ASCII_WORDMARK, word_left, word_top, lockup_font, INK_HI, line_h=lockup_cell)

    # Three-line standfirst, centred.
    lines = [
        ("AN AI LAB SHIPPING REVERSING TOOLS AND MODIFIED WEIGHTS.", INK_HI, mono_hi),
        ("IDAMCP     /  IDA PRO OVER MCP, SHIPPED.", INK_MID, mono),
        ("WEIGHTS    /  OPEN MODELS TUNED FOR REVERSING, ANNOUNCED.", INK_MID, mono),
    ]
    y = word_top + len(ASCII_WORDMARK) * lockup_cell + 40
    for text, ink, font in lines:
        tw = draw.textlength(text, font=font)
        draw.text(((width - tw) / 2, y), text, font=font, fill=ink)
        y += 36
    # Domain sits in the central safe zone so a square or 16:9 crop that drops
    # the corner stamp still leaves the reader with somewhere to go.
    domain = "sovexa.xyz"
    dw = draw.textlength(domain, font=mono_hi)
    draw.text(((width - dw) / 2, y + 8), domain, font=mono_hi, fill=INK_HI)

    # Dock rule + stamp. The versions appear here only; the top status row
    # stopped repeating them.
    rule_y = height - 68
    for x in range(64, width - 64, 10):
        draw.line((x, rule_y, x + 5, rule_y), fill=INK_FAINT, width=1)
    draw.text((64, rule_y + 14), "IDAMCP 2.0 / IDA 9.5 / PYTHON 3.14", font=small, fill=INK_HI)
    footer = "MIT LICENSE"
    fw = draw.textlength(footer, font=small)
    draw.text((width - 64 - fw, rule_y + 14), footer, font=small, fill=INK_MID)

    return barrel_warp(apply_crt(image), strength=0.05)
    return image


# The terminal renders at Phosphor Silver on near-black, with soft bloom, scanlines
# every two pixels, and a mild barrel warp that lifts the middle of each row up. The
# embed cards reuse those four effects so a Discord message looks like a cut of the
# running screen rather than a marketing banner.
INK_HI = (231, 231, 235)
INK_MID = (168, 175, 184)
INK_DIM = (104, 112, 120)
INK_FAINT = (64, 70, 78)


def paint_ascii(draw, rows, left, top, font, ink, line_h=None):
    """Paint an ASCII art block cell by cell, in a fixed-width grid.

    Each row is printed as one glyph per character cell so the inter-glyph spacing
    the terminal uses carries into the embed; printing a whole row at once would
    let Consolas kern the half-blocks and break the vertical runs the mark is made
    of. Returns the pixel width used so the caller can centre or stack blocks.
    @param draw ImageDraw target surface
    @param rows list[str] art rows
    @param left int start column in pixels
    @param top int start row in pixels
    @param font ImageFont monospaced face
    @param ink tuple RGB
    @param line_h int line height in pixels; defaults to the font's own ascent
    @returns tuple (width in pixels, height in pixels)
    """
    sample = draw.textlength("\u2588", font=font)
    cell_w = max(1, int(round(sample)))
    cell_h = line_h or font.size
    width = 0
    for y, row in enumerate(rows):
        for x, glyph in enumerate(row):
            if glyph == " ":
                continue
            draw.text((left + x * cell_w, top + y * cell_h), glyph, font=font, fill=ink)
        width = max(width, len(row) * cell_w)
    return width, cell_h * len(rows)


def apply_crt(image):
    """CRT finish for a rendered card: scanlines, a soft bloom and a vignette.

    The terminal paints scanlines every two pixels in the compositor pass; here we
    stamp them over the final image at 65% alpha so bright text keeps its halo
    while dim text stays readable. The bloom is a cheap gaussian added back; the
    vignette darkens the corners the way a curved tube does.
    @param image Image RGB card to finish
    @returns Image the finished card
    """
    from PIL import ImageFilter
    base = image.convert("RGB")
    # Bloom: blur, then screen back over the base so highlights swell without the
    # body text turning to mush.
    blur = base.filter(ImageFilter.GaussianBlur(radius=4))
    bloomed = Image.new("RGB", base.size)
    bp = bloomed.load(); bpx = base.load(); bl = blur.load()
    for y in range(base.size[1]):
        for x in range(base.size[0]):
            r1, g1, b1 = bpx[x, y]
            r2, g2, b2 = bl[x, y]
            bp[x, y] = (
                min(255, r1 + r2 // 3),
                min(255, g1 + g2 // 3),
                min(255, b1 + b2 // 3),
            )
    # Scanlines: dark every other row at a third brightness.
    scan = bloomed.load()
    for y in range(0, base.size[1], 2):
        for x in range(base.size[0]):
            r, g, b = scan[x, y]
            scan[x, y] = (r // 3, g // 3, (b * 2) // 5)
    # Vignette: fade the outer ring.
    import math
    w, h = base.size
    cx, cy = w / 2, h / 2
    max_d = math.hypot(cx, cy)
    vp = bloomed.load()
    for y in range(h):
        for x in range(w):
            d = math.hypot(x - cx, y - cy) / max_d
            fade = max(0.0, 1.0 - max(0.0, d - 0.55) * 1.35)
            r, g, b = vp[x, y]
            vp[x, y] = (int(r * fade), int(g * fade), int(b * fade))
    return bloomed


def barrel_warp(image, strength=0.09):
    """Barrel distortion the terminal applies to the whole screen.

    The pixel for destination (x, y) is sampled from a point pushed toward the
    centre by r_squared. A small strength keeps text readable; the live terminal
    uses roughly 0.08 at the default lens setting, so 0.09 here lands close.
    @param image Image RGB card to warp
    @param strength float how much the corners pull toward the centre
    @returns Image the warped card
    """
    src = image.convert("RGB")
    w, h = src.size
    dst = Image.new("RGB", (w, h), GROUND)
    sp = src.load(); dp = dst.load()
    cx, cy = w / 2, h / 2
    rx, ry = cx, cy
    for y in range(h):
        for x in range(w):
            nx = (x - cx) / rx
            ny = (y - cy) / ry
            r2 = nx * nx + ny * ny
            factor = 1 + strength * r2
            sx = int(cx + nx * rx * factor)
            sy = int(cy + ny * ry * factor)
            if 0 <= sx < w and 0 <= sy < h:
                dp[x, y] = sp[sx, sy]
    return dst


def lattice(draw, left, top, width, height, *, tone=(32, 38, 46), step=18, dot=2):
    """The terminal's own dot lattice, drawn behind cards.

    The lattice is what the terminal uses as its only background texture - a dense
    grid of dots the same silver as the ink, at twelve per cent brightness, with
    larger cells on the axis where a cursor would travel. The Discord cards used
    to be flat black ovals of logo, which looked like nothing the site does;
    carrying the lattice through makes the embed read as a cut from the running
    terminal rather than a standalone marketing artefact.

    @param draw ImageDraw target surface
    @param left int box left in pixels
    @param top int box top in pixels
    @param width int box width in pixels
    @param height int box height in pixels
    @param tone tuple RGB of the dot colour
    @param step int pixel distance between neighbouring dots
    @param dot int dot radius in pixels
    @returns None
    """
    for y in range(top + step, top + height, step):
        for x in range(left + step, left + width, step):
            draw.ellipse((x - dot, y - dot, x + dot, y + dot), fill=tone)


def embed_square(size=512):
    """The Discord section accessory, painted as the terminal paints the lockup.

    Everything on screen is one ASCII block: the emblem and wordmark are the same
    U+2580/U+2584/U+2588 cells the terminal pushes to its grid, in a monospaced
    phosphor-silver face. The square carries no vector mark and no display font;
    the earlier version did, and it read like a logo tile rather than a cut of the
    running site. The CRT finish stays - bloom, scanlines and a mild warp - so the
    card looks like a still of the lockup.
    @param size int edge in pixels
    @returns Image the rendered card
    """
    image = Image.new("RGB", (size, size), GROUND)
    draw = ImageDraw.Draw(image)
    # Cell sized so the 36-column wordmark fits with a safe margin on both sides.
    cell = max(10, (size - int(size * 0.14)) // 36)
    mono = ImageFont.truetype("C:/Windows/Fonts/consolab.ttf", cell)
    cell_w = max(1, int(round(draw.textlength("\u2588", font=mono))))
    cell_h = cell  # Consolas's ascent equals its point size for the half-blocks.

    # Emblem, 26 cells wide; centre it.
    emblem_w = len(ASCII_EMBLEM[0]) * cell_w
    emblem_h = len(ASCII_EMBLEM) * cell_h
    emblem_left = (size - emblem_w) // 2
    emblem_top = int(size * 0.14)
    paint_ascii(draw, ASCII_EMBLEM, emblem_left, emblem_top, mono, INK_HI, line_h=cell_h)

    # Wordmark directly under it, with one blank row of breathing space.
    word_w = len(ASCII_WORDMARK[0]) * cell_w
    word_left = (size - word_w) // 2
    word_top = emblem_top + emblem_h + cell_h
    paint_ascii(draw, ASCII_WORDMARK, word_left, word_top, mono, INK_HI, line_h=cell_h)

    # One caption line under the wordmark, in the same monospace at a smaller size.
    small = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", max(12, cell - 2))
    caption = "TOOLS FOR PEOPLE WHO READ BINARIES"
    cw = draw.textlength(caption, font=small)
    draw.text(((size - cw) / 2, word_top + len(ASCII_WORDMARK) * cell_h + cell), caption, font=small, fill=INK_MID)

    # Dock rule and stamp, drawn with a box-drawing character the terminal uses so
    # the separator reads as the terminal's own.
    rule = "\u2500" * (int((size - int(size * 0.14)) / cell_w) + 1)
    rule_small = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", max(12, cell - 2))
    rule_y = int(size * 0.82)
    draw.text((int(size * 0.07), rule_y), rule, font=rule_small, fill=INK_FAINT)
    draw.text((int(size * 0.07), rule_y + int(cell * 0.9)), "idb>", font=rule_small, fill=INK_HI)
    draw.text((int(size * 0.07) + int(draw.textlength("idb> ", font=rule_small)), rule_y + int(cell * 0.9)),
              "sovexa.xyz", font=rule_small, fill=INK_MID)
    corner = "LAB TERMINAL"
    cw = draw.textlength(corner, font=rule_small)
    draw.text((size - int(size * 0.07) - cw, rule_y + int(cell * 0.9)), corner, font=rule_small, fill=INK_MID)

    return barrel_warp(apply_crt(image), strength=0.06)


def embed_board(width=1200, height=630):
    """The wide board for the v2 embed: the ASCII lockup beside the product strip.

    The lockup column paints the lab's own art - the ASCII emblem and wordmark the
    terminal reads from wordmark.ts - rather than the vector emblem the earlier
    board used. The right column keeps the two product rows but drops the panel
    heading inside the dashed divider so it reads as a bay rather than a floating
    label.

    The board is the terminal's own frame: the status strip at the top, the lockup
    on the left column, two product rows laid out as the EXAMPLES panel lays them
    out (title line, caption, bracketed status chip and a right-aligned surface
    label), the graph-caption separator and the dock stamp at the bottom. The
    whole image is finished with CRT scanlines, bloom and barrel warp so a reader
    recognises it as a cut of the running site.
    @param width int pixels
    @param height int pixels
    @returns Image the rendered board
    """
    image = Image.new("RGB", (width, height), GROUND)
    draw = ImageDraw.Draw(image)
    mono = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 20)
    mono_sm = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 16)
    mono_hi = ImageFont.truetype("C:/Windows/Fonts/consolab.ttf", 20)
    mono_hi_sm = ImageFont.truetype("C:/Windows/Fonts/consolab.ttf", 16)
    display = ImageFont.truetype(str(ROOT / "fonts" / "VovaWare-Medium.ttf"), 28)

    # Top status strip, mirroring the terminal's own, drawn in monospace.
    draw.text((56, 36), "> SESSION ACTIVE", font=mono_hi, fill=INK_HI)
    status = "TIER READONLY / PY_EXEC +3 HELPERS"
    sw = draw.textlength(status, font=mono)
    draw.text((width - 56 - sw, 36), status, font=mono, fill=INK_MID)

    # Left column: the ASCII lockup. Font sized so the 36-cell wordmark lands at
    # roughly a third of the board's width, matching what the terminal shows.
    lockup_cell = 16
    lockup_font = ImageFont.truetype("C:/Windows/Fonts/consolab.ttf", lockup_cell)
    cell_w = max(1, int(round(draw.textlength("\u2588", font=lockup_font))))
    left_pad = 64
    emblem_top = 108
    paint_ascii(draw, ASCII_EMBLEM, left_pad + (36 - 26) * cell_w // 2, emblem_top, lockup_font, INK_HI, line_h=lockup_cell)
    word_top = emblem_top + len(ASCII_EMBLEM) * lockup_cell + lockup_cell
    paint_ascii(draw, ASCII_WORDMARK, left_pad, word_top, lockup_font, INK_HI, line_h=lockup_cell)
    # Standfirst, under the lockup.
    caption_y = word_top + len(ASCII_WORDMARK) * lockup_cell + 24
    draw.text((left_pad, caption_y), "TOOLS FOR PEOPLE WHO READ BINARIES.", font=mono, fill=INK_MID)
    # Phrased short so it does not reach the divider; the earlier wording ran the
    # trailing period into it, which looked like a layout bug rather than copy.
    # One shipped, one announced - the card on the right says exactly that. The
    # earlier wording ran past the divider; a terminal standfirst is terse anyway.
    draw.text((left_pad, caption_y + 30), "ONE SHIPPED. ONE ANNOUNCED.", font=mono, fill=INK_DIM)

    # Divider rule between the lockup and the right panel - the one the terminal
    # draws over the dock as a dashed phosphor line.
    divider_x = int(width * 0.48)
    for y_pos in range(96, height - 72, 10):
        draw.line((divider_x, y_pos, divider_x, y_pos + 4), fill=INK_FAINT, width=1)

    # Right column: the EXAMPLES panel's own look. One row per shipped tool, every
    # line in the register the terminal prints: a bulleted title in ink, the
    # tagline in mid, a bracketed STATUS chip and a right-aligned surface label.
    panel_x = divider_x + 36
    panel_w = width - panel_x - 56
    draw.text((panel_x, 96), "EXAMPLES / LIBRARY", font=mono_hi, fill=INK_HI)
    tools = [
        {
            "title": "01 / IDAMCP",
            "tagline": "IDA Pro, behind one MCP code tool.",
            "lines": [
                "ONE PY_EXEC CALL REACHES THE WHOLE IDA API.",
                "HEADLESS IDALIB. NO GUI WINDOW OPEN.",
            ],
            "status": "SHIPPED",
            "surface": "IDA PRO 9.5 / IDALIB",
        },
        {
            "title": "02 / MODIFIED WEIGHTS",
            "tagline": "Open-weight models, tuned for reversing.",
            "lines": [
                "CHECKPOINTS FINE-TUNED ON DISASSEMBLY, LIFTED C,",
                "BINARY PATCHES. SHIPPED AS GGUF AND SAFETENSORS.",
            ],
            "status": "ANNOUNCED",
            "surface": "LLAMA / QWEN / GEMMA",
        },
    ]
    row_h = 176
    gap = 20
    y = 150
    for tool in tools:
        draw.text((panel_x, y), "> " + tool["title"], font=display, fill=INK_HI)
        draw.text((panel_x, y + 46), tool["tagline"], font=mono, fill=INK_MID)
        for i, line in enumerate(tool["lines"]):
            draw.text((panel_x, y + 80 + i * 24), line, font=mono_sm, fill=INK_DIM)
        chip = "[ " + tool["status"] + " ]"
        draw.text((panel_x, y + row_h - 36), chip, font=mono_hi_sm, fill=INK_HI)
        sw = draw.textlength(tool["surface"], font=mono_sm)
        draw.text((panel_x + panel_w - sw, y + row_h - 36), tool["surface"], font=mono_sm, fill=INK_DIM)
        # One dashed horizontal rule beneath each row, matching the terminal dock.
        rule_y = y + row_h + 2
        for x in range(panel_x, panel_x + panel_w, 10):
            draw.line((x, rule_y, x + 5, rule_y), fill=INK_FAINT, width=1)
        y += row_h + gap

    # Dock stamp.
    rule_y = height - 60
    for x in range(56, width - 56, 10):
        draw.line((x, rule_y, x + 5, rule_y), fill=INK_FAINT, width=1)
    draw.text((56, rule_y + 12), "IDAMCP 2.0 / IDA 9.5 / PYTHON 3.14", font=mono_hi_sm, fill=INK_HI)
    footer = "MIT LICENSE  /  sovexa.xyz"
    fw = draw.textlength(footer, font=mono_hi_sm)
    draw.text((width - 56 - fw, rule_y + 12), footer, font=mono_hi_sm, fill=INK_MID)

    return barrel_warp(apply_crt(image), strength=0.05)


def main():
    """Write the icon set and report what was replaced."""
    targets = {
        "og.png": social_card(),
        "apple-icon.png": rounded_icon(180),
        "icon-512.png": rounded_icon(512),
        "embed-mark.png": embed_square(512),
        "embed-board.png": embed_board(),
    }
    for name, image in targets.items():
        image.save(REPO / "public" / name)

    # The .ico carries the sizes a browser actually picks between.
    favicon = REPO / "public" / "favicon.ico"
    rounded_icon(64).save(favicon, sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
    print(
        "wrote og.png 1200x630, apple-icon.png 180, icon-512.png 512, favicon.ico 16/32/48/64, "
        "embed-mark.png 512 and embed-board.png 1200x630"
    )


if __name__ == "__main__":
    main()
