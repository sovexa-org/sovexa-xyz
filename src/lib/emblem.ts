/** The Sovexa emblem, traced from the org avatar by `glyphs/trace_emblem.py`.
 *
 * Generated from `glyphs/sovexa-emblem.json`; do not edit by hand. The trace
 * reports an IoU of 0.943 against the source raster and an exact match
 * on the 14x6 half-block grid the sampler uses.
 *
 * The mark occupies 14 character columns and 6 raster rows,
 * which pack into 3 glyph rows of U+2580/U+2584/U+2588 cells.
 */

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
