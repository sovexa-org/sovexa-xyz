/** The floor plan of the lab, in metres. One source for the walls the player
 * collides with, the props the world places and the graph drawn on the floor.
 *
 * The hall runs down -z from the door. The control-flow graph on the floor is
 * the "entry" function from the terminal: four blocks down the middle, then the
 * conditional jump splits left to idamcp and right to the weights bench.
 */
import { tools, type LabTool } from "../lib/tools";

export interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const HALL = { minX: -9, maxX: 9, minZ: -32, maxZ: 5, height: 6.5 };
export const EYE = 1.62;
export const START = { x: 0, z: 3, yaw: 0 };

/** Pillars stand along both walls every six metres. */
export const PILLARS: [number, number][] = [];
for (let z = -2; z >= -26; z -= 6) PILLARS.push([-7.6, z], [7.6, z]);

export interface Terminal {
  tool: LabTool;
  x: number;
  z: number;
  /** Phosphor for the screen, from the terminal's own palettes. */
  ink: string;
  glow: string;
}

export const TERMINALS: Terminal[] = [
  { tool: tools[0], x: -3.6, z: -27.5, ink: "#e7e7eb", glow: "#5a6cf2" },
  { tool: tools[1], x: 3.6, z: -27.5, ink: "#bc94ff", glow: "#d92ef2" },
];

export interface Specimen {
  id: "trefoil" | "sponge" | "helix";
  title: string;
  x: number;
  z: number;
}

export const SPECIMENS: Specimen[] = [
  { id: "trefoil", title: "TREFOIL KNOT", x: -5.4, z: -9 },
  { id: "sponge", title: "MENGER SPONGE", x: 5.4, z: -9 },
  { id: "helix", title: "SIGNAL HELIX", x: 0, z: -15.5 },
];

export interface GraphBlock {
  address: string;
  instruction: string;
  x: number;
  z: number;
}

export const BLOCKS: GraphBlock[] = [
  { address: "140001000", instruction: "push rbp", x: 0, z: -2 },
  { address: "14000100C", instruction: "test rax,rax", x: 0, z: -11 },
  { address: "140001018", instruction: "jz fail", x: 0, z: -20 },
];

/** Polylines on the floor that a packet of light travels along, in order. */
export const EDGES: { points: [number, number][]; label?: string }[] = [
  { points: [[0, 4], [0, -2]] },
  { points: [[0, -2], [0, -11]] },
  { points: [[0, -11], [0, -20]] },
  { points: [[0, -20], [-1.2, -20], [-1.2, -23], [-3.6, -23], [-3.6, -26]], label: "T" },
  { points: [[0, -20], [1.2, -20], [1.2, -23], [3.6, -23], [3.6, -26]], label: "F" },
];

/** Everything the player cannot walk through, as axis-aligned boxes. */
export function colliders(): Box[] {
  const boxes: Box[] = [];
  const square = (x: number, z: number, hw: number, hd = hw) =>
    boxes.push({ minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd });
  for (const [x, z] of PILLARS) square(x, z, 0.45);
  for (const t of TERMINALS) square(t.x, t.z, 1.0, 0.55);
  for (const s of SPECIMENS) if (s.id !== "helix") square(s.x, s.z, 0.75);
  return boxes;
}
