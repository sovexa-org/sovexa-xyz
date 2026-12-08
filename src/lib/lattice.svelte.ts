import type { GlyphMatrix } from "./glyph-matrix.svelte";

/** Cell geometry of the lattice.
 *
 * A node sits every STEP_X columns and STEP_Y rows, joined by rails. The spacing
 * is what makes the mesh read as a lattice at this resolution rather than as a
 * table: six columns is wide enough that a rail has visible length, four rows is
 * tall enough that the vertical rails are not single dots.
 */
const STEP_X = 8;
const STEP_Y = 5;

/** Tones for the lattice, kept low so the mesh sits under the content. Tone 7 is
 * the darkest ink the palette has, which is what a background rail wants; a pulse
 * lifts a rail to 2 or 3 as the wavefront passes. */
const RAIL_TONE = 7;
const PULSE_TONE = 2;
const HEAD_TONE = 3;

export interface LatticeField {
  /** Left edge of the field, in columns. */
  x: number;
  /** Top edge of the field, in rows. */
  y: number;
  /** Width of the field, in columns. */
  w: number;
  /** Height of the field, in rows. */
  h: number;
  /** 0-1 how strongly to draw the mesh. Lets a dialog dim it without hiding it. */
  visibility?: number;
  /** When false the field is drawn still, for reduced motion. */
  animate?: boolean;
  /** Bays to keep clear. The mesh is the chassis between them, so a rail never
   * crosses a bay's interior and content stays legible. */
  bays?: Array<{ x: number; y: number; w: number; h: number }>;
  /** Bays that take the mesh as dots at intersections instead of full rails. Used
   * for the graph viewport: structure underneath the plot, not over it. */
  sparse?: Array<{ x: number; y: number; w: number; h: number }>;
}

/** Paints a circuit lattice: nodes on a regular grid joined by orthogonal rails,
 * with two travelling wavefronts lifting rails as they pass.
 *
 * Why a lattice at all: the layout the page inherited was a set of full-width
 * bands stacked down the screen with panels pinned to the sides, which is the
 * shape of a marketing page. A lattice is the shape of an instrument - every
 * region is a cell in one mesh, and the whole screen shares one structure
 * instead of four separate ones.
 *
 * The wavefronts are offsets on a diagonal clock, so a pulse crosses the field
 * rather than blinking in place. Two of them, out of phase, keep the mesh moving
 * without ever looking like a strobe.
 *
 * @param grid GlyphMatrix the character grid being painted
 * @param field LatticeField where to draw and how strongly
 * @param now number animation timestamp in milliseconds
 * @returns void
 */
export function paintLattice(grid: GlyphMatrix, field: LatticeField, now: number): void {
  const visibility = field.visibility ?? 1;
  if (visibility <= 0.01) return;
  const animate = field.animate ?? true;
  const right = Math.min(grid.cols, field.x + field.w);
  const bottom = Math.min(grid.rows, field.y + field.h);
  const bays = field.bays ?? [];

  /** Whether a cell sits inside a bay, where the mesh must not draw.
   * @param x number column
   * @param y number row
   * @returns boolean true when the cell belongs to a bay interior
   */
  const inBay = (x: number, y: number): boolean =>
    bays.some((bay) => x >= bay.x && x < bay.x + bay.w && y >= bay.y && y < bay.y + bay.h);

  /** Whether a cell is within one cell of a bay, where a rail would run into the
   * bay's own border and read as damage rather than as structure.
   * @param x number column
   * @param y number row
   * @returns boolean true when the cell is too close to a bay edge
   */
  const nearBay = (x: number, y: number): boolean =>
    x <= 0 ||
    y <= 0 ||
    x >= grid.cols - 1 ||
    y >= grid.rows - 1 ||
    bays.some(
      (bay) =>
        x >= bay.x - 2 && x < bay.x + bay.w + 2 && y >= bay.y - 2 && y < bay.y + bay.h + 2,
    );

  const sparse = field.sparse ?? [];
  const inSparse = (x: number, y: number): boolean =>
    sparse.some((bay) => x >= bay.x && x < bay.x + bay.w && y >= bay.y && y < bay.y + bay.h);

  // Two fronts on a diagonal clock. `now` is milliseconds, so these advance at a
  // readable pace: a full crossing takes about nine seconds.
  const clock = animate ? now * 0.001 : 0;
  const fronts = [((clock * 0.42) % 1) * 1.4 - 0.2, ((clock * 0.42 + 0.5) % 1) * 1.4 - 0.2];

  /** Strength of the wavefront at one diagonal position.
   * @param diagonal number normalised diagonal coordinate of the cell
   * @returns number 0 when far from both fronts, 1 at a front's head
   */
  const pulse = (diagonal: number): number => {
    let best = 0;
    for (const front of fronts) {
      const distance = Math.abs(diagonal - front);
      if (distance < 0.09) best = Math.max(best, 1);
      else if (distance < 0.22) best = Math.max(best, 1 - (distance - 0.09) / 0.13);
    }
    return best * visibility;
  };

  const spanX = Math.max(1, right - field.x);
  const spanY = Math.max(1, bottom - field.y);

  for (let row = field.y; row < bottom; row += STEP_Y) {
    for (let column = field.x; column < right; column += STEP_X) {
      const diagonal = (column - field.x) / spanX + (row - field.y) / spanY;
      const strength = pulse(diagonal / 2);

      // Horizontal rail, stopping one short of the next node so nodes stay
      // distinct from rails.
      for (let offset = 1; offset < STEP_X; offset += 1) {
        const x = column + offset;
        if (x >= right) break;
        if (inBay(x, row) || inSparse(x, row) || nearBay(x, row)) continue;
        const local = pulse(((x - field.x) / spanX + (row - field.y) / spanY) / 2);
        grid.put(x, row, "\u2500", local > 0.62 ? HEAD_TONE : local > 0.1 ? PULSE_TONE : RAIL_TONE);
      }
      // Vertical rail.
      for (let offset = 1; offset < STEP_Y; offset += 1) {
        const y = row + offset;
        if (y >= bottom) break;
        if (inBay(column, y) || inSparse(column, y) || nearBay(column, y)) continue;
        const local = pulse(((column - field.x) / spanX + (y - field.y) / spanY) / 2);
        grid.put(column, y, "\u2502", local > 0.62 ? HEAD_TONE : local > 0.1 ? PULSE_TONE : RAIL_TONE);
      }
      // Within a sparse bay the intersection is a single dot, so the graph keeps a
      // plotting grid without a lattice of bars behind it.
      if (inBay(column, row) || nearBay(column, row)) continue;
      if (inSparse(column, row)) {
        grid.put(column, row, "\u00b7", strength > 0.62 ? HEAD_TONE : strength > 0.1 ? PULSE_TONE : 7);
        continue;
      }
      grid.put(column, row, "+", strength > 0.62 ? HEAD_TONE : strength > 0.1 ? PULSE_TONE : 7);
    }
  }
}

/** Draws a lattice cell border around a region, so a panel reads as mounted on
 * the mesh rather than floated over it.
 *
 * The corners are nodes and the edges are rails, which is the same vocabulary the
 * field uses; that is what makes a framed panel look like part of the lattice
 * instead of a box drawn on top of it.
 *
 * @param grid GlyphMatrix the character grid being painted
 * @param x number left column of the cell
 * @param y number top row of the cell
 * @param w number width in columns
 * @param h number height in rows
 * @param tone number tone for the border ink
 * @param backdrop number backdrop tone for the cell
 * @returns void
 */
export function latticeCell(
  grid: GlyphMatrix,
  x: number,
  y: number,
  w: number,
  h: number,
  tone = 7,
  backdrop = 0,
): void {
  if (w < 3 || h < 3) return;
  for (let column = x + 1; column < x + w - 1; column += 1) {
    grid.put(column, y, "\u2500", tone, backdrop);
    grid.put(column, y + h - 1, "\u2500", tone, backdrop);
  }
  for (let row = y + 1; row < y + h - 1; row += 1) {
    grid.put(x, row, "\u2502", tone, backdrop);
    grid.put(x + w - 1, row, "\u2502", tone, backdrop);
  }
  for (const [cornerX, cornerY] of [
    [x, y],
    [x + w - 1, y],
    [x, y + h - 1],
    [x + w - 1, y + h - 1],
  ] as Array<[number, number]>) {
    grid.put(cornerX, cornerY, "+", tone, backdrop);
  }
}

export { STEP_X, STEP_Y };
