/** Draws the control-flow graph into the terminal's character grid.
 *
 * The world rectangle used to render blocks and edges as 3D meshes which the
 * compositor then sampled into glyphs; the per-cell density ramp turned a graph
 * made of rectangles and arrows into a mottled field that read as decoration
 * rather than as the structure it is meant to illustrate.
 *
 * This file draws the same graph directly in the grid: each block is a framed
 * card with its address and a line of code, and each edge is drawn with box
 * characters and a directional arrow. One layout per variant, sized to drop
 * into the 52-column by 18-row world rectangle, so a reader sees the structure
 * at a glance rather than inferring it from a dither.
 */

import type { GlyphMatrix } from "../glyph-matrix.svelte";
import type { WorldRect } from "../stations";
import type { GraphVariant } from "./control-flow-graph";

interface AsciiBlock {
  address: string;
  instruction: string;
  col: number;
  row: number;
  width: number;
}

type EdgeKind =
  | "horizontal"
  | "vertical"
  | "right-then-down"
  | "down-then-right"
  | "down-then-left"
  | "loopback";

interface AsciiEdge {
  from: [number, number];
  to: [number, number];
  kind?: EdgeKind;
  /** Optional single-character label stamped on the horizontal segment out of the
   * source (T/F on the two arms of a conditional, so a reader can tell the taken
   * branch from the fall-through without a legend). */
  label?: string;
}

interface AsciiGraph {
  blocks: readonly AsciiBlock[];
  edges: readonly AsciiEdge[];
}

const TOP_LEFT = "\u250C";
const TOP_RIGHT = "\u2510";
const BOT_LEFT = "\u2514";
const BOT_RIGHT = "\u2518";
const H_LINE = "\u2500";
const V_LINE = "\u2502";
// Glyphs that live in EXTENDED_GLYPHS (glyphs.svelte.ts). The "small" triangles
// \u25BE and \u25B4 are not in the atlas and render as a tofu (?) so the larger
// \u25BC / \u25B2 are used instead; the compositor samples the atlas by index
// and an off-atlas codepoint silently becomes the fallback character.
const RIGHT_ARROW = "\u25B8";
const DOWN_ARROW = "\u25BC";
const UP_ARROW = "\u25B2";
const LEFT_ARROW = "\u25C0";

/** Three fixed layouts, each sized to drop into the 52-column by 15-row area
 * inside the world rectangle (the caption and field above cost two rows, the
 * readout and claims below cost five). Columns and rows are relative to the
 * rectangle's top-left; the caller offsets them by (world.x, world.y + 2). */
const LAYOUTS: Record<GraphVariant, AsciiGraph> = {
  // Entry: four basic blocks laid out across the top, a fault block below the
  // second. This is the straight-run-with-a-call shape every reverser knows.
  entry: {
    blocks: [
      { address: "140001000", instruction: "push rbp", col: 0, row: 0, width: 11 },
      // Interior 12 so the two-operand form fits ("test rax,rax" = 12 chars); the
      // single-operand "test rax" that fit in width 12 was invalid Intel and a
      // reverser would catch it against the 48 85 C0 shown in the dump.
      { address: "14000100C", instruction: "test rax,rax", col: 13, row: 0, width: 14 },
      { address: "140001018", instruction: "jz fail", col: 29, row: 0, width: 11 },
      // ret is the jz's fall-through: jz at 140001018 is 6 bytes (near jz), so the
      // next instruction starts at 14000101E. Earlier the block was labelled with
      // 14000102A, which was inconsistent with the 0F 84 E2 10 00 00 encoding.
      { address: "14000101E", instruction: "ret", col: 41, row: 0, width: 11 },
      { address: "140002100", instruction: "int3", col: 29, row: 9, width: 11 },
    ],
    edges: [
      { from: [11, 2], to: [12, 2], kind: "horizontal" },
      { from: [27, 2], to: [28, 2], kind: "horizontal" },
      // Only one column of gap between jz and ret, so this edge is a single-cell arrow.
      { from: [40, 2], to: [40, 2], kind: "horizontal" },
      { from: [34, 5], to: [34, 8], kind: "vertical" },
    ],
  },
  // Branch: a compare at the left splits into two arms (jump taken, jump not
  // taken) which merge into the tail on the right.
  branch: {
    blocks: [
      { address: "140001000", instruction: "jz short", col: 0, row: 5, width: 12 },
      { address: "140001010", instruction: "mov rsi", col: 20, row: 0, width: 12 },
      { address: "140001028", instruction: "xor eax", col: 20, row: 10, width: 12 },
      { address: "140001040", instruction: "call step", col: 40, row: 5, width: 12 },
    ],
    edges: [
      // x86 convention: fall-through is the next sequential address (block 1010,
      // the upper arm) and the jump target is the lower arm (1028). Labels follow
      // that - F on the upper arm, T on the lower - so a reverser does not have to
      // second-guess which arm the branch takes.
      { from: [12, 6], to: [19, 2], kind: "right-then-down", label: "F" },
      { from: [12, 8], to: [19, 12], kind: "right-then-down", label: "T" },
      { from: [32, 2], to: [39, 6], kind: "right-then-down" },
      { from: [32, 12], to: [39, 8], kind: "right-then-down" },
      // targets' x1 is one column before the block so the ▸ sits just outside it;
      // right-then-down corners already route the inflow through the top row.
    ],
  },
  // Loop: an init block, a header (test + branch), a body below the header, and
  // an exit on the right. Forward edges run horizontally and vertically between
  // init->header, header->body, header->exit. The back edge from the body returns
  // to the header through the clear column to the LEFT of the header column, so
  // it does not cross the body or the init block.
  loop: {
    blocks: [
      { address: "140001000", instruction: "xor ecx", col: 0, row: 0, width: 12 },
      { address: "140001010", instruction: "jz exit", col: 20, row: 0, width: 12 },
      { address: "140001022", instruction: "inc ecx", col: 20, row: 9, width: 12 },
      { address: "140001030", instruction: "ret", col: 40, row: 0, width: 12 },
    ],
    edges: [
      { from: [12, 2], to: [19, 2], kind: "horizontal" },
      { from: [26, 5], to: [26, 8], kind: "vertical" },
      { from: [32, 2], to: [39, 2], kind: "horizontal" },
      // Back edge: body bottom-left (col 20, row 13) -> drops down past the body ->
      // runs left across the clear row to col 14 -> climbs up through the clear
      // column -> arrow enters header on row 3 (one row below the forward entry).
      // Row 15 is the deepest the back edge can reach without running into the
      // footer at row 16.
      { from: [20, 13], to: [19, 3], kind: "loopback" },
    ],
  },
};

/** Mobile-specific layouts sized for the 46-column by 11-row mobile world rect.
 * Portrait phones have aspect 0.56 to 0.60; the desktop grid at aspect 1.22 sits
 * at 71% viewport width on an iPhone 15 Pro, with visible black bars. Widening
 * the mobile grid to 52 columns fills the viewport, but the desktop LAYOUTS
 * above assume a 52-column world and overflow horizontally on the mobile world
 * (46 columns) even after the widening; the fall-through block also sits three
 * rows past the declared world height. These layouts are compact variants that
 * fit entirely inside the mobile world, dropping the least-informative block of
 * each variant (ret in entry, call step in branch, ret and the loopback in loop)
 * so the structure a reverser cares about (the compare, the branch target, the
 * loop body) stays visible. */
const MOBILE_LAYOUTS: Record<GraphVariant, AsciiGraph> = {
  // Entry mobile: three ops across the top (push, test, jz) with the branch
  // target block (int3) directly below the jz. Drops the ret fall-through since
  // ret is "no event" and int3 is the interesting side. Blocks are 4 rows tall
  // (drawCompactBlock) so three across + arrow + one below fits inside the
  // mobile world's 11 rows: rows 0 to 3 are the top tier, row 4 is the arrow
  // row, rows 5 to 8 are the second tier.
  entry: {
    blocks: [
      { address: "140001000", instruction: "push rbp", col: 0, row: 0, width: 11 },
      { address: "14000100C", instruction: "test rax,rax", col: 13, row: 0, width: 14 },
      { address: "140001018", instruction: "jz fail", col: 29, row: 0, width: 11 },
      { address: "140002100", instruction: "int3", col: 29, row: 5, width: 11 },
    ],
    edges: [
      // Horizontal edges run through row 2 - the instruction row of the compact
      // block. The arrow lands in the gap column between blocks, not on the
      // target's left border, so it does not overdraw block corners.
      { from: [11, 2], to: [12, 2], kind: "horizontal" },
      { from: [27, 2], to: [28, 2], kind: "horizontal" },
      // Down arrow in the gap row 4, one row above int3's top border at row 5.
      { from: [34, 4], to: [34, 4], kind: "vertical" },
    ],
  },
  // Branch mobile: compare centred on top, F arm below-left, T arm below-right.
  // Drops the "call step" merge since the merge is only interesting when both
  // arms are fully shown; here the fork itself is the point. Compare at col 7
  // puts its centre-left (col 10) directly above F's interior and its right
  // half (col 15) in the clear column between F and T so the T edge can route
  // down and right without overdrawing F's top border.
  branch: {
    blocks: [
      { address: "140001000", instruction: "jz short", col: 7, row: 0, width: 12 },
      { address: "140001010", instruction: "mov rsi", col: 0, row: 5, width: 12 },
      { address: "140001028", instruction: "xor eax", col: 20, row: 5, width: 12 },
    ],
    edges: [
      // F arm: down arrow in row 4, directly above mov rsi's top-centre.
      { from: [10, 4], to: [10, 4], kind: "vertical" },
      // T arm: right-then-down from compare's right-side gap column, routing
      // through the clear gap between F and T and landing one cell left of
      // xor eax's left border. The vertical segment at col 17 goes through
      // row 5 which is the top-border row, but col 17 sits between F (cols
      // 0 to 11) and T (cols 20 to 31) so no block border is overdrawn.
      { from: [15, 4], to: [19, 6], kind: "right-then-down" },
    ],
  },
  // Loop mobile: init -> header -> body in an L shape. Drops the ret exit block
  // and the back edge; the loopback routing needs rows below the body that the
  // 11-row world does not have. The three remaining blocks tell the "set up,
  // test, work" story that a reverser reads a loop for.
  loop: {
    blocks: [
      { address: "140001000", instruction: "xor ecx", col: 0, row: 0, width: 12 },
      { address: "140001010", instruction: "jz exit", col: 14, row: 0, width: 12 },
      { address: "140001022", instruction: "inc ecx", col: 14, row: 5, width: 12 },
    ],
    edges: [
      { from: [12, 2], to: [13, 2], kind: "horizontal" },
      // Down arrow in row 4, above the body's top border at row 5.
      { from: [19, 4], to: [19, 4], kind: "vertical" },
    ],
  },
};

/** Draws a framed card with an address strip, a separator, and one line of
 * instruction text. Characters are placed one at a time so the grid's own
 * backdrop writer does not need to be bulk-cleared first.
 * @param grid GlyphMatrix the grid being painted
 * @param x0 number absolute column of the card's top-left corner
 * @param y0 number absolute row of the card's top-left corner
 * @param width number card width in columns (including borders)
 * @param block AsciiBlock the block being drawn
 * @returns void
 */
function drawBlock(grid: GlyphMatrix, x0: number, y0: number, width: number, block: AsciiBlock): void {
  const w = Math.max(5, width);
  grid.put(x0, y0, TOP_LEFT, 3);
  grid.put(x0 + w - 1, y0, TOP_RIGHT, 3);
  for (let i = 1; i < w - 1; i += 1) grid.put(x0 + i, y0, H_LINE, 3);
  grid.put(x0, y0 + 4, BOT_LEFT, 3);
  grid.put(x0 + w - 1, y0 + 4, BOT_RIGHT, 3);
  for (let i = 1; i < w - 1; i += 1) grid.put(x0 + i, y0 + 4, H_LINE, 3);
  for (let r = 1; r <= 3; r += 1) {
    grid.put(x0, y0 + r, V_LINE, 3);
    grid.put(x0 + w - 1, y0 + r, V_LINE, 3);
  }
  const interior = w - 2;
  grid.text(x0 + 1, y0 + 1, block.address.slice(0, interior).padEnd(interior), 2);
  for (let i = 1; i < w - 1; i += 1) grid.put(x0 + i, y0 + 2, H_LINE, 7);
  grid.text(x0 + 1, y0 + 3, block.instruction.slice(0, interior).padEnd(interior), 1);
}

/** Mobile-sized card at 4 rows tall: top border, address, instruction, bot border.
 * Drops the internal separator rule the desktop block has between the address and
 * the instruction. 4 rows instead of 5 is what keeps the second-tier blocks (int3,
 * F and T arms, body) inside the 11-row mobile world; at 5 rows they overflow by
 * two rows and the readout below the graph renders on top of the block body.
 * @param grid GlyphMatrix the grid being painted
 * @param x0 number absolute column of the card's top-left corner
 * @param y0 number absolute row of the card's top-left corner
 * @param width number card width in columns (including borders)
 * @param block AsciiBlock the block being drawn
 * @returns void
 */
function drawCompactBlock(
  grid: GlyphMatrix,
  x0: number,
  y0: number,
  width: number,
  block: AsciiBlock,
): void {
  const w = Math.max(5, width);
  grid.put(x0, y0, TOP_LEFT, 3);
  grid.put(x0 + w - 1, y0, TOP_RIGHT, 3);
  for (let i = 1; i < w - 1; i += 1) grid.put(x0 + i, y0, H_LINE, 3);
  grid.put(x0, y0 + 3, BOT_LEFT, 3);
  grid.put(x0 + w - 1, y0 + 3, BOT_RIGHT, 3);
  for (let i = 1; i < w - 1; i += 1) grid.put(x0 + i, y0 + 3, H_LINE, 3);
  for (let r = 1; r <= 2; r += 1) {
    grid.put(x0, y0 + r, V_LINE, 3);
    grid.put(x0 + w - 1, y0 + r, V_LINE, 3);
  }
  const interior = w - 2;
  grid.text(x0 + 1, y0 + 1, block.address.slice(0, interior).padEnd(interior), 2);
  grid.text(x0 + 1, y0 + 2, block.instruction.slice(0, interior).padEnd(interior), 1);
}

/** Draws a single horizontal run of `─` with the correct terminator arrow.
 * @param grid GlyphMatrix the grid being painted
 * @param y number row to draw on
 * @param xStart number first column (exclusive of the source block)
 * @param xEnd number last column (the arrowhead lands here)
 * @returns void
 */
function drawHSegment(grid: GlyphMatrix, y: number, xStart: number, xEnd: number): void {
  if (xEnd === xStart) {
    grid.put(xEnd, y, xEnd >= xStart ? RIGHT_ARROW : LEFT_ARROW, 3);
    return;
  }
  const step = xEnd > xStart ? 1 : -1;
  for (let x = xStart; x !== xEnd; x += step) grid.put(x, y, H_LINE, 2);
  grid.put(xEnd, y, step > 0 ? RIGHT_ARROW : LEFT_ARROW, 3);
}

/** Draws a single vertical run of `│` with the correct terminator arrow.
 * @param grid GlyphMatrix the grid being painted
 * @param x number column to draw on
 * @param yStart number first row (exclusive of the source block)
 * @param yEnd number last row (the arrowhead lands here)
 * @returns void
 */
function drawVSegment(grid: GlyphMatrix, x: number, yStart: number, yEnd: number): void {
  if (yEnd === yStart) {
    grid.put(x, yEnd, yEnd >= yStart ? DOWN_ARROW : UP_ARROW, 3);
    return;
  }
  const step = yEnd > yStart ? 1 : -1;
  for (let y = yStart; y !== yEnd; y += step) grid.put(x, y, V_LINE, 2);
  grid.put(x, yEnd, step > 0 ? DOWN_ARROW : UP_ARROW, 3);
}

/** Routes an edge through a right-then-down corner joining two columns on two
 * different rows, using the box-drawing corners so the turn reads as one line.
 * @param grid GlyphMatrix the grid being painted
 * @param edge AsciiEdge the edge being drawn
 * @returns void
 */
function drawRightThenDown(grid: GlyphMatrix, edge: AsciiEdge): void {
  // Routes a block-to-block edge that enters the target from its LEFT side,
  // after a vertical detour at a midpoint column. The path is: horizontal from
  // the source to midX, corner, vertical to the target row, corner, horizontal
  // to the arrow at the target column.
  //
  // The right-then-down name is historical; this handles all four combinations
  // of horizontal direction (right/left) and vertical direction (down/up).
  const [x0, y0] = edge.from;
  const [x1, y1] = edge.to;
  const hStep = x1 > x0 ? 1 : -1;
  const vStep = y1 > y0 ? 1 : -1;
  const midX = x0 + Math.trunc((x1 - x0) / 2);
  // First horizontal segment: source to midX. If the edge carries a label, it is
  // stamped one column before the first corner so it reads as a tag on the edge
  // (╶T┘ style) rather than as a loose glyph beside the path.
  const labelX = midX - hStep;
  for (let x = x0; x !== midX; x += hStep) {
    if (edge.label && x === labelX) grid.put(x, y0, edge.label[0], 3);
    else grid.put(x, y0, H_LINE, 2);
  }
  // First corner: turn from horizontal to vertical.
  const firstCorner =
    vStep > 0
      ? hStep > 0
        ? TOP_RIGHT  // right + down  (comes from left, goes down) -> ┐
        : TOP_LEFT   // left + down   -> ┌
      : hStep > 0
        ? BOT_RIGHT  // right + up    -> ┘
        : BOT_LEFT;  // left + up     -> └
  grid.put(midX, y0, firstCorner, 2);
  // Vertical segment.
  for (let y = y0 + vStep; y !== y1; y += vStep) grid.put(midX, y, V_LINE, 2);
  // Second corner: turn from vertical back to horizontal.
  const secondCorner =
    vStep > 0
      ? hStep > 0
        ? BOT_LEFT   // came from above, going right -> └
        : BOT_RIGHT  // came from above, going left -> ┘
      : hStep > 0
        ? TOP_LEFT   // came from below, going right -> ┌
        : TOP_RIGHT; // came from below, going left -> ┐
  grid.put(midX, y1, secondCorner, 2);
  // Second horizontal segment: midX to the arrow at the target column.
  for (let x = midX + hStep; x !== x1; x += hStep) grid.put(x, y1, H_LINE, 2);
  grid.put(x1, y1, hStep > 0 ? RIGHT_ARROW : LEFT_ARROW, 3);
}

/** Routes a back edge from a block's bottom down below the layout, across to
 * the target column, and back up to its entry row. Used for the loop variant's
 * header re-entry so the back edge does not overdraw the body blocks.
 * @param grid GlyphMatrix the grid being painted
 * @param edge AsciiEdge the edge being drawn
 * @returns void
 */
function drawLoopback(grid: GlyphMatrix, edge: AsciiEdge): void {
  // The back edge drops from the source down past the layout, runs left along a
  // clear row, climbs up through a clear column, and turns right just before the
  // target so the arrow enters the target's left border. The elbow column is
  // picked as the midpoint between the source and the target; the layout caller
  // is responsible for ensuring that column is actually clear.
  const [x0, y0] = edge.from;
  const [x1, y1] = edge.to;
  // bottomY is capped at world.y + world.h - 1 (abs) but we do not have the
  // world here; in practice the loop variant's body sits at row 13 and two rows
  // below that (row 15) is the last usable row inside the 16-row graph area.
  const bottomY = Math.min(y0 + 2, y0 + 2);
  // down: rows below the source block, starting one row AFTER the source so a
  // block corner at (x0, y0) is not overwritten by the V_LINE that would land
  // on top of it. The arrow-less path piece begins where the block ends.
  for (let y = y0 + 1; y < bottomY; y += 1) grid.put(x0, y, V_LINE, 2);
  grid.put(x0, bottomY, BOT_LEFT, 2);
  // left: along the bottom clear row to the elbow column
  const elbowX = Math.min(x0, x1) - 1;
  for (let x = x0 - 1; x > elbowX; x -= 1) grid.put(x, bottomY, H_LINE, 2);
  grid.put(elbowX, bottomY, BOT_RIGHT, 2);
  // up: through the clear column toward the target's row
  for (let y = bottomY - 1; y > y1; y -= 1) grid.put(elbowX, y, V_LINE, 2);
  grid.put(elbowX, y1, TOP_LEFT, 2);
  // right: along the target row to just before the target column, then arrow in
  for (let x = elbowX + 1; x < x1; x += 1) grid.put(x, y1, H_LINE, 2);
  grid.put(x1, y1, RIGHT_ARROW, 3);
}

/** Paints the graph for one variant into the world rectangle of the grid. The
 * rectangle's top two rows are reserved for the caption and field, so the
 * graph is offset down by two.
 * @param grid GlyphMatrix the grid being painted
 * @param world WorldRect the rectangle the graph owns
 * @param variant GraphVariant which layout to render
 * @param mobile boolean whether to use the compact mobile layout
 * @returns void
 */
export function paintAsciiGraph(
  grid: GlyphMatrix,
  world: WorldRect,
  variant: GraphVariant,
  mobile = false,
): void {
  const layout = mobile ? MOBILE_LAYOUTS[variant] : LAYOUTS[variant];
  const dx = world.x;
  const dy = world.y + 2;
  const drawFn = mobile ? drawCompactBlock : drawBlock;
  for (const block of layout.blocks) {
    drawFn(grid, dx + block.col, dy + block.row, block.width, block);
  }
  for (const edge of layout.edges) {
    const translated: AsciiEdge = {
      from: [dx + edge.from[0], dy + edge.from[1]],
      to: [dx + edge.to[0], dy + edge.to[1]],
      kind: edge.kind,
      label: edge.label,
    };
    const [x0, y0] = translated.from;
    const [x1, y1] = translated.to;
    switch (edge.kind) {
      case "horizontal":
        drawHSegment(grid, y0, x0, x1);
        break;
      case "vertical":
        drawVSegment(grid, x0, y0, y1);
        break;
      case "right-then-down":
      case "down-then-right":
      case "down-then-left":
        drawRightThenDown(grid, translated);
        break;
      case "loopback":
        drawLoopback(grid, translated);
        break;
      default:
        if (y0 === y1) drawHSegment(grid, y0, x0, x1);
        else drawVSegment(grid, x0, y0, y1);
    }
  }
}

/** Counts the blocks and edges the ASCII layout actually draws for a variant, so
 * the terminal's own readout (BLOCKS n / EDGES n) cannot drift from the picture.
 * Mobile layouts are compact variants with their own block and edge counts; the
 * readout shows the drawn count for the active layout.
 * @param variant GraphVariant which layout to measure
 * @param mobile boolean whether to measure the compact mobile layout
 * @returns { blocks: number, edges: number } the counts of the drawn layout
 */
export function asciiGraphCounts(
  variant: GraphVariant,
  mobile = false,
): { blocks: number; edges: number } {
  const layout = mobile ? MOBILE_LAYOUTS[variant] : LAYOUTS[variant];
  return { blocks: layout.blocks.length, edges: layout.edges.length };
}
