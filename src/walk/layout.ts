/** The plan of the street, in metres. One source for what the player collides
 * with, where each shopfront stands and where the graph is painted.
 *
 * A Tokyo backstreet on a rainy night: a six-metre lane running down -z between
 * two rows of narrow buildings, closed at the far end by the Sovexa shop. The
 * "entry" function from the terminal is painted down the middle of the road;
 * its conditional jump branches to the two arcade cabinets outside the shop.
 */
import { tools, type LabTool } from "../lib/tools";

export interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** The facades stand at x = +-STREET.half. */
export const STREET = { half: 3, minZ: -46, maxZ: 14 };
/** Where the player may walk. */
export const BOUNDS = { minX: -2.75, maxX: 2.75, minZ: -44.6, maxZ: 5.5 };
export const EYE = 1.62;
export const START = { x: 0.3, z: 4.2, yaw: 0 };

export type LotKind =
  | "izakaya"
  | "shutters"
  | "gallery"
  | "ramen"
  | "residential"
  | "laundry"
  | "vending"
  | "kissa"
  | "yakitori";

export interface Lot {
  side: -1 | 1;
  /** Front edge (larger z) and back edge of the lot along the street. */
  from: number;
  to: number;
  floors: number;
  kind: LotKind;
  facade: "plaster" | "tiles" | "cedar" | "iron";
  tint: string;
  sign?: string;
}

export const LOTS: Lot[] = [
  { side: -1, from: 14, to: 6, floors: 3, kind: "residential", facade: "tiles", tint: "#8d8f94" },
  { side: -1, from: 6, to: 1, floors: 4, kind: "residential", facade: "tiles", tint: "#a7a59e" },
  { side: -1, from: 1, to: -5, floors: 2, kind: "izakaya", facade: "cedar", tint: "#ffffff", sign: "居酒屋" },
  { side: -1, from: -5, to: -9, floors: 3, kind: "shutters", facade: "iron", tint: "#9aa2a6", sign: "スナック" },
  { side: -1, from: -9, to: -17, floors: 3, kind: "gallery", facade: "plaster", tint: "#d8d6d0", sign: "展示室" },
  { side: -1, from: -17, to: -22, floors: 2, kind: "ramen", facade: "plaster", tint: "#e2dccd", sign: "らーめん" },
  { side: -1, from: -22, to: -28, floors: 4, kind: "residential", facade: "plaster", tint: "#b9c0bb" },
  { side: -1, from: -28, to: -35, floors: 3, kind: "laundry", facade: "tiles", tint: "#c9c7c0", sign: "コインランドリー" },
  { side: -1, from: -35, to: -46, floors: 5, kind: "residential", facade: "tiles", tint: "#7f8184" },
  { side: 1, from: 14, to: 6, floors: 2, kind: "shutters", facade: "iron", tint: "#8e989c" },
  { side: 1, from: 6, to: 0, floors: 3, kind: "shutters", facade: "tiles", tint: "#9c9a94", sign: "たばこ" },
  { side: 1, from: 0, to: -4, floors: 2, kind: "vending", facade: "iron", tint: "#a3aaad" },
  { side: 1, from: -4, to: -11, floors: 3, kind: "kissa", facade: "cedar", tint: "#ffffff", sign: "喫茶" },
  { side: 1, from: -11, to: -16, floors: 4, kind: "residential", facade: "plaster", tint: "#cfcabf" },
  { side: 1, from: -16, to: -24, floors: 2, kind: "yakitori", facade: "cedar", tint: "#ffffff", sign: "やきとり" },
  { side: 1, from: -24, to: -31, floors: 4, kind: "residential", facade: "tiles", tint: "#8a8c90" },
  { side: 1, from: -31, to: -38, floors: 3, kind: "shutters", facade: "plaster", tint: "#c3c6c4", sign: "スナック" },
  { side: 1, from: -38, to: -46, floors: 2, kind: "vending", facade: "iron", tint: "#9ba4a8" },
];

/** Utility poles: [x, z, preset]. */
export const POLES: [number, number, 1 | 2 | 3][] = [
  [-2.7, 3, 1],
  [2.7, -9.5, 2],
  [-2.7, -21, 3],
  [2.7, -32.5, 1],
  [-2.7, -43, 2],
];

/** Lantern strings hung across the lane. */
export const GARLANDS = [-6.5, -26];

export interface Terminal {
  tool: LabTool;
  x: number;
  z: number;
  /** Phosphor for the screen, from the terminal's own palettes. */
  ink: string;
  glow: string;
}

/** The two cabinets stand outside the Sovexa shop at the end of the lane. */
export const SHOP_Z = -46;
export const TERMINALS: Terminal[] = [
  { tool: tools[0], x: -1.4, z: -45.3, ink: "#e7e7eb", glow: "#7d8cff" },
  { tool: tools[1], x: 1.4, z: -45.3, ink: "#c9a8ff", glow: "#e05cff" },
];

export interface Specimen {
  id: "trefoil" | "sponge" | "helix";
  title: string;
  note: string;
}

export const SPECIMENS: Specimen[] = [
  { id: "trefoil", title: "TREFOIL KNOT", note: "SWEPT TUBE / 400 SAMPLES" },
  { id: "sponge", title: "MENGER SPONGE", note: "LEVEL 2 / 400 CELLS" },
  { id: "helix", title: "SIGNAL HELIX", note: "TWO STRANDS / 25 RUNGS" },
];

export interface GraphBlock {
  address: string;
  instruction: string;
  x: number;
  z: number;
}

export const BLOCKS: GraphBlock[] = [
  { address: "140001000", instruction: "push rbp", x: 0, z: 0.5 },
  { address: "14000100C", instruction: "test rax,rax", x: 0, z: -18 },
  { address: "140001018", instruction: "jz fail", x: 0, z: -36 },
];

/** Connect the borders of the painted blocks without running over their text. */
export const BLOCK_DEPTH = 0.82;
const [entry, test, branch] = BLOCKS;
const half = BLOCK_DEPTH / 2;
export const EDGES: { points: [number, number][] }[] = [
  { points: [[0, BOUNDS.maxZ], [0, entry.z + half]] },
  { points: [[0, entry.z - half], [0, test.z + half]] },
  { points: [[0, test.z - half], [0, branch.z + half]] },
  { points: [[-0.6, branch.z - half], [-0.6, -41], [-1.4, -41], [-1.4, -44.2]] },
  { points: [[0.6, branch.z - half], [0.6, -41], [1.4, -41], [1.4, -44.2]] },
];

/** Clusters of potted plants against the walls: x (wall side), z centre.
 * Placed clear of doors, meters, bicycles and vending machines. */
export const PLANT_SPOTS: [number, number][] = [[-2.98, 11.0], [-2.98, -6.2], [2.98, -22.6], [2.98, -28.2], [-2.98, -38.5]];

/** Everything the player cannot walk through besides the facades. */
export function colliders(): Box[] {
  const boxes: Box[] = [];
  const square = (x: number, z: number, hw: number, hd = hw) =>
    boxes.push({ minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd });
  for (const [x, z] of POLES) square(x, z, 0.15);
  for (const t of TERMINALS) square(t.x, t.z, 0.42, 0.45);
  // Parked bicycles, plants and menu boards hug the walls.
  for (const [x, z] of [[-2.55, 8.05], [2.55, -12.65], [-2.55, -24.2], [2.55, -34.4]]) square(x, z, 0.3, x === -2.55 && z > 0 ? 1.0 : 0.6);
  for (const [x, z] of [[-2.2, -3.6], [2.25, -7.2], [-2.2, -21.3]]) square(x, z, 0.3, 0.2);
  for (const [x, z] of PLANT_SPOTS) square(Math.sign(x) * 2.75, z, 0.3, 0.95);
  for (const lot of LOTS) {
    if (lot.kind !== "vending") continue;
    const z = (lot.from + lot.to) / 2;
    boxes.push({ minX: lot.side > 0 ? 2.15 : -3, maxX: lot.side > 0 ? 3 : -2.15, minZ: z - 1.7, maxZ: z + 1.7 });
  }
  return boxes;
}
