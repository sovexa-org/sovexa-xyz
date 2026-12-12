import type { WorldRect } from "./stations";
import {
  ACCENT,
  SHADE,
  TRACE,
  CELL_HEIGHT,
  CELL_WIDTH,
  GLYPH_INDEX,
  GLYPH_SET,
  TONE_COLORS,
  toneAtlasSet,
} from "./glyphs.svelte";

const TONE_SHIFT = 10;
const BACKDROP_SHIFT = 14;
const TONE_MASK = 0x0f;
const BACKDROP_MASK = 0x0f;
const GLYPH_MASK = 0x03ff;
const EMPTY_CELL = 0;
const MONO_INKS: Record<number, number> = { [ACCENT]: 3, [SHADE]: 11, [TRACE]: 2 };

/** Maintains the terminal's character grid and repaints only dirty cells.
 * A cell packs the glyph id, its phosphor tone, and its backdrop tone so the
 * compositor can shade every character independently.
 *
 * Only `paintCount` is reactive: it is the one thing a consumer observes (to
 * know the canvas changed and the texture needs re-uploading). Identity
 * (`cols`, `rows`, `canvas`) is fixed per instance — a resize builds a new
 * matrix — so making it reactive would imply a mutation that cannot happen.
 * The cell buffers and atlas bitmaps stay plain: they are hot mutable data
 * written in a per-frame loop and never read through Svelte.
 */
export class GlyphMatrix {
  silver = true;
  readonly cols: number;
  readonly rows: number;
  readonly canvas: HTMLCanvasElement;
  paintCount = $state(0);
  private readonly ctx: CanvasRenderingContext2D;
  private readonly current: Uint32Array;
  private readonly previous: Uint32Array;
  private atlases: HTMLCanvasElement[] | null = null;
  private dirty = true;
  private clipRect: { x: number; y: number; w: number; h: number } | null = null;

  /** Builds a matrix of the requested terminal size.
   * @param cols number zero-based column count
   * @param rows number zero-based row count
   * @param fontFamily string font stack used for the glyph atlases
   */
  constructor(
    cols: number,
    rows: number,
    private readonly fontFamily = "Terminal, monospace",
  ) {
    const canvas = document.createElement("canvas");
    canvas.width = cols * CELL_WIDTH;
    canvas.height = rows * CELL_HEIGHT;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("2D canvas context unavailable for glyph matrix");
    this.cols = cols;
    this.rows = rows;
    this.canvas = canvas;
    this.ctx = context;
    this.current = new Uint32Array(cols * rows);
    this.previous = new Uint32Array(cols * rows).fill(0xffff_ffff);
    this.clear();
  }

  /** Builds the tone atlases on first paint rather than at construction.
   * Sampling needs a live 2D context, so deferring keeps construction DOM-free
   * and repeatable. The set itself is cached by font family in the atlas
   * module, so crossing a breakpoint reuses the raster instead of redrawing it.
   * @returns HTMLCanvasElement[] one atlas strip per tone
   */
  private toneAtlases(): HTMLCanvasElement[] {
    this.atlases ??= toneAtlasSet(this.fontFamily, TONE_COLORS);
    return this.atlases;
  }


  /** Restricts subsequent glyph writes to a bounded rectangle, or clears clipping.
   * @param rect {x,y,w,h} | null clip rectangle in cells
   * @returns void
   */
  setClip(rect: { x: number; y: number; w: number; h: number } | null): void {
    this.clipRect = rect;
  }

  /** Clears every cell back to the unset state.
   * @returns void
   */
  clear(): void {
    this.current.fill(EMPTY_CELL);
    this.dirty = true;
  }

  /** Writes one glyph into a bounded grid cell.
   * @param x number zero-based column
   * @param y number zero-based row
   * @param glyph string single character to place
   * @param tone number phosphor tone index (0-15)
   * @param backdrop number backdrop tone index (0-15)
   * @returns void
   */
  put(x: number, y: number, glyph: string, tone = 1, backdrop = 0): void {
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return;
    const clip = this.clipRect;
    if (clip && (x < clip.x || y < clip.y || x >= clip.x + clip.w || y >= clip.y + clip.h)) return;
    if (!this.silver) {
      tone = MONO_INKS[tone] ?? tone;
      backdrop = MONO_INKS[backdrop] ?? backdrop;
    }
    const id = GLYPH_INDEX.get(glyph) ?? GLYPH_INDEX.get("?") ?? 0;
    this.current[y * this.cols + x] = id | (tone << TONE_SHIFT) | (backdrop << BACKDROP_SHIFT);
  }

  /** Writes a single-line string starting at a column.
   * @param x number zero-based start column
   * @param y number zero-based row
   * @param text string glyph sequence
   * @param tone number phosphor tone index
   * @param backdrop number backdrop tone index
   * @param limit number maximum glyph count, default unbounded
   * @returns void
   */
  text(x: number, y: number, text: string, tone = 1, backdrop = 0, limit = Infinity): void {
    let offset = 0;
    for (const glyph of String(text)) {
      if (offset >= limit) break;
      this.put(x + offset, y, glyph, tone, backdrop);
      offset += 1;
    }
  }

  /** Fills a rectangular region with one glyph and tone pair.
   * @param x number zero-based start column
   * @param y number zero-based start row
   * @param width number columns to fill
   * @param height number rows to fill
   * @param glyph string character used for the fill
   * @param tone number phosphor tone index
   * @param backdrop number backdrop tone index
   * @returns void
   */
  fill(
    x: number,
    y: number,
    width: number,
    height: number,
    glyph = " ",
    tone = 1,
    backdrop = 0,
  ): void {
    for (let row = 0; row < height; row += 1) {
      for (let column = 0; column < width; column += 1) {
        this.put(x + column, y + row, glyph, tone, backdrop);
      }
    }
  }

  /** Draws a horizontal rule using a repeated glyph.
   * @param x number zero-based start column
   * @param y number zero-based row
   * @param width number glyphs to draw
   * @param tone number phosphor tone index
   * @param glyph string rule character
   * @returns void
   */
  rule(x: number, y: number, width: number, tone = 2, glyph = "\u2500"): void {
    this.fill(x, y, width, 1, glyph, tone);
  }

  /** Draws a single-line box frame with corners and vertical edges.
   * @param x number zero-based left column
   * @param y number zero-based top row
   * @param width number box width in cells
   * @param height number box height in rows
   * @param tone number phosphor tone index
   * @param backdrop number backdrop tone index
   * @returns void
   */
  box(x: number, y: number, width: number, height: number, tone = 2, backdrop = 0): void {
    if (width < 2 || height < 2) return;
    this.fill(x, y, width, height, " ", tone, backdrop);
    this.rule(x + 1, y, width - 2, tone);
    this.rule(x + 1, y + height - 1, width - 2, tone);
    for (let row = 1; row < height - 1; row += 1) {
      this.put(x, y + row, "\u2502", tone, backdrop);
      this.put(x + width - 1, y + row, "\u2502", tone, backdrop);
    }
    this.put(x, y, "\u250C", tone, backdrop);
    this.put(x + width - 1, y, "\u2510", tone, backdrop);
    this.put(x, y + height - 1, "\u2514", tone, backdrop);
    this.put(x + width - 1, y + height - 1, "\u2518", tone, backdrop);
  }

  /** Sweep across the diagram while leaving its text and inverted labels intact. */
  highlightColumn(x: number, y: number, height: number): void {
    const glow = this.silver ? SHADE : MONO_INKS[SHADE];
    for (let row = y; row < y + height; row += 1) {
      const index = row * this.cols + x;
      const cell = this.current[index];
      if (cell >> BACKDROP_SHIFT) continue;
      this.current[index] = (cell & GLYPH_MASK) | (3 << TONE_SHIFT) | (glow << BACKDROP_SHIFT);
    }
  }

  /** Returns a row rendered as plain text, for accessibility mirrors and tests.
   * @param y number zero-based row
   * @returns string glyphs currently stored in that row
   */
  rowText(y: number): string {
    let line = "";
    for (let x = 0; x < this.cols; x += 1) {
      line += GLYPH_SET[this.current[y * this.cols + x] & GLYPH_MASK] || " ";
    }
    return line;
  }

  private layer: WorldRect | null = null;

  /** Restore cells covered by the previous scene on resize, dialog or view change. */
  setLayer(next: WorldRect | null): void {
    const prev = this.layer;
    if (prev && (!next || prev.x !== next.x || prev.y !== next.y || prev.w !== next.w || prev.h !== next.h)) {
      for (let row = prev.y; row < prev.y + prev.h; row++) {
        const start = row * this.cols + prev.x;
        this.previous.fill(0xffff_ffff, start, start + prev.w);
      }
    }
    this.layer = next;
  }

  drawLayer(source: HTMLCanvasElement, opacity: number): void {
    const rect = this.layer;
    if (!rect) return;
    const { ctx } = this;
    const x = rect.x * CELL_WIDTH;
    const y = rect.y * CELL_HEIGHT;
    const width = rect.w * CELL_WIDTH;
    const height = rect.h * CELL_HEIGHT;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (opacity < 1) {
      ctx.fillStyle = "#000";
      ctx.fillRect(x, y, width, height);
      ctx.globalAlpha = opacity;
    }
    ctx.drawImage(source, x, y, width, height);
    ctx.restore();
    this.paintCount++;
  }

  /** Repaints cells that changed since the previous flush.
   * @param reveal number 0-1 radial reveal progress applied across the grid
   * @param animateReveal boolean whether the reveal mask is active
   * @returns boolean whether any cell changed
   */
  flush(reveal = 1, animateReveal = false): boolean {
    const ctx = this.ctx;
    const total = this.current.length;
    const limit = reveal < 1 ? Math.floor(total * reveal) : total;
    let changed = false;
    for (let index = 0; index < total; index += 1) {
      let cell = index < limit ? this.current[index] : EMPTY_CELL;
      if (animateReveal && reveal < 1) {
        const column = index % this.cols;
        const row = Math.floor(index / this.cols);
        const offsetX = (column / this.cols - 0.5) * 2;
        const offsetY = (row / this.rows - 0.45) * 1.7;
        const threshold =
          Math.hypot(offsetX, offsetY) * 0.47 +
          (row / this.rows) * 0.12 +
          (((column * 17 + row * 31) % 29) / 29) * 0.13;
        // Keep the previous lockup in place ahead of the reveal front.
        // Clearing it here produced a black frame between the two screens.
        if (reveal <= threshold) continue;
        cell = this.current[index];
        if (cell && reveal - threshold < 0.075) {
          cell = (GLYPH_INDEX.get("\u2592") ?? 0) | (2 << TONE_SHIFT);
        }
      }
      if (this.previous[index] === cell) continue;
      changed = true;
      this.previous[index] = cell;
      const glyph = cell & GLYPH_MASK;
      const tone = (cell >> TONE_SHIFT) & TONE_MASK;
      const backdrop = (cell >> BACKDROP_SHIFT) & BACKDROP_MASK;
      const left = (index % this.cols) * CELL_WIDTH;
      const top = Math.floor(index / this.cols) * CELL_HEIGHT;
      ctx.fillStyle = TONE_COLORS[backdrop] ?? TONE_COLORS[0];
      ctx.fillRect(left, top, CELL_WIDTH, CELL_HEIGHT);
      if (glyph !== 0) {
        const atlases = this.toneAtlases();
        ctx.drawImage(
          atlases[tone] ?? atlases[1],
          glyph * CELL_WIDTH,
          0,
          CELL_WIDTH,
          CELL_HEIGHT,
          left,
          top,
          CELL_WIDTH,
          CELL_HEIGHT,
        );
      }
    }
    this.dirty = changed;
    if (changed) this.paintCount += 1;
    return changed;
  }

  /** Reports whether the matrix holds unflushed content.
   * @returns boolean dirty flag
   */
  get needsFlush(): boolean {
    return this.dirty;
  }

}
