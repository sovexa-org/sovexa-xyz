/** The abstract signal-genesis introduction.
 *
 * A rotating three-dimensional wireframe - a torus knot with three orbiting
 * rings - is projected by hand, written into a depth buffer, and then drawn as
 * density glyphs through the same ramp the ASCII compositor uses. The result is
 * a shape that reads as solid from any angle because nearer points win.
 *
 * Ported from the reference, which builds this rather than fading in the normal
 * screen. The projection constants, field counts, phase boundaries and copy are
 * the reference's own values.
 */

import { LOCKUP_EMBLEM_ART, WORDMARK_COLS, WORDMARK_ROWS_ART } from "./wordmark";
import { DENSITY_RAMP } from "./glyphs.svelte";

/** How long the sequence runs before handing over to the terminal. */
const DURATION = 5200;

/** Where the mark sits as the field clears, in grid cells from the projection
 * centre, used to decide whether a glyph survives the radial wipe. */
interface IntroPresentation {
  x: number;
  y: number;
  clearance: number;
  opacity: number;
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

/** Drives the introduction: timing, the projected field and its captions. */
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
   * The depth buffer is a flat array of the same shape as the grid; each
   * projected point keeps the position only if it is nearer than whatever was
   * already written there, which is what makes the wireframe occlude itself.
   *
   * @param draw object exposing the grid it paints into
   * @param now number animation-frame timestamp
   * @param markFrame string[] optional sampled mark frame to land at the wipe point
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
    markFrame?: string[],
  ): { id: string; x: number; y: number; w: number; h: number; label: string } {
    const elapsed = this.elapsed(now);
    const seconds = elapsed * 0.001;
    const progress = Math.min(1, elapsed / this.duration);
    this.phase = progress < 0.28 ? 0 : progress < 0.65 ? 1 : progress < 0.84 ? 2 : 3;

    const { cols, rows } = draw;
    const centreX = (cols - 1) / 2;
    const centreY = rows * 0.47;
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
    const morph = (Math.sin(seconds * 0.92 - 1.2) + 1) * 0.5;
    const yaw = seconds * 0.39;
    const pitch = seconds * 0.31;
    const cosYaw = Math.cos(yaw);
    const sinYaw = Math.sin(yaw);
    const cosPitch = Math.cos(pitch);
    const sinPitch = Math.sin(pitch);
    const shrink = progress > 0.74 ? 1 - Math.min(1, (progress - 0.74) / 0.22) : 1;
    const scale =
      Math.min(cols * 0.28, rows * 0.45) *
      (0.48 + Math.min(1, seconds * 0.9) * 0.52) *
      (0.35 + shrink * 0.65);

    /** Projects one point and keeps it when it is the nearest at that cell. */
    const project = (
      x: number,
      y: number,
      z: number,
      intensity: number,
    ): void => {
      const afterYaw = y * cosYaw - z * sinYaw;
      const afterYawZ = y * sinYaw + z * cosYaw;
      const afterPitch = x * cosPitch + afterYawZ * sinPitch;
      const depthValue = afterYawZ * cosPitch - x * sinPitch;
      const perspective = 6.9 / (6.9 - depthValue);
      const column = Math.round(centreX + afterPitch * scale * 0.65 * perspective);
      const row = Math.round(centreY - afterYaw * scale * 0.4 * perspective);
      if (column < 2 || column >= cols - 2 || row < 7 || row >= rows - 8) return;
      const cell = row * cols + column;
      if (depthValue > depth[cell]) {
        depth[cell] = depthValue;
        solid[cell] = Math.min(1, intensity * (0.56 + perspective * 0.35));
      }
    };

    // The torus knot, morphing between its two forms as `morph` advances.
    const KNOT_POINTS = 210;
    const TUBE_STEPS = 15;
    for (let index = 0; index < KNOT_POINTS; index += 1) {
      const angle = (index / KNOT_POINTS) * Math.PI * 2;
      const cosAngle = Math.cos(angle);
      const sinAngle = Math.sin(angle);
      const radius = 1.5 + 0.52 * Math.cos(angle * 3 + seconds * 0.24);
      const knotX = radius * Math.cos(angle * 2);
      const knotY = radius * Math.sin(angle * 2);
      const knotZ = 0.78 * Math.sin(angle * 3);
      for (let step = 0; step < TUBE_STEPS; step += 1) {
        const around = (step / TUBE_STEPS) * Math.PI * 2 + seconds * 0.23;
        const tube = 0.26 + 0.15 * morph;
        const baseX = (1.65 + tube * Math.cos(around)) * cosAngle;
        const baseY = (1.65 + tube * Math.cos(around)) * sinAngle;
        project(
          baseX * (1 - morph) + (knotX + tube * Math.cos(around) * cosAngle) * morph,
          baseY * (1 - morph) + (knotY + tube * Math.cos(around) * sinAngle) * morph,
          tube * Math.sin(around) + knotZ * morph,
          0.27 + (0.65 * (Math.cos(around - 0.65) + 1)) / 2,
        );
      }
    }

    // Three orbiting rings around the knot.
    const RING_STEPS = 160;
    for (let ring = 0; ring < 3; ring += 1) {
      for (let step = 0; step < RING_STEPS; step += 1) {
        const angle =
          (step / RING_STEPS) * Math.PI * 2 + seconds * (ring % 2 ? -0.3 : 0.3);
        const radius = 2.35 + ring * 0.13;
        project(
          Math.cos(angle) * radius,
          Math.sin(angle) * radius * Math.cos(ring * 0.86 + seconds * 0.12),
          Math.sin(angle) * radius * Math.sin(ring * 0.86 + seconds * 0.12),
          0.2 + ring * 0.06,
        );
      }
    }

    // Blit the depth buffer as density glyphs, fading out as the field clears.
    for (let cell = 0; cell < solid.length; cell += 1) {
      if (solid[cell] <= 0.015) continue;
      const fade = progress > 0.85 ? Math.max(0, (1 - progress) / 0.15) : 1;
      const level = solid[cell] * fade;
      const column = cell % cols;
      const row = Math.floor(cell / cols);
      const glyph = glyphFor(level, column, row, this.presentation);
      if (glyph !== " ") draw.put(column, row, glyph, level > 0.72 ? 3 : level > 0.38 ? 1 : 2);
    }

    const captions = [
      "EXCITING THE PHASE FIELD",
      "FOLDING THE CHARACTER LATTICE",
      "RESOLVING A COHERENT SIGNAL",
      "OPENING THE INTERFACE",
    ];
    const title = "S O V E X A / SIGNAL GENESIS";
    draw.text(Math.floor((cols - title.length) / 2), 3, title, 1);
    draw.text(3, 5, `PHASE 0${this.phase + 1} / ${cols}x${rows}`, 2);
    if (cols > 50) draw.text(cols - 24, 5, "MONOCHROME / LIVE FIELD", 2);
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
    // halves come from the traced artwork rather than being typed, so what lands
    // is the logo and not an approximation of it.
    //
    // The two halves are sampled at different widths on purpose. In the source
    // artwork the mark is 0.725 of the wordmark's width; drawing it any wider
    // thins every stroke below one cell and the blades dissolve into dots.
    // The lockup below is drawn from the same traced path `markFrame` is sampled
    // from, at the proportion the artwork uses, so it replaces the single-width
    // mark rather than drawing a second emblem beside it.
    void markFrame;
    if (this.presentation.opacity > 0.34 && cols >= WORDMARK_COLS + 4) {
      // One block, centred as a whole: the emblem and the lettering are stacked
      // by their own heights so the gap between them stays constant whatever the
      // viewport is.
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

    // The hint is the control's visible face, so its rectangle is what a
    // pointer can click. Returning it keeps the drawn hint and the registered
    // region in one place instead of duplicating the geometry.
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

