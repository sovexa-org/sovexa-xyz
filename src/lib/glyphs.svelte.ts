export const CELL_WIDTH = 13;
export const CELL_HEIGHT = 18;
const ATLAS_GLYPH_COUNT = 16;
/** Pixel size the atlas draws at, and the horizontal condense applied to it.
 * Both are fitted to this face: VovaWare's advance is 0.78em, so at 17px an
 * uncondensed glyph is 13.3px wide and touches its neighbour. At 0.9 the widest
 * glyphs settle inside the 13px cell with two exceptions that are measured and
 * accepted (Q and z), and no glyph is blank. */
const ATLAS_FONT_SIZE = 17;
const ATLAS_CONDENSE = 0.9;

// Extra inks for the silver screen. Other phosphors use the same luminance hierarchy.
export const ACCENT = 8;
export const SHADE = 9;
export const TRACE = 10;
export const TONE_COLORS = [
  "#000000",
  "#dedede",
  "#a8a8a8",
  "#ffffff",
  "#c4c4c4",
  "#000000",
  "#ededed",
  "#494949",
  "#5affc3",
  "#122a28",
  "#388f7b",
  "#272727",
];

const EXTENDED_GLYPHS =
  "\u2500\u2502\u250C\u2510\u2514\u2518\u251C\u2524\u252C\u2534\u253C\u00B7\u2022" +
  "\u2591\u2592\u2593\u2588\u258C\u2590\u2580\u2584\u25A0\u25A1\u2582\u2583\u2585" +
  "\u2586\u2587\u25B2\u25BC\u25C0\u25B6\u25C6\u25C7\u2197\u2198\u2199\u2196\u2194" +
  "\u25B8\u25B9\u25AA\u25AB\u25AE\u25AF" +
  "\u2195\u2191\u2193\u2190\u2192\u21B3\u21B5\u21BA\u2315\u2316\u27F3\u00B0\u221E" +
  "\u00D7\u2713\u2212\u2014\u2013\u2018\u2019\u201C\u201D\u00A9\u00AE";

export const GLYPH_SET: string[] = Array.from({ length: 95 }, (_, index) =>
  String.fromCharCode(32 + index),
).concat([...EXTENDED_GLYPHS]);

export const GLYPH_INDEX = new Map(GLYPH_SET.map((glyph, index) => [glyph, index]));

export const DENSITY_RAMP = " .,:;-=+*ox%#@MW";

/** Atlases keyed by font family and tone, so a grid rebuild reuses the
 * raster instead of redrawing every glyph strip. The atlas depends only on
 * the font stack, never on the grid size, so a breakpoint crossing should
 * not pay for it twice.
 */
const atlasCache = new Map<string, HTMLCanvasElement[]>();
const densityAtlasCache = new Map<string, HTMLCanvasElement>();

/** Returns the tone atlases for a font stack, building them once.
 * @param fontFamily string font stack resolved by the browser
 * @param colors readonly string[] one CSS colour per tone index
 * @returns HTMLCanvasElement[] cached atlas strip per tone
 */
export function toneAtlasSet(fontFamily: string, colors: readonly string[]): HTMLCanvasElement[] {
  const key = `${fontFamily}\u0000${colors.join(",")}`;
  const cached = atlasCache.get(key);
  if (cached) return cached;
  const built = colors.map((color) => buildGlyphAtlas(color, fontFamily));
  atlasCache.set(key, built);
  return built;
}

/** Rasterises one horizontal atlas strip containing every addressable glyph.
 * @param color string CSS color the glyph atlas is painted with
 * @param fontFamily string font stack resolved by the browser
 * @returns HTMLCanvasElement strip of GLYPH_SET.length cells
 */
function buildGlyphAtlas(color: string, fontFamily: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = GLYPH_SET.length * CELL_WIDTH;
  canvas.height = CELL_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas context unavailable for glyph atlas");
  context.fillStyle = color;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = `${ATLAS_FONT_SIZE}px ${fontFamily}`;
  GLYPH_SET.forEach((glyph, index) => {
    const left = index * CELL_WIDTH;
    if (glyph === "\u2588") context.fillRect(left, 0, CELL_WIDTH, CELL_HEIGHT);
    else if (glyph === "\u2580") context.fillRect(left, 0, CELL_WIDTH, CELL_HEIGHT / 2);
    else if (glyph === "\u2584") context.fillRect(left, CELL_HEIGHT / 2, CELL_WIDTH, CELL_HEIGHT / 2);
    else if (glyph === "\u258C") context.fillRect(left, 0, CELL_WIDTH / 2, CELL_HEIGHT);
    else if (glyph === "\u2590")
      context.fillRect(left + CELL_WIDTH / 2, 0, CELL_WIDTH / 2, CELL_HEIGHT);
    else if ("─│┌┐└┘├┤┬┴┼".includes(glyph)) {
      // Draw to the cell boundaries. Font fallback otherwise leaves gaps at every elbow.
      const cx = left + Math.floor(CELL_WIDTH / 2);
      const cy = Math.floor(CELL_HEIGHT / 2);
      if ("─┐┘┤┬┴┼".includes(glyph)) context.fillRect(left, cy, cx - left + 1, 1);
      if ("─┌└├┬┴┼".includes(glyph)) context.fillRect(cx, cy, left + CELL_WIDTH - cx, 1);
      if ("│└┘├┤┴┼".includes(glyph)) context.fillRect(cx, 0, 1, cy + 1);
      if ("│┌┐├┤┬┼".includes(glyph)) context.fillRect(cx, cy, 1, CELL_HEIGHT - cy);
    } else if ("\u2591\u2592\u2593".includes(glyph)) {
      const density = glyph === "\u2591" ? 1 : glyph === "\u2592" ? 2 : 3;
      for (let y = 0; y < CELL_HEIGHT; y += 2) {
        for (let x = 0; x < CELL_WIDTH; x += 2) {
          if ((x / 2 + y / 2) % 4 < density) context.fillRect(left + x, y, 1.25, 1.25);
        }
      }
    } else {
      // Condense about the cell centre so the glyph keeps its drawn weight while
      // its advance fits the cell. Drawing at 1:1 and scaling the bitmap would
      // soften the stroke; scaling the context keeps it crisp.
      context.save();
      context.translate(left + CELL_WIDTH / 2, CELL_HEIGHT * 0.5);
      context.scale(ATLAS_CONDENSE, 1);
      context.fillText(glyph, 0, 0);
      context.restore();
    }
  });
  return canvas;
}

/** Rasterises the 16-step luminance ramp sampled by the ASCII compositor.
 * @param fontFamily string font stack resolved by the browser
 * @returns HTMLCanvasElement strip of 16 density glyphs
 */
export function buildDensityAtlas(fontFamily: string): HTMLCanvasElement {
  const cached = densityAtlasCache.get(fontFamily);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = CELL_WIDTH * ATLAS_GLYPH_COUNT;
  canvas.height = CELL_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas context unavailable for density atlas");
  context.fillStyle = "#000";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#fff";
  context.font = `${ATLAS_FONT_SIZE}px ${fontFamily}`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (let index = 0; index < ATLAS_GLYPH_COUNT; index += 1) {
    context.save();
    context.translate(index * CELL_WIDTH + CELL_WIDTH / 2, CELL_HEIGHT * 0.5);
    context.scale(ATLAS_CONDENSE, 1);
    context.fillText(DENSITY_RAMP[index], 0, 0);
    context.restore();
  }
  densityAtlasCache.set(fontFamily, canvas);
  return canvas;
}
