/** The terminal's three specimens as real geometry, built from the same curves
 * `lib/world/lab-scene.ts` samples into glyphs. */
import {
  BoxGeometry,
  BufferGeometry,
  Curve,
  InstancedMesh,
  Matrix4,
  TubeGeometry,
  Vector3,
  type Material,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const TAU = Math.PI * 2;

class FnCurve extends Curve<Vector3> {
  constructor(private readonly fn: (t: number) => [number, number, number], private readonly scale: number) {
    super();
  }
  override getPoint(t: number, target = new Vector3()): Vector3 {
    const [x, y, z] = this.fn(t);
    return target.set(x * this.scale, y * this.scale, z * this.scale);
  }
}

export function trefoil(): BufferGeometry {
  const curve = new FnCurve((t) => {
    const a = t * TAU;
    return [Math.sin(a) + 2 * Math.sin(2 * a), Math.cos(a) - 2 * Math.cos(2 * a), -Math.sin(3 * a)];
  }, 0.28);
  return new TubeGeometry(curve, 400, 0.16, 32, true);
}

export function helix(): BufferGeometry {
  const strand = (r: number) => (t: number): [number, number, number] =>
    [6.2 * (t - 0.5), r * Math.sin(1.65 * TAU * t), r * Math.cos(1.65 * TAU * t)];
  const parts: BufferGeometry[] = [];
  for (const side of [-1, 1]) parts.push(new TubeGeometry(new FnCurve(strand(side), 0.62), 300, 0.12, 20, false));
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const rung = new FnCurve((s) => strand(s * 2 - 1)(t), 0.62);
    parts.push(new TubeGeometry(rung, 8, 0.035, 8, false));
  }
  return mergeGeometries(parts)!;
}

/** Level-2 Menger sponge as one instanced cube per solid cell. */
export function sponge(material: Material, size = 1.5): InstancedMesh {
  const solid: [number, number, number][] = [];
  for (let x = 0; x < 9; x++) {
    for (let y = 0; y < 9; y++) {
      for (let z = 0; z < 9; z++) {
        let keep = true;
        for (const step of [1, 3]) {
          const mid = (n: number) => Number(Math.floor(n / step) % 3 === 1);
          if (mid(x) + mid(y) + mid(z) > 1) keep = false;
        }
        if (keep) solid.push([x, y, z]);
      }
    }
  }
  const cell = size / 9;
  const mesh = new InstancedMesh(new BoxGeometry(cell * 0.98, cell * 0.98, cell * 0.98), material, solid.length);
  const m = new Matrix4();
  solid.forEach(([x, y, z], i) => {
    m.makeTranslation((x - 4) * cell, (y - 4) * cell, (z - 4) * cell);
    mesh.setMatrixAt(i, m);
  });
  return mesh;
}
