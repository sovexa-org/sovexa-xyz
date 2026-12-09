/** The SOVEXA wordmark as terminal cells, sampled by `glyphs/trace_wordmark.py`.
 *
 * Source artwork: G:/vovaport/glyphs/branding/sovexa-wordmark.png
 * (480x27), reduced to 36 columns
 * and 4 glyph rows of U+2580/U+2584/U+2588 cells. That size was
 * measured: below it the counters in O and A close, above it the mark outgrows
 * the header band.
 */

export const WORDMARK_COLS = 36;

export const WORDMARK_ROWS_ART: readonly string[] = [
  "\u2588\u2588\u2588\u2588  \u2584\u2588\u2588\u2588   \u2588  \u2588  \u2588\u2588\u2588\u2588  \u2580\u2588 \u2584\u2580   \u2588\u2584 ",
  "\u2588\u2584\u2584\u2584  \u2588   \u2588  \u2588 \u2584\u2580  \u2584\u2584\u2584\u2584   \u2580\u2588\u2580   \u2584\u2588\u2588 ",
  "\u2580\u2580\u2580\u2588  \u2588   \u2588   \u2588\u2588   \u2588\u2580\u2580    \u2584\u2588\u2584   \u2588 \u2580\u2584",
  "\u2588\u2588\u2588\u2588  \u2580\u2588\u2588\u2588    \u2588\u2580   \u2580\u2588\u2588\u2588  \u2584\u2580 \u2580\u2584  \u2588  \u2588"
];

/** The emblem sampled at the width the lockup uses.
 *
 * The header mark is 14 cells because that is what the header band has room
 * for. In the lab's own artwork the wings sit at 0.725 of the wordmark's
 * width, and drawing the intro mark any wider than that thins every stroke
 * below one cell. So the intro uses this sampling, not the header's.
 */

export const LOCKUP_EMBLEM_ART: readonly string[] = [
  "                          ",
  " \u2580\u2580\u2584\u2584\u2584              \u2584\u2584\u2584\u2580  ",
  "   \u2584\u2588\u2580\u2588\u2588\u2584\u2584      \u2584\u2584\u2588\u2588\u2580\u2588    ",
  "    \u2580\u2588\u2584  \u2580\u2580\u2588\u2588\u2588\u2588\u2580   \u2584\u2588\u2580    ",
  "       \u2580\u2580   \u2588\u2588   \u2580\u2580       ",
  "                          "
];
