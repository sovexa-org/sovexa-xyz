/** Rainy-night clutter for the walls of the lane: umbrella stands (傘立て) full
 * of clear vinyl umbrellas outside the izakaya, the ramen shop and the kissa,
 * a forgotten open umbrella upside down by a wall holding rain, a 原付-style
 * scooter under a rain cover with water pooled in its folds, an empty
 * kerb-side bicycle rack, beer crates of empties, a bundle of cardboard going
 * soggy, a blue tarp over something by a wall, a row of pots on a step and a
 * rolled-up doormat.
 *
 * All modelled here, no asset files. Every piece is baked into world space
 * and merged per material, so the whole set costs six draw calls: vinyl,
 * plastic, metal, matte, glass and standing water. Surfaces that face up read
 * as wet (a patch on the standard material drops roughness and darkens them).
 *
 * Placement is fixed against what street.ts already stands along the walls
 * (bicycles, crates, bins, vending machines, plant pots, menu boards, utility
 * boxes, downpipes, entrance portals and the gallery's case); the seed only
 * varies the details. Everything keeps 2.2 <= |x| <= 2.95 and -43 <= z <= 5. */
import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  type ColorRepresentation,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  LatheGeometry,
  type Material,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Quaternion,
  RepeatWrapping,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { STREET } from "./layout";

/** Footprint on the ground: [minX, minZ, maxX, maxZ]. */
export type Footprint = [number, number, number, number];

type Kind = "vinyl" | "plastic" | "metal" | "matte" | "glass" | "water";
const KINDS: Kind[] = ["vinyl", "plastic", "metal", "matte", "glass", "water"];

/** The gutter strip of street.ts: 0.32 m wide against each facade, top at 0.04. */
const GUTTER_W = 0.32;
const GUTTER_Y = 0.04;
/** Ground height at a distance lx out from the wall. */
const ground = (lx: number) => (lx < GUTTER_W ? GUTTER_Y : 0);

type Rng = () => number;

function mulberry(seed: number): Rng {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const range = (rng: Rng, a: number, b: number) => a + (b - a) * rng();
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const bell = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));

/** Smooth value noise. */
function noise(x: number, y: number, seed: number): number {
  const h = (i: number, j: number) => {
    const s = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(x), j = Math.floor(y);
  const u = x - i, v = y - j;
  const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
  const a = h(i, j) + (h(i + 1, j) - h(i, j)) * su;
  const b = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * su;
  return a + (b - a) * sv;
}

/** Uniform Catmull-Rom through evenly spaced keys over [0, 1]. */
function spline(keys: number[], u: number): number {
  const n = keys.length - 1;
  const f = Math.min(Math.max(u, 0), 1) * n;
  const i = Math.min(Math.floor(f), n - 1);
  const t = f - i;
  const p0 = keys[Math.max(i - 1, 0)], p1 = keys[i], p2 = keys[i + 1], p3 = keys[Math.min(i + 2, n)];
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

const T = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s: number | Vector3 = 1) =>
  new Matrix4().compose(
    new Vector3(x, y, z),
    new Quaternion().setFromEuler(new Euler(rx, ry, rz, "YXZ")),
    typeof s === "number" ? new Vector3(s, s, s) : s,
  );

/** A cylinder from a to b. */
function rod(a: Vector3, b: Vector3, r: number, seg = 6): BufferGeometry {
  const d = new Vector3().subVectors(b, a);
  const g = new CylinderGeometry(r, r, d.length(), seg, 1, true);
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.clone().normalize());
  g.applyMatrix4(new Matrix4().compose(a.clone().addScaledVector(d, 0.5), q, new Vector3(1, 1, 1)));
  return g;
}

/** A bent tube through points. */
const bent = (pts: Vector3[], r: number, seg = 16, radial = 5, closed = false) =>
  new TubeGeometry(new CatmullRomCurve3(pts, closed, "catmullrom", 0.3), seg, r, radial, closed);

/** A parametric surface over (u, v) in [0, 1]^2, optionally vertex-coloured. */
function sheet(nu: number, nv: number, f: (u: number, v: number) => Vector3, color?: (u: number, v: number, p: Vector3) => Color): BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv;
      const p = f(u, v);
      pos.push(p.x, p.y, p.z);
      uv.push(u, v);
      if (color) {
        const c = color(u, v, p);
        col.push(c.r, c.g, c.b);
      }
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  if (color) g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Convex hull of 2D points (monotone chain). */
function hull(points: Vector2[]): Vector2[] {
  const p = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Vector2, a: Vector2, b: Vector2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vector2[] = [], upper: Vector2[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** A flat, upward-facing polygon at height y (a fan from its centroid). */
function flatPolygon(points: Vector2[], y: number): BufferGeometry {
  const c = points.reduce((s, q) => s.add(q), new Vector2()).multiplyScalar(1 / points.length);
  const pos = [c.x, y, c.y];
  for (const q of points) pos.push(q.x, y, q.y);
  const idx: number[] = [];
  for (let i = 0; i < points.length; i++) idx.push(0, 1 + ((i + 1) % points.length), 1 + i);
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new Float32BufferAttribute(new Float32Array((points.length + 1) * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A flat ellipse of standing water. */
const puddle = (rx: number, rz: number, seg = 20) => new CircleGeometry(1, seg).rotateX(-Math.PI / 2).scale(rx, 1, rz);

/** Collects geometry per material in world space, and the footprint of each prop. */
class Batch {
  parts = new Map<Kind, BufferGeometry[]>(KINDS.map((k) => [k, []]));
  frame = new Matrix4();
  boxes: Footprint[] = [];
  private box: Box3 | null = null;

  /** Add a geometry (cloned) in the current frame. Without a colour the
   * geometry must carry its own vertex colours. */
  add(kind: Kind, geo: BufferGeometry, color?: ColorRepresentation, local?: Matrix4): void {
    const g = geo.clone();
    for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv", "color"].includes(name)) g.deleteAttribute(name);
    const n = g.attributes.position.count;
    if (!g.index) g.setIndex([...Array(n).keys()]);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute("uv", new Float32BufferAttribute(new Float32Array(n * 2), 2));
    if (color !== undefined || !g.attributes.color) {
      const c = new Color(color ?? "#ffffff");
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
      g.setAttribute("color", new Float32BufferAttribute(arr, 3));
    }
    const m = this.frame.clone();
    if (local) m.multiply(local);
    g.applyMatrix4(m);
    g.computeBoundingBox();
    if (this.box && kind !== "water") this.box.union(g.boundingBox!);
    this.parts.get(kind)!.push(g);
  }

  /** Start a prop in the frame of a wall: +x out from the wall, y up, z along
   * the street (left wall: along +z; right wall: along -z). */
  begin(side: -1 | 1, z: number): void {
    this.frame = new Matrix4().makeRotationY(side > 0 ? Math.PI : 0).setPosition(side * STREET.half, 0, z);
    this.box = new Box3();
  }

  end(): void {
    const b = this.box!;
    this.boxes.push([b.min.x, b.min.z, b.max.x, b.max.z]);
    this.box = null;
  }
}

// ---- umbrellas -------------------------------------------------------------

interface UmbrellaSpec {
  /** 0 folded, 1 fully open. */
  open: number;
  /** Rib length. */
  rib: number;
  /** null for clear vinyl; otherwise the fabric colour of a dark umbrella. */
  fabric: string | null;
  /** White or clear plastic handle (the vinyl ones), or dark. */
  handle: "white" | "clear" | "dark";
  strap: boolean;
  twist: number;
}

const NOTCH = 0.055;

/** One umbrella, tip at the origin, shaft up +y to the handle. Returns a
 * function giving canopy points in the umbrella's space. */
function umbrella(b: Batch, m: Matrix4, o: UmbrellaSpec, rng: Rng): (s: number, th: number) => Vector3 {
  const RIBS = 8, k = o.open, L = o.rib;
  // The rib's curve: angle from the shaft, from the notch to the tip.
  const N = 16;
  const R = [0.008], A = [NOTCH];
  const phN = 0.05 + (1.42 - 0.05) * k, phE = 0.03 + (0.8 - 0.03) * k;
  for (let i = 1; i <= N; i++) {
    const s = (i - 0.5) / N, ph = phN + (phE - phN) * s;
    R.push(R[i - 1] + (L / N) * Math.sin(ph));
    A.push(A[i - 1] + (L / N) * Math.cos(ph));
  }
  const ribAt = (s: number) => {
    const f = Math.min(Math.max(s, 0), 1) * N, i = Math.min(Math.floor(f), N - 1), t = f - i;
    return { r: R[i] + (R[i + 1] - R[i]) * t, a: A[i] + (A[i + 1] - A[i]) * t };
  };
  const dTh = (Math.PI * 2) / RIBS;
  const spin = rng() * Math.PI * 2;
  const twist = o.twist * (1 - k);
  const ribPoint = (i: number, s: number) => {
    const { r, a } = ribAt(s);
    const th = spin + i * dTh + twist * s;
    return new Vector3(Math.cos(th) * r, a, Math.sin(th) * r);
  };
  const point = (s: number, th: number) => {
    const rel = ((((th - spin) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / dTh;
    const i = Math.floor(rel) % RIBS, t = rel - Math.floor(rel);
    // Scalloped hem: the panel's edge sits short of the rib tips.
    const se = s * (1 - 0.07 * k * Math.sin(Math.PI * t));
    const p = ribPoint(i, se).lerp(ribPoint(i + 1, se), t);
    const thm = spin + (i + t) * dTh + twist * se;
    // Folded: the fabric pleats out between the ribs; open: panels billow.
    const out = (1 - k) * 0.024 * Math.sin(Math.PI * t) * Math.sin(Math.PI * Math.pow(se, 0.75)) + k * 0.012 * Math.sin(Math.PI * t) * Math.sin(Math.PI * se);
    p.x += Math.cos(thm) * out;
    p.z += Math.sin(thm) * out;
    return p;
  };
  const sub = (local: Matrix4) => m.clone().multiply(local);
  const per = k > 0.5 ? 6 : 4;
  const canopy = sheet(RIBS * per, 10, (u, v) => point(v, spin + u * Math.PI * 2));
  // Droplet map tiling: around three times, along twice.
  const uv = canopy.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, uv.getY(i) * 2);
  if (o.fabric) b.add("plastic", canopy, o.fabric, m);
  else b.add("vinyl", canopy, rng() < 0.3 ? "#e6f0ff" : "#f4f7f7", m);
  // Ribs, and the stretchers and runner of an opened one.
  const ribColor = o.fabric ? "#2a2c30" : "#c9cdd0";
  for (let i = 0; i < RIBS; i++) {
    const pts = [0, 0.15, 0.3, 0.5, 0.7, 0.85, 1].map((s) => ribPoint(i, s));
    b.add("metal", bent(pts, 0.0018, 8, 3), ribColor, m);
    if (o.fabric) b.add("plastic", new CylinderGeometry(0.004, 0.003, 0.012, 5), "#1a1a1a", sub(new Matrix4().setPosition(ribPoint(i, 1))));
  }
  const top = NOTCH + L * 1.1;
  if (k > 0.15) {
    const { r, a } = ribAt(0.42);
    const runner = a + Math.sqrt(Math.max((0.42 * L) ** 2 - r * r, 0.0004));
    for (let i = 0; i < RIBS; i++) {
      const th = spin + i * dTh;
      b.add("metal", rod(ribPoint(i, 0.42), new Vector3(Math.cos(th) * 0.008, runner, Math.sin(th) * 0.008), 0.0016, 3), ribColor, m);
    }
    b.add("plastic", new CylinderGeometry(0.011, 0.011, 0.045, 8), "#e8e8e4", sub(T(0, runner, 0)));
  }
  // Shaft, ferrule, notch cap.
  b.add("metal", rod(new Vector3(0, 0.02, 0), new Vector3(0, top, 0), 0.0045, 6), o.fabric ? "#303236" : "#b8bcc0", m);
  b.add("plastic", new CylinderGeometry(0.0055, 0.004, 0.03, 6), o.fabric ? "#18181a" : "#f0f0ec", sub(T(0, 0.015, 0)));
  b.add("plastic", new ConeGeometry(0.014, 0.02, 8), o.fabric ? "#18181a" : "#f0f0ec", sub(T(0, NOTCH - 0.006, 0, Math.PI)));
  // J handle.
  const hook = [new Vector3(0, top - 0.01, 0), new Vector3(0, top + 0.06, 0), new Vector3(0, top + 0.105, 0)];
  for (let i = 1; i <= 6; i++) {
    const a = Math.PI - (i / 6) * Math.PI;
    hook.push(new Vector3(0.038 + 0.038 * Math.cos(a), top + 0.105 + 0.038 * Math.sin(a), 0));
  }
  hook.push(new Vector3(0.076, top + 0.085, 0));
  const handle = bent(hook, 0.012, 20, 6);
  // The hook turned away from the wall (+x), the way it gets dropped in.
  const hm = sub(new Matrix4().makeRotationY((rng() - 0.5) * Math.PI));
  if (o.handle === "clear") b.add("vinyl", handle, "#dfe8ec", hm);
  else b.add("plastic", handle, o.handle === "white" ? "#eeeeea" : "#2b211b", hm);
  // The strap and its snap, around a folded one.
  if (o.strap && k < 0.2) {
    let r = 0;
    for (let i = 0; i < 16; i++) r = Math.max(r, Math.hypot(point(0.55, (i / 16) * Math.PI * 2).x, point(0.55, (i / 16) * Math.PI * 2).z));
    const a = ribAt(0.55).a;
    b.add("plastic", new TorusGeometry(r * 0.9 + 0.002, 0.0035, 4, 16), o.fabric ? "#141414" : "#f2f2ee", sub(T(0, a, 0, Math.PI / 2)));
  }
  return point;
}

function vinylSpec(rng: Rng, open = 0): UmbrellaSpec {
  return { open, rib: range(rng, 0.58, 0.66), fabric: null, handle: rng() < 0.55 ? "white" : "clear", strap: rng() < 0.5, twist: range(rng, -1.2, 1.2) };
}

function darkSpec(rng: Rng, fabric: string): UmbrellaSpec {
  return { open: 0, rib: range(rng, 0.6, 0.66), fabric, handle: "dark", strap: true, twist: range(rng, 0.6, 1.4) };
}

/** A stainless 傘立て: a drip tray, four posts, a 2 x 4 grid on top. */
function squareStand(b: Batch, lx: number, lz: number, rng: Rng, specs: UmbrellaSpec[]): void {
  const W = 0.26, D = 0.5, H = 0.46, y0 = ground(lx);
  const steel = "#aeb4b8";
  b.add("metal", new BoxGeometry(W, 0.012, D), steel, T(lx, y0 + 0.006, lz));
  for (const s of [-1, 1]) {
    b.add("metal", new BoxGeometry(0.012, 0.045, D), steel, T(lx + s * (W / 2 - 0.006), y0 + 0.0225, lz));
    b.add("metal", new BoxGeometry(W, 0.045, 0.012), steel, T(lx, y0 + 0.0225, lz + s * (D / 2 - 0.006)));
  }
  b.add("water", new BoxGeometry(W - 0.024, 0.001, D - 0.024), undefined, T(lx, y0 + 0.03, lz));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add("metal", rod(new Vector3(lx + sx * (W / 2 - 0.012), y0, lz + sz * (D / 2 - 0.012)), new Vector3(lx + sx * (W / 2 - 0.012), y0 + H, lz + sz * (D / 2 - 0.012)), 0.009, 8), steel);
  for (const [y, h] of [[H, 0.022], [0.2, 0.014]]) {
    for (const s of [-1, 1]) {
      b.add("metal", new BoxGeometry(0.018, h, D), steel, T(lx + s * (W / 2 - 0.012), y0 + y, lz));
      b.add("metal", new BoxGeometry(W, h, 0.018), steel, T(lx, y0 + y, lz + s * (D / 2 - 0.012)));
    }
  }
  b.add("metal", new BoxGeometry(0.012, 0.022, D), steel, T(lx, y0 + H, lz));
  for (const z of [-0.125, 0, 0.125]) b.add("metal", new BoxGeometry(W, 0.022, 0.012), steel, T(lx, y0 + H, lz + z));
  const slots: Vector2[] = [];
  for (let j = 0; j < 4; j++) for (const sx of [-1, 1]) slots.push(new Vector2(lx + sx * 0.065, lz - 0.1875 + j * 0.125));
  // Fill the outer (street-side) slots with the half-open ones.
  const order = slots.map((_, i) => i).sort(() => rng() - 0.5);
  const outer = order.filter((i) => slots[i].x > lx), inner = order.filter((i) => slots[i].x < lx);
  specs.forEach((o, n) => {
    const i = o.open > 0.1 ? outer.shift() ?? inner.shift()! : inner.shift() ?? outer.shift()!;
    const p = slots[i];
    const lean = o.open > 0.1 ? range(rng, 0.1, 0.16) : range(rng, 0.02, 0.07);
    const dz = Math.sign(p.y - lz) || (n % 2 ? 1 : -1);
    // Tilt along the street and a little out from the wall, never into it.
    const rx = dz * lean * range(rng, 0.6, 1), rz = -lean * range(rng, 0.2, 0.7);
    umbrella(b, T(p.x + range(rng, -0.015, 0.015), y0 + 0.012, p.y + range(rng, -0.015, 0.015), rx, 0, rz), o, rng);
  });
}

/** A galvanised bucket stand with pressed bands. */
function roundStand(b: Batch, lx: number, lz: number, rng: Rng, specs: UmbrellaSpec[]): void {
  const y0 = ground(lx), R = 0.125, H = 0.4;
  const zinc = "#9aa1a3";
  b.add("metal", new CylinderGeometry(R, R - 0.012, H, 22, 1, true), zinc, T(lx, y0 + H / 2, lz));
  b.add("metal", new CircleGeometry(R - 0.012, 22).rotateX(-Math.PI / 2), "#6f7577", T(lx, y0 + 0.004, lz));
  for (const [y, r] of [[H, R], [0.06, R - 0.01], [0.2, R - 0.005], [0.3, R - 0.003]]) b.add("metal", new TorusGeometry(r, 0.006, 5, 24), zinc, T(lx, y0 + y, lz, Math.PI / 2));
  specs.forEach((o, n) => {
    // Lean against the rim, away from the wall.
    const a = -Math.PI / 2 + (n + 0.5) * (Math.PI / specs.length) + range(rng, -0.2, 0.2);
    const lean = o.open > 0.1 ? 0.22 : range(rng, 0.12, 0.2);
    const off = 0.05;
    umbrella(b, T(lx + Math.cos(a) * off * 0.5, y0 + 0.006, lz + Math.sin(a) * off, Math.sin(a) * lean, 0, -Math.cos(a) * lean), o, rng);
  });
}

/** An open umbrella left upside down by the wall, tipped onto its rim, with
 * rain standing in the bowl. */
function forgottenUmbrella(b: Batch, lx: number, lz: number, rng: Rng): void {
  const spec: UmbrellaSpec = { open: 0.95, rib: 0.41, fabric: null, handle: "white", strap: false, twist: 0 };
  // Tip it along the street, the handle leaning a little toward the wall.
  const rx = 0.36, rz = 0.06;
  const m0 = T(0, 0, 0, rx, 0, rz);
  // Rest it on the ground: its lowest point (rim or ferrule) at the gutter top.
  const probe = new Batch();
  const pointAt = umbrella(probe, m0, spec, mulberry(Math.floor(rng() * 1e9)));
  let minY = Infinity;
  for (const g of probe.parts.values()) for (const geo of g) { geo.computeBoundingBox(); minY = Math.min(minY, geo.boundingBox!.min.y); }
  const m = new Matrix4().setPosition(lx, ground(lx) - minY, lz).multiply(m0);
  umbrella(b, m, spec, mulberry(Math.floor(rng() * 1e9)));
  // The water: every canopy sample below the level, as a flat convex patch.
  const pts: { p: Vector3; s: number }[] = [];
  for (let i = 0; i <= 40; i++) for (let j = 0; j < 64; j++) pts.push({ p: pointAt(i / 40, (j / 64) * Math.PI * 2).applyMatrix4(m), s: i / 40 });
  const low = Math.min(...pts.map((q) => q.p.y));
  const level = low + 0.022;
  const wet = pts.filter((q) => q.p.y < level).map((q) => new Vector2(q.p.x, q.p.z));
  if (wet.length >= 3) {
    // pointAt went through m, which is already in the prop's frame.
    const geo = flatPolygon(hull(wet), level);
    b.add("water", geo);
  }
}

// ---- scooter ---------------------------------------------------------------

/** A 原付-style step-through scooter on its centre stand, under a two-tone
 * rain cover with water standing in the sag over the footboard and seat. */
function coveredScooter(b: Batch, cx: number, rng: Rng): void {
  const LEN = 1.62;
  const nseed = Math.floor(rng() * 1000);
  // Along the cover from the front (u = 0, +z) to the tail (u = 1).
  const hK = [0.5, 0.68, 0.93, 1.03, 0.95, 0.63, 0.47, 0.45, 0.6, 0.79, 0.81, 0.77, 0.6];
  const wK = [0.15, 0.19, 0.3, 0.33, 0.25, 0.2, 0.21, 0.21, 0.2, 0.2, 0.2, 0.18, 0.15];
  const hemK = [0.3, 0.25, 0.3, 0.36, 0.38, 0.31, 0.3, 0.3, 0.31, 0.33, 0.3, 0.26, 0.34];
  const trough = (u: number) => 0.04 * bell(u, 0.52, 0.07);
  const zOf = (u: number) => (0.5 - u) * LEN;
  const surf = (uu: number, vv: number) => {
    const v = Math.min(Math.max(vv, 0), 1);
    const u = Math.min(Math.max(uu, 0), 1);
    const psi = Math.PI * (1 - Math.min(Math.max(vv, 0), 1));
    const c = Math.cos(psi), s = Math.sin(psi);
    const end = Math.sqrt(Math.sin((Math.PI / 2) * Math.min(1, Math.min(u, 1 - u) / 0.06)));
    const h = spline(hK, u), w = spline(wK, u) * end, hem = spline(hemK, u);
    let x = w * Math.sign(c) * Math.pow(Math.abs(c), 0.55);
    let y = hem + (h - hem) * Math.pow(s, 0.4);
    // Sags where water collects, and the mirror stalks pushing up the cloth.
    y -= trough(u) * bell(psi, Math.PI / 2, 0.42);
    y += 0.11 * bell(u, 0.24, 0.03) * bell(Math.abs(c), 0.8, 0.12);
    const low = 1 - Math.pow(s, 0.5);
    const z = zOf(u);
    const fold = Math.sin(z * 26 + 4 * noise(u * 6, v * 3, nseed)) * 0.011 * low + (noise(u * 14, v * 9, nseed + 1) - 0.5) * 0.012 * low;
    x += Math.sign(c) * (fold + 0.018 * low * low);
    y += (noise(u * 10, v * 6, nseed + 2) - 0.5) * 0.008 * (1 - low) * (1 - bell(u, 0.52, 0.09));
    return new Vector3(cx + x, y, z);
  };
  const navy = new Color("#1f2b3d"), grey = new Color("#6c7277");
  const cover = sheet(72, 30, surf, (u, v, p) => {
    const band = p.y < spline(hemK, u) + 0.13 ? grey : navy;
    return band.clone().multiplyScalar(0.85 + 0.25 * noise(u * 20, v * 12, nseed + 3));
  });
  b.add("plastic", cover);
  // Pools: a flat level clipped by the cloth rising round it.
  const pool = (u0: number) => {
    let best = Infinity, bu = u0;
    for (let u = u0 - 0.08; u <= u0 + 0.08; u += 0.004) {
      const y = surf(u, 0.5).y;
      if (y < best) {
        best = y;
        bu = u;
      }
    }
    const level = best + 0.016;
    const reach = (step: (t: number) => Vector3) => {
      let t = 0;
      while (t < 0.5 && step(t).y < level) t += 0.004;
      return step(t);
    };
    const zf = reach((t) => surf(bu - t, 0.5)).z, zb = reach((t) => surf(bu + t, 0.5)).z;
    const xs = reach((t) => surf(bu, 0.5 - t)).x, xw = reach((t) => surf(bu, 0.5 + t)).x;
    const rx = Math.max(Math.abs(xs - xw) / 2, 0.02), rz = Math.max(Math.abs(zf - zb) / 2, 0.02);
    b.add("water", puddle(rx * 1.05, rz * 1.05), undefined, T((xs + xw) / 2, level, (zf + zb) / 2));
  };
  pool(0.52);
  // What shows below the hem: tyres, hubs, fork legs, the muffler, the stand.
  for (const [u, r] of [[0.1, 0.205], [0.86, 0.2]]) {
    const z = zOf(u);
    b.add("matte", new TorusGeometry(r - 0.045, 0.045, 10, 28), "#141414", T(cx, r, z, 0, Math.PI / 2));
    b.add("metal", new CylinderGeometry(r - 0.07, r - 0.07, 0.05, 18), "#8d9296", T(cx, r, z, 0, 0, Math.PI / 2));
  }
  for (const s of [-1, 1]) b.add("metal", rod(new Vector3(cx + s * 0.06, 0.205, zOf(0.1)), new Vector3(cx + s * 0.05, 0.6, zOf(0.16)), 0.016), "#2c2e31");
  b.add("matte", new BoxGeometry(0.2, 0.2, 0.9), "#101112", T(cx, 0.28, zOf(0.48)));
  b.add("metal", rod(new Vector3(cx + 0.13, 0.27, zOf(0.6)), new Vector3(cx + 0.13, 0.25, zOf(0.95)), 0.045, 12), "#5d5650");
  for (const s of [-1, 1]) b.add("metal", rod(new Vector3(cx + s * 0.08, 0.2, zOf(0.6)), new Vector3(cx + s * 0.1, 0.0, zOf(0.64)), 0.012), "#26282a");
}

// ---- bicycle rack ----------------------------------------------------------

/** An empty front-wheel rack: two base rails and staggered wheel guides. */
function bikeRack(b: Batch, lz0: number, rng: Rng): void {
  const zinc = "#a3a9ab";
  const L = 1.9, x0 = 0.1, x1 = 0.58;
  for (const x of [x0, x1]) b.add("metal", new BoxGeometry(0.04, 0.03, L), zinc, T(x, ground(x) + 0.015, lz0));
  for (const s of [-1, 1]) b.add("metal", new BoxGeometry(x1 - x0, 0.025, 0.04), zinc, T((x0 + x1) / 2, 0.0125, lz0 + (s * L) / 2));
  for (let i = 0; i < 5; i++) {
    const z = lz0 - 0.76 + i * 0.38;
    const hi = i % 2 ? 0.82 : 1;
    for (const s of [-1, 1]) {
      const pts = [[x0, 0.03], [x0 + 0.02, 0.3 * hi], [x0 + 0.1, 0.42 * hi], [x0 + 0.28, 0.43 * hi], [x0 + 0.4, 0.26 * hi], [x1, 0.03]].map(([x, y]) => new Vector3(x, y + ground(x), z + s * 0.035));
      b.add("metal", bent(pts, 0.008, 18, 5), zinc);
    }
    // A worn number plate on each slot's front guide.
    b.add("plastic", new BoxGeometry(0.004, 0.05, 0.06), rng() < 0.5 ? "#d8d4c6" : "#c9c4b4", T(x1 - 0.06, 0.15 * hi, z));
  }
}

// ---- crates of empties ------------------------------------------------------

const BOTTLE = new LatheGeometry(
  [[0, 0], [0.033, 0], [0.036, 0.008], [0.036, 0.15], [0.031, 0.175], [0.018, 0.205], [0.0125, 0.225], [0.0125, 0.245], [0.0145, 0.248], [0.0145, 0.256], [0.011, 0.258], [0.01, 0.24]].map(([x, y]) => new Vector2(x, y)),
  10,
);

/** A beer crate (no logo) of twenty bottles, some taken. Origin at its floor centre. */
function crate(b: Batch, m: Matrix4, color: string, rng: Rng, fill: number): void {
  const W = 0.33, D = 0.45, H = 0.28;
  const at = (x: number, y: number, z: number) => m.clone().multiply(T(x, y, z));
  const c = new Color(color);
  b.add("plastic", new BoxGeometry(W, 0.018, D), c, at(0, 0.009, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add("plastic", new BoxGeometry(0.03, H, 0.03), c, at(sx * (W / 2 - 0.015), H / 2, sz * (D / 2 - 0.015)));
  for (const [y, h] of [[H - 0.02, 0.04], [0.03, 0.05], [0.16, 0.025]]) {
    for (const s of [-1, 1]) {
      b.add("plastic", new BoxGeometry(0.014, h, D), c, at(s * (W / 2 - 0.007), y, 0));
      b.add("plastic", new BoxGeometry(W, h, 0.014), c, at(0, y, s * (D / 2 - 0.007)));
    }
  }
  for (const s of [-1, 1]) {
    for (let i = 1; i < 6; i++) b.add("plastic", new BoxGeometry(0.012, H - 0.06, 0.016), c, at(s * (W / 2 - 0.007), H / 2, -D / 2 + (i * D) / 6));
    for (let i = 1; i < 4; i++) b.add("plastic", new BoxGeometry(0.016, H - 0.06, 0.012), c, at(-W / 2 + (i * W) / 4, H / 2, s * (D / 2 - 0.007)));
  }
  // Dividers between the bottles.
  const inner = c.clone().multiplyScalar(0.8);
  for (let i = 1; i < 4; i++) b.add("plastic", new BoxGeometry(0.005, 0.13, D - 0.03), inner, at(-W / 2 + 0.0075 + (i * (W - 0.015)) / 4, 0.083, 0));
  for (let i = 1; i < 5; i++) b.add("plastic", new BoxGeometry(W - 0.03, 0.13, 0.005), inner, at(0, 0.083, -D / 2 + 0.0075 + (i * (D - 0.015)) / 5));
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 5; j++) {
      if (rng() > fill) continue;
      const tint = rng() < 0.12 ? "#1f3a1c" : rng() < 0.9 ? "#4a2a0c" : "#3a1c08";
      b.add("glass", BOTTLE, tint, at(-W / 2 + 0.0075 + ((i + 0.5) * (W - 0.015)) / 4, 0.018, -D / 2 + 0.0075 + ((j + 0.5) * (D - 0.015)) / 5));
    }
  }
}

function crateStack(b: Batch, rng: Rng): void {
  const lx = 0.245, y0 = ground(lx);
  const colors = ["#c79a1e", "#a8322a", "#2f6a46"].sort(() => rng() - 0.5);
  crate(b, T(lx, y0, -0.23, 0, range(rng, -0.03, 0.03)), colors[0], rng, 0.85);
  crate(b, T(lx, y0, 0.23, 0, range(rng, -0.03, 0.03)), colors[1], rng, 0.75);
  crate(b, T(lx - 0.005, y0 + 0.28, -0.17, 0, 0.1), colors[2], rng, 0.7);
}

// ---- soggy cardboard ------------------------------------------------------

/** Flattened boxes tied in a bundle, leaning on the wall, wicking water up
 * from the gutter; a sodden box slumped in front. */
function cardboard(b: Batch, rng: Rng): void {
  const kraft = new Color("#a47a4e"), soaked = new Color("#5d4128");
  const lean = 0.16, H = 0.56, Lz = 0.54;
  const y0 = ground(0.15);
  const n = 6;
  for (let i = 0; i < n; i++) {
    const g = new BoxGeometry(0.01, H, Lz - range(rng, 0, 0.06), 1, 10, 8);
    const p = g.attributes.position;
    const seed = Math.floor(rng() * 1000);
    const col: number[] = [];
    const wick = range(rng, 0.12, 0.22);
    for (let v = 0; v < p.count; v++) {
      const y = p.getY(v) + H / 2, z = p.getZ(v);
      const sog = 1 - smooth(0, wick, y + 0.05 * noise(z * 8, 0, seed));
      // Swollen and slumping at the foot, curling at the top edge.
      p.setX(v, p.getX(v) + sog * 0.012 * (i - n / 2) + 0.008 * Math.sin(z * 9 + seed) * (1 - y / H) + (y / H) ** 4 * 0.02 * noise(z * 4, 1, seed));
      p.setY(v, p.getY(v) - sog * 0.015 * Math.abs(z * 3));
      const c = kraft.clone().lerp(soaked, Math.min(1, sog + 0.25 * noise(z * 10, y * 10, seed + 1))).multiplyScalar(range(rng, 0.92, 1.05));
      col.push(c.r, c.g, c.b);
    }
    g.setAttribute("color", new Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    b.add("matte", g, undefined, T(0.17 + i * 0.012, y0 + H / 2 * Math.cos(lean), range(rng, -0.02, 0.02), 0, 0, lean));
  }
  // Two loops of string round the bundle.
  for (const yy of [0.15, 0.4]) {
    const xc = 0.17 + Math.sin(lean) * (H / 2 - yy);
    const x0 = xc - 0.008, x1 = xc + n * 0.012 + 0.006;
    const pts = [new Vector3(x0, y0 + yy, -Lz / 2 + 0.01), new Vector3(x1, y0 + yy, -Lz / 2 + 0.01), new Vector3(x1, y0 + yy, Lz / 2 - 0.01), new Vector3(x0, y0 + yy, Lz / 2 - 0.01)];
    b.add("matte", bent(pts, 0.0025, 24, 3, true), "#d9d2bf");
  }
  // A sodden box, its top caved in.
  const box = new BoxGeometry(0.26, 0.22, 0.32, 4, 4, 4);
  const p = box.attributes.position;
  const col: number[] = [];
  for (let v = 0; v < p.count; v++) {
    const x = p.getX(v), y = p.getY(v), z = p.getZ(v);
    const top = (y + 0.11) / 0.22;
    const cave = top > 0.99 ? 0.05 * Math.cos((x / 0.13) * (Math.PI / 2)) * Math.cos((z / 0.16) * (Math.PI / 2)) : 0;
    const bulge = (1 - top) * 0.015;
    p.setXYZ(v, x * (1 + bulge * 4), y - cave - (top > 0.5 ? 0.02 * (top - 0.5) * Math.abs(x / 0.13) : 0), z * (1 + bulge * 3));
    const c = kraft.clone().lerp(soaked, Math.min(1, 0.45 + 0.5 * (1 - top) + 0.3 * noise(x * 20, z * 20, 9))).multiplyScalar(0.95);
    col.push(c.r, c.g, c.b);
  }
  box.setAttribute("color", new Float32BufferAttribute(col, 3));
  box.computeVertexNormals();
  b.add("matte", box, undefined, T(0.48, 0.11, range(rng, -0.05, 0.05), 0, range(rng, -0.3, 0.3), 0.04));
  b.add("water", puddle(0.07, 0.09, 14), undefined, T(0.48, 0.18, 0));
}

// ---- blue tarp ---------------------------------------------------------------

/** A ブルーシート thrown over a stack of something against the wall, rain in
 * its sags, two concrete blocks weighing down the hem. */
function tarp(b: Batch, rng: Rng): void {
  const seed = Math.floor(rng() * 1000);
  const X0 = 0.09, X1 = 0.56, Z = 0.48, rc = 0.05;
  const sd = (x: number, z: number) => {
    const qx = Math.abs(x - (X0 + X1) / 2) - ((X1 - X0) / 2 - rc), qz = Math.abs(z) - (Z - rc);
    return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - rc;
  };
  const topH = (z: number) => 0.5 + 0.1 * smooth(-0.06, 0.06, z);
  const sag = (x: number, z: number) => 0.045 * smooth(0, 1, Math.min(1, -sd(x, z) / 0.15)) * smooth(0.02, 0.1, Math.abs(z));
  const yAt = (x: number, z: number) => {
    const d = sd(x, z);
    const top = topH(z) - sag(x, z) - 0.008 * noise(x * 12, z * 12, seed);
    const t = Math.pow(smooth(-0.02, 0.17, d), 0.8);
    return top + (ground(x) + 0.004 - top) * t;
  };
  const GX0 = 0.07, GX1 = 0.74, GZ = 0.66;
  const blue = new Color("#2457b5");
  const g = sheet(48, 80, (u, v) => {
    let x = GX0 + (GX1 - GX0) * u, z = -GZ + 2 * GZ * v;
    // Ripples down the skirt and a wavy hem.
    const d = sd(x, z);
    const skirt = smooth(-0.02, 0.12, d) * (1 - smooth(0.12, 0.2, d));
    x += skirt * 0.012 * Math.sin(z * 30 + 5 * noise(u * 4, v * 4, seed));
    z += skirt * 0.012 * Math.sin(x * 30 + 5 * noise(u * 4, v * 4, seed + 1));
    if (u > 0.98) x -= 0.03 * noise(v * 9, 0, seed);
    return new Vector3(x, yAt(x, z), z);
  }, (u, v) => {
    // Fold creases from being stored folded, and wear.
    const crease = Math.max(bell((u * 5) % 1, 0.5, 0.04), bell((v * 7) % 1, 0.5, 0.03));
    return blue.clone().multiplyScalar(0.9 + 0.2 * noise(u * 10, v * 16, seed + 2) + 0.22 * crease);
  });
  b.add("plastic", g);
  // Water in the two sags.
  for (const zc of [-0.24, 0.24]) {
    const xc = (X0 + X1) / 2;
    const level = yAt(xc, zc) + 0.016;
    const reach = (dx: number, dz: number) => {
      let t = 0;
      while (t < 0.4 && yAt(xc + dx * t, zc + dz * t) < level) t += 0.004;
      return t;
    };
    const xp = reach(1, 0), xn = reach(-1, 0), zp = reach(0, 1), zn = reach(0, -1);
    b.add("water", puddle((xp + xn) / 2, (zp + zn) / 2, 18), undefined, T(xc + (xp - xn) / 2, level, zc + (zp - zn) / 2));
  }
  // Grommets along the hem, and two blocks holding it down.
  for (const [x, z] of [[GX1 - 0.03, -GZ + 0.04], [GX1 - 0.03, 0], [GX1 - 0.03, GZ - 0.04], [0.33, GZ - 0.03], [0.33, -GZ + 0.03]]) b.add("metal", new TorusGeometry(0.01, 0.003, 4, 10), "#c8ccce", T(x, ground(x) + 0.008, z, Math.PI / 2));
  for (const z of [-0.42, 0.44]) {
    const x = 0.67;
    b.add("matte", new BoxGeometry(0.19, 0.1, 0.39), "#86857f", T(x, ground(x) + 0.004 + 0.05 + 0.004, z, 0, range(rng, -0.12, 0.12)));
  }
}

// ---- pots on a step ---------------------------------------------------------

const POT = new LatheGeometry(
  [[0, 0], [0.055, 0], [0.058, 0.01], [0.082, 0.135], [0.09, 0.14], [0.09, 0.155], [0.08, 0.155], [0.074, 0.13], [0, 0.13]].map(([x, y]) => new Vector2(x, y)),
  14,
);

function potRow(b: Batch, rng: Rng): void {
  const lx = 0.19, y0 = ground(lx);
  b.add("matte", new BoxGeometry(0.26, 0.14, 1.1), "#8e8d88", T(lx, y0 + 0.07, 0));
  b.add("matte", new BoxGeometry(0.26, 0.012, 1.1), "#6f6e69", T(lx, y0 + 0.14, 0));
  const top = y0 + 0.146;
  const greens = ["#3f6b34", "#4f7d3a", "#2f5a2e", "#5c8a43"];
  const pots = ["#a4553a", "#1e1e1e", "#3a5a3d", "#d9d6cc", "#9a4a32"];
  [-0.4, -0.14, 0.13, 0.4].forEach((z, i) => {
    const s = range(rng, 0.85, 1.05);
    const px = lx + range(rng, -0.02, 0.02), pz = z + range(rng, -0.02, 0.02);
    b.add("plastic", new CylinderGeometry(0.075 * s, 0.07 * s, 0.012, 14), "#7a3f2c", T(px, top + 0.006, pz));
    b.add("plastic", POT, pots[(i + Math.floor(rng() * 5)) % pots.length], T(px, top + 0.012, pz, 0, 0, 0, s));
    const soil = top + 0.012 + 0.13 * s;
    b.add("matte", new CircleGeometry(0.074 * s, 14).rotateX(-Math.PI / 2), "#2a1f17", T(px, soil, pz));
    const kind = (i + Math.floor(rng() * 4)) % 4;
    const leaf = new IcosahedronGeometry(1, 0);
    if (kind === 0) {
      // A leafy one.
      for (let k = 0; k < 16; k++) {
        const a = rng() * Math.PI * 2, r = range(rng, 0, 0.09), h = range(rng, 0.02, 0.16);
        b.add("plastic", leaf, greens[k % greens.length], T(px + Math.cos(a) * r, soil + h, pz + Math.sin(a) * r, rng() * 3, rng() * 6, rng() * 3, new Vector3(0.04, 0.01, 0.028)));
      }
    } else if (kind === 1) {
      // Sword leaves.
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + rng(), t = range(rng, 0.05, 0.3), h = range(rng, 0.18, 0.3);
        b.add("plastic", new ConeGeometry(0.018, h, 4).translate(0, h / 2, 0), k % 3 ? "#3e6a3a" : "#6e8a3e", T(px + Math.cos(a) * 0.02, soil, pz + Math.sin(a) * 0.02, 0, -a, 0).multiply(T(0, 0, 0, 0, 0, t, new Vector3(1, 1, 0.2))));
      }
    } else if (kind === 2) {
      // A clipped round shrub.
      const ball = new IcosahedronGeometry(1, 1);
      for (let k = 0; k < 5; k++) b.add("plastic", ball, k % 2 ? "#2d4f2a" : "#365c30", T(px + range(rng, -0.04, 0.04), soil + range(rng, 0.06, 0.12), pz + range(rng, -0.04, 0.04), 0, 0, 0, range(rng, 0.05, 0.07)));
    } else {
      // Forgotten: dead stems.
      for (let k = 0; k < 5; k++) {
        const a = rng() * 6, t = range(rng, 0.05, 0.4), h = range(rng, 0.12, 0.22);
        b.add("matte", rod(new Vector3(px, soil, pz), new Vector3(px + Math.cos(a) * Math.sin(t) * h, soil + Math.cos(t) * h, pz + Math.sin(a) * Math.sin(t) * h), 0.003, 4), "#5a4632");
      }
    }
  });
}

// ---- doormat ----------------------------------------------------------------

/** A coir mat rolled up and stood in the corner by the wall. */
function rolledMat(b: Batch, rng: Rng): void {
  const turns = 4.5, H = 0.6, r0 = 0.012, r1 = 0.065;
  const seed = Math.floor(rng() * 1000);
  const g = sheet(110, 6, (u, v) => {
    const th = u * turns * Math.PI * 2, r = r0 + (r1 - r0) * u;
    return new Vector3(Math.cos(th) * r, v * H, Math.sin(th) * r);
  }, (u, v) => new Color(u > 0.93 ? "#2a2724" : "#5b4631").multiplyScalar(0.8 + 0.35 * noise(u * 40, v * 6, seed) - 0.25 * (1 - v) ** 4));
  const lean = 0.15, lx = 0.21;
  b.add("matte", g, undefined, T(lx, ground(lx), 0, 0, 0, lean).multiply(new Matrix4().makeRotationY(rng() * 6)));
}

// ---- droplet map --------------------------------------------------------------

/** A tiling normal map of beads of rain and a few runs, for the vinyl. */
function dropletNormals(seed: number): CanvasTexture {
  const n = 256;
  const rng = mulberry(seed ^ 0x5eed);
  const hgt = new Float32Array(n * n);
  const bump = (cx: number, cy: number, r: number, amp: number) => {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) {
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const d2 = ((x - cx) ** 2 + (y - cy) ** 2) / (r * r);
        if (d2 >= 1) continue;
        const i = ((y + n) % n) * n + ((x + n) % n);
        hgt[i] = Math.max(hgt[i], amp * Math.pow(1 - d2, 0.6));
      }
    }
  };
  for (let i = 0; i < 520; i++) {
    const r = 1 + Math.pow(rng(), 3) * 5;
    bump(rng() * n, rng() * n, r, r * 0.6);
  }
  for (let i = 0; i < 9; i++) {
    let x = rng() * n, y = rng() * n;
    const len = 20 + rng() * 60;
    for (let t = 0; t < len; t++) {
      bump(x, y, 1.6, 0.9);
      y += 1;
      x += (rng() - 0.5) * 0.8;
    }
    bump(x, y, 3.5, 2.2);
  }
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(n, n);
  const at = (x: number, y: number) => hgt[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * 0.9, dy = (at(x, y - 1) - at(x, y + 1)) * 0.9;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * n + x) * 4;
      img.data[i] = ((dx / l) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((dy / l) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / l) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// ---- materials --------------------------------------------------------------

/** Surfaces facing up go glossy and a little darker: they hold a film of water. */
function wet(mat: MeshStandardMaterial, top: number, darken: number): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.wetTop = { value: top };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWetN;").replace(
      "#include <beginnormal_vertex>",
      `#include <beginnormal_vertex>
      {
        vec3 wn = objectNormal;
        #ifdef USE_INSTANCING
          wn = mat3(instanceMatrix) * wn;
        #endif
        vWetN = mat3(modelMatrix) * wn;
      }`,
    );
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vWetN;\nuniform float wetTop;").replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
      {
        float wetUp = smoothstep(0.35, 0.85, (gl_FrontFacing ? 1.0 : -1.0) * normalize(vWetN).y);
        roughnessFactor = mix(roughnessFactor, wetTop, wetUp);
        diffuseColor.rgb *= mix(1.0, ${darken.toFixed(3)}, wetUp);
      }`,
    );
  };
  mat.customProgramCacheKey = () => `rainy-wet-${top}-${darken}`;
}

function materials(seed: number): Record<Kind, Material> {
  const plastic = new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0, side: DoubleSide });
  wet(plastic, 0.1, 0.85);
  const metal = new MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.85, side: DoubleSide });
  wet(metal, 0.14, 0.95);
  const matte = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, side: DoubleSide });
  wet(matte, 0.24, 0.78);
  const glass = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04 });
  // Clear vinyl: see-through, glossy, beaded with rain. Plain alpha blending
  // rather than transmission, which would cost the scene a second pass.
  const vinyl = new MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.12,
    metalness: 0,
    transparent: true,
    opacity: 0.32,
    side: DoubleSide,
    depthWrite: false,
    normalMap: dropletNormals(seed),
    normalScale: new Vector2(0.7, 0.7),
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    ior: 1.5,
  });
  const water = new MeshStandardMaterial({ color: "#0a0d10", roughness: 0.03, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  return { vinyl, plastic, metal, matte, glass, water };
}

// ---- placement -------------------------------------------------------------

function build(seed: number): Batch {
  const rng = mulberry(seed);
  const b = new Batch();

  // Izakaya (left, z 1..-5): its door runs z -0.3..-3.7, the downpipe stands
  // at z 0.58; the stand goes between.
  b.begin(-1, 0.12);
  squareStand(b, 0.195, 0, rng, [vinylSpec(rng), vinylSpec(rng), vinylSpec(rng), vinylSpec(rng, range(rng, 0.22, 0.3)), darkSpec(rng, "#141416"), vinylSpec(rng)]);
  b.end();

  // Kissa (right, z -4..-11): door z -5.8..-9.2, the vending lot's box ends at -3.7.
  b.begin(1, -5.0);
  squareStand(b, 0.195, 0, rng, [vinylSpec(rng), vinylSpec(rng, range(rng, 0.2, 0.28)), darkSpec(rng, "#1b2335"), vinylSpec(rng), vinylSpec(rng)]);
  b.end();

  // Ramen (left, z -17..-22): a bucket stand between the downpipe (z -17.42)
  // and the door (from z -17.8).
  b.begin(-1, -17.63);
  roundStand(b, 0.19, 0, rng, [vinylSpec(rng), vinylSpec(rng, 0.24), vinylSpec(rng), darkSpec(rng, "#1f2a22")]);
  b.end();

  // Left, z 4.3: under the residential letterboxes (from y 0.95), past the pole.
  b.begin(-1, 4.3);
  forgottenUmbrella(b, 0.43, 0, rng);
  b.end();

  // Left, z -40.3..-42: residential frontage between the plant pots (to -39.5)
  // and the letterbox bank by the far pole (from -42.8).
  b.begin(-1, -41.15);
  coveredScooter(b, 0.42, rng);
  b.end();

  // Right, z -35.3..-37.2: shutters, between the parked bicycle and the downpipe.
  b.begin(1, -36.25);
  bikeRack(b, 0, rng);
  b.end();

  // Right, z -16.85..-17.75: beside the yakitori's own crates, short of its door.
  b.begin(1, -17.3);
  crateStack(b, rng);
  b.end();

  // Left, z -22.6..-23.2: between the downpipe and the parked bicycle.
  b.begin(-1, -22.9);
  cardboard(b, rng);
  b.end();

  // Right, z 0.95..2.25: the tobacconist's shutters.
  b.begin(1, 1.6);
  tarp(b, rng);
  b.end();

  // Right, z -14.25..-15.35: a residential frontage, past the letterboxes.
  b.begin(1, -14.8);
  potRow(b, rng);
  b.end();

  // Right, z 3.4: the shutters again, toward the start.
  b.begin(1, 3.4);
  rolledMat(b, rng);
  b.end();

  return b;
}

/** Rainy-night street props, world space: add the group at the origin. */
export function rainyProps(seed = 7): Group {
  const b = build(seed);
  const mats = materials(seed);
  const group = new Group();
  group.name = "rainy-props";
  for (const kind of KINDS) {
    const parts = b.parts.get(kind)!;
    if (!parts.length) continue;
    const geo = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!geo) continue;
    geo.computeBoundingSphere();
    const mesh = new Mesh(geo, mats[kind]);
    mesh.name = `rainy-${kind}`;
    mesh.castShadow = kind !== "vinyl" && kind !== "water";
    mesh.receiveShadow = true;
    if (kind === "vinyl") mesh.renderOrder = 3;
    group.add(mesh);
  }
  return group;
}

/** Ground footprints of the props, [minX, minZ, maxX, maxZ], one per prop
 * (three umbrella stands, the forgotten umbrella, the scooter, the bicycle
 * rack, the crates, the cardboard, the tarp, the pot step, the doormat). */
export function rainyPropColliders(seed = 7): Footprint[] {
  const b = build(seed);
  for (const parts of b.parts.values()) for (const p of parts) p.dispose();
  return b.boxes;
}
