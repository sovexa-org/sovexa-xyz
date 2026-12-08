/** The opening sequence: a raster decode that prints the lockup.
 *
 * The first version of this scattered hex across the whole grid and flew each byte
 * to its home on a left-to-right sweep, then stamped the finished logo on top once
 * the field had faded. Two things read wrong. The motion had no direction, so it
 * felt like noise settling rather than a process. And the logo arrived as a cut
 * rather than being the thing the bytes became.
 *
 * This version is one idea. The lockup is the target set, and a raster front travels
 * down through it: ahead of the front are bytes, behind it each cell has fallen into
 * place and holds its half block. Nothing is stamped at the end, because by the last
 * row the logo *is* what has been drawn. The front eases in and out, so the decode
 * starts and finishes gently instead of running at constant speed, and a single band
 * of brighter ink crosses the finished mark once as it lands - the beat that tells
 * the eye the sequence is done.
 *
 * A binary resolving into a shape is what these tools do, so the motion says
 * something about the work rather than being decorative. Every offset comes from a
 * hash of the cell's own coordinates, so the sequence replays identically; a random
 * seed would make the same moment different on every visit.
 */

import { LOCKUP_EMBLEM_ART, WORDMARK_ROWS_ART } from "./wordmark";

/** How long the sequence runs before handing over to the terminal. */
const DURATION = 2600;

/** Where the raster begins, and how much of the timeline it takes to cross.
 *
 * The raster finishes at 0.70 rather than past the halfway mark. The first version
 * ran the decode over the first sixty per cent of a longer timeline, which left the
 * finished logo sitting completely still for more than two seconds - measured by
 * hashing the lockup region frame by frame and finding thirty-four identical frames
 * in a row. The block now lands with about a second left, which is long enough for
 * the landing pulse and for the mark to be read, and short enough not to feel stuck.
 */
const RASTER_START = 0.06;
const RASTER_SPAN = 0.64;

/** The half-block glyphs a cell shows before it has fallen into place. */
const HEX_BYTES = "0123456789ABCDEF".split("");

/** The lockup as a grid of target cells, positioned for the current screen. */
interface LockupTarget {
  cols: number;
  rows: number;
  cells: string[];
  left: number;
  top: number;
}

/** A deterministic 0-1 value for a grid cell.
 *
 * Derived from the cell's own coordinates rather than a random seed, so the same
 * visit always produces the same sequence.
 *
 * @param column number grid column
 * @param row number grid row
 * @returns number value in [0, 1)
 */
function hash01(column: number, row: number): number {
  const value = Math.sin(column * 12.9898 + row * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

/** Clamps a value into [0, 1].
 * @param value number value to clamp
 * @returns number the clamped value
 */
function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** Cubic ease-out: a fast departure and a slow arrival.
 * @param value number progress in [0, 1]
 * @returns number eased progress
 */
function easeOutCubic(value: number): number {
  const clamped = clamp01(value);
  return 1 - (1 - clamped) ** 3;
}

/** Smoothstep between two progress edges.
 * @param edge0 number progress at which the result starts rising
 * @param edge1 number progress at which it reaches one
 * @param value number current progress
 * @returns number eased progress in [0, 1]
 */
function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Builds the lockup's target cells, centred for the given grid.
 *
 * The emblem and the wordmark are stacked on one axis at the widths the traced
 * artwork gives them, and both are part of the same target set. The earlier version
 * assembled only the emblem from bytes and stamped the wordmark separately, which
 * is why the lettering used to appear all at once instead of resolving.
 *
 * @param cols number grid columns
 * @param rows number grid rows
 * @returns LockupTarget the cells, their glyphs, and where the block sits
 */
function lockupTargets(cols: number, rows: number): LockupTarget {
  const emblem = LOCKUP_EMBLEM_ART;
  const word = WORDMARK_ROWS_ART;
  const width = Math.max(emblem[0]?.length ?? 0, word[0]?.length ?? 0);
  const height = emblem.length + word.length;
  const cells: string[] = Array.from({ length: width * height }, () => "");

  const stamp = (art: readonly string[], artTop: number): void => {
    const artLeft = Math.floor((width - (art[0]?.length ?? 0)) / 2);
    art.forEach((line, row) => {
      for (let column = 0; column < line.length; column += 1) {
        const glyph = line[column];
        if (glyph === " ") continue;
        cells[(artTop + row) * width + artLeft + column] = glyph;
      }
    });
  };
  stamp(emblem, 0);
  stamp(word, emblem.length);

  return {
    cols: width,
    rows: height,
    cells,
    left: Math.floor((cols - width) / 2),
    top: Math.max(4, Math.floor((rows - height) / 2) - 2),
  };
}

/** Drives the introduction: timing, the rasterised decode and its readouts. */
export class IntroSequence {
  readonly duration = DURATION;
  private started: number | null = null;
  private skipAt: number | null = null;
  private phase = 0;

  /** Restarts the sequence from its first frame. */
  reset(): void {
    this.started = null;
    this.skipAt = null;
    this.phase = 0;
  }

  /** Begins the closing fade. Ignored once already skipping.
   * @param now number animation-frame timestamp
   */
  skip(now: number): void {
    if (this.skipAt === null) this.skipAt = now;
  }

  /** Milliseconds since the sequence began, starting it on first call.
   * @param now number animation-frame timestamp
   * @returns number elapsed milliseconds
   */
  elapsed(now: number): number {
    if (this.started === null) this.started = now;
    return Math.max(0, now - this.started);
  }

  /** Milliseconds left before the terminal takes over.
   * @param now number animation-frame timestamp
   * @returns number remaining milliseconds
   */
  remaining(now: number): number {
    if (this.skipAt === null) return this.duration - this.elapsed(now);
    return Math.max(0, 280 - (now - this.skipAt));
  }

  /** Draws one frame of the introduction into a grid.
   *
   * The depth buffer is a flat array of the same shape as the grid. A settled cell
   * claims its position with a higher depth than a byte still in flight through the
   * same cell, which is what keeps the silhouette winning as it forms.
   *
   * @param draw object exposing the grid it paints into
   * @param now number animation-frame timestamp
   * @returns {{id: string, x: number, y: number, w: number, h: number, label: string}} the skip control's rectangle
   */
  draw(
    draw: {
      cols: number;
      rows: number;
      put: (x: number, y: number, glyph: string, tone?: number) => void;
      text: (x: number, y: number, text: string, tone?: number) => void;
    },
    now: number,
  ): { id: string; x: number; y: number; w: number; h: number; label: string } {
    const elapsed = this.elapsed(now);
    const progress = Math.min(1, elapsed / this.duration);
    const { cols, rows } = draw;
    const lockup = lockupTargets(cols, rows);

    // The raster front, measured in lockup rows. It begins one row above the block
    // and finishes one row below it, eased at both ends so the decode starts and
    // finishes gently rather than jumping to a constant speed and stopping dead.
    const front = smoothstep(RASTER_START, RASTER_START + RASTER_SPAN, progress) * (lockup.rows + 2) - 1;
    this.phase = front < 0 ? 0 : front < lockup.rows ? 1 : 2;

    const depth = new Float32Array(cols * rows).fill(-Infinity);
    const solid = new Float32Array(cols * rows);
    const glyphs: string[] = Array.from({ length: cols * rows }, () => " ");

    /** Places one cell if nothing nearer already holds it.
     * @param column number grid column
     * @param row number grid row
     * @param depthValue number 0-1 how settled the cell is
     * @param intensity number 0-1 ink strength
     * @param glyph string what the cell shows
     * @returns void
     */
    const place = (
      column: number,
      row: number,
      depthValue: number,
      intensity: number,
      glyph: string,
    ): void => {
      if (column < 1 || column >= cols - 1 || row < 2 || row >= rows - 3) return;
      const cell = row * cols + column;
      if (depthValue >= depth[cell]) {
        depth[cell] = depthValue;
        solid[cell] = intensity;
        glyphs[cell] = glyph;
      }
    };

    // The lockup itself. A cell falls when the front reaches its row, over the next
    // row and a half of front travel, so the block fills line by line - the order a
    // dump is read in.
    //
    // The front is slanted per column rather than flat. A flat front flips an entire
    // row of cells in the same frame, which lands as a visible step eleven times; a
    // slanted one means neighbouring cells arrive a few frames apart and the eye
    // reads the decode as a surface moving rather than a series of row swaps.
    for (let row = 0; row < lockup.rows; row += 1) {
      for (let column = 0; column < lockup.cols; column += 1) {
        const target = lockup.cells[row * lockup.cols + column];
        if (!target) continue;
        const noise = hash01(column, row);
        const slant = (column / Math.max(1, lockup.cols - 1) - 0.5) * 1.6 + (noise - 0.5) * 0.5;
        const arrive = clamp01((front - row - slant) / 1.5);
        const fall = easeOutCubic(arrive);
        const settled = arrive >= 1;
        // The travel is short and vertical: each byte drops into its cell from just
        // above it, with a little sideways drift, rather than crossing the screen.
        const x = lockup.left + column + (noise - 0.5) * 7 * (1 - fall);
        const y = lockup.top + row - (3 + noise * 5) * (1 - fall);
        // A cell in the last third of its fall shows a half block rather than a hex
        // digit, so the switch from byte to letterform is a shade rather than a cut.
        const closing = fall > 0.66 && !settled;
        const glyph = settled || closing ? target : HEX_BYTES[Math.floor(noise * HEX_BYTES.length)];
        const intensity = settled ? 0.95 : 0.3 + fall * 0.5;
        place(Math.round(x), Math.round(y), settled ? 1 : 0.3 + fall * 0.6, intensity, glyph);
      }
    }

    // Bytes the front has not reached yet. They are why the block reads as a decode
    // in progress instead of a blank rectangle, and they clear as the front passes.
    //
    // Their rows are bounded by the lockup itself. An earlier version wandered six
    // rows past both ends of the block, and because the front stops at the block's
    // last row, those bytes were never cleared - the finished logo sat on a permanent
    // litter of hex underneath it.
    for (let row = 0; row < lockup.rows; row += 1) {
      if (row <= front) continue;
      for (let column = 0; column < lockup.cols; column += 1) {
        const noise = hash01(column + 71, row + 13);
        if (noise > 0.09) continue;
        const x = lockup.left + column + (noise - 0.5) * 5;
        const y = lockup.top + row;
        // A byte that drifts up into a row the front has already passed would sit on
        // top of the settled mark and never be cleared, because only unreached rows
        // are redrawn. The drift is applied to the glyph's phase, not to its row.
        const glyphIndex = Math.floor(((noise * 977 + progress * 11) % 1) * HEX_BYTES.length);
        place(Math.round(x), y, 0.1, 0.2, HEX_BYTES[glyphIndex] ?? "0");
      }
    }

    // One band of brighter ink crosses the finished mark as it lands. Without it the
    // decode simply stops, which reads as the animation running out rather than the
    // logo settling.
    const landAt = RASTER_START + RASTER_SPAN;
    const pulseX = smoothstep(landAt, Math.min(0.99, landAt + 0.24), progress) * (lockup.cols + 12) - 6;

    for (let cell = 0; cell < solid.length; cell += 1) {
      if (solid[cell] <= 0.015) continue;
      const column = cell % cols;
      const row = Math.floor(cell / cols);
      const glyph = glyphs[cell];
      if (glyph === " ") continue;
      // Settled cells are drawn at full readability in the middle tone; the pulse
      // lifts the band to the brightest tone for a moment as it passes.
      const lit = progress >= landAt && Math.abs(column - lockup.left - pulseX) < 3;
      const tone = lit ? 3 : solid[cell] > 0.9 ? 2 : 1;
      draw.put(column, row, glyph, tone);
    }

    // The readouts read as a listing's own furniture rather than a loading screen:
    // the raster row the decode has reached, and the progress as the byte value it
    // has counted to. A percentage bar here would be the one generic element on an
    // otherwise specific screen.
    const title = "S O V E X A / LAB TERMINAL";
    draw.text(Math.floor((cols - title.length) / 2), 1, title, 1);

    const scanned = Math.max(0, Math.min(lockup.rows, Math.floor(front)));
    const readout = `ROW ${String(scanned).padStart(2, "0")}/${lockup.rows}`;
    if (cols > readout.length + 8) draw.text(2, 3, readout, 2);

    const counted = Math.round(progress * 255)
      .toString(16)
      .toUpperCase()
      .padStart(2, "0");
    const stage = this.phase === 0 ? "OPENING THE DATABASE" : this.phase === 1 ? "DECODING THE MARK" : "LOCKUP RESOLVED";
    draw.text(2, rows - 5, `0x${counted}  ${stage}`, 2);

    const hint = "[ ENTER / ESC ] SKIP SEQUENCE";
    draw.text(Math.floor((cols - hint.length) / 2), rows - 3, hint, 2);

    // The hint is the control's visible face, so its rectangle is what a pointer can
    // click. Returning it keeps the drawn hint and the registered region in one place
    // instead of duplicating the geometry.
    return {
      id: "boot-skip",
      x: Math.floor((cols - hint.length) / 2),
      y: rows - 3,
      w: hint.length,
      h: 1,
      label: "Skip the introduction. Enter or Escape.",
    };
  }

  /** How visible the rest of the screen is during the hand-off.
   * @param now number animation-frame timestamp
   * @returns number 0-1 opacity
   */
  opacity(now: number): number {
    return this.skipAt === null ? 1 : Math.max(0, 1 - (now - this.skipAt) / 280);
  }
}
