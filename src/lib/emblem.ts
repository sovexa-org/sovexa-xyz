/** The Sovexa emblem, traced from the org avatar by `glyphs/trace_emblem.py`.
 *
 * Generated from `glyphs/sovexa-emblem.json`; do not edit by hand. The trace
 * reports an IoU of 0.943 against the source raster and an exact match
 * on the 14x6 half-block grid the sampler uses.
 *
 * The mark occupies 14 character columns and 6 raster rows,
 * which pack into 3 glyph rows of U+2580/U+2584/U+2588 cells.
 */

export const EMBLEM_VIEW = { width: 1000.0, height: 342.8 } as const;

export const EMBLEM_PATH =
  "M1000.0 0.0L738.1 92.9L585.1 168.7L498.5 186.6L436.9 177.2L403.1 165.7L318.6 123.0L195.9 71.2L6.5 5.8L0.0 9.2L84.8 51.4L159.4 99.0L170.0 118.0L132.3 120.8L131.8 137.7L141.1 165.5L167.6 145.8L202.5 141.0L295.6 159.1L392.4 196.3L449.0 244.7L480.9 300.3L495.9 342.8L526.0 266.8L522.1 240.9L526.2 233.5L539.2 246.1L576.9 211.2L608.6 190.7L643.7 174.3L706.6 156.1L799.2 141.0L827.1 146.4L850.7 162.1L859.0 118.5L822.9 121.2L831.2 101.0L920.4 41.0ZM146.9 174.2L183.1 219.6L244.7 255.5L295.5 267.6L373.0 267.6L415.0 273.6L393.1 264.5L327.2 258.5L271.3 242.1L244.7 223.9L217.8 194.1L173.3 185.9ZM845.7 172.3L839.0 171.7L833.2 185.5L774.7 192.2L749.0 222.9L708.3 246.0L667.7 257.9L612.9 261.5L568.6 274.5L616.7 267.6L691.0 267.7L745.7 255.2L809.8 219.3ZM432.8 134.3L439.4 144.1L552.4 144.2L559.9 134.2L550.7 128.8L437.6 128.7Z";

export const MARK_COLS = 14;
export const MARK_ROWS = 6;

/** The emblem reduced to half-block cells, gated against the source raster.
 *
 * This is the verified reduction, not a second derivation: the trace reports
 * zero differing cells against the artwork at this size. The browser draws
 * these cells directly instead of re-sampling the path, which is what let a
 * second implementation drift from the first.
 */
export const EMBLEM_CELLS: readonly string[] = [
  "  \u2584\u2584      \u2584\u2584  ",
  "  \u2588\u2580\u2580\u2584\u2584\u2584\u2584\u2580\u2580\u2588  ",
  "   \u2580  \u2580\u2580  \u2580   "
];
