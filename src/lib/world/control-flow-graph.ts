/** Control-flow graphs drawn by the terminal's world view.
 *
 * The graphs live here rather than inside the component because the terminal prints
 * a readout of what the view is showing - block and edge counts - and that readout
 * used to be typed by hand. It said "BLOCKS 11 / EDGES 14" over every graph,
 * including the three that have five blocks each, so the one part of the screen that
 * looked like a measurement was the one part that was made up.
 *
 * One source now feeds both the drawing and the readout, so they cannot drift.
 */

/** A basic block: a plate containing a header bar and some instruction lines. */
export interface Block {
  x: number;
  y: number;
  w: number;
  h: number;
  lines: number;
  tone: number;
}

/** A directed edge between blocks, as world-space points. */
export interface Edge {
  points: Array<[number, number, number]>;
  phase: number;
}

/** One whole graph. */
export interface Graph {
  blocks: Block[];
  edges: Edge[];
}

/** The graph variants the three worlds use. */
export type GraphVariant = "entry" | "branch" | "loop";

/** A block is 2.6 x 1.15 world units, which lands at roughly nine character cells
 * across and three down: enough for a header bar and two instruction lines to
 * survive the ASCII sampler. */
export const BLOCK = { w: 2.6, h: 1.15, depth: 0.045 } as const;

export const GRAPHS: Record<GraphVariant, Graph> = {
  // Entry, a straight run, then a call that returns into the next block.
  entry: {
    blocks: [
      { x: -5.0, y: 1.45, w: BLOCK.w, h: BLOCK.h, lines: 2, tone: 0.13 },
      { x: -1.9, y: 1.45, w: BLOCK.w, h: BLOCK.h, lines: 3, tone: 0.15 },
      { x: 1.4, y: 1.45, w: BLOCK.w, h: BLOCK.h, lines: 2, tone: 0.12 },
      { x: 4.5, y: 1.45, w: 2.2, h: BLOCK.h, lines: 2, tone: 0.2 },
      { x: -1.35, y: -0.35, w: 1.9, h: 0.95, lines: 1, tone: 0.09 },
    ],
    edges: [
      { points: [[-3.68, 1.45, 0.2], [-3.22, 1.45, 0.2]], phase: 0 },
      { points: [[-0.58, 1.45, 0.2], [-0.12, 1.45, 0.2]], phase: 0.25 },
      { points: [[2.72, 1.45, 0.2], [3.18, 1.45, 0.2]], phase: 0.5 },
      { points: [[-0.6, 1.05, 0.2], [-0.6, 0.6, 0.2], [-0.6, 0.2, 0.2]], phase: 0.75 },
    ],
  },
  // A conditional: two arms, then a merge.
  branch: {
    blocks: [
      { x: -5.0, y: 1.6, w: BLOCK.w, h: BLOCK.h, lines: 2, tone: 0.13 },
      { x: -1.8, y: 2.35, w: BLOCK.w, h: BLOCK.h, lines: 3, tone: 0.17 },
      { x: -1.8, y: 0.2, w: BLOCK.w, h: BLOCK.h, lines: 2, tone: 0.1 },
      { x: 1.5, y: 1.25, w: 2.7, h: 1.2, lines: 3, tone: 0.14 },
      { x: 4.7, y: 0.35, w: 2.2, h: 1.05, lines: 2, tone: 0.21 },
    ],
    edges: [
      { points: [[-3.68, 1.75, 0.2], [-3.22, 2.1, 0.2], [-3.12, 2.35, 0.2]], phase: 0 },
      { points: [[-3.68, 1.4, 0.2], [-3.3, 0.85, 0.2], [-3.12, 0.4, 0.2]], phase: 0.34 },
      { points: [[-0.48, 2.35, 0.2], [0.1, 2.0, 0.2], [0.1, 1.55, 0.2]], phase: 0.62 },
      { points: [[-0.48, 0.35, 0.2], [0.1, 0.75, 0.2], [0.1, 1.0, 0.2]], phase: 0.82 },
      { points: [[2.86, 1.1, 0.2], [3.55, 0.8, 0.2]], phase: 0.95 },
    ],
  },
  // A loop: the back edge is the shape everyone recognises.
  loop: {
    blocks: [
      { x: -5.0, y: 1.35, w: BLOCK.w, h: BLOCK.h, lines: 2, tone: 0.13 },
      { x: -1.9, y: 1.35, w: BLOCK.w, h: BLOCK.h, lines: 3, tone: 0.16 },
      { x: 1.4, y: 1.35, w: 2.2, h: BLOCK.h, lines: 2, tone: 0.24 },
      { x: 1.15, y: -0.5, w: BLOCK.w, h: BLOCK.h, lines: 3, tone: 0.11 },
      { x: 4.7, y: 0.4, w: 2.2, h: 1.05, lines: 2, tone: 0.19 },
    ],
    edges: [
      { points: [[-3.68, 1.35, 0.2], [-3.22, 1.35, 0.2]], phase: 0 },
      { points: [[-0.58, 1.35, 0.2], [0.28, 1.35, 0.2]], phase: 0.22 },
      { points: [[1.4, 0.76, 0.2], [1.4, 0.1, 0.2]], phase: 0.46 },
      // the back edge, climbing from the loop body and re-entering the header
      { points: [[1.15, -1.12, 0.2], [1.15, -1.55, 0.2], [-1.9, -1.55, 0.2], [-1.9, 0.72, 0.2]], phase: 0.7 },
      { points: [[2.52, 1.0, 0.2], [3.55, 0.75, 0.2]], phase: 0.9 },
    ],
  },
};

/** Which graph each world draws.
 *
 * The terminal reads this to label its readout, so naming a variant here is what
 * keeps the "BLOCKS n / EDGES n" line honest.
 */
export const WORLD_GRAPHS: Record<"cloud" | "team" | "apps", GraphVariant> = {
  cloud: "entry",
  team: "branch",
  apps: "loop",
};
