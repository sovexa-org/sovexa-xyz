import type { GlyphMatrix } from "../glyph-matrix.svelte";
import { ACCENT, TRACE, SHADE } from "../glyphs.svelte";
import type { WorldRect } from "../stations";
import { TIMING } from "../timing";
import type { GraphVariant } from "./control-flow-graph";

type Block = [column: number, row: number, width: number, address: string, instruction: string];
type Point = [x: number, y: number];
interface Edge {
  from: number;
  to: number;
  path: Point[];
  label?: string;
  labelAt: number;
}
interface Layout {
  blocks: Block[];
  edges: Edge[];
  /** Successive paths to illuminate. A negative index holds the last block. */
  sequence: number[];
}

// The coordinates describe only the bends. Rasterize each path once so its
// travelling highlight always follows the same cells as the static connector.
function edge(from: number, to: number, turns: Point[], label?: string): Edge {
  const [start, ...rest] = turns;
  const path: Point[] = [start];
  let [x, y] = start;
  for (const [endX, endY] of rest) {
    if (endX !== x && endY !== y) throw new Error("Graph edges must be orthogonal");
    while (x !== endX || y !== endY) {
      x += Math.sign(endX - x);
      y += Math.sign(endY - y);
      path.push([x, y]);
    }
  }
  const labelAt = label ? path.findIndex((_, i) =>
    i > 0 && i < path.length - 1 && ["─", "│"].includes(connector(path, i))) : -1;
  return { from, to, path, label, labelAt };
}

const DESKTOP: Record<GraphVariant, Layout> = {
  entry: {
    blocks: [
      [0, 0, 13, "140001000", "push rbp"],
      [18, 0, 16, "14000100C", "test rax,rax"],
      [39, 0, 13, "140001018", "jz fail"],
      [39, 10, 13, "14000101E", "ret"],
      [18, 10, 16, "140002100", "int3"],
    ],
    edges: [
      edge(0, 1, [[13, 2], [17, 2]]),
      edge(1, 2, [[34, 2], [38, 2]]),
      edge(2, 3, [[45, 5], [45, 9]], "F"),
      edge(2, 4, [[41, 5], [41, 7], [26, 7], [26, 9]], "T"),
    ],
    sequence: [0, 1, 2, -1, 0, 1, 3, -1],
  },
  branch: {
    blocks: [
      [0, 5, 13, "140001000", "jz short"],
      [19, 0, 14, "140001010", "mov rsi"],
      [19, 10, 14, "140001028", "xor eax"],
      [39, 5, 13, "140001040", "call step"],
    ],
    edges: [
      edge(0, 1, [[13, 6], [16, 6], [16, 2], [18, 2]], "F"),
      edge(0, 2, [[13, 8], [16, 8], [16, 12], [18, 12]], "T"),
      edge(1, 3, [[33, 2], [35, 2], [35, 6], [38, 6]]),
      edge(2, 3, [[33, 12], [35, 12], [35, 8], [38, 8]]),
    ],
    sequence: [0, 2, -1, 1, 3, -1],
  },
  loop: {
    blocks: [
      [0, 0, 13, "140001000", "xor ecx"],
      [19, 0, 14, "140001010", "jz exit"],
      [19, 10, 14, "140001022", "inc ecx"],
      [39, 0, 13, "140001030", "ret"],
    ],
    edges: [
      edge(0, 1, [[13, 2], [18, 2]]),
      edge(1, 2, [[26, 5], [26, 9]], "F"),
      edge(2, 1, [[18, 12], [15, 12], [15, 3], [18, 3]]),
      edge(1, 3, [[33, 2], [38, 2]], "T"),
    ],
    sequence: [0, 1, 2, 1, 2, 3, -1],
  },
};

const MOBILE: Record<GraphVariant, Layout> = {
  entry: {
    blocks: [
      [0, 0, 12, "140001000", "push rbp"],
      [16, 0, 14, "14000100C", "test rax,rax"],
      [34, 0, 12, "140001018", "jz fail"],
      [34, 7, 12, "14000101E", "ret"],
      [16, 7, 14, "140002100", "int3"],
    ],
    edges: [
      edge(0, 1, [[12, 2], [15, 2]]),
      edge(1, 2, [[30, 2], [33, 2]]),
      edge(2, 3, [[41, 4], [41, 6]], "F"),
      edge(2, 4, [[36, 4], [36, 5], [23, 5], [23, 6]], "T"),
    ],
    sequence: DESKTOP.entry.sequence,
  },
  branch: {
    blocks: [
      [0, 3, 12, "140001000", "jz short"],
      [17, 0, 12, "140001010", "mov rsi"],
      [17, 7, 12, "140001028", "xor eax"],
      [34, 3, 12, "140001040", "call step"],
    ],
    edges: [
      edge(0, 1, [[12, 4], [14, 4], [14, 2], [16, 2]], "F"),
      edge(0, 2, [[12, 5], [14, 5], [14, 9], [16, 9]], "T"),
      edge(1, 3, [[29, 2], [31, 2], [31, 4], [33, 4]]),
      edge(2, 3, [[29, 9], [31, 9], [31, 5], [33, 5]]),
    ],
    sequence: DESKTOP.branch.sequence,
  },
  loop: {
    blocks: [
      [0, 0, 12, "140001000", "xor ecx"],
      [17, 0, 12, "140001010", "jz exit"],
      [17, 7, 12, "140001022", "inc ecx"],
      [34, 0, 12, "140001030", "ret"],
    ],
    edges: [
      edge(0, 1, [[12, 1], [16, 1]]),
      edge(1, 2, [[23, 4], [23, 6]], "F"),
      edge(2, 1, [[16, 9], [14, 9], [14, 2], [16, 2]]),
      edge(1, 3, [[29, 1], [33, 1]], "T"),
    ],
    sequence: DESKTOP.loop.sequence,
  },
};

function connector(path: Point[], index: number): string {
  const [x, y] = path[index];
  const [px, py] = path[index - 1] ?? path[index];
  const next = path[index + 1];
  if (!next) return x > px ? "▶" : x < px ? "◀" : y > py ? "▼" : "▲";
  const [nx, ny] = next;
  if (px === nx) return "│";
  if (py === ny) return "─";
  if (px < x || nx < x) return py < y || ny < y ? "┘" : "┐";
  return py < y || ny < y ? "└" : "┌";
}

function center(text: string, width: number): string {
  return text.padStart(Math.floor((width + text.length) / 2)).padEnd(width);
}

/** Draw the diagram and return the address currently lit in the trace. */
export function paintAsciiGraph(
  grid: GlyphMatrix,
  world: WorldRect,
  variant: GraphVariant,
  mobile: boolean,
  elapsed: number,
  scan: number | null,
): string {
  const { blocks, edges, sequence } = mobile ? MOBILE[variant] : DESKTOP[variant];
  const dx = world.x;
  const dy = world.y + (mobile ? 0 : 2);
  const beat = Math.max(0, elapsed) / TIMING.FLOW_STEP;
  const step = Math.floor(beat) % sequence.length;
  const active = edges[sequence[step]];
  const selected = active?.from ?? edges[sequence[step - 1]].to;
  const travel = Math.max(0, (beat % 1 - 0.38) / 0.62);

  for (const edge of edges) {
    const head = edge === active ? Math.floor(travel * edge.path.length) : -1;
    edge.path.forEach(([x, y], i) => {
      const stroke = connector(edge.path, i);
      const label = i === edge.labelAt ? edge.label : undefined;
      const lit = head >= i && head - i < 3;
      const tone = lit ? ACCENT : label ? 1 : edge === active ? TRACE : 2;
      const pulse = i === head && travel > 0 && i < edge.path.length - 1;
      grid.put(dx + x, dy + y, label ?? (pulse ? "◆" : stroke), tone);
    });
  }
  blocks.forEach(([col, row, w, address, instruction], index) => {
    const x = dx + col;
    const y = dy + row;
    const hot = selected === index;
    const h = mobile ? 4 : 5;
    grid.box(x, y, w, h, hot ? ACCENT : 2);
    grid.text(x + 1, y + 1, center(address, w - 2), hot ? 5 : 2, hot ? ACCENT : 0);
    if (!mobile) grid.rule(x + 1, y + 2, w - 2, hot ? TRACE : 7);
    grid.text(x + 1, y + h - 2, center(instruction, w - 2), hot ? ACCENT : 1, hot ? SHADE : 0);
  });
  if (scan !== null) {
    const column = Math.floor(scan * (world.w - 1));
    grid.highlightColumn(dx + column, dy, mobile ? 11 : 15);
  }
  return blocks[selected][3];
}

export function asciiGraphCounts(variant: GraphVariant, mobile = false): { blocks: number; edges: number } {
  const layout = mobile ? MOBILE[variant] : DESKTOP[variant];
  return { blocks: layout.blocks.length, edges: layout.edges.length };
}
