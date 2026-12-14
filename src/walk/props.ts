/** Street clutter built in code: the city bicycles parked along every wall,
 * and the A-frame menu boards outside the bars. */
import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
} from "three";

const rubber = new MeshStandardMaterial({ color: "#121212", roughness: 0.85 });
const steelMat = new MeshStandardMaterial({ color: "#9ea3a8", metalness: 0.9, roughness: 0.3 });
const saddle = new MeshStandardMaterial({ color: "#1a1714", roughness: 0.6 });

function tube(a: Vector3, b: Vector3, r: number, mat: MeshStandardMaterial): Mesh {
  const d = new Vector3().subVectors(b, a);
  const m = new Mesh(new CylinderGeometry(r, r, d.length(), 8), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d.normalize());
  m.castShadow = true;
  return m;
}

/** A mamachari: step-through frame, front basket, rear rack, kickstand down. */
export function bicycle(color: string): Group {
  const g = new Group();
  const frame = new MeshStandardMaterial({ color, metalness: 0.4, roughness: 0.35 });
  const R = 0.33;
  for (const x of [-0.52, 0.52]) {
    const tyre = new Mesh(new TorusGeometry(R, 0.022, 8, 36), rubber);
    tyre.position.set(x, R, 0);
    tyre.castShadow = true;
    g.add(tyre);
    const rim = new Mesh(new TorusGeometry(R - 0.03, 0.008, 6, 36), steelMat);
    rim.position.set(x, R, 0);
    g.add(rim);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI;
      const sp = tube(new Vector3(x + Math.cos(a) * (R - 0.03), R + Math.sin(a) * (R - 0.03), 0), new Vector3(x - Math.cos(a) * (R - 0.03), R - Math.sin(a) * (R - 0.03), 0), 0.002, steelMat);
      sp.castShadow = false;
      g.add(sp);
    }
  }
  const bb = new Vector3(-0.05, R, 0);
  const seat = new Vector3(-0.2, 0.82, 0);
  const head = new Vector3(0.36, 0.88, 0);
  g.add(tube(bb, seat, 0.017, frame));
  g.add(tube(bb, new Vector3(0.3, 0.62, 0), 0.02, frame));
  g.add(tube(new Vector3(0.3, 0.62, 0), head, 0.02, frame));
  g.add(tube(head, new Vector3(0.52, R, 0), 0.014, frame));
  g.add(tube(bb, new Vector3(-0.52, R, 0.03), 0.01, frame));
  g.add(tube(seat, new Vector3(-0.52, R, 0.03), 0.01, frame));
  // Handlebar, saddle, basket, rack.
  g.add(tube(new Vector3(0.33, 1.0, -0.26), new Vector3(0.33, 1.0, 0.26), 0.011, steelMat));
  g.add(tube(head, new Vector3(0.33, 1.0, 0), 0.012, steelMat));
  const s = new Mesh(new BoxGeometry(0.24, 0.05, 0.13), saddle);
  s.position.set(-0.22, 0.86, 0);
  g.add(s);
  const basket = new Mesh(new BoxGeometry(0.3, 0.22, 0.34), new MeshStandardMaterial({ color: "#b8bcc0", metalness: 0.8, roughness: 0.4, wireframe: true }));
  basket.position.set(0.55, 0.9, 0);
  g.add(basket);
  const rack = new Mesh(new BoxGeometry(0.34, 0.02, 0.16), steelMat);
  rack.position.set(-0.48, 0.72, 0);
  g.add(rack);
  return g;
}

/** An A-frame chalk menu board. */
export function menuBoard(lines: string[]): Group {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 384;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#1e2a22";
  ctx.fillRect(0, 0, 256, 384);
  ctx.strokeStyle = "#6b4a2e";
  ctx.lineWidth = 16;
  ctx.strokeRect(0, 0, 256, 384);
  ctx.fillStyle = "#f1eee4";
  ctx.font = '700 34px "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", "IPAGothic", sans-serif';
  ctx.textAlign = "center";
  lines.forEach((l, i) => ctx.fillText(l, 128, 70 + i * 62));
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  const face = new MeshStandardMaterial({ map: tex, roughness: 0.9 });
  const wood = new MeshStandardMaterial({ color: "#5a3d26", roughness: 0.8 });
  const g = new Group();
  for (const side of [-1, 1]) {
    const board = new Mesh(new BoxGeometry(0.5, 0.75, 0.025), [wood, wood, wood, wood, face, face]);
    board.position.set(0, 0.36, side * 0.13);
    board.rotation.x = side * -0.18;
    board.castShadow = true;
    g.add(board);
  }
  return g;
}
