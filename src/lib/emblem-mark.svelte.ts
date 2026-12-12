import { EMBLEM_CELLS, MARK_COLS, MARK_ROWS } from "./emblem";

const MARK_STEPS = 80;

/** Frames of the emblem, taken from the cells the trace verified.
 *
 * The pattern is not re-derived here. The trace already reduced the artwork to
 * half-block cells and reported zero cells differing from the source at this
 * size; sampling the path again in the browser is a second implementation of the
 * same reduction and it drifted, which is how the header came to draw a
 * two-blade fragment instead of the emblem. So the still frame is the gated
 * pattern, verbatim.
 *
 * The turned frames are that same pattern squeezed horizontally, which is what a
 * flat mark looks like rotating about its vertical axis. They are derived from
 * the cells rather than the path, so they cannot disagree with the still frame.
 *
 * @returns string[][] one glyph array per animation step
 */
function sampleMarkFrames(): string[][] {
  const still = [...EMBLEM_CELLS];
  const frames: string[][] = [];
  const cellRows = still.length;
  const glyphsPerRow = still[0]?.length ?? MARK_COLS;
  for (let step = 0; step < MARK_STEPS; step += 1) {
    const position = step / MARK_STEPS;
    const turn = Math.max(0, Math.min(1, (position - 0.44) / 0.4));
    const eased = turn * turn * turn * (turn * (turn * 6 - 15) + 10);
    const angle = eased * Math.PI * 2;
    const cosine = Math.cos(angle);
    // Never fully edge-on: at zero width the mark would vanish for several
    // frames, which reads as a flicker rather than a rotation.
    const squeeze = Math.max(0.35, Math.abs(cosine));
    const span = Math.max(1, Math.round(glyphsPerRow * squeeze));
    const offset = Math.floor((glyphsPerRow - span) / 2);
    const glyphs: string[] = [];
    for (let row = 0; row < cellRows; row += 1) {
      const source = still[row];
      const sampled: string[] = [];
      for (let column = 0; column < glyphsPerRow; column += 1) {
        // Each output cell takes the ink of the cell it compressed from, so a
        // half block stays a half block and the silhouette survives the squeeze.
        const from = Math.min(glyphsPerRow - 1, Math.floor(((column + 0.5) / span) * glyphsPerRow));
        sampled.push(source[cosine < 0 ? glyphsPerRow - 1 - from : from] ?? " ");
      }
      for (let column = 0; column < glyphsPerRow; column += 1) {
        glyphs.push(column >= offset && column < offset + span ? sampled[column - offset] : " ");
      }
    }
    frames.push(glyphs);
  }
  return frames;
}

/** Lazily sampled Sovexa emblem animation frames.
 * Sampling needs a DOM canvas, so it is deferred until first paint.
 *
 * The cache is `$state.raw`: it is assigned exactly once, then read-only. A deep
 * proxy would cost per-glyph tracking across thousands of strings for a value
 * that never mutates after sampling. `ready` and `length` are plain getters over
 * that raw value, so a consumer sees the sampled result without deep reactivity.
 */
export class EmblemMarkFrames {
  private frames = $state.raw<string[][] | null>(null);

  /** Returns the glyph frame for a given animation step.
   * @param index number frame index
   * @returns string[] glyphs for that frame
   */
  frame(index: number): string[] {
    const sampled = this.ensureSampled();
    return sampled[Math.max(0, Math.min(sampled.length - 1, index))] ?? [];
  }

  /** Number of sampled animation frames.
   * @returns number frame count
   */
  get length(): number {
    return this.ensureSampled().length;
  }

  /** Reports whether sampling has already run.
   * @returns boolean whether the frame cache is populated
   */
  get ready(): boolean {
    return this.frames !== null;
  }

  /** Samples once and caches; safe to call repeatedly.
   * @returns string[][] the sampled frame cache
   */
  private ensureSampled(): string[][] {
    if (!this.frames) this.frames = sampleMarkFrames();
    return this.frames;
  }
}

export { MARK_COLS, MARK_ROWS };
