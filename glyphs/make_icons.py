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
    @returns Image the rendered card
    """
    width, height = 1200, 630
    image = Image.new("RGB", (width, height), GROUND)
    draw = ImageDraw.Draw(image)

    # The emblem sits top-left on the card's own margin, scaled to the mark's box.
    mark_h = 150
    mark_w = int(mark_h * VIEW_W / VIEW_H)
    scale = mark_h / VIEW_H
    left, top = 96, 96
    for subpath in SUBPATHS:
        points = [(left + x * scale, top + y * scale) for x, y in subpath]
        draw.polygon(points, fill=INK)

    face = ROOT / "fonts" / "VovaWare-Medium.ttf"
    wordmark = ImageFont.truetype(str(face), 118)
    draw.text((left, top + mark_h + 34), "SOVEXA", font=wordmark, fill=INK)

    mono = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 27)
    # The sub-head and the line below it are the two things the lab wants a stranger
    # to see first: what it is, and what the first two product lines are. The second
    # line used to describe idamcp alone, which stopped being true when the modified-
    # weights line was announced.
    draw.text(
        (left, height - 190),
        "An AI lab shipping reversing tools and modified weights.",
        font=mono,
        fill=(150, 158, 166),
    )
    draw.text(
        (left, height - 150),
        "idamcp  /  IDA Pro over MCP, shipped.",
        font=mono,
        fill=(104, 112, 120),
    )
    draw.text(
        (left, height - 110),
        "modified weights  /  open models tuned for reversing, announced.",
        font=mono,
        fill=(104, 112, 120),
    )
    draw.text(
        (width - 300, height - 56),
        "sovexa.xyz",
        font=mono,
        fill=(104, 112, 120),
    )
    return image


def main():
    """Write the icon set and report what was replaced."""
    targets = {
        "og.png": social_card(),
        "apple-icon.png": rounded_icon(180),
        "icon-512.png": rounded_icon(512),
    }
    for name, image in targets.items():
        image.save(REPO / "public" / name)

    # The .ico carries the sizes a browser actually picks between.
    favicon = REPO / "public" / "favicon.ico"
    rounded_icon(64).save(favicon, sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
    print("wrote og.png 1200x630, apple-icon.png 180, icon-512.png 512, favicon.ico 16/32/48/64")


if __name__ == "__main__":
    main()
