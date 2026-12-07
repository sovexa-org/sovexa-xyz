export const MARK_FRAMES = 80;
export const MARK_STEPS = 80;
export const MARK_COLS = 10;
export const MARK_ROWS = 14;

const ARDOR_MARK_PATH =
  "M12.6454 7.20703L16.0854 3.76666C16.1385 3.71328 16.1683 3.64107 16.1683 3.56579C16.1683 3.49052 16.1385 3.4183 16.0854 3.36492L14.6391 1.91846C14.5857 1.86541 14.5135 1.83564 14.4382 1.83564C14.3629 1.83564 14.2907 1.86541 14.2373 1.91846L10.7973 5.35882C10.6165 5.5396 10.3101 5.40898 10.3101 5.15784V0.286275C10.3101 0.130554 10.1846 0 10.0239 0H7.97993C7.82426 0 7.69365 0.125544 7.69365 0.286275V5.15795C7.69365 5.41411 7.38734 5.53965 7.20656 5.35882L3.76148 1.91345C3.7081 1.86036 3.63587 1.83056 3.56058 1.83056C3.48529 1.83056 3.41306 1.86036 3.35968 1.91345L1.91339 3.35991C1.86036 3.41331 1.8306 3.48552 1.8306 3.56078C1.8306 3.63604 1.86036 3.70825 1.91339 3.76165L5.35347 7.20202C5.53424 7.38284 5.40369 7.68922 5.15254 7.68922H0.286275C0.130554 7.68922 0 7.81476 0 7.97549V10.0196C0 10.1753 0.125544 10.3058 0.286217 10.3058H3.00315C3.74138 10.3058 4.41938 9.92413 4.81605 9.30136C5.15386 8.77285 5.58835 8.31281 6.09671 7.94537C6.22225 7.85496 6.3478 7.76955 6.48336 7.69423C6.86005 7.47326 7.26179 7.29744 7.69365 7.18197C8.07416 7.07961 8.46502 7.02063 8.85879 7.00616H9.14501C9.5388 7.01653 9.92994 7.07386 10.3101 7.17691C10.742 7.29243 11.1538 7.46825 11.5305 7.68922C11.6611 7.76454 11.7866 7.84995 11.9122 7.94031C12.4244 8.30697 12.8613 8.76901 13.2028 9.30136C13.5995 9.92413 14.2775 10.3058 15.0157 10.3058H17.7226C17.8783 10.3058 18.0089 10.1803 18.0089 10.0196V7.97543C18.0089 7.81971 17.8833 7.68916 17.7226 7.68916H12.8563C12.5901 7.69417 12.4645 7.3878 12.6454 7.20703ZM5.85058 10.3108H5.84557L6.31762 9.83872C6.46864 9.65248 6.63864 9.48247 6.82487 9.33142C6.9454 9.23099 7.07595 9.14057 7.20651 9.06024L7.20962 9.05834L7.20651 9.05523C7.36217 8.9598 7.52284 8.87947 7.69359 8.80915C8.09539 8.64341 8.53733 8.55299 8.99931 8.55299C9.46134 8.55299 9.90328 8.64341 10.305 8.80915C10.4758 8.87947 10.6365 8.9598 10.7922 9.05523C10.9278 9.13556 11.0533 9.22598 11.1789 9.32641L11.2063 9.35388C11.3728 9.49172 11.5259 9.64487 11.6637 9.81131L11.6861 9.83371L12.1582 10.3058L13.9761 12.1239L16.0903 14.2383C16.1959 14.3488 16.1959 14.5296 16.0853 14.6401L14.639 16.0865C14.5285 16.197 14.3478 16.197 14.2373 16.0865L13.037 14.8862L11.9522 13.8014L10.3101 12.1591V18H7.69365V12.1606L4.97171 14.8862L3.76643 16.0915C3.71305 16.1446 3.64084 16.1744 3.56556 16.1744C3.49029 16.1744 3.41807 16.1446 3.36469 16.0915L1.91829 14.6451C1.86524 14.5917 1.83546 14.5195 1.83546 14.4442C1.83546 14.3689 1.86524 14.2967 1.91829 14.2433L4.03756 12.1239L5.84551 10.3158L5.85058 10.3108Z";

const OVERSAMPLE = 4;
const THRESHOLD = 0.38;

/** Samples the Ardor wordmark rotating on its Y axis into half-block glyph frames.
 * The mark is rasterised from its real SVG path, downsampled to a 10x14 cell
 * grid, then packed as U+2580/U+2584/U+2588 so it survives in a character cell.
 * @returns string[][] one glyph array per animation step
 */
function sampleMarkFrames(): string[][] {
  const frames: string[][] = [];
  const canvas = document.createElement("canvas");
  canvas.width = MARK_COLS * OVERSAMPLE;
  canvas.height = MARK_ROWS * OVERSAMPLE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("2D canvas context unavailable for mark sampling");
  const path = new Path2D(ARDOR_MARK_PATH);
  for (let step = 0; step < MARK_STEPS; step += 1) {
    const position = step / MARK_STEPS;
    const turn = Math.max(0, Math.min(1, (position - 0.44) / 0.4));
    const eased = turn * turn * turn * (turn * (turn * 6 - 15) + 10);
    const angle = eased * Math.PI * 2;
    const cosine = Math.cos(angle);
    const squeeze = Math.sign(cosine) * Math.max(0.14, Math.abs(cosine));
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.save();
    context.translate(canvas.width / 2, canvas.height / 2);
    context.scale((canvas.width / 18) * 0.94 * squeeze, (canvas.height / 18) * 0.96);
    context.rotate(Math.sin(position * Math.PI * 2) * 0.035);
    context.translate(-9, -9);
    context.fillStyle = "#fff";
    context.fill(path, "evenodd");
    context.restore();
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const mask = new Uint8Array(MARK_COLS * MARK_ROWS);
    for (let row = 0; row < MARK_ROWS; row += 1) {
      for (let column = 0; column < MARK_COLS; column += 1) {
        let alpha = 0;
        for (let sy = 0; sy < OVERSAMPLE; sy += 1) {
          for (let sx = 0; sx < OVERSAMPLE; sx += 1) {
            alpha +=
              pixels[
                ((row * OVERSAMPLE + sy) * canvas.width + column * OVERSAMPLE + sx) * 4 + 3
              ];
          }
        }
        mask[row * MARK_COLS + column] = alpha / (OVERSAMPLE * OVERSAMPLE * 255) > THRESHOLD ? 1 : 0;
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

/** Lazily sampled Ardor mark animation frames.
 * Sampling needs a DOM canvas, so it is deferred until first paint.
 *
 * The cache is `$state.raw`: it is assigned exactly once, then read-only. A
 * deep proxy would cost per-glyph tracking across thousands of strings for a
 * value that never mutates after sampling. `ready` and `length` are plain
 * getters over that raw value, so a consumer sees the sampled result without
 * paying for deep reactivity.
 */
export class ArdorMarkFrames {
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

