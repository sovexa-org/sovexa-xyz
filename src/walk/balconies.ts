/** Life on the upper floors, above the lane: what people leave on their
 * balconies and in their windows on a wet night.
 *
 * On the covered balconies (the slab of the one above keeps the rain off)
 * damp laundry hangs from ceiling-hung poles: towels folded over the bar,
 * shirts on wire hangers, a square pinch hanger of socks and hand towels,
 * all drooping and darker towards their hems where the water gathers. On
 * the open top-floor balconies it has been brought in: an empty pole, a few
 * bare hangers, an empty pinch hanger. Rolled bamboo sudare blinds hang
 * under some slabs and hoods, one let half down; outdoor air-conditioner
 * units are hung from two balcony ceilings with their condensate hoses run
 * down to the floor drain; there are futon clips left on the railings (no
 * futons out in this weather), potted plants along the upstands and in rail
 * planters, a leaning broom, a covered washing machine, a storage box, a
 * couple of small satellite dishes. Under window hoods: a pinch hanger or a
 * towel on the security grille, pots of succulents on the sills.
 *
 * What street.ts already builds is left alone: its balcony slabs, railings,
 * partitions and laundry poles (facade.ts balcony), the sliding windows with
 * their grilles and hoods, the outdoor AC units with brackets and drain
 * hoses, the rooftop aerials and dishes, and the rooms behind the glass
 * (interior.ts: curtains, lace, blinds, dark windows, the television glow).
 * To know where those are, `upperFloorSurvey` replays street.ts's seeded
 * stream over LOTS exactly as buildStreet consumes it, so it must be kept in
 * step with the rand() calls in buildStreet's LOTS loop.
 *
 * Everything is modelled here and baked into world space, merged per
 * material: cloth, metal, plastic, matte. Four draw calls, no lights.
 * Cloth sways a little in the shader (`tickUpperFloorLife`) and glows
 * faintly where a lit room is behind it. Everything stays inside the
 * balcony volumes (0..1 m out from the wall) or within 0.5 m of the wall
 * under hoods, and above y = 3 m. */
import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  type ColorRepresentation,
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
  MeshStandardMaterial,
  Quaternion,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LOTS, STREET, type Lot } from "./layout";

/** Storey height, as in street.ts. */
const FLOOR = 3;

// ---- survey of street.ts ----------------------------------------------------

/** A window or balcony door of street.ts, in its lot's frame (x along the
 * facade, y up, z out of the wall). */
export interface WindowSite {
  f: number;
  i: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** A full-height balcony door rather than a window. */
  balc: boolean;
  /** The room's lamp colour, or null for a dark window; mode 0 warm with
   * curtains, 1 cool behind lace, 2 dark with a television (interior.ts). */
  lamp: string | null;
  mode: number;
  grille: boolean;
  hood: boolean;
  /** Concrete surround and sill (masonry, not a balcony door). */
  surround: boolean;
  /** The street.ts outdoor AC unit at this opening, if any (its base point). */
  ac: { x: number; y: number; z: number } | null;
}

export interface BalconySite {
  f: number;
  /** Floor line: the slab's underside; its top is y0 + 0.16. */
  y0: number;
  /** Slab width (L - 0.3) and unit count (partitions between). */
  w: number;
  units: number;
  /** Frosted panels rather than bars. */
  panels: boolean;
  /** The floor above has a balcony too, so its slab keeps the rain off. */
  covered: boolean;
  /** Per unit: street.ts's own laundry pole (centre, span), or null. */
  laundry: ({ ux: number; span: number } | null)[];
  /** x of street.ts's AC unit standing on this balcony. */
  acX: number | null;
}

export interface LotSite {
  lot: Lot;
  L: number;
  zc: number;
  balconies: BalconySite[];
  windows: WindowSite[];
}

function stream(seed: number) {
  let s = seed;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
}

const WARM = ["#ffbf73", "#ffbf73", "#ffcb8a"];
const COOL = ["#dbe8ff", "#eef0f2", "#f3efe6", "#e2f1e4"];

/** interior.ts roomWindow's choices for a seed: dark, or mode and lamp. */
function room(seed: number): { mode: number; lamp: string } | null {
  const rand = stream(seed * 7919 + 104729);
  const kind = rand();
  if (kind < 0.32) return null;
  const mode = kind < 0.55 ? 0 : kind < 0.8 ? 1 : 2;
  for (let k = 0; k < 5; k++) rand(); // shader seed, depth, wall, curtain, wall tint
  const cool = mode === 1 || (mode === 0 && rand() < 0.2);
  const pick = rand();
  const lamp = mode === 2 ? "#dbe8ff" : cool ? COOL[Math.floor(pick * COOL.length)] : WARM[Math.floor(pick * WARM.length)];
  return { mode, lamp };
}

/** Where street.ts put its balconies, windows and AC units: a replay of
 * buildStreet's seeded stream through the LOTS loop. */
export function upperFloorSurvey(): LotSite[] {
  const rand = stream(20261213);
  const out: LotSite[] = [];
  for (const lot of LOTS) {
    const L = lot.from - lot.to;
    const site: LotSite = { lot, L, zc: (lot.from + lot.to) / 2, balconies: [], windows: [] };
    out.push(site);
    // Water tank.
    if (rand() < 0.45) {
      rand();
      rand();
    }
    // facade.ts rooftop: railing, then a mast (position, height, dish).
    rand();
    if (rand() < 0.6) for (let k = 0; k < 4; k++) rand();
    const masonry = lot.facade !== "iron";
    const count = Math.max(1, Math.floor((L - 0.6) / 1.9));
    const balcFloors: BalconySite[] = [];
    for (let f = 1; f < lot.floors; f++) {
      const balc = lot.kind === "residential" && rand() < 0.6;
      let bal: BalconySite | null = null;
      if (balc) {
        // facade.ts balcony.
        const w = L - 0.3;
        bal = { f, y0: f * FLOOR, w, units: count, panels: rand() < 0.45, covered: false, laundry: [], acX: null };
        for (let u = 0; u < count; u++) {
          if (rand() < 0.4) {
            bal.laundry.push(null);
            continue;
          }
          const ux = -w / 2 + (w / count) * (u + 0.5);
          const span = Math.min(1.6, w / count - 0.3);
          const n = 1 + Math.floor(rand() * 4);
          for (let k = 0; k < n * 5; k++) rand();
          bal.laundry.push({ ux, span });
        }
        balcFloors.push(bal);
        site.balconies.push(bal);
      }
      for (let i = 0; i < count; i++) {
        const x = -L / 2 + (L / count) * (i + 0.5);
        const w = balc ? 1.5 : 1.2, h = balc ? 2.05 : 1.1;
        const y = balc ? f * FLOOR + 0.16 + h / 2 + 0.02 : f * FLOOR + 1.45;
        const r = room(Math.floor(rand() * 100000));
        const grille = !balc && (f === 1 ? rand() < 0.6 : rand() < 0.2);
        const hood = !balc && masonry && rand() < 0.45;
        if (r && rand() < 0.25) rand();
        let ac: WindowSite["ac"] = null;
        if (balc && i === count - 1) {
          ac = { x: x + w / 2 + 0.05 > L / 2 - 0.5 ? x - w / 2 - 0.3 : x + w / 2 + 0.35, y: f * FLOOR + 0.16, z: 0.45 };
          bal!.acX = ac.x;
        } else if (!balc && rand() < 0.35) {
          rand();
          ac = { x: x + (rand() - 0.5) * 0.4, y: f * FLOOR + 0.25, z: 0.3 };
        }
        site.windows.push({ f, i, x, y, w, h, balc, lamp: r?.lamp ?? null, mode: r?.mode ?? -1, grille, hood, surround: masonry && !balc, ac });
      }
    }
    for (const b of balcFloors) b.covered = balcFloors.some((o) => o.f === b.f + 1);
    // facade.ts services on residential lots, then the ground floor by kind.
    if (lot.kind === "residential") rand();
    if (lot.kind === "izakaya" || lot.kind === "yakitori") {
      // A sway phase for each of the two lanterns (the noren draw no numbers).
      rand();
      rand();
    } else if (lot.kind === "shutters") {
      const n = Math.max(1, Math.floor((L - 0.4) / 1.08));
      for (let k = 0; k <= n; k++) rand();
    } else if (lot.kind === "residential") {
      rand();
      rand();
    }
  }
  return out;
}

// ---- small tools ------------------------------------------------------------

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
const pickOf = <T>(rng: Rng, list: T[]): T => list[Math.floor(rng() * list.length)];
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const bell = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));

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

const T = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz, "YXZ")), new Vector3(1, 1, 1));
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** A cylinder from a to b. */
function rod(a: Vector3, b: Vector3, r: number, seg = 6): BufferGeometry {
  const d = new Vector3().subVectors(b, a);
  const g = new CylinderGeometry(r, r, d.length(), seg, 1, true);
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.clone().normalize());
  g.applyMatrix4(new Matrix4().compose(a.clone().addScaledVector(d, 0.5), q, new Vector3(1, 1, 1)));
  return g;
}

/** A box whose local y axis runs from a to b. */
function strut(a: Vector3, b: Vector3, w: number, d: number): BufferGeometry {
  const dir = new Vector3().subVectors(b, a);
  const g = new BoxGeometry(w, dir.length(), d);
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize());
  g.applyMatrix4(new Matrix4().compose(a.clone().addScaledVector(dir, 0.5), q, new Vector3(1, 1, 1)));
  return g;
}

const bent = (pts: Vector3[], r: number, seg = 12, radial = 5) => new TubeGeometry(new CatmullRomCurve3(pts, false, "catmullrom", 0.4), seg, r, radial, false);

/** A parametric surface over (u, v) in [0, 1]^2 with vertex colours. */
function sheet(nu: number, nv: number, f: (u: number, v: number) => Vector3, color: (u: number, v: number) => Color): BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv;
      const p = f(u, v);
      pos.push(p.x, p.y, p.z);
      uv.push(u, v);
      const c = color(u, v);
      col.push(c.r, c.g, c.b);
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
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Fabric gets darker and a touch more saturated towards the hem, where
 * the water it holds runs down to. */
const damp = (base: Color, d: number) => base.clone().multiplyScalar(0.8 - 0.24 * smooth(0.3, 1, d));

// ---- batching ---------------------------------------------------------------

type Kind = "cloth" | "metal" | "plastic" | "matte";
const KINDS: Kind[] = ["cloth", "metal", "plastic", "matte"];

/** Collects geometry per material in world space. Work happens in a lot's
 * frame (x along the facade, y up, z out of the wall). */
class Batch {
  parts = new Map<Kind, BufferGeometry[]>(KINDS.map((k) => [k, []]));
  frame = new Matrix4();
  /** Facade normal in world space. */
  normal = new Vector2();

  begin(side: -1 | 1, zc: number): void {
    this.frame.compose(new Vector3(side * STREET.half, 0, zc), new Quaternion().setFromEuler(new Euler(0, -side * Math.PI / 2, 0)), new Vector3(1, 1, 1));
    this.normal.set(-side, 0);
  }

  /** Add a geometry (taken over, not cloned). Without a colour the geometry
   * must carry vertex colours. Cloth takes a pivot height for its sway, a
   * phase, and the colour of the room light behind it. */
  add(kind: Kind, g: BufferGeometry, color?: ColorRepresentation, local?: Matrix4, cloth?: { top: number; phase: number; back: Color | null }): void {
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
    g.clearGroups();
    const m = this.frame.clone();
    if (local) m.multiply(local);
    g.applyMatrix4(m);
    if (kind === "cloth") {
      const pos = g.attributes.position;
      const sway = new Float32Array(n * 4), back = new Float32Array(n * 3);
      const top = cloth?.top ?? 0, phase = cloth?.phase ?? 0, lit = cloth?.back ?? null;
      for (let i = 0; i < n; i++) {
        const w = Math.min(1, Math.max(0, (top - pos.getY(i)) / 0.8));
        sway.set([this.normal.x, this.normal.y, w, phase], i * 4);
        if (lit) lit.toArray(back, i * 3);
      }
      g.setAttribute("sway", new Float32BufferAttribute(sway, 4));
      g.setAttribute("back", new Float32BufferAttribute(back, 3));
    }
    this.parts.get(kind)!.push(g);
  }
}

// ---- cloth ------------------------------------------------------------------

const TOWELS = ["#f2efe7", "#e8e2d2", "#a9c4dc", "#e7b9c0", "#b9c9a6", "#f0dca0", "#ffffff", "#c9c2d8"];
const SHIRTS = ["#f4f4f2", "#b8cde4", "#7c8794", "#2d3a52", "#e9e3d3", "#55704f", "#d9d2c5", "#9a3a34"];
const SMALLS = ["#ffffff", "#2b2d33", "#b8b4ac", "#e8c7cf", "#9bb4d6", "#3f5d8a", "#f1e7cf"];
const PEGS = ["#8fc1e8", "#f3a6b8", "#f5f2ea", "#a8d8a0", "#f2d36b"];

interface ClothCtx {
  rng: Rng;
  back: Color | null;
}

/** Something folded over a bar along x at (py, pz): a towel, a pair of
 * trousers. Front and back halves of different lengths, hems drooping. */
function overBar(b: Batch, c: ClothCtx, cx: number, py: number, pz: number, w: number, front: number, back: number, base: Color, stripe: Color | null, r = 0.018): void {
  const { rng } = c;
  const total = front + Math.PI * r + back;
  const seed = rng() * 100;
  const longest = Math.max(front, back);
  const g = sheet(
    8,
    24,
    (u, v) => {
      const s = v * total;
      let y: number, z: number, depth: number, side: number;
      if (s < front) {
        depth = front - s;
        y = py - depth;
        z = pz + r;
        side = 1;
      } else if (s < front + Math.PI * r) {
        const a = (s - front) / r;
        y = py + Math.sin(a) * r;
        z = pz + Math.cos(a) * r;
        depth = 0;
        side = Math.cos(a) >= 0 ? 1 : -1;
      } else {
        depth = s - front - Math.PI * r;
        y = py - depth;
        z = pz - r;
        side = -1;
      }
      const d = depth / longest;
      // Wet cloth clings and hangs straight: shallow folds, sides pulled in,
      // the corners a little lower than the middle of the hem.
      const fold = (noise(u * 4, depth * 3, seed) - 0.5) * 0.024 * Math.min(1, depth * 5);
      const x = cx + (u - 0.5) * w * (1 - 0.06 * d);
      y -= 0.014 * (1 - Math.sin(u * Math.PI)) * d;
      z += side * (fold + 0.012 * d);
      return V(x, y, z);
    },
    (u, v) => {
      const s = v * total;
      const depth = s < front ? front - s : s < front + Math.PI * r ? 0 : s - front - Math.PI * r;
      const len = s < front ? front : back;
      const t = depth / len;
      const col = stripe && t > 0.8 && t < 0.88 ? stripe : base;
      return damp(col, depth / longest).multiplyScalar(0.94 + 0.08 * noise(u * 6, v * 9, seed));
    },
  );
  b.add("cloth", g, undefined, undefined, { top: py, phase: rng() * 6.28, back: c.back });
  // Two pegs.
  for (const s of [-1, 1]) b.add("plastic", new BoxGeometry(0.012, 0.055, 0.03), pickOf(rng, PEGS), T(cx + s * w * 0.34, py + 0.005, pz));
}

/** A wire hanger hooked over a bar along x at (py, pz), its shoulders
 * w wide; returns the shoulder line height. */
function wireHanger(b: Batch, cx: number, py: number, pz: number, w = 0.38, tilt = 0): number {
  const sy = py - 0.15;
  const hook = bent([V(cx, py - 0.07, pz), V(cx, py - 0.01, pz + 0.004), V(cx, py + 0.022, pz + 0.008), V(cx, py + 0.02, pz - 0.018), V(cx, py - 0.005, pz - 0.022)], 0.0028, 10, 4);
  b.add("metal", hook, "#b9bcc0");
  const neck = V(cx, py - 0.07, pz);
  const l = V(cx - w / 2, sy - tilt, pz), r = V(cx + w / 2, sy + tilt, pz);
  b.add("metal", rod(neck, l, 0.0028, 4), "#b9bcc0");
  b.add("metal", rod(neck, r, 0.0028, 4), "#b9bcc0");
  b.add("metal", rod(l, r, 0.0028, 4), "#b9bcc0");
  return sy;
}

/** A T-shirt or blouse on a wire hanger. */
function shirt(b: Batch, c: ClothCtx, cx: number, py: number, pz: number, base: Color): void {
  const { rng } = c;
  const tilt = (rng() - 0.5) * 0.03;
  const sy = wireHanger(b, cx, py, pz, 0.38, tilt) + 0.012;
  const len = range(rng, 0.52, 0.68), seed = rng() * 100;
  for (const side of [1, -1]) {
    const g = sheet(
      10,
      14,
      (u, v) => {
        const t = u - 0.5;
        const W = v < 0.3 ? 0.58 - 0.14 * smooth(0, 0.3, v) : 0.44 - 0.03 * (v - 0.3);
        const x = cx + t * W;
        // Shoulders follow the hanger, the neck dips at the front.
        const top = sy - Math.abs(t) * 0.22 + t * tilt * 2 - (side > 0 ? 0.035 * bell(t, 0, 0.09) : 0.01 * bell(t, 0, 0.09));
        const y = top - v * len + 0.01 * (1 - Math.sin(u * Math.PI)) * v;
        const body = 0.032 * Math.sin(u * Math.PI) * smooth(0, 0.35, v) * (1 - 0.35 * v);
        const fold = (noise(u * 5, v * 4, seed) - 0.5) * 0.016 * v;
        return V(x, y, pz + side * (0.004 + body + fold));
      },
      (u, v) => damp(base, v).multiplyScalar(0.94 + 0.08 * noise(u * 7, v * 7, seed)),
    );
    b.add("cloth", g, undefined, undefined, { top: py, phase: rng() * 6.28, back: c.back });
  }
}

/** A square pinch hanger hooked on a bar: a plastic frame ringed with pegs,
 * holding socks and hand towels, or nothing at all. */
function pinchHanger(b: Batch, c: ClothCtx, cx: number, py: number, pz: number, fill: number, dz = 0): void {
  const { rng } = c;
  const frame = pickOf(rng, ["#e9eef2", "#9cc7e6", "#f0b9c8", "#d6d9dc"]);
  // Hook over the bar and a stem down to the frame (pushed out by dz when
  // it is hooked on a grille and rests against it).
  const fy = py - 0.12, fw = 0.42, fd = 0.26;
  const zc = pz + dz;
  b.add("plastic", bent([V(cx, py - 0.02, pz), V(cx, py - 0.005, pz + 0.004), V(cx, py + 0.024, pz + 0.006), V(cx, py + 0.02, pz - 0.02), V(cx, py - 0.004, pz - 0.024)], 0.0045, 10, 4), frame);
  b.add("plastic", rod(V(cx, py - 0.02, pz), V(cx, fy + 0.02, zc), 0.0045, 4), frame);
  b.add("plastic", new CylinderGeometry(0.01, 0.01, 0.03, 6), frame, T(cx, fy + 0.012, zc));
  for (const s of [-1, 1]) {
    b.add("plastic", new BoxGeometry(fw, 0.012, 0.012), frame, T(cx, fy, zc + s * fd / 2));
    b.add("plastic", new BoxGeometry(0.012, 0.012, fd), frame, T(cx + s * fw / 2, fy, zc));
  }
  b.add("plastic", new BoxGeometry(fw, 0.01, 0.01), frame, T(cx, fy, zc));
  b.add("plastic", new BoxGeometry(0.01, 0.01, fd), frame, T(cx, fy, zc));
  const pegs = 6;
  for (const s of [-1, 1]) {
    const pz2 = zc + s * fd / 2;
    for (let k = 0; k < pegs; k++) {
      const px = cx - fw / 2 + 0.035 + k * ((fw - 0.07) / (pegs - 1));
      b.add("plastic", new BoxGeometry(0.01, 0.04, 0.016), frame, T(px, fy - 0.026, pz2));
      if (rng() > fill) continue;
      const kind = rng();
      const col = new Color(pickOf(rng, SMALLS));
      const seed = rng() * 100;
      if (kind < 0.55) {
        // A sock: a narrow strip whose foot turns out at the bottom.
        const len = range(rng, 0.17, 0.26), wd = 0.075;
        const g = sheet(
          3,
          8,
          (u, v) => {
            const foot = smooth(0.62, 1, v);
            return V(px + (u - 0.5) * wd, fy - 0.045 - v * len + foot * 0.03, pz2 + s * (foot * 0.06 + 0.003));
          },
          (_u, v) => damp(col, v),
        );
        b.add("cloth", g, undefined, undefined, { top: fy, phase: rng() * 6.28, back: c.back });
      } else {
        // A hand towel or a small cloth.
        const len = range(rng, 0.16, 0.3), wd = range(rng, 0.14, 0.22);
        const g = sheet(
          4,
          8,
          (u, v) => V(px + (u - 0.5) * wd * (1 - 0.06 * v), fy - 0.045 - v * len - 0.008 * (1 - Math.sin(u * Math.PI)) * v, pz2 + s * (0.004 + (noise(u * 3, v * 3, seed) - 0.5) * 0.02 * v)),
          (u, v) => damp(col, v).multiplyScalar(0.95 + 0.07 * noise(u * 5, v * 5, seed)),
        );
        b.add("cloth", g, undefined, undefined, { top: fy, phase: rng() * 6.28, back: c.back });
        k++;
      }
    }
  }
}

/** A laundry pole along x from x0 to x1 at (py, pz), with end caps. */
function pole(b: Batch, x0: number, x1: number, py: number, pz: number, rng: Rng): void {
  const col = pickOf(rng, ["#9fb7c9", "#c8ccd0", "#a9b4a2"]);
  b.add("metal", rod(V(x0, py, pz), V(x1, py, pz), 0.015, 8), col);
  for (const x of [x0, x1]) b.add("plastic", new CylinderGeometry(0.017, 0.017, 0.03, 8), "#e9e6dd", T(x, py, pz, 0, 0, Math.PI / 2));
}

/** Hang a line of damp laundry along a pole. */
function laundryLine(b: Batch, c: ClothCtx, x0: number, x1: number, py: number, pz: number): void {
  const { rng } = c;
  let x = x0 + 0.06;
  while (x < x1 - 0.18) {
    const r = rng();
    if (r < 0.38) {
      const w = range(rng, 0.32, 0.6);
      if (x + w > x1 - 0.04) break;
      const front = range(rng, 0.22, 0.42);
      const stripe = rng() < 0.4 ? new Color(pickOf(rng, ["#c64f45", "#3f5d8a", "#f2f2ee", "#7c9b6b"])) : null;
      overBar(b, c, x + w / 2, py, pz, w, front, front * range(rng, 0.65, 0.95), new Color(pickOf(rng, TOWELS)), stripe);
      x += w + range(rng, 0.03, 0.1);
    } else if (r < 0.7) {
      if (x + 0.5 > x1) break;
      shirt(b, c, x + 0.25, py, pz, new Color(pickOf(rng, SHIRTS)));
      x += range(rng, 0.42, 0.55);
    } else if (r < 0.85) {
      if (x + 0.45 > x1) break;
      pinchHanger(b, c, x + 0.23, py, pz, range(rng, 0.35, 0.75));
      x += 0.5;
    } else {
      // Trousers folded over the bar, legs apart.
      if (x + 0.4 > x1) break;
      const col = new Color(pickOf(rng, ["#2c3a55", "#3b3e44", "#6b6252", "#1f2430"]));
      const front = range(rng, 0.42, 0.55);
      for (const s of [-1, 1]) overBar(b, c, x + 0.19 + s * 0.09, py, pz, 0.16, front, front * 0.8, col, null);
      x += 0.42;
    }
  }
}

// ---- balcony things ---------------------------------------------------------

/** A rolled bamboo sudare blind hung on two cords at y (the roll's centre). */
function rolledSudare(b: Batch, cx: number, w: number, y: number, z: number, hookY: number, rng: Rng): void {
  const r = 0.038;
  const col = new Color(pickOf(rng, ["#b49a68", "#a58a5a", "#c2a878"]));
  const roll = sheet(
    Math.max(6, Math.round(w * 30)),
    10,
    (u, v) => {
      const a = v * Math.PI * 2;
      return V(cx + (u - 0.5) * w, y + Math.sin(a) * r * (0.92 + 0.08 * noise(u * 12, 0, 3)), z + Math.cos(a) * r);
    },
    (u) => col.clone().multiplyScalar(0.62 + 0.18 * noise(u * w * 60, 1, 5)),
  );
  b.add("matte", roll);
  // Ends of the slats.
  for (const s of [-1, 1]) b.add("matte", new CylinderGeometry(r, r, 0.004, 10), col.clone().multiplyScalar(0.5), T(cx + s * w / 2, y, z, 0, 0, Math.PI / 2));
  // Cords looped under the roll, up to hooks.
  for (const s of [-1, 1]) {
    const x = cx + s * (w / 2 - 0.15);
    b.add("matte", bent([V(x, hookY, z), V(x, y + r + 0.01, z + r + 0.004), V(x, y, z + r + 0.006), V(x, y - r - 0.006, z), V(x, y, z - r - 0.006), V(x, y + r + 0.01, z - r - 0.004), V(x, hookY, z)], 0.0035, 20, 4), "#d8cfb8");
    b.add("metal", new BoxGeometry(0.02, 0.025, 0.02), "#6d7076", T(x, hookY - 0.012, z));
  }
}

/** A sudare let half down: a slatted panel hanging from a head rail. */
function loweredSudare(b: Batch, cx: number, w: number, top: number, drop: number, z: number, rng: Rng): void {
  const col = new Color(pickOf(rng, ["#b49a68", "#a88f5e"]));
  const seed = rng() * 100;
  const slats = Math.round(drop / 0.012);
  const g = sheet(
    6,
    Math.min(90, slats),
    (u, v) => V(cx + (u - 0.5) * w, top - v * drop, z + 0.025 * v * v + (noise(u * 3, v * 2, seed) - 0.5) * 0.012),
    (u, v) => col.clone().multiplyScalar(0.55 + 0.2 * noise(u * 2, v * slats * 0.5, seed) + 0.08 * ((Math.round(v * slats) & 1) ? 1 : -1)),
  );
  b.add("matte", g);
  b.add("matte", new BoxGeometry(w + 0.04, 0.03, 0.025), col.clone().multiplyScalar(0.45), T(cx, top, z));
  b.add("matte", new CylinderGeometry(0.012, 0.012, w, 8, 1, true), col.clone().multiplyScalar(0.5), T(cx, top - drop, z + 0.025, 0, 0, Math.PI / 2));
  for (const s of [-1, 1]) b.add("metal", new BoxGeometry(0.02, 0.03, 0.02), "#6d7076", T(cx + s * (w / 2 - 0.08), top + 0.025, z));
}

const POT = new LatheGeometry([new Vector2(0, 0), new Vector2(0.78, 0), new Vector2(0.86, 0.06), new Vector2(1, 0.88), new Vector2(1.06, 0.9), new Vector2(1.06, 1), new Vector2(0.96, 1)], 12);
const POTS = ["#a5573a", "#8a4a32", "#e9e5dc", "#3c3f44", "#6f7a6a", "#b8b0a2"];
const GREENS = ["#3f6a35", "#4e7a3c", "#2f5530", "#5e8a46", "#466c4a"];

function pot(b: Batch, x: number, y: number, z: number, r: number, h: number, rng: Rng): number {
  const g = POT.clone().scale(r, h, r);
  b.add("plastic", g, pickOf(rng, POTS), T(x, y, z));
  b.add("matte", new CylinderGeometry(r * 0.94, r * 0.94, 0.01, 10), "#2e241c", T(x, y + h * 0.93, z));
  return y + h * 0.93;
}

/** A lumpy ball of foliage. */
function blob(b: Batch, x: number, y: number, z: number, r: number, rng: Rng, color?: string): void {
  let g: BufferGeometry = new IcosahedronGeometry(1, 1);
  g.deleteAttribute("normal");
  g.deleteAttribute("uv");
  g = mergeVertices(g);
  const pos = g.attributes.position, seed = rng() * 100;
  const base = new Color(color ?? pickOf(rng, GREENS));
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const p = new Vector3().fromBufferAttribute(pos, i);
    const k = 0.75 + 0.45 * noise(p.x * 2.3 + 5, p.y * 2.3 + p.z * 1.7, seed);
    pos.setXYZ(i, p.x * r * k, p.y * r * k * 0.85, p.z * r * k);
    base.clone().multiplyScalar(0.55 + 0.35 * (p.y * 0.5 + 0.5) + 0.15 * noise(p.x * 4, p.z * 4, seed)).toArray(col, i * 3);
  }
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  b.add("matte", g, undefined, T(x, y + r * 0.7, z, 0, rng() * 6, 0));
}

/** An oval leaf at p, pointing along dir. */
function leaf(b: Batch, p: Vector3, dir: Vector3, len: number, wid: number, col: Color): void {
  const d = dir.clone().normalize();
  const side = new Vector3(0, 1, 0).cross(d);
  if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
  side.normalize();
  const up = new Vector3().crossVectors(d, side);
  const g = sheet(
    2,
    4,
    (u, v) => {
      const w = Math.sin(v * Math.PI) * wid * (u - 0.5);
      const droop = -0.25 * len * v * v;
      return p.clone().addScaledVector(d, v * len).addScaledVector(side, w).addScaledVector(up, droop + Math.abs(u - 0.5) * wid * 0.2);
    },
    (_u, v) => col.clone().multiplyScalar(0.75 + 0.3 * v),
  );
  b.add("matte", g);
}

/** A tall leafy house plant put out for the rain, its top above the railing. */
function tallPlant(b: Batch, x: number, y: number, z: number, rng: Rng): void {
  const soil = pot(b, x, y, z, 0.15, 0.3, rng);
  const hgt = range(rng, 0.85, 1.15);
  const col = new Color(pickOf(rng, GREENS));
  const stems = 2 + Math.floor(rng() * 2);
  for (let s = 0; s < stems; s++) {
    const lean = V((rng() - 0.5) * 0.25, 1, -rng() * 0.12).normalize();
    const base = V(x + (rng() - 0.5) * 0.06, soil, z + (rng() - 0.5) * 0.06);
    const sh = hgt * range(rng, 0.75, 1);
    const tip = base.clone().addScaledVector(lean, sh);
    b.add("matte", rod(base, tip, 0.008, 4), "#5a4a36");
    const n = 7 + Math.floor(rng() * 5);
    for (let k = 0; k < n; k++) {
      const t = 0.35 + 0.65 * (k / n);
      const at = base.clone().lerp(tip, t);
      const a = rng() * Math.PI * 2;
      leaf(b, at, V(Math.cos(a), 0.6 + rng() * 0.5, Math.sin(a)), range(rng, 0.12, 0.2), range(rng, 0.06, 0.09), col.clone().multiplyScalar(0.8 + rng() * 0.4));
    }
  }
}

/** A medium pot with a bushy plant (herbs, a geranium) or spiky blades. */
function smallPlant(b: Batch, x: number, y: number, z: number, rng: Rng): void {
  const r = range(rng, 0.09, 0.14);
  const soil = pot(b, x, y, z, r, r * 1.7, rng);
  const kind = rng();
  if (kind < 0.45) {
    blob(b, x, soil, z, r * 1.5, rng);
    if (rng() < 0.5) for (let k = 0; k < 5; k++) blob(b, x + (rng() - 0.5) * r * 2, soil + r * 1.4 + rng() * r, z + (rng() - 0.5) * r * 2, 0.018, rng, "#c43a3f");
  } else if (kind < 0.8) {
    const col = new Color(pickOf(rng, GREENS));
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + rng();
      leaf(b, V(x, soil, z), V(Math.cos(a) * 0.25, 1, Math.sin(a) * 0.25), range(rng, 0.25, 0.45), 0.04, col.clone().multiplyScalar(0.8 + rng() * 0.4));
    }
  } else {
    // Given up on: dry brown stalks.
    for (let k = 0; k < 7; k++) {
      const a = rng() * Math.PI * 2;
      b.add("matte", rod(V(x, soil, z), V(x + Math.cos(a) * 0.08, soil + range(rng, 0.2, 0.4), z + Math.sin(a) * 0.08), 0.004, 3), "#6e5a3c");
    }
  }
}

/** Futon clips left on the railing: big plastic pegs straddling the top rail. */
function futonClips(b: Batch, x0: number, n: number, top: number, rng: Rng): void {
  const col = pickOf(rng, ["#9cc7e6", "#f3a6b8", "#f0efe8", "#b9d9a8"]);
  for (let k = 0; k < n; k++) {
    const x = x0 + k * range(rng, 0.3, 0.42);
    const apex = V(x, top + 0.075, 0.95);
    for (const s of [-1, 1]) {
      const foot = V(x, top - 0.13, 0.95 + s * 0.06);
      b.add("plastic", strut(apex, foot, 0.04, 0.012), col);
    }
    b.add("metal", new CylinderGeometry(0.008, 0.008, 0.05, 6), "#9a9ea4", T(x, top + 0.07, 0.95, 0, 0, Math.PI / 2));
  }
}

/** A plastic broom leaning in the corner against the upstand. */
function broom(b: Batch, x: number, floor: number, rng: Rng): void {
  const base = V(x, floor + 0.04, 0.6);
  const top = V(x + (rng() - 0.5) * 0.15, floor + 1.15, 0.87);
  const dir = new Vector3().subVectors(top, base).normalize();
  b.add("metal", rod(base, top, 0.012, 6), pickOf(rng, ["#3f7f5a", "#c24a3a", "#3c5f9c"]));
  b.add("plastic", new CylinderGeometry(0.016, 0.016, 0.03, 6), "#e8e3d6", new Matrix4().compose(top, new Quaternion().setFromUnitVectors(V(0, 1, 0), dir), V(1, 1, 1)));
  const q = new Quaternion().setFromUnitVectors(V(0, 1, 0), dir);
  const head = new Matrix4().compose(base.clone().addScaledVector(dir, 0.06), q, V(1, 1, 1));
  b.add("plastic", new BoxGeometry(0.26, 0.04, 0.05), "#d9d2c3", head);
  b.add("matte", new BoxGeometry(0.25, 0.09, 0.04).translate(0, -0.06, 0), "#8b6f4a", head);
}

/** A twin-tub-sized washing machine on its tray, under a grey cover. */
function washer(b: Batch, x: number, floor: number, tapX: number, rng: Rng): void {
  const z = 0.4;
  b.add("plastic", new BoxGeometry(0.66, 0.06, 0.62), "#e4e2dc", T(x, floor + 0.03, z));
  b.add("plastic", new BoxGeometry(0.56, 0.5, 0.54), "#ecebe6", T(x, floor + 0.31, z));
  // The cover: a little loose, draped over the top two-thirds.
  b.add("matte", new BoxGeometry(0.59, 0.58, 0.57), pickOf(rng, ["#8f959a", "#b0b4b6", "#6f7b86"]), T(x, floor + 0.82, z, 0, (rng() - 0.5) * 0.04, 0));
  b.add("matte", new BoxGeometry(0.6, 0.06, 0.58), "#5e6468", T(x, floor + 0.56, z));
  // Supply hose from a tap on the wall.
  b.add("metal", new BoxGeometry(0.05, 0.08, 0.08), "#c9ccd0", T(tapX, floor + 1.25, 0.04));
  b.add("matte", bent([V(tapX, floor + 1.21, 0.08), V(tapX, floor + 1.12, 0.14), V((tapX + x) / 2, floor + 1.0, 0.2), V(x, floor + 0.9, 0.22)], 0.01, 10, 5), "#c9ccd0");
}

function storageBox(b: Batch, x: number, floor: number, rng: Rng): void {
  const lid = pickOf(rng, ["#6c8fb0", "#d9d6cf", "#7f9a77"]);
  b.add("plastic", new BoxGeometry(0.62, 0.34, 0.36), "#c9c7c0", T(x, floor + 0.17, 0.7));
  b.add("plastic", new BoxGeometry(0.64, 0.04, 0.38), lid, T(x, floor + 0.36, 0.7));
}

/** A long planter hooked on the inside of the railing. */
function railPlanter(b: Batch, x: number, top: number, rng: Rng): void {
  const w = range(rng, 0.5, 0.65);
  b.add("plastic", new BoxGeometry(w, 0.15, 0.17), pickOf(rng, ["#8a4a32", "#e6e3da", "#4a4f55"]), T(x, top - 0.1, 0.83));
  for (const s of [-1, 1]) b.add("metal", new BoxGeometry(0.03, 0.05, 0.16), "#3b3e44", T(x + s * w * 0.35, top + 0.01, 0.9));
  const n = Math.max(2, Math.round(w / 0.16));
  for (let k = 0; k < n; k++) {
    const bx = x - w / 2 + (k + 0.5) * (w / n);
    blob(b, bx, top - 0.04, 0.83 + (rng() - 0.5) * 0.04, range(rng, 0.06, 0.09), rng);
    if (rng() < 0.45) for (let j = 0; j < 3; j++) blob(b, bx + (rng() - 0.5) * 0.1, top + 0.05 + rng() * 0.04, 0.82 + (rng() - 0.5) * 0.06, 0.016, rng, pickOf(rng, ["#d4404a", "#f2f0ea", "#e88cb0"]));
  }
}

const DISH = new LatheGeometry(Array.from({ length: 9 }, (_, i) => new Vector2((0.2 * i) / 8, ((0.2 * i) / 8) ** 2 / (4 * 0.17))), 20);

/** A small dish pointing out and up, at centre c; returns nothing. */
function dish(b: Batch, c: Vector3, yaw: number, rng: Rng): void {
  const el = range(rng, 0.45, 0.65);
  const dir = V(Math.sin(yaw) * Math.cos(el), Math.sin(el), Math.cos(yaw) * Math.cos(el));
  const q = new Quaternion().setFromUnitVectors(V(0, 1, 0), dir);
  // The lathe's vertex is at its origin; shift so the rim plane sits at c.
  const depth = 0.2 ** 2 / (4 * 0.17);
  const vertex = c.clone().addScaledVector(dir, -depth);
  b.add("plastic", DISH.clone(), "#e6e5e0", new Matrix4().compose(vertex, q, V(1, 1, 1)));
  const focus = vertex.clone().addScaledVector(dir, 0.17);
  const down = new Vector3(0, -1, 0).projectOnPlane(dir).normalize();
  const rim = c.clone().addScaledVector(down, 0.19);
  b.add("metal", rod(rim, focus, 0.007, 5), "#bfc2c6");
  b.add("plastic", new BoxGeometry(0.05, 0.05, 0.09), "#d8d6cf", new Matrix4().compose(focus, q.clone().multiply(new Quaternion().setFromEuler(new Euler(Math.PI / 2, 0, 0))), V(1, 1, 1)));
  b.add("matte", rod(focus, rim.clone().addScaledVector(down, 0.05), 0.004, 4), "#141414");
}

/** An outdoor AC unit hung from the balcony ceiling on threaded rods, its
 * refrigerant duct into the wall and condensate hose down to the floor. */
function hungAircon(b: Batch, x: number, ceil: number, floor: number, toward: 1 | -1, hoseX: number, rng: Rng): void {
  const bw = 0.66, bh = 0.46, bd = 0.25, z = 0.5;
  const top = ceil - 0.12, cy = top - bh / 2;
  const body = pickOf(rng, ["#e8e4d8", "#dcd9cf", "#d2d0c6"]);
  b.add("plastic", new BoxGeometry(bw, bh, bd), body, T(x, cy, z));
  // Fan grille on the street side.
  b.add("plastic", new CylinderGeometry(0.17, 0.17, 0.01, 18), "#2a2c30", T(x - 0.07, cy, z + bd / 2 + 0.002, Math.PI / 2, 0, 0));
  for (let k = -3; k <= 3; k++) b.add("metal", new BoxGeometry(0.36, 0.006, 0.008), "#c3c5c8", T(x - 0.07, cy + k * 0.045, z + bd / 2 + 0.01));
  b.add("plastic", new BoxGeometry(0.1, 0.16, 0.006), "#bcb8ac", T(x + 0.24, cy - 0.06, z + bd / 2 + 0.004));
  // Hanger frame.
  for (const s of [-1, 1]) {
    for (const dz of [-bd / 2 - 0.03, bd / 2 + 0.03]) b.add("metal", rod(V(x + s * (bw / 2 - 0.05), ceil, z + dz), V(x + s * (bw / 2 - 0.05), top - bh - 0.04, z + dz), 0.006, 5), "#4a4d52");
    b.add("metal", new BoxGeometry(0.035, 0.035, bd + 0.1), "#2d2f33", T(x + s * (bw / 2 - 0.05), top - bh - 0.02, z));
  }
  b.add("metal", new BoxGeometry(bw + 0.04, 0.03, 0.04), "#2d2f33", T(x, top - bh - 0.04, z - bd / 2 - 0.03));
  b.add("metal", new BoxGeometry(bw + 0.04, 0.03, 0.04), "#2d2f33", T(x, top - bh - 0.04, z + bd / 2 + 0.03));
  // Refrigerant duct from the side, back to the wall and in.
  const dx = x + toward * (bw / 2 + 0.06), dy = cy + 0.08;
  b.add("plastic", new BoxGeometry(0.1, 0.08, 0.08), "#e4ddc8", T(x + toward * (bw / 2 + 0.02), dy, z));
  b.add("plastic", new BoxGeometry(0.08, 0.08, z), "#e4ddc8", T(dx, dy, z / 2));
  b.add("plastic", new BoxGeometry(0.12, 0.12, 0.03), "#e4ddc8", T(dx, dy, 0.015));
  // Condensate hose: out of the base, down to the drain in the corner.
  const start = V(x + toward * 0.22, top - bh - 0.01, z + 0.05);
  const end = V(hoseX, floor + 0.02, 0.84);
  const mid = V((start.x + end.x) / 2, (start.y + end.y) / 2 + 0.05, 0.8);
  b.add("matte", bent([start, V(start.x, start.y - 0.18, z + 0.12), mid, V(end.x, end.y + 0.35, 0.86), end], 0.009, 24, 5), "#3a3d40");
}

// ---- placement --------------------------------------------------------------

interface Budget {
  washers: number;
  dishes: number;
  hung: number;
  lowered: number;
}

/** Room light that shows through cloth hung in front of a lit door. */
function backlight(win: WindowSite | undefined): Color | null {
  if (!win?.lamp) return null;
  if (win.mode === 2) return new Color("#5f7dff").multiplyScalar(0.05);
  return new Color(win.lamp).multiplyScalar(win.mode === 0 ? 0.2 : 0.14);
}

function balconyLife(b: Batch, rng: Rng, site: LotSite, bal: BalconySite, budget: Budget): void {
  const { w, units, y0 } = bal;
  const unitW = w / units;
  const floor = y0 + 0.16, top = y0 + 1.12, ceil = y0 + FLOOR;
  for (let u = 0; u < units; u++) {
    const ux = -w / 2 + unitW * (u + 0.5);
    const lo = ux - unitW / 2 + 0.12, hi = ux + unitW / 2 - 0.12;
    const door = site.windows.find((o) => o.f === bal.f && o.i === u);
    const cloth: ClothCtx = { rng, back: backlight(door) };
    const existing = bal.laundry[u];
    const acHere = bal.acX !== null && bal.acX > lo - 0.1 && bal.acX < hi + 0.1;
    // Floor-level spots still free: left and right corners, and the upstand run.
    const blocked: [number, number][] = [];
    if (acHere) blocked.push([bal.acX! - 0.42, bal.acX! + 0.42]);
    const free = (a: number, c: number) => a >= lo - 0.02 && c <= hi + 0.02 && !blocked.some(([p, q]) => a < q && c > p);
    const take = (a: number, c: number) => blocked.push([a, c]);
    let hungHere = false;
    /** Things standing on the top rail, by x. */
    const rail: number[] = [];

    // ---- overhead ----
    if (!existing) {
      if (bal.covered) {
        const r = rng();
        if (budget.hung > 0 && r < 0.4 && !acHere) {
          budget.hung--;
          hungHere = true;
          const toward: 1 | -1 = rng() < 0.5 ? -1 : 1;
          const ax = toward < 0 ? lo + 0.4 : hi - 0.4;
          const hoseX = toward < 0 ? lo + 0.05 : hi - 0.05;
          hungAircon(b, ax, ceil, floor, toward, hoseX, rng);
          take(hoseX - 0.12, hoseX + 0.12);
        } else if (r < 0.85) {
          // Ceiling-hung pole, laundry damp but dry enough under the slab.
          const span = Math.min(1.7, hi - lo);
          const x0 = ux - span / 2, x1 = ux + span / 2;
          const py = ceil - 0.42, pz = 0.6;
          for (const x of [x0 + 0.1, x1 - 0.1]) {
            b.add("metal", rod(V(x, ceil, pz), V(x, py - 0.01, pz), 0.008, 6), "#c9ccd0");
            b.add("metal", new BoxGeometry(0.05, 0.012, 0.05), "#c9ccd0", T(x, ceil - 0.006, pz));
          }
          pole(b, x0, x1, py, pz, rng);
          laundryLine(b, cloth, x0, x1, py, pz);
        } else if (budget.lowered > 0) {
          budget.lowered--;
          loweredSudare(b, ux, Math.min(1.6, hi - lo), ceil - 0.05, range(rng, 0.7, 0.95), 0.86, rng);
        } else {
          rolledSudare(b, ux, Math.min(1.7, hi - lo), ceil - 0.08, 0.88, ceil, rng);
        }
      } else if (rng() < 0.75) {
        // Out in the rain: an empty pole on rail-mounted arms, everything
        // brought in but a few bare hangers and an empty pinch hanger.
        const span = Math.min(1.6, hi - lo);
        const x0 = ux - span / 2, x1 = ux + span / 2;
        const py = top + 0.6, pz = 0.8;
        for (const x of [x0 + 0.08, x1 - 0.08]) {
          rail.push(x);
          b.add("metal", rod(V(x, top + 0.02, 0.94), V(x, top + 0.52, 0.94), 0.011, 6), "#b7bcc2");
          b.add("metal", rod(V(x, top + 0.52, 0.94), V(x, py - 0.005, pz), 0.009, 6), "#b7bcc2");
          b.add("metal", new BoxGeometry(0.05, 0.06, 0.1), "#8b9096", T(x, top + 0.01, 0.95));
        }
        pole(b, x0, x1, py, pz, rng);
        const n = Math.floor(rng() * 4);
        const hx = rng() < 0.5 ? x0 + 0.2 : x1 - 0.3;
        for (let k = 0; k < n; k++) wireHanger(b, hx + k * 0.035, py, pz, 0.38, (rng() - 0.5) * 0.04);
        if (rng() < 0.6) pinchHanger(b, cloth, rng() < 0.5 ? x0 + 0.45 : x1 - 0.45, py, pz, rng() < 0.3 ? 0.12 : 0);
      }
    } else if (bal.covered && rng() < 0.3) {
      rolledSudare(b, ux, Math.min(1.7, hi - lo), ceil - 0.08, 0.88, ceil, rng);
    }

    // ---- railing ----
    if (existing) for (const sx of [-1, 1]) rail.push(existing.ux + sx * (existing.span / 2 - 0.05));
    if (budget.dishes > 0 && (u === 0 || u === units - 1) && !hungHere && rng() < 0.4) {
      const dx = u === 0 ? lo + 0.15 : hi - 0.15;
      if (rail.every((r) => Math.abs(r - dx) > 0.3)) {
        budget.dishes--;
        rail.push(dx);
        b.add("metal", rod(V(dx, top - 0.3, 0.86), V(dx, top + 0.34, 0.86), 0.016, 8), "#9a9ea4");
        for (const y of [top - 0.02, top - 0.25]) b.add("metal", new BoxGeometry(0.06, 0.04, 0.12), "#5a5e64", T(dx, y, 0.9));
        dish(b, V(dx + (u === 0 ? 0.05 : -0.05), top + 0.4, 0.8), (u === 0 ? 1 : -1) * range(rng, 0.25, 0.5), rng);
      }
    }
    if (rng() < 0.22) {
      // Futon clips, each one clear of whatever else is on the rail.
      let x = rng() < 0.5 ? lo + 0.12 : ux - 0.2;
      const n = 2 + Math.floor(rng() * 2);
      for (let k = 0; k < n && x < hi - 0.05; k++) {
        if (rail.every((r) => Math.abs(r - x) > 0.08)) {
          futonClips(b, x, 1, top, rng);
          rail.push(x);
        }
        x += range(rng, 0.3, 0.42);
      }
    } else if (rng() < 0.25) {
      const px = ux + (rng() - 0.5) * Math.max(0, unitW - 1.0) * 0.5;
      if (rail.every((r) => Math.abs(r - px) > 0.4)) railPlanter(b, px, top, rng);
    }

    // ---- floor ----
    const corner = (s: -1 | 1) => (s < 0 ? lo + 0.05 : hi - 0.05);
    if (budget.washers > 0 && rng() < 0.22) {
      const s: -1 | 1 = rng() < 0.5 ? -1 : 1;
      const wx = corner(s) - s * 0.3;
      if (free(wx - 0.35, wx + 0.35)) {
        budget.washers--;
        washer(b, wx, floor, corner(s), rng);
        take(wx - 0.35, wx + 0.35);
      }
    }
    if (rng() < 0.3) {
      const s: -1 | 1 = rng() < 0.5 ? -1 : 1;
      const bx = corner(s) - s * 0.04;
      if (free(bx - 0.18, bx + 0.18)) {
        broom(b, bx, floor, rng);
        take(bx - 0.18, bx + 0.18);
      }
    }
    if (rng() < 0.65) {
      // Pots along the upstand: one tall one that shows over the rail and a
      // few smaller.
      let x = rng() < 0.5 ? lo + 0.2 : ux - 0.1;
      const n = 1 + Math.floor(rng() * 3);
      for (let k = 0; k < n && x < hi - 0.15; k++) {
        if (free(x - 0.17, x + 0.17)) {
          if (k === 0 && rng() < 0.7) tallPlant(b, x, floor, 0.72, rng);
          else smallPlant(b, x, floor, 0.75, rng);
          take(x - 0.17, x + 0.17);
        }
        x += range(rng, 0.3, 0.42);
      }
    }
    if (rng() < 0.18) {
      const x = ux + (rng() - 0.5) * 0.4;
      if (free(x - 0.33, x + 0.33)) {
        storageBox(b, x, floor, rng);
        take(x - 0.33, x + 0.33);
      }
    }
  }
}

function windowLife(b: Batch, rng: Rng, site: LotSite, win: WindowSite, budget: Budget): void {
  const { lot, L } = site;
  const { x, y, w, h } = win;
  // Clear of the projecting sign, the piers and the shutter lot's roller window.
  const edge = lot.sign && lot.kind !== "gallery" ? L / 2 - 0.85 : L / 2 - 0.4;
  if (x + w / 2 + 0.25 > edge || x - w / 2 - 0.25 < -L / 2 + 0.4) return;
  if (lot.kind === "shutters" && lot.floors > 2 && win.f === 1 && Math.abs(x - (-L / 2 + 1.4)) < 1.4) return;
  const cloth: ClothCtx = { rng, back: null };
  const gtop = y + (h + 0.1) / 2;
  if (win.grille) {
    const r = rng();
    if (r < (win.hood ? 0.45 : 0.2)) pinchHanger(b, cloth, x + (rng() - 0.5) * (w - 0.5), gtop + 0.02, 0.17, range(rng, 0.3, 0.7), 0.16);
    else if (r < (win.hood ? 0.65 : 0.32)) {
      const tw = range(rng, 0.3, 0.45);
      overBar(b, cloth, x + (rng() - 0.5) * (w - tw - 0.1), gtop, 0.17, tw, range(rng, 0.22, 0.34), range(rng, 0.18, 0.26), new Color(pickOf(rng, TOWELS)), null, 0.025);
    }
    return;
  }
  if (win.hood) {
    const hy = y + h / 2 + 0.15;
    if (budget.lowered > 0 && rng() < 0.12) {
      budget.lowered--;
      loweredSudare(b, x, w + 0.1, hy + 0.03, range(rng, 0.5, 0.75), 0.28, rng);
      return;
    }
    if (rng() < 0.22) {
      rolledSudare(b, x, w + 0.1, hy, 0.28, y + h / 2 + 0.225, rng);
      return;
    }
  }
  if (win.surround && rng() < 0.3) {
    // Pots on the sill (its top is at the window's foot).
    const sy = y - h / 2;
    const n = 1 + Math.floor(rng() * 3);
    let px = x - w / 2 + 0.1 + rng() * 0.2;
    for (let k = 0; k < n && px < x + w / 2 + 0.05; k++) {
      const r = range(rng, 0.045, 0.065);
      const soil = pot(b, px, sy, 0.15, r, r * 1.5, rng);
      if (rng() < 0.6) blob(b, px, soil, 0.15, r * 1.1, rng, pickOf(rng, ["#5d7f4a", "#7f9a63", "#4f6d5a"]));
      else for (let j = 0; j < 5; j++) leaf(b, V(px, soil, 0.15), V((rng() - 0.5) * 0.6, 1, (rng() - 0.5) * 0.6), range(rng, 0.08, 0.14), 0.03, new Color(pickOf(rng, GREENS)));
      px += range(rng, 0.16, 0.26);
    }
    return;
  }
  if (budget.dishes > 0 && lot.kind !== "residential" && !win.ac && rng() < 0.25) {
    // A dish on a wall bracket beside the window.
    const s = x > 0 ? -1 : 1;
    const dx = x + s * (w / 2 + 0.4);
    if (dx < -L / 2 + 0.8 || dx > edge - 0.2) return;
    budget.dishes--;
    b.add("metal", new BoxGeometry(0.12, 0.2, 0.02), "#5a5e64", T(dx, y, 0.01));
    b.add("metal", rod(V(dx, y, 0.02), V(dx, y, 0.3), 0.016, 8), "#9a9ea4");
    b.add("metal", rod(V(dx, y - 0.12, 0.02), V(dx, y - 0.01, 0.25), 0.008, 5), "#9a9ea4");
    dish(b, V(dx, y + 0.08, 0.36), s * range(rng, 0.2, 0.45), rng);
  }
}

function build(seed: number): Batch {
  const rng = mulberry(seed);
  const b = new Batch();
  const budget: Budget = { washers: 2, dishes: 2, hung: 2, lowered: 2 };
  for (const site of upperFloorSurvey()) {
    b.begin(site.lot.side, site.zc);
    for (const bal of site.balconies) balconyLife(b, rng, site, bal, budget);
    for (const win of site.windows) if (!win.balc) windowLife(b, rng, site, win, budget);
  }
  return b;
}

// ---- materials --------------------------------------------------------------

const time = { value: 0 };

/** Surfaces facing up go glossy and a little darker: they hold a film of water. */
function wet(mat: MeshStandardMaterial, top: number, darken: number): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.wetTop = { value: top };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWetN;").replace(
      "#include <beginnormal_vertex>",
      `#include <beginnormal_vertex>
      vWetN = mat3(modelMatrix) * objectNormal;`,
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
  mat.customProgramCacheKey = () => `upper-wet-${top}-${darken}`;
}

/** Damp cloth: a slow sway weighted towards the hem, and the room light
 * behind it showing through. */
function clothMaterial(): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 sway;\nattribute vec3 back;\nvarying vec3 vBack;\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        {
          float k = sway.z * sway.z;
          float a = sin(uTime * 1.1 + sway.w) * 0.6 + sin(uTime * 2.3 + sway.w * 1.7) * 0.4;
          float c = sin(uTime * 0.7 + sway.w * 0.5);
          vec2 n = sway.xy;
          transformed.xz += (n * a * 0.018 + vec2(-n.y, n.x) * c * 0.008) * k;
          vBack = back;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBack;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vBack * diffuseColor.rgb;");
  };
  mat.customProgramCacheKey = () => "upper-cloth";
  return mat;
}

function materials(): Record<Kind, Material> {
  const metal = new MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.8, side: DoubleSide });
  wet(metal, 0.14, 0.95);
  const plastic = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0, side: DoubleSide });
  wet(plastic, 0.1, 0.85);
  const matte = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: DoubleSide });
  wet(matte, 0.25, 0.75);
  return { cloth: clothMaterial(), metal, plastic, matte };
}

// ---- entry points -----------------------------------------------------------

/** Upper-floor balcony and window life, in world space: add the group at
 * the origin. Four meshes (cloth, metal, plastic, matte), no lights. */
export function upperFloorLife(seed = 11): Group {
  const b = build(seed);
  const mats = materials();
  const group = new Group();
  group.name = "upper-floor-life";
  for (const kind of KINDS) {
    const parts = b.parts.get(kind)!;
    if (!parts.length) continue;
    const geo = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!geo) continue;
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    const mesh = new Mesh(geo, mats[kind]);
    mesh.name = `upper-${kind}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** Advance the cloth sway; t in seconds. */
export function tickUpperFloorLife(t: number): void {
  time.value = t;
}
