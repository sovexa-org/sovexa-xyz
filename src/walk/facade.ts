/** Facade detail built in code: aluminium sliding windows with security
 * grilles and concrete hoods, balconies with railings, partitions and
 * laundry, meters and conduit, rooftop rails and TV antennas, entrance
 * portals and letterbox banks.
 *
 * Everything is collected into a Kit and merged into one mesh per material
 * per building, so the detail costs a handful of draw calls rather than
 * hundreds. Coordinates are in a lot's local frame: x along the facade,
 * y up, z out of the wall (the wall face is z = 0). */
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { steelDoor } from "./backshops";

export class Kit {
  private parts = new Map<Material, BufferGeometry[]>();

  add(mat: Material, g: BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
    g.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(1, 1, 1)));
    const list = this.parts.get(mat);
    if (list) list.push(g);
    else this.parts.set(mat, [g]);
  }

  box(mat: Material, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): void {
    this.add(mat, new BoxGeometry(w, h, d), x, y, z, 0, ry, 0);
  }

  /** A round bar along an axis, centred on (x, y, z). */
  rod(mat: Material, r: number, len: number, x: number, y: number, z: number, axis: "x" | "y" | "z" = "y"): void {
    const g = new CylinderGeometry(r, r, len, 6, 1, true);
    this.add(mat, g, x, y, z, axis === "z" ? Math.PI / 2 : 0, 0, axis === "x" ? Math.PI / 2 : 0);
  }

  plane(mat: Material, w: number, h: number, x: number, y: number, z: number, ry = 0): void {
    this.add(mat, new PlaneGeometry(w, h), x, y, z, 0, ry, 0);
  }

  /** Merge everything collected into `parent`, one mesh per material. */
  into(parent: Object3D, noShadow: Set<Material> = new Set()): void {
    for (const [mat, list] of this.parts) {
      // Open cylinders have no index groups beyond the default; strip groups so
      // mergeGeometries treats every part as one draw range.
      for (const g of list) g.clearGroups();
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      const m = new Mesh(merged, mat);
      m.castShadow = !noShadow.has(mat);
      m.receiveShadow = true;
      parent.add(m);
    }
    this.parts.clear();
  }
}

export interface FacadeMats {
  aluminium: Material;
  concrete: Material;
  darkMetal: Material;
  pvc: Material;
  blackWire: Material;
  board: Material;
  frosted: Material;
  cloth: Material[];
  letterbox: Material;
  /** The apartment entrances' steel door (backshops.ts steelDoor). */
  door: Material;
  gasPipe: Material;
  valve: Material;
  duct: Material;
}

export function facadeMaterials(base: Pick<FacadeMats, "aluminium" | "concrete" | "darkMetal" | "pvc" | "blackWire">): FacadeMats {
  const cloth = ["#e9e4d8", "#7d9bc4", "#c45a4a", "#f1d48a", "#4c5a66", "#d8a6b5", "#ffffff", "#8aa37a"].map(
    (c) => new MeshStandardMaterial({ color: c, roughness: 0.95, side: DoubleSide }),
  );
  return {
    ...base,
    board: new MeshStandardMaterial({ color: "#d9d7d0", roughness: 0.7 }),
    frosted: new MeshStandardMaterial({ color: "#9aa4ad", roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.55 }),
    cloth,
    letterbox: new MeshStandardMaterial({ map: letterboxTexture(), metalness: 0.55, roughness: 0.45 }),
    door: (() => {
      const t = steelDoor();
      return new MeshStandardMaterial({ map: t.map, roughnessMap: t.roughness, roughness: 1, bumpMap: t.bump, bumpScale: 1.5, metalness: 0.25 });
    })(),
    gasPipe: new MeshStandardMaterial({ color: "#a8a493", roughness: 0.45, metalness: 0.65 }),
    valve: new MeshStandardMaterial({ color: "#b8331f", roughness: 0.5 }),
    duct: new MeshStandardMaterial({ color: "#e4ddc8", roughness: 0.55 }),
  };
}

export interface WindowSpec {
  x: number;
  /** Centre height. */
  y: number;
  w: number;
  h: number;
  /** Concrete trim around the opening, so the glass reads as set in. */
  surround?: boolean;
  /** 面格子: the vertical aluminium security grille. */
  grille?: boolean;
  /** 庇: the little concrete hood over the window. */
  hood?: boolean;
  sill?: boolean;
}

/** A two-panel aluminium sliding window. The glass itself is the caller's,
 * placed at z = 0.02 so it sits behind the frame. */
export function slidingWindow(kit: Kit, M: FacadeMats, o: WindowSpec): void {
  const { x, y, w, h } = o;
  const fw = 0.05, fd = 0.08;
  if (o.surround) {
    kit.box(M.concrete, w + 0.26, 0.13, 0.13, x, y + h / 2 + 0.065, 0.065);
    for (const s of [-1, 1]) kit.box(M.concrete, 0.13, h + 0.26, 0.13, x + s * (w / 2 + 0.065), y, 0.065);
  }
  if (o.sill !== false) kit.box(M.concrete, w + 0.4, 0.07, o.surround ? 0.24 : 0.17, x, y - h / 2 - 0.035, 0.1);
  // Outer frame.
  kit.box(M.aluminium, w, fw, fd, x, y + h / 2 - fw / 2, fd / 2);
  kit.box(M.aluminium, w, fw, fd, x, y - h / 2 + fw / 2, fd / 2);
  for (const s of [-1, 1]) kit.box(M.aluminium, fw, h, fd, x + s * (w / 2 - fw / 2), y, fd / 2);
  // Two sashes on separate tracks, overlapping at the meeting stiles.
  for (const s of [-1, 1]) {
    const z = s < 0 ? 0.058 : 0.034;
    const sw = w / 2 + 0.02 - fw;
    const cx = x + s * (sw / 2 - 0.01);
    kit.box(M.aluminium, sw, 0.035, 0.022, cx, y + h / 2 - fw - 0.017, z);
    kit.box(M.aluminium, sw, 0.045, 0.022, cx, y - h / 2 + fw + 0.022, z);
    kit.box(M.aluminium, 0.03, h - 2 * fw, 0.022, x - s * 0.015, y, z);
    // Crescent latch on the meeting stile.
    if (s < 0) kit.box(M.darkMetal, 0.03, 0.05, 0.02, x - 0.04, y, 0.075);
  }
  if (o.grille) {
    const gz = 0.17, gw = w + 0.14, gh = h + 0.1;
    for (let bx = -gw / 2 + 0.04; bx <= gw / 2 - 0.035; bx += 0.085) kit.box(M.aluminium, 0.02, gh, 0.03, x + bx, y, gz);
    for (const s of [-1, 1]) {
      kit.box(M.aluminium, gw, 0.035, 0.04, x, y + s * (gh / 2), gz);
      for (const t of [-1, 1]) kit.box(M.aluminium, 0.025, 0.025, gz, x + t * (gw / 2 - 0.05), y + s * (gh / 2), gz / 2);
    }
  }
  if (o.hood) {
    kit.box(M.concrete, w + 0.5, 0.07, 0.42, x, y + h / 2 + (o.surround ? 0.26 : 0.18), 0.21);
    kit.box(M.concrete, w + 0.5, 0.05, 0.03, x, y + h / 2 + (o.surround ? 0.21 : 0.13), 0.41);
  }
}

/** A cantilevered balcony across the lot at floor height y0, with a solid
 * upstand, a railing or frosted panels, unit partitions, a laundry pole. */
export function balcony(kit: Kit, M: FacadeMats, L: number, y0: number, units: number, rand: () => number): void {
  const w = L - 0.3, d = 1.0, front = d - 0.05;
  kit.box(M.concrete, w, 0.16, d, 0, y0 + 0.08, d / 2);
  kit.box(M.concrete, w, 0.06, 0.05, 0, y0 - 0.025, d - 0.025);
  kit.box(M.concrete, w, 0.32, 0.1, 0, y0 + 0.32, front);
  for (const s of [-1, 1]) kit.box(M.concrete, 0.1, 0.32, d, s * (w / 2 - 0.05), y0 + 0.32, d / 2);
  const panels = rand() < 0.45;
  const top = y0 + 1.12;
  kit.box(M.aluminium, w, 0.05, 0.08, 0, top, front);
  for (const s of [-1, 1]) kit.box(M.aluminium, 0.05, 0.05, d, s * (w / 2 - 0.03), top, d / 2);
  if (panels) {
    for (let px = -w / 2 + 0.03; px <= w / 2; px += w / Math.max(1, Math.round(w / 1.6))) kit.box(M.aluminium, 0.04, 0.66, 0.05, px, y0 + 0.79, front);
    kit.box(M.frosted, w - 0.06, 0.62, 0.012, 0, y0 + 0.79, front);
  } else {
    kit.box(M.aluminium, w, 0.03, 0.04, 0, y0 + 0.5, front);
    for (let bx = -w / 2 + 0.06; bx <= w / 2 - 0.05; bx += 0.11) kit.box(M.aluminium, 0.018, 0.6, 0.018, bx, y0 + 0.8, front);
  }
  // Fire-escape partitions between units: thin white boards.
  for (let u = 1; u < units; u++) {
    const px = -w / 2 + (w / units) * u;
    kit.box(M.board, 0.025, 1.9, d - 0.1, px, y0 + 0.16 + 0.95, d / 2 - 0.02);
  }
  // Laundry: a pole on two hangers with a few things pegged out.
  for (let u = 0; u < units; u++) {
    if (rand() < 0.4) continue;
    const ux = -w / 2 + (w / units) * (u + 0.5);
    const span = Math.min(1.6, w / units - 0.3);
    const py = y0 + 1.75, pz = d - 0.22;
    kit.rod(M.aluminium, 0.012, span, ux, py, pz, "x");
    for (const s of [-1, 1]) kit.box(M.aluminium, 0.02, 0.62, 0.02, ux + s * (span / 2 - 0.05), top + 0.31, pz);
    const n = 1 + Math.floor(rand() * 4);
    for (let i = 0; i < n; i++) {
      const cw = 0.28 + rand() * 0.28, ch = 0.35 + rand() * 0.4;
      const cx = ux - span / 2 + 0.2 + rand() * (span - 0.4);
      const mat = M.cloth[Math.floor(rand() * M.cloth.length)];
      kit.add(mat, new PlaneGeometry(cw, ch), cx, py - ch / 2 - 0.02, pz, 0.04, (rand() - 0.5) * 0.4, 0);
      kit.box(M.aluminium, cw * 0.9, 0.012, 0.012, cx, py - 0.02, pz);
    }
  }
}

/** Gas and electricity meters by the ground floor, with pipes, and conduit
 * plus a cable bundle running up the facade. */
export function services(kit: Kit, M: FacadeMats, x: number, H: number, rand: () => number): void {
  const r = 0.014, z = 0.055;
  const joint = (jx: number, jy: number, jz = z) => kit.add(M.gasPipe, new SphereGeometry(r * 1.45, 8, 6), jx, jy, jz);
  const clip = (cx: number, cy: number) => kit.box(M.darkMetal, 0.05, 0.022, 0.04, cx, cy, 0.03);
  // Gas: a riser out of the ground into a header, a drop into the top of
  // each meter and an outlet back into the wall beside it.
  const n = 1 + Math.floor(rand() * 3);
  const pitch = 0.34, headY = 1.92, meterY = 1.33, meterTop = meterY + 0.14;
  const riserX = x - 0.18;
  kit.box(M.concrete, 0.16, 0.08, 0.14, riserX, 0.04, 0.07);
  kit.rod(M.gasPipe, r, headY, riserX, headY / 2, z);
  joint(riserX, headY);
  const lastIn = x + (n - 1) * pitch - 0.06;
  kit.rod(M.gasPipe, r, lastIn - riserX, (riserX + lastIn) / 2, headY, z, "x");
  for (let y = 0.5; y < headY - 0.2; y += 0.55) clip(riserX, y);
  for (let i = 0; i < n; i++) {
    const mx = x + i * pitch;
    kit.box(M.board, 0.24, 0.28, 0.14, mx, meterY, 0.1);
    kit.box(M.darkMetal, 0.12, 0.06, 0.01, mx, meterY + 0.04, 0.172);
    kit.box(M.darkMetal, 0.26, 0.03, 0.03, mx, meterY - 0.155, 0.04);
    // Inlet drop from the header.
    const ix = mx - 0.06, ox = mx + 0.06;
    joint(ix, headY);
    kit.rod(M.gasPipe, r, headY - meterTop, ix, (headY + meterTop) / 2, z + 0.045);
    kit.rod(M.gasPipe, r, 0.045, ix, headY, z + 0.0225, "z");
    joint(ix, headY, z + 0.045);
    // Outlet up and into the wall, with a little valve handle.
    kit.rod(M.gasPipe, r, 0.2, ox, meterTop + 0.1, z + 0.045);
    joint(ox, meterTop + 0.2, z + 0.045);
    kit.rod(M.gasPipe, r, z + 0.045, ox, meterTop + 0.2, (z + 0.045) / 2, "z");
    kit.box(M.valve, 0.07, 0.015, 0.02, ox, meterTop + 0.07, z + 0.075);
  }
  // Electricity meter in a grey box, conduit up from it.
  const ex = x + n * pitch + 0.2;
  kit.box(M.pvc, 0.22, 0.32, 0.12, ex, 1.6, 0.08);
  kit.box(M.frosted, 0.14, 0.12, 0.01, ex, 1.66, 0.145);
  kit.rod(M.pvc, 0.022, H - 1.75, ex, 1.75 + (H - 1.75) / 2, 0.05);
  for (let y = 2.4; y < H; y += 0.9) kit.box(M.pvc, 0.07, 0.025, 0.06, ex, y, 0.035);
  // Cable bundle from the pole side, stapled to the wall.
  for (let i = 0; i < 3; i++) kit.rod(M.blackWire, 0.007, H - 2.4, ex + 0.08 + i * 0.02, 2.4 + (H - 2.4) / 2, 0.022);
  for (let y = 2.6; y < H; y += 0.8) kit.box(M.darkMetal, 0.09, 0.015, 0.03, ex + 0.1, y, 0.03);
}

/** Two L-frame wall brackets with diagonal braces under an outdoor air-
 * conditioner unit sitting at height y, plus the ivory refrigerant duct
 * that runs from its side into the wall. */
export function acBracket(kit: Kit, M: FacadeMats, x: number, y: number, depth: number, side: 1 | -1): void {
  const drop = 0.34;
  for (const s of [-1, 1]) {
    const bx = x + s * 0.2;
    kit.box(M.darkMetal, 0.035, 0.035, depth, bx, y - 0.018, depth / 2);
    kit.box(M.darkMetal, 0.04, drop + 0.04, 0.012, bx, y - drop / 2, 0.006);
    const run = depth - 0.05, len = Math.hypot(run, drop - 0.03);
    kit.add(M.darkMetal, new BoxGeometry(0.03, len, 0.03), bx, y - 0.03 - (drop - 0.03) / 2, 0.02 + run / 2, -Math.atan2(run, drop - 0.03), 0, 0);
  }
  // Refrigerant duct: out of the unit's side, along, then into the wall.
  const dx = x + side * 0.36, dy = y + 0.16;
  kit.box(M.duct, 0.08, 0.08, depth * 0.55, dx, dy, depth * 0.55 / 2 + 0.02);
  kit.box(M.duct, 0.12, 0.08, 0.08, x + side * 0.31, dy, depth * 0.55);
  kit.box(M.duct, 0.11, 0.11, 0.03, dx, dy, 0.015);
  // Drain hose hanging from the bottom.
  kit.rod(M.blackWire, 0.008, 0.45, x - side * 0.15, y - 0.25, depth * 0.6);
}

/** A railing along the roof edge and, sometimes, a TV antenna on a mast. */
export function rooftop(kit: Kit, M: FacadeMats, L: number, H: number, rand: () => number): void {
  if (rand() < 0.55) {
    const z = -0.2;
    for (let px = -L / 2 + 0.2; px <= L / 2 - 0.1; px += 1.2) kit.box(M.aluminium, 0.04, 1.1, 0.04, px, H + 0.6, z);
    kit.box(M.aluminium, L - 0.3, 0.05, 0.05, 0, H + 1.12, z);
    kit.box(M.aluminium, L - 0.3, 0.03, 0.03, 0, H + 0.65, z);
  }
  if (rand() < 0.6) {
    const ax = (rand() - 0.5) * (L - 2), az = -1 - rand() * 2;
    const mast = 2 + rand() * 1.5;
    kit.rod(M.aluminium, 0.025, mast, ax, H + mast / 2, az);
    // A Yagi boom with its row of elements, and a dish below on some.
    const by = H + mast - 0.1;
    kit.rod(M.aluminium, 0.012, 1.4, ax, by, az, "z");
    for (let k = 0; k < 9; k++) kit.rod(M.aluminium, 0.006, 0.5 - k * 0.025, ax, by, az - 0.6 + k * 0.15, "x");
    if (rand() < 0.5) {
      const dish = new CylinderGeometry(0.28, 0.2, 0.06, 18);
      kit.add(M.board, dish, ax + 0.18, H + mast * 0.55, az + 0.1, Math.PI / 2 - 0.5, 0.6, 0);
    }
    // Guy wires.
    for (const [gx, gz] of [[-1, -1], [1, -1], [0, 1]]) {
      const a = new Vector3(ax, H + mast * 0.7, az), b = new Vector3(ax + gx * 1.2, H + 0.1, az + gz * 1.2);
      const dir = new Vector3().subVectors(b, a);
      const g = new CylinderGeometry(0.004, 0.004, dir.length(), 4, 1, true);
      const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize());
      const e = new Euler().setFromQuaternion(q);
      const mid = a.clone().addScaledVector(dir, 0.5);
      kit.add(M.blackWire, g, mid.x, mid.y, mid.z, e.x, e.y, e.z);
    }
  }
}

/** Shallow piers at both ends of the street face, breaking up the box. */
export function piers(kit: Kit, M: FacadeMats, L: number, H: number): void {
  for (const s of [-1, 1]) kit.box(M.concrete, 0.32, H, 0.12, s * (L / 2 - 0.16), H / 2, 0.06);
}

/** An apartment entrance: concrete portal and canopy, steel door with lever
 * and peephole, intercom, house number, and a bank of letterboxes. */
export function entrance(kit: Kit, M: FacadeMats, dx: number, number: string): { lamp: Vector3; plate: Mesh } {
  const dw = 0.95, dh = 2.1;
  // Portal.
  for (const s of [-1, 1]) kit.box(M.concrete, 0.25, 2.55, 0.35, dx + s * (dw / 2 + 0.25), 1.275, 0.175);
  kit.box(M.concrete, dw + 1.0, 0.18, 1.0, dx, 2.62, 0.5);
  kit.box(M.concrete, dw + 1.0, 0.06, 0.04, dx, 2.5, 0.98);
  // Door in a frame, set back.
  kit.box(M.darkMetal, dw + 0.1, 0.06, 0.08, dx, dh + 0.03, 0.04);
  for (const s of [-1, 1]) kit.box(M.darkMetal, 0.05, dh, 0.08, dx + s * (dw / 2 + 0.025), dh / 2, 0.04);
  kit.box(M.door, dw, dh, 0.045, dx, dh / 2, 0.025);
  kit.box(M.aluminium, 0.13, 0.025, 0.04, dx - dw / 2 + 0.16, 1.0, 0.07);
  kit.box(M.aluminium, 0.05, 0.12, 0.012, dx - dw / 2 + 0.11, 1.0, 0.052);
  kit.rod(M.darkMetal, 0.008, 0.02, dx, 1.52, 0.05, "z");
  kit.box(M.aluminium, 0.3, 0.035, 0.012, dx, 1.75, 0.052);
  // Intercom.
  kit.box(M.darkMetal, 0.12, 0.2, 0.04, dx + dw / 2 + 0.25, 1.4, 0.37);
  // Letterbox bank on the portal's outer face.
  const lx = dx - dw / 2 - 0.95;
  kit.box(M.darkMetal, 0.88, 0.6, 0.3, lx, 1.25, 0.15);
  kit.plane(M.letterbox, 0.84, 0.56, lx, 1.25, 0.301);
  kit.box(M.darkMetal, 0.88, 0.04, 0.34, lx, 1.57, 0.17);
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 48;
  const ctx = c.getContext("2d")!;
  // An enamelled plate, yellowed, its rim dark and its foot grimy.
  ctx.fillStyle = "#cdc6b2";
  ctx.fillRect(0, 0, 128, 48);
  const grime = ctx.createLinearGradient(0, 0, 0, 48);
  grime.addColorStop(0.55, "rgba(60,50,35,0)");
  grime.addColorStop(1, "rgba(60,50,35,0.35)");
  ctx.fillStyle = grime;
  ctx.fillRect(0, 0, 128, 48);
  ctx.strokeStyle = "#5e5a4e";
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, 124, 44);
  ctx.fillStyle = "#1c2a4a";
  ctx.font = '700 30px "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", "IPAGothic", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(number, 64, 25);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  const plate = new Mesh(new PlaneGeometry(0.26, 0.1), new MeshStandardMaterial({ map: t, roughness: 0.5 }));
  plate.position.set(dx - dw / 2 - 0.25, 1.9, 0.355);
  return { lamp: new Vector3(dx, 2.48, 0.6), plate };
}

/** A grid of aluminium letterbox doors, each with a slot, a name card and a
 * dial lock. */
function letterboxTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 340;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#3a3c40";
  ctx.fillRect(0, 0, 512, 340);
  const cols = 4, rows = 3, gw = 512 / cols, gh = 340 / rows;
  const names = ["佐藤", "", "鈴木", "高橋", "", "田中", "伊藤", "渡辺", "", "山本", "中村", "小林"];
  ctx.font = '600 15px "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", "IPAGothic", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const x = k * gw + 5, y = r * gh + 5, w = gw - 10, h = gh - 10;
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, "#c9ccd0");
      g.addColorStop(1, "#9a9ea4");
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#15171a";
      ctx.fillRect(x + 14, y + 14, w - 28, 9);
      ctx.fillStyle = "#f4f2ea";
      ctx.fillRect(x + w / 2 - 30, y + h - 40, 60, 20);
      ctx.fillStyle = "#222";
      const i = r * cols + k;
      ctx.fillText(names[i] || `${(r + 1) * 100 + k + 1}`, x + w / 2, y + h - 30);
      ctx.fillStyle = "#2b2d31";
      ctx.beginPath();
      ctx.arc(x + w - 18, y + h / 2 + 4, 7, 0, Math.PI * 2);
      ctx.fill();
      // A few stuffed with flyers.
      if ((i * 7) % 5 === 1) {
        ctx.fillStyle = "#f2efe6";
        ctx.fillRect(x + 20, y + 10, w - 50, 6);
      }
    }
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
