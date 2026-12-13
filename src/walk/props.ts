/** Street clutter built in code: the city bicycles parked along every wall,
 * clusters of potted plants by the doors, and A-frame menu boards. */
import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DodecahedronGeometry,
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

/** A cluster of potted plants: pots of mixed sizes with leafy crowns. */
export function plants(seed: number): Group {
  let s = seed;
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const g = new Group();
  const pots = [
    new MeshStandardMaterial({ color: "#8a4b2c", roughness: 0.85 }),
    new MeshStandardMaterial({ color: "#d9d6cf", roughness: 0.6 }),
    new MeshStandardMaterial({ color: "#3d4a3c", roughness: 0.7 }),
  ];
  const n = 3 + Math.floor(rand() * 4);
  for (let i = 0; i < n; i++) {
    const r = 0.1 + rand() * 0.12;
    const h = r * (1.1 + rand());
    const pot = new Mesh(new CylinderGeometry(r, r * 0.78, h, 16), pots[Math.floor(rand() * pots.length)]);
    const x = (rand() - 0.5) * 0.9, z = (rand() - 0.5) * 0.35;
    pot.position.set(x, h / 2, z);
    pot.castShadow = pot.receiveShadow = true;
    g.add(pot);
    const leaf = new MeshStandardMaterial({ color: new Color().setHSL(0.24 + rand() * 0.08, 0.45, 0.16 + rand() * 0.1), roughness: 0.75, flatShading: true });
    const blobs = 3 + Math.floor(rand() * 4);
    for (let j = 0; j < blobs; j++) {
      const b = new Mesh(new DodecahedronGeometry(r * (0.7 + rand() * 0.8), 1), leaf);
      b.position.set(x + (rand() - 0.5) * r * 1.4, h + r * (0.4 + rand() * 1.6), z + (rand() - 0.5) * r * 1.4);
      b.scale.y = 0.8 + rand() * 0.8;
      b.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      b.castShadow = true;
      g.add(b);
    }
  }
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
