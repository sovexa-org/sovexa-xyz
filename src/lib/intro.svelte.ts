/** The opening sequence: bytes resolving into the mark.
 *
 * The ported page opened on a rotating torus knot with three orbiting rings. That
 * shape was its own idea and this lab needed a different one, so the opening here
 * is the lab's: a field of hex pairs scattered across the grid, each travelling to
 * its home in the emblem's silhouette and locking into a half block as it arrives.
 *
 * A binary resolving into a shape is what these tools do, so the motion says
 * something about the work rather than being decorative. Every offset comes from a
 * hash of the cell's own coordinates, so the sequence replays identically; a random
 * seed would make the same moment different on every visit.
 */

import { LOCKUP_EMBLEM_ART, WORDMARK_COLS, WORDMARK_ROWS_ART } from "./wordmark";
import { DENSITY_RAMP } from "./glyphs.svelte";

/** How long the sequence runs before handing over to the terminal. */
const DURATION = 5200;

/** The half-block glyphs a travelling byte is drawn from. */
const HEX_BYTES = "0123456789ABCDEF".split("");

/** Where the mark lands as the field clears, in grid cells from the projection
 * centre, used to decide whether a glyph survives the radial wipe. */
interface IntroPresentation {
  x: number;
  y: number;
  clearance: number;
  opacity: number;
}

/** The emblem's silhouette as a grid of cells to assemble into.
 *
 * Uses the lockup sampling, which is the emblem at the width the intro draws it.
 * A cell is ink when its glyph is not a space, and the glyph itself is what the
 * cell becomes once it has settled.
 */
function emblemTargets(): { cols: number; rows: number; cells: string[] } {
  const art = LOCKUP_EMBLEM_ART;
  const cols = art[0]?.length ?? 0;
  const cells: string[] = [];
  for (const line of art) {
    for (let column = 0; column < cols; column += 1) {
      const glyph = line[column] ?? " ";
      cells.push(glyph === " " ? "" : glyph);
    }
  }
  return { cols, rows: art.length, cells };
}

/** Maps a normalised depth at a grid cell to a density glyph.
 *
 * Points nearer the viewer are drawn more densely, and the radial wipe near the
 * end of the sequence thins out glyphs away from the mark's centre so the field
 * appears to clear outward from it.
 *
 * @param depth number 0-1 how solid this point is
 * @param column number grid column being drawn
 * @param row number grid row being drawn
 * @param presentation IntroPresentation current wipe geometry
 * @returns string single glyph, or a space when the cell is hidden
 */
function glyphFor(
  depth: number,
  column: number,
  row: number,
  presentation: IntroPresentation,
): string {
  const distance = Math.hypot(
    column + 0.5 - presentation.x - 5,
    (row + 0.5 - presentation.y - 3.5) * 1.5,
  );
  const radial = Math.max(0, Math.min(1, (distance - 7.2) / 7.2));
  const smoothed = radial * radial * (3 - 2 * radial);
  const scale = 1 - presentation.clearance * (1 - smoothed);
  const index = Math.floor(
    Math.max(0, Math.min(1, depth)) * scale * (DENSITY_RAMP.length - 1),
  );
  return DENSITY_RAMP[index] ?? " ";
}

/** Drives the introduction: timing, the assembling field and its captions. */
export class IntroSequence {
  readonly duration = DURATION;
  private started: number | null = null;
  private skipAt: number | null = null;
  private phase = 0;
  private presentation: IntroPresentation = { x: 0, y: 0, clearance: 0, opacity: 0 };

  /** Restarts the sequence from its first frame. */
  reset(): void {
    this.started = null;
    this.skipAt = null;
    this.phase = 0;
    this.presentation = { x: 0, y: 0, clearance: 0, opacity: 0 };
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
    this.phase = progress < 0.3 ? 0 : progress < 0.62 ? 1 : progress < 0.84 ? 2 : 3;

    const { cols, rows } = draw;
    const centreX = (cols - 1) / 2;
    const centreY = rows * 0.46;
    const smooth = (from: number, to: number): number => {
      const t = Math.max(0, Math.min(1, (progress - from) / (to - from)));
      return t * t * (3 - 2 * t);
    };
    this.presentation = {
      x: Math.floor(centreX) - 5,
      y: Math.floor(centreY) - 3,
      clearance: smooth(0.66, 0.765),
      opacity: smooth(0.765, 0.9),
    };

    const depth = new Float32Array(cols * rows).fill(-Infinity);
    const solid = new Float32Array(cols * rows);
    const glyphs: string[] = Array.from({ length: cols * rows }, () => " ");

    /** Places one cell if nothing nearer already holds it.
     * @param column number grid column
     * @param row number grid row
     * @param depthValue number 0-1 how settled the cell is
     * @param intensity number 0-1 ink strength
     * @param glyph string what the cell shows
     */
    const place = (
      column: number,
      row: number,
      depthValue: number,
      intensity: number,
      glyph: string,
    ): void => {
      if (column < 2 || column >= cols - 2 || row < 7 || row >= rows - 9) return;
      const cell = row * cols + column;
      if (depthValue >= depth[cell]) {
        depth[cell] = depthValue;
        solid[cell] = intensity;
        glyphs[cell] = glyph;
      }
    };

    const targets = emblemTargets();
    const originX = centreX - targets.cols / 2;
    const originY = centreY - targets.rows / 2;

    // The field sweeps left to right as it settles, so the mark forms in the order
    // it is read rather than all at once.
    const sweep = progress * 1.35 - 0.18;
    for (let row = 0; row < targets.rows; row += 1) {
      for (let column = 0; column < targets.cols; column += 1) {
        const target = targets.cells[row * targets.cols + column];
        if (!target) continue;

        // Deterministic scatter: a cheap hash of the cell's coordinates drives both
        // its starting offset and its delay, so the same visit always looks the same.
        const hash = Math.sin(column * 12.9898 + row * 78.233) * 43758.5453;
        const noise = hash - Math.floor(hash);
        const across = column / Math.max(1, targets.cols - 1);
        const delay = Math.max(0, across * 0.42 + noise * 0.16);
        const arrive = Math.max(0, Math.min(1, (progress - delay - 0.05) / 0.34));
        const eased = arrive * arrive * (3 - 2 * arrive);

        const homeX = originX + column;
        const homeY = originY + row;
        // Bytes start out on a wide scatter ring and fall into their homes.
        const scatterX = (noise - 0.5) * cols * 0.9;
        const scatterY = (Math.sin(hash * 0.7) * 0.5 + 0.5 - 0.5) * rows * 1.4;
        const cellX = scatterX + (homeX - scatterX) * eased;
        const cellY = scatterY + (homeY - scatterY) * eased;

        const settled = arrive >= 1;
        const behind = across <= sweep;
        const glyph = settled && behind ? target : HEX_BYTES[Math.floor(noise * HEX_BYTES.length)];
        const depthValue = settled ? 1 : 0.25 + eased * 0.7;
        const intensity = settled && behind ? 0.95 : 0.34 + eased * 0.4;

        // A travelling byte is dimmer than a settled cell, so the silhouette
        // separates from the noise as it forms instead of arriving flat.
        place(Math.round(cellX), Math.round(cellY), depthValue, intensity, glyph);
      }
    }

    // Bytes still in flight elsewhere in the grid, thinning as the mark settles.
    const drift = 1 - smooth(0.1, 0.7);
    if (drift > 0.01) {
      const count = Math.floor(cols * rows * 0.05 * drift);
      for (let index = 0; index < count; index += 1) {
        const hash = Math.sin(index * 91.17) * 43758.5453;
        const noise = hash - Math.floor(hash);
        const column = 3 + Math.floor(noise * (cols - 6));
        const row = 8 + Math.floor(((hash * 0.31) % 1) * (rows - 18));
        const glyph = HEX_BYTES[Math.floor(((hash * 0.77) % 1) * HEX_BYTES.length)];
        place(column, row, 0.1, drift * 0.3, glyph);
      }
    }

    // Blit the field, carrying the glyph each cell settled on.
    //
    // The glyph matters: a byte in flight is a hex pair and a settled cell is a half
    // block, and that difference is the whole point of the sequence. An earlier
    // version of this loop recomputed a density-ramp character for every cell and
    // threw the stored glyph away, so the mark assembled out of ramp noise and the
    // bytes never appeared.
    for (let cell = 0; cell < solid.length; cell += 1) {
      if (solid[cell] <= 0.015) continue;
      const fade = progress > 0.85 ? Math.max(0, (1 - progress) / 0.15) : 1;
      const level = solid[cell] * fade;
      const column = cell % cols;
      const row = Math.floor(cell / cols);
      // The clearance wipe still thins the field as the lockup lands, so this asks
      // it whether the cell survives and then draws what the cell actually holds.
      const survives = glyphFor(level, column, row, this.presentation) !== " ";
      if (!survives) continue;
      const glyph = glyphs[cell] || " ";
      if (glyph === " ") continue;
      draw.put(column, row, glyph, level > 0.72 ? 3 : level > 0.38 ? 1 : 2);
    }

    const captions = [
      "READING THE BYTE FIELD",
      "RESOLVING THE MARK",
      "SETTLING THE LATTICE",
      "OPENING THE DATABASE",
    ];
    const title = "S O V E X A / LAB TERMINAL";
    draw.text(Math.floor((cols - title.length) / 2), 3, title, 1);
    draw.text(3, 5, `PHASE 0${this.phase + 1} / ${cols}x${rows}`, 2);
    if (cols > 50) draw.text(cols - 26, 5, "BYTES IN FLIGHT / LIVE", 2);
    const caption = captions[this.phase];
    draw.text(Math.floor((cols - caption.length) / 2), rows - 7, caption, 1);

    const barWidth = Math.min(36, cols - 10);
    const filled = Math.floor(barWidth * progress);
    draw.text(
      Math.floor((cols - barWidth - 2) / 2),
      rows - 5,
      "[" + "=".repeat(filled) + ".".repeat(barWidth - filled) + "]",
      2,
    );
    const hint = "[ ENTER / ESC ] SKIP SEQUENCE";
    draw.text(Math.floor((cols - hint.length) / 2), rows - 3, hint, 2);

    // As the field clears, the sequence lands the lab's actual lockup: the wings
    // above, the artwork's own lettering below, both centred on one axis. Both
    // halves come from the traced artwork rather than being typed, so what lands is
    // the logo and not an approximation of it.
    //
    // The two halves are sampled at different widths on purpose. In the source
    // artwork the mark is 0.725 of the wordmark's width; drawing it any wider thins
    // every stroke below one cell and the blades dissolve into dots.
    if (this.presentation.opacity > 0.34 && cols >= WORDMARK_COLS + 4) {
      const blockHeight = LOCKUP_EMBLEM_ART.length + WORDMARK_ROWS_ART.length;
      const top = Math.max(6, Math.floor((rows - blockHeight) / 2));
      const tone = this.presentation.opacity > 0.9 ? 3 : 2;
      const stamp = (art: readonly string[], row: number): number => {
        const left = Math.floor((cols - art[0].length) / 2);
        art.forEach((line, offset) => {
          for (let column = 0; column < line.length; column += 1) {
            const glyph = line[column];
            if (glyph === " ") continue;
            draw.put(left + column, row + offset, glyph, tone);
          }
        });
        return art.length;
      };
      const used = stamp(LOCKUP_EMBLEM_ART, top);
      stamp(WORDMARK_ROWS_ART, top + used);
    }

    // The hint is the control's visible face, so its rectangle is what a pointer
    // can click. Returning it keeps the drawn hint and the registered region in one
    // place instead of duplicating the geometry.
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
