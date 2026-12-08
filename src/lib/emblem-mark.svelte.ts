import { EMBLEM_PATH, EMBLEM_VIEW, MARK_COLS, MARK_ROWS } from "./emblem";
import { CELL_HEIGHT, CELL_WIDTH } from "./glyphs.svelte";

const MARK_STEPS = 80;
const OVERSAMPLE = 4;
const THRESHOLD = 0.38;

/** Samples the Sovexa emblem rotating on its Y axis into half-block glyph frames.
 *
 * The mark is rasterised from the traced path at `MARK_COLS` by `MARK_ROWS`
 * sub-cell rows, then packed two rows at a time as U+2580/U+2584/U+2588 so it
 * survives in a character cell. `MARK_ROWS` is even, so the pack is exact.
 *
 * The source is fitted into the grid preserving its own aspect rather than
 * stretched to fill it. The emblem is 2.92:1 and the mark box 3.11:1, which is
 * the ratio the trace was fitted to; stretching would distort the blades by the
 * leftover 6 percent.
 *
 * @returns string[][] one glyph array per animation step
 */
function sampleMarkFrames(): string[][] {
  const frames: string[][] = [];
  const rasterWidth = CELL_WIDTH * OVERSAMPLE;
  const rasterHeight = (CELL_HEIGHT / 2) * OVERSAMPLE;
  const canvas = document.createElement("canvas");
  canvas.width = MARK_COLS * rasterWidth;
  canvas.height = MARK_ROWS * rasterHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("2D canvas context unavailable for emblem sampling");
  const path = new Path2D(EMBLEM_PATH);
  const sourceAspect = EMBLEM_VIEW.width / EMBLEM_VIEW.height;
  const gridAspect = canvas.width / canvas.height;
  const fitWidth = sourceAspect >= gridAspect;
  for (let step = 0; step < MARK_STEPS; step += 1) {
    const position = step / MARK_STEPS;
    // The turn begins after the mark has been read once and completes before
    // the frame loop wraps, so the still silhouette is what most frames show
    // and the rotation reads as an occasional event.
    const turn = Math.max(0, Math.min(1, (position - 0.44) / 0.4));
    const eased = turn * turn * turn * (turn * (turn * 6 - 15) + 10);
    const angle = eased * Math.PI * 2;
    const cosine = Math.cos(angle);
    const squeeze = Math.sign(cosine) * Math.max(0.14, Math.abs(cosine));
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.save();
    context.translate(canvas.width / 2, canvas.height / 2);
    const spanX = fitWidth ? canvas.width : canvas.height * sourceAspect;
    const spanY = fitWidth ? canvas.width / sourceAspect : canvas.height;
    context.scale((spanX / EMBLEM_VIEW.width) * squeeze, spanY / EMBLEM_VIEW.height);
    context.rotate(Math.sin(position * Math.PI * 2) * 0.035);
    context.translate(-EMBLEM_VIEW.width / 2, -EMBLEM_VIEW.height / 2);
    context.fillStyle = "#fff";
    context.fill(path);
    context.restore();
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const mask = new Uint8Array(MARK_COLS * MARK_ROWS);
    for (let row = 0; row < MARK_ROWS; row += 1) {
      for (let column = 0; column < MARK_COLS; column += 1) {
        let alpha = 0;
        for (let sy = 0; sy < rasterHeight; sy += 1) {
          for (let sx = 0; sx < rasterWidth; sx += 1) {
            const y = row * rasterHeight + sy;
            const x = column * rasterWidth + sx;
            alpha += pixels[(y * canvas.width + x) * 4 + 3];
          }
        }
        const coverage = alpha / (rasterWidth * rasterHeight * 255);
        mask[row * MARK_COLS + column] = coverage > THRESHOLD ? 1 : 0;
      }
    }
    const glyphs: string[] = [];
    for (let row = 0; row < MARK_ROWS; row += 2) {
      for (let column = 0; column < MARK_COLS; column += 1) {
        const top = mask[row * MARK_COLS + column];
        const bottom = mask[Math.min(row + 1, MARK_ROWS - 1) * MARK_COLS + column];
        glyphs.push(top ? (bottom ? "\u2588" : "\u2580") : bottom ? "\u2584" : " ");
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
