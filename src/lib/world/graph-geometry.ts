import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  ConeGeometry,
  EdgesGeometry,
  Matrix4,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";
import { BLOCK, GRAPHS, type Block, type GraphVariant } from "./control-flow-graph";
import { lineGeometry, slabGeometry } from "./wire-geometry.svelte";

/** Root group transform shared between Threlte, WebGL 1 and 2D world renderers. */
export const WORLD_ROOT_SCALE = 1.46;
export const WORLD_ROOT_OFFSET_Y = -0.4;

/** Static lit mesh inside the control-flow world graph. */
export interface WorldSolidPart {
  geometry: BufferGeometry;
  matrix: Matrix4;
  tone: number;
  unlit: boolean;
}

/** Static line/polyline draw call inside the control-flow world graph. */
export interface WorldLinePart {
  geometry: BufferGeometry;
  matrix: Matrix4;
  tone: number;
  segments: boolean;
}

/** Animated edge packet track sampled per frame. */
export interface WorldPacketTrack {
  curve: CatmullRomCurve3;
  phase: number;
}

/** Complete built control-flow world geometry ready for alternate GPU/2D backends. */
export interface BuiltWorldGraph {
  solids: WorldSolidPart[];
  lines: WorldLinePart[];
  packetGeometry: BufferGeometry;
  packets: WorldPacketTrack[];
  dispose: () => void;
}

const IDENTITY = new Matrix4();

/** Builds the instruction-line polylines inside one disassembled basic block.
 * @param block Block node descriptor
 * @returns BufferGeometry[] stroke geometries
 */
function buildBlockInstructionLines(block: Block): BufferGeometry[] {
  const geometries: BufferGeometry[] = [];
  for (let index = 0; index < block.lines; index += 1) {
    const top = block.y + block.h / 2 - 0.34 - index * 0.24;
    const width = index === block.lines - 1 ? block.w * 0.42 : block.w * 0.66;
    geometries.push(
      lineGeometry([
        [block.x - block.w / 2 + 0.2, top, 0.12],
        [block.x - block.w / 2 + 0.2 + width, top, 0.12],
      ]),
    );
  }
  return geometries;
}

/** Computes final edge arrowhead world angle and tip offset matching ControlFlow.svelte.
 * @param points Array<[number, number, number]> world-space points along the edge
 * @returns { matrix: Matrix4 } transform matrix for the cone arrowhead
 */
function arrowheadMatrix(points: Array<[number, number, number]>): Matrix4 {
  const last = points[points.length - 1];
  const previous = points[points.length - 2] ?? points[0];
  const length = Math.hypot(last[0] - previous[0], last[1] - previous[1]) || 1;
  const inset = 0.13;
  const x = last[0] - ((last[0] - previous[0]) / length) * inset;
  const y = last[1] - ((last[1] - previous[1]) / length) * inset;
  const angle = Math.atan2(last[1] - previous[1], last[0] - previous[0]);
  const quat = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle);
  return new Matrix4().compose(new Vector3(x, y, 0.2), quat, new Vector3(1, 1, 1));
}

/** Constructs all geometries and transforms for one control-flow graph variant.
 * Shares `GRAPHS` and `slabGeometry` / `lineGeometry` so alternate renderers cannot
 * drift out of sync with the Threlte scene.
 * @param variant GraphVariant active world graph id
 * @returns BuiltWorldGraph disposable set of meshes, lines and packet curves
 */
export function buildWorldGraph(variant: GraphVariant): BuiltWorldGraph {
  const graph = GRAPHS[variant];
  const ownedGeometries: BufferGeometry[] = [];
  const solids: WorldSolidPart[] = [];
  const lines: WorldLinePart[] = [];
  const packets: WorldPacketTrack[] = [];

  const arrowGeometry = new ConeGeometry(0.075, 0.2, 4);
  const packetGeometry = new SphereGeometry(0.062);
  ownedGeometries.push(arrowGeometry, packetGeometry);

  for (const block of graph.blocks) {
    const slab = slabGeometry(block.w, block.h, 0.06, BLOCK.depth);
    const slabEdges = new EdgesGeometry(slab, 28);
    const slabMatrix = new Matrix4().makeTranslation(block.x, block.y, 0);
    ownedGeometries.push(slab, slabEdges);
    solids.push({ geometry: slab, matrix: slabMatrix, tone: block.tone, unlit: false });
    lines.push({ geometry: slabEdges, matrix: slabMatrix, tone: 1, segments: true });

    const header = new BoxGeometry(block.w * 0.88, 0.13, 0.02);
    const headerMatrix = new Matrix4().makeTranslation(block.x, block.y + block.h / 2 - 0.12, 0.11);
    ownedGeometries.push(header);
    solids.push({ geometry: header, matrix: headerMatrix, tone: 0.62, unlit: false });

    for (const lineGeo of buildBlockInstructionLines(block)) {
      ownedGeometries.push(lineGeo);
      lines.push({ geometry: lineGeo, matrix: IDENTITY, tone: 0.3, segments: false });
    }

    const addressBar = new BoxGeometry(0.82, 0.05, 0.015);
    const addressMatrix = new Matrix4().makeTranslation(block.x, block.y - block.h / 2 - 0.22, 0.12);
    ownedGeometries.push(addressBar);
    solids.push({ geometry: addressBar, matrix: addressMatrix, tone: 0.62, unlit: false });
  }

  for (const edge of graph.edges) {
    const curve = new CatmullRomCurve3(edge.points.map(([x, y, z]) => new Vector3(x, y, z)));
    const cable = new BufferGeometry().setFromPoints(curve.getPoints(44));
    ownedGeometries.push(cable);
    lines.push({ geometry: cable, matrix: IDENTITY, tone: 0.72, segments: false });
    solids.push({
      geometry: arrowGeometry,
      matrix: arrowheadMatrix(edge.points),
      tone: 1,
      unlit: true,
    });
    packets.push({ curve, phase: edge.phase });
  }

  return {
    solids,
    lines,
    packetGeometry,
    packets,
    dispose: () => {
      for (const geometry of ownedGeometries) geometry.dispose();
    },
  };
}
