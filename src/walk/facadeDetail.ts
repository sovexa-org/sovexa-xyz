/** Secondary detail on the upper facades: the plumbing, wiring and patched-on
 * hardware that real Tokyo mid-rise backstreet buildings carry above their
 * shopfronts.
 *
 * - Roofline: an aluminium parapet coping cap with lapped joint covers over
 *   street.ts's coping, rust weeping down from its joints, and below it a
 *   concrete cornice band (plaster and tile buildings) or a steel flashing
 *   band (timber and corrugated iron).
 * - Rainwater: a second downpipe from a rain head (集水器) with clamps on
 *   stand-off brackets, ending in a shoe over the shop canopy or the
 *   entrance canopy; on buildings with nothing below to catch it, a
 *   horizontal run (横引き樋) under the cornice to street.ts's own downpipe.
 * - Gas and hot water: 給湯器 water heater units beside windows on the
 *   upper floors, each with its gas inlet and lagged hot/cold pipes into the
 *   wall and soot climbing from its exhaust; a yellow gas riser with tees
 *   where units stack up the building; マイコンメーター gas meters under the
 *   first-floor units of the shop buildings.
 * - Wiring: grey PVC conduit runs along each upper floor under the floor
 *   line, with pull boxes, wall entries, riser conduit on stand-offs and
 *   black cable pairs sagging between their staples.
 * - Vents: stainless range-hood outlets with grease and soot staining
 *   below, round hooded vent caps, and the shop kitchens' exhaust hoods.
 * - Surfaces: sealant expansion joints and pour joints on plaster, movement
 *   joints on tile, galvanised floor-line flashings on corrugated iron.
 * - Window grilles (面格子) on the upper windows that street.ts left bare
 *   and balconies.ts leaves alone.
 * - One steep external steel stair (外階段) with a landing and a steel door,
 *   on the 2-storey building at the near end, wholly beyond the walkable
 *   end of the lane (z > 10.8).
 * - A caged fire-escape ladder (タラップ) up the gallery building to its roof.
 * - Three empty, rusting rooftop billboard frames (over the ramen shop, the
 *   yakitori and the far vending machines), standing edge-on to the lane.
 *
 * Placement: every building's facade is surveyed first. `upperFloorSurvey`
 * (balconies.ts) gives street.ts's windows, balconies and AC units; the
 * rest (piers, downpipe, ground-floor fascias and canopies, projecting signs,
 * services conduit, roller windows, utility poles, the kissa's tenant board,
 * the spots balconies.ts may hang a satellite dish) is recomputed from
 * layout.ts with street.ts's own formulas, and rooftop tanks and masts by
 * replaying its seeded stream. Everything here then goes only where that
 * survey and its own earlier pieces leave room. Its own randomness comes
 * from a separate seeded generator, so nothing else changes.
 *
 * All of it sits at or above 2.75 m (the stair aside, which stands where
 * nobody walks), so nothing reaches into the walkable volume.
 *
 * Built in world space and merged per material bucket: metal and plastic
 * each split into a shadow-casting mesh for the larger pieces and a
 * non-casting one for the small ones, concrete, joint sealant, and
 * alpha-blended decals (soot, grease, rust and grime streaks from one
 * generated atlas). Seven draw calls, no lights, no textures but the atlas. */
import {
  Box3,
  BufferGeometry,
  Color,
  type ColorRepresentation,
  CylinderGeometry,
  DataTexture,
  Euler,
  Float32BufferAttribute,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RGBAFormat,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { boxPart, rodPart } from "./batchParts";
import { upperFloorSurvey, type LotSite, type WindowSite } from "./balconies";
import { LOTS, POLES, STREET } from "./layout";

/** Storey height, as in street.ts. */
const FLOOR = 3;
/** Nothing of ours goes lower than this on the lane's walls (the stair aside). */
const LOW = 2.75;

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
const pick = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng() * list.length)];
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);

function boxGeo(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): BufferGeometry {
  const g = boxPart(w, h, d);
  if (rx || ry || rz) g.applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(rx, ry, rz)));
  return g.translate(x, y, z);
}

/** A round bar from a to b. */
function rodGeo(a: Vector3, b: Vector3, r: number, seg = 8): BufferGeometry | null {
  const dir = b.clone().sub(a);
  const len = dir.length();
  if (len < 1e-4) return null;
  const g = rodPart(r, len, seg, false);
  g.applyQuaternion(new Quaternion().setFromUnitVectors(V(0, 1, 0), dir.divideScalar(len)));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

/** A flat bar (box) from a to b in a plane, thickness t across, w wide. */
function barGeo(a: Vector3, b: Vector3, w: number, t: number): BufferGeometry | null {
  const dir = b.clone().sub(a);
  const len = dir.length();
  if (len < 1e-4) return null;
  const g = boxPart(w, len, t);
  g.applyQuaternion(new Quaternion().setFromUnitVectors(V(0, 1, 0), dir.divideScalar(len)));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

// ---- the decal atlas ----------------------------------------------------------

/** Four 128 px cells: soot plume, rust streaks, grime streaks, rust blot. */
const ATLAS = 256;
const CELLS = { soot: [0, 0], rust: [1, 0], grime: [0, 1], blot: [1, 1] } as const;
type Cell = keyof typeof CELLS;

function hash1(i: number, seed: number): number {
  const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function noise1(x: number, seed: number): number {
  const i = Math.floor(x), f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash1(i, seed) * (1 - u) + hash1(i + 1, seed) * u;
}

function decalAtlas(): DataTexture {
  const data = new Uint8Array(ATLAS * ATLAS * 4);
  const C = ATLAS / 2;
  const fill = (cell: Cell, fn: (u: number, t: number) => [number, number, number, number]) => {
    const [cx, cy] = CELLS[cell];
    for (let j = 0; j < C; j++) {
      for (let i = 0; i < C; i++) {
        const u = (i + 0.5) / C, t = 1 - (j + 0.5) / C;
        // Fade to nothing at the cell's border so mips never bleed.
        const edge = Math.min(1, Math.min(u, 1 - u) / 0.06) * Math.min(1, Math.min(t, 1 - t) / 0.04);
        const [r, g, b, a] = fn(u, t);
        const k = ((cy * C + j) * ATLAS + cx * C + i) * 4;
        data[k] = r;
        data[k + 1] = g;
        data[k + 2] = b;
        data[k + 3] = Math.round(255 * Math.max(0, Math.min(1, a * edge)));
      }
    }
  };
  // Soot and grease: a plume that widens and thins as it runs down (t = 0
  // at the source), streaky across.
  fill("soot", (u, t) => {
    const wd = 0.12 + 0.3 * t;
    const core = Math.exp(-(((u - 0.5) / wd) ** 2));
    const streak = 0.55 + 0.45 * noise1(u * 26, 3) * (0.6 + 0.4 * noise1(u * 61, 4));
    const fade = Math.pow(1 - t, 1.25) * Math.min(1, t / 0.05 + 0.4);
    const a = core * streak * fade * 0.95;
    const warm = Math.min(1, t * 1.6);
    return [Math.round(22 + 26 * warm), Math.round(19 + 18 * warm), Math.round(16 + 8 * warm), a];
  });
  // Rust: a handful of runs of different length from the top edge.
  const runs = (u: number, t: number, n: number, seed: number, wMin: number, wMax: number) => {
    let a = 0;
    for (let k = 0; k < n; k++) {
      const c = 0.12 + 0.76 * hash1(k, seed);
      const w = wMin + (wMax - wMin) * hash1(k + 40, seed);
      const len = 0.35 + 0.63 * hash1(k + 80, seed);
      if (t > len) continue;
      const wob = 0.012 * Math.sin(t * 19 + k * 2.1);
      a += Math.exp(-(((u - c - wob) / w) ** 2)) * Math.pow(1 - t / len, 1.4) * (0.5 + 0.5 * hash1(k + 120, seed));
    }
    return Math.min(1, a);
  };
  fill("rust", (u, t) => {
    const a = Math.min(0.9, runs(u, t, 9, 7, 0.012, 0.05) + 0.25 * Math.exp(-(((u - 0.5) / 0.3) ** 2)) * Math.pow(1 - t, 3));
    const d = noise1(u * 30 + t * 4, 9);
    return [Math.round(96 + 40 * d), Math.round(50 + 18 * d), Math.round(24 + 6 * d), a];
  });
  fill("grime", (u, t) => {
    const a = 0.7 * runs(u, t, 14, 11, 0.008, 0.035) + 0.18 * Math.pow(1 - t, 2);
    return [34, 34, 33, Math.min(0.75, a)];
  });
  fill("blot", (u, t) => {
    const dx = u - 0.5, dy = (t - 0.4) * 1.2;
    const r = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    const ragged = 0.3 + 0.08 * noise1(ang * 3 + 10, 13) + 0.06 * noise1(ang * 9 + 30, 14);
    const body = Math.max(0, 1 - r / ragged);
    // And a tail below it.
    const tail = t > 0.4 ? Math.exp(-((dx / (0.08 + 0.1 * (t - 0.4))) ** 2)) * Math.pow(1 - (t - 0.4) / 0.6, 1.5) * 0.6 : 0;
    const d = noise1(u * 22 + t * 17, 15);
    return [Math.round(92 + 35 * d), Math.round(48 + 16 * d), Math.round(22 + 5 * d), Math.min(0.9, body * 1.4 * (0.6 + 0.4 * d) + tail)];
  });
  const tex = new DataTexture(data, ATLAS, ATLAS, RGBAFormat);
  tex.colorSpace = SRGBColorSpace;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** A decal quad facing +z in the lot frame, its uv in one atlas cell; with
 * `up`, the source is at the bottom (exhaust soot climbing the wall). */
function decalGeo(cell: Cell, w: number, h: number, x: number, y: number, z: number, up = false): BufferGeometry {
  const g = new PlaneGeometry(w, h);
  const [cx, cy] = CELLS[cell];
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = up ? 1 - uv.getY(i) : uv.getY(i);
    uv.setXY(i, (cx + u) / 2, (cy + v) / 2);
  }
  return g.translate(x, y, z);
}

// ---- batching ---------------------------------------------------------------

export type Bucket = "metal" | "metalFine" | "plastic" | "plasticFine" | "concrete" | "seam" | "decal";
const BUCKETS: Bucket[] = ["metal", "metalFine", "plastic", "plasticFine", "concrete", "seam", "decal"];

/** What a placed piece is, for checks: solid hardware, flush (joints,
 * decals) or a window grille (which belongs in front of its window). */
export type ItemKind = "solid" | "flush" | "grille";

export interface DetailItem {
  name: string;
  kind: ItemKind;
  /** Index into LOTS, or -1. */
  lot: number;
  /** Bounds in the lot's frame (x along the facade, y up, z out of the wall). */
  local: Box3;
  /** Bounds in world space. */
  world: Box3;
  /** Its vertices in the merged meshes: bucket, first vertex, count. */
  ranges: [Bucket, number, number][];
}

class Batch {
  parts = new Map<Bucket, BufferGeometry[]>(BUCKETS.map((k) => [k, []]));
  /** Vertices so far per bucket, so items can say where theirs ended up. */
  private counts = new Map<Bucket, number>(BUCKETS.map((k) => [k, 0]));
  frame = new Matrix4();
  lot = -1;
  items: DetailItem[] = [];
  private cur: DetailItem | null = null;

  setLot(index: number): void {
    const lot = LOTS[index];
    this.lot = index;
    this.frame.makeRotationY(-lot.side * Math.PI / 2).setPosition(lot.side * STREET.half, 0, (lot.from + lot.to) / 2);
  }

  begin(name: string, kind: ItemKind = "solid"): void {
    this.cur = { name, kind, lot: this.lot, local: new Box3(), world: new Box3(), ranges: [] };
  }

  end(): void {
    if (this.cur && !this.cur.local.isEmpty()) this.items.push(this.cur);
    this.cur = null;
  }

  /** Add a geometry built in the lot frame (taken over, not cloned). */
  add(bucket: Bucket, g: BufferGeometry | null, color: ColorRepresentation = "#ffffff"): void {
    if (!g) return;
    for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(name)) g.deleteAttribute(name);
    const n = g.attributes.position.count;
    if (!g.index) g.setIndex([...Array(n).keys()]);
    if (!g.attributes.uv) g.setAttribute("uv", new Float32BufferAttribute(new Float32Array(n * 2), 2));
    const c = new Color(color);
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
    g.setAttribute("color", new Float32BufferAttribute(arr, 3));
    g.clearGroups();
    if (this.cur) {
      g.computeBoundingBox();
      this.cur.local.union(g.boundingBox!);
    }
    g.applyMatrix4(this.frame);
    const start = this.counts.get(bucket)!;
    this.counts.set(bucket, start + n);
    if (this.cur) {
      // applyMatrix4 refreshes the existing local box in world space.
      this.cur.world.union(g.boundingBox!);
      this.cur.ranges.push([bucket, start, n]);
    }
    this.parts.get(bucket)!.push(g);
  }

  box(bucket: Bucket, color: ColorRepresentation, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
    this.add(bucket, boxGeo(w, h, d, x, y, z, rx, ry, rz), color);
  }

  rod(bucket: Bucket, color: ColorRepresentation, a: Vector3, b: Vector3, r: number, seg = 8): void {
    this.add(bucket, rodGeo(a, b, r, seg), color);
  }

  ball(bucket: Bucket, color: ColorRepresentation, p: Vector3, r: number): void {
    this.add(bucket, new SphereGeometry(r, 8, 6).translate(p.x, p.y, p.z), color);
  }

  /** A pipe along a polyline, with a socket fitting at every bend. */
  pipe(bucket: Bucket, color: ColorRepresentation, pts: Vector3[], r: number, seg = 10, joint = 1.35): void {
    for (let i = 0; i + 1 < pts.length; i++) this.rod(bucket, color, pts[i], pts[i + 1], r, seg);
    if (joint > 1) for (let i = 1; i + 1 < pts.length; i++) this.ball(bucket, color, pts[i], r * joint);
  }

  decal(cell: Cell, w: number, h: number, x: number, y: number, z = 0.004, up = false): void {
    this.add("decal", decalGeo(cell, w, h, x, y, z, up));
  }
}

// ---- the survey -------------------------------------------------------------

interface Rect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  tag: string;
}

/** What already stands on (or must stay clear of) one facade, in its frame. */
class Occupancy {
  rects: Rect[] = [];
  constructor(
    public L: number,
    public H: number,
  ) {}

  add(x0: number, x1: number, y0: number, y1: number, tag: string): void {
    this.rects.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0: Math.min(y0, y1), y1: Math.max(y0, y1), tag });
  }

  hits(x0: number, x1: number, y0: number, y1: number, tags?: string[]): Rect | null {
    for (const r of this.rects) {
      if (tags && !tags.includes(r.tag)) continue;
      if (x0 < r.x1 && x1 > r.x0 && y0 < r.y1 && y1 > r.y0) return r;
    }
    return null;
  }

  /** Free of everything, and inside the facade with a margin. */
  free(x0: number, x1: number, y0: number, y1: number): boolean {
    if (x0 < -this.L / 2 + 0.12 || x1 > this.L / 2 - 0.12 || y1 > this.H - 0.02) return false;
    return !this.hits(x0, x1, y0, y1);
  }

  /** Free x-intervals of a horizontal band within [a, b]. */
  gaps(a: number, b: number, y0: number, y1: number): [number, number][] {
    const cuts = this.rects.filter((r) => y0 < r.y1 && y1 > r.y0).map((r) => [r.x0, r.x1] as [number, number]).sort((p, q) => p[0] - q[0]);
    const out: [number, number][] = [];
    let x = a;
    for (const [c0, c1] of cuts) {
      if (c1 <= x) continue;
      if (c0 > x) out.push([x, Math.min(c0, b)]);
      x = Math.max(x, c1);
      if (x >= b) break;
    }
    if (x < b) out.push([x, b]);
    return out.filter(([p, q]) => q - p > 0.01);
  }

  /** How far down from yTop a strip [x0, x1] is clear of the given tags. */
  clearDown(x0: number, x1: number, yTop: number, maxLen: number, tags: string[]): number {
    let bottom = Math.max(LOW + 0.25, yTop - maxLen);
    for (const r of this.rects) {
      if (!tags.includes(r.tag)) continue;
      if (x0 < r.x1 && x1 > r.x0 && r.y0 < yTop && r.y1 > bottom) bottom = Math.max(bottom, Math.min(yTop, r.y1));
    }
    return bottom;
  }
}

const EATERY = new Set(["izakaya", "ramen", "yakitori", "kissa"]);

/** balconies.ts windowLife's early return: nothing is put at such a window. */
function windowLifeSkips(site: LotSite, w: WindowSite): boolean {
  const { lot, L } = site;
  const edge = lot.sign && lot.kind !== "gallery" ? L / 2 - 0.85 : L / 2 - 0.4;
  if (w.x + w.w / 2 + 0.25 > edge || w.x - w.w / 2 - 0.25 < -L / 2 + 0.4) return true;
  return lot.kind === "shutters" && lot.floors > 2 && w.f === 1 && Math.abs(w.x - (-L / 2 + 1.4)) < 1.4;
}

/** Where balconies.ts may hang a satellite dish beside a window, if it does. */
function dishSpot(site: LotSite, w: WindowSite): number | null {
  const { lot, L } = site;
  if (w.balc || w.grille || lot.kind === "residential" || w.ac || windowLifeSkips(site, w)) return null;
  const edge = lot.sign && lot.kind !== "gallery" ? L / 2 - 0.85 : L / 2 - 0.4;
  const s = w.x > 0 ? -1 : 1;
  const dx = w.x + s * (w.w / 2 + 0.4);
  return dx < -L / 2 + 0.8 || dx > edge - 0.2 ? null : dx;
}

function survey(site: LotSite): Occupancy {
  const { lot, L } = site;
  const H = lot.floors * FLOOR + 0.5;
  const o = new Occupancy(L, H);
  const zc = (lot.from + lot.to) / 2;
  const masonry = lot.facade !== "iron";
  // The ground floor and all its fronts, canopies, lanterns and boards.
  o.add(-L / 2, L / 2, -1, 3.0, "ground");
  if (EATERY.has(lot.kind)) {
    const fw = Math.min(L - 0.6, 3.2);
    o.add(-fw / 2 - 0.05, fw / 2 + 0.05, 2.9, 3.6, "fascia");
  }
  if (lot.kind === "laundry") o.add(-L / 2 + 0.55, L / 2 - 0.55, 2.55, 3.18, "fascia");
  // The projecting vertical sign at the right end (street.ts).
  if (lot.sign && lot.kind !== "gallery") {
    const h = Math.min(H - 3.4, Math.max(1.6, [...lot.sign].length * 0.55));
    o.add(L / 2 - 0.78, L / 2, 3.1, 3.3 + h + 0.15, "sign");
  }
  // The roller-shuttered first-floor window on the taller shutter lots.
  if (lot.kind === "shutters" && lot.floors > 2) o.add(-L / 2 + 0.3, -L / 2 + 2.5, 3.0, 5.55, "sign");
  // Piers, street.ts's downpipe, the residential services conduit.
  if (masonry && lot.facade !== "cedar") {
    o.add(-L / 2, -L / 2 + 0.34, -1, H + 1, "pier");
    o.add(L / 2 - 0.34, L / 2, -1, H + 1, "pier");
  }
  o.add(-L / 2 + 0.33, -L / 2 + 0.51, -1, H + 1, "downpipe");
  if (lot.kind === "residential") o.add(-L / 2 + 1.05, -L / 2 + 2.25, -1, H + 1, "services");
  // Utility poles stand 0.3 m off the wall with arms reaching back to it.
  for (const [px, pz] of POLES) {
    if (Math.sign(px) !== lot.side) continue;
    const lx = lot.side < 0 ? zc - pz : pz - zc;
    if (Math.abs(lx) < L / 2 + 0.7) o.add(lx - 0.7, lx + 0.7, -1, H + 1, "pole");
  }
  // The kissa's projecting tenant board and its feed (signage.ts).
  if (lot.side === 1 && -10.8 < lot.from && -10.8 > lot.to) {
    const lx = -10.8 - zc;
    o.add(lx - 0.3, lx + 0.3, 3.3, 5.85, "sign");
  }
  // Windows with their surrounds, hoods, sills, grilles, sudare and pots.
  for (const w of site.windows) {
    if (w.balc) continue;
    o.add(w.x - w.w / 2 - 0.3, w.x + w.w / 2 + 0.3, w.y - w.h / 2 - 0.12, w.y + w.h / 2 + 0.42, "window");
    if (w.ac) o.add(w.ac.x - 0.5, w.ac.x + 0.5, w.ac.y - 0.42, w.ac.y + 0.66, "ac");
    const dx = dishSpot(site, w);
    if (dx !== null) o.add(dx - 0.38, dx + 0.38, w.y - 0.25, w.y + 0.45, "dish");
  }
  // Balconies: slab, railing, partitions, laundry, and what hangs below the next slab.
  for (const b of site.balconies) o.add(-L / 2, L / 2, b.y0 - 0.14, b.y0 + 2.95, "balcony");
  return o;
}

/** street.ts's rooftop water tanks and aerial masts, by replaying its seeded
 * stream the way balconies.ts's survey does. Lot frame (z < 0 is the roof). */
interface Roof {
  tank: { x: number; z: number } | null;
  mast: { x: number; z: number } | null;
}

function roofReplay(): Roof[] {
  let s = 20261213;
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const lit = (seed: number) => {
    let q = seed * 7919 + 104729;
    return ((q = (q * 9301 + 49297) % 233280) / 233280) >= 0.32;
  };
  const out: Roof[] = [];
  for (const lot of LOTS) {
    const L = lot.from - lot.to;
    const roof: Roof = { tank: null, mast: null };
    out.push(roof);
    if (rand() < 0.45) roof.tank = { x: (rand() - 0.5) * (L - 1.5), z: -2.5 - rand() * 3 };
    rand();
    if (rand() < 0.6) {
      roof.mast = { x: (rand() - 0.5) * (L - 2), z: -1 - rand() * 2 };
      rand();
      rand();
    }
    const masonry = lot.facade !== "iron";
    const count = Math.max(1, Math.floor((L - 0.6) / 1.9));
    for (let f = 1; f < lot.floors; f++) {
      const balc = lot.kind === "residential" && rand() < 0.6;
      if (balc) {
        rand();
        for (let u = 0; u < count; u++) {
          if (rand() < 0.4) continue;
          const n = 1 + Math.floor(rand() * 4);
          for (let k = 0; k < n * 5; k++) rand();
        }
      }
      for (let i = 0; i < count; i++) {
        const r = lit(Math.floor(rand() * 100000));
        if (!balc) rand();
        if (!balc && masonry) rand();
        if (r && rand() < 0.25) rand();
        if (!(balc && i === count - 1) && !balc && rand() < 0.35) {
          rand();
          rand();
        }
      }
    }
    if (lot.kind === "residential") rand();
    if (lot.kind === "izakaya" || lot.kind === "yakitori") {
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

// ---- palette ----------------------------------------------------------------

const ALU = "#9a9fa3";
const GALV = "#878b89";
const PVC_GREY = "#a7aaa6";
const CONDUIT = "#b0b2ad";
const DRAIN = ["#b7b2a4", "#7d807e", "#5d4c3f", "#c9c6bc"];
const GAS = "#c8a640";
const LAGGING = "#d6d3ca";
const HEATER = "#e3e0d6";
const DARK = "#26282a";
const CABLE = "#121314";
const RUST = ["#6b3a22", "#7a4527", "#5a3424", "#86502c"];
const STEEL_PAINT = "#4c3429";
const SEAM = "#38393a";
const SEALANT = "#5d5e5b";

// ---- the pieces -------------------------------------------------------------

interface Ctx {
  b: Batch;
  rng: Rng;
  site: LotSite;
  occ: Occupancy;
  L: number;
  H: number;
  /** Stand-off for anything running vertically past the floor ledges. */
  zv: number;
  masonry: boolean;
}

/** Coping cap, joint covers and rust runs; cornice or flashing band. */
function roofline(c: Ctx): void {
  const { b, rng, L, H, site } = c;
  b.begin("parapet coping cap");
  b.box("metal", ALU, L + 0.08, 0.03, 0.4, 0, H + 0.115, -0.13);
  b.box("metal", ALU, L + 0.08, 0.14, 0.012, 0, H + 0.06, 0.072);
  const n = Math.max(2, Math.round(L / 1.8));
  const joints: number[] = [];
  for (let k = 1; k < n; k++) {
    const x = -L / 2 + (L / n) * k;
    joints.push(x);
    b.box("metalFine", ALU, 0.1, 0.036, 0.41, x, H + 0.12, -0.13);
    b.box("metalFine", ALU, 0.1, 0.15, 0.014, x, H + 0.06, 0.08);
  }
  b.end();
  // The band under the coping.
  const band = c.masonry && site.lot.facade !== "cedar";
  const bandBottom = band ? H - 0.56 : H - 0.36;
  if (band) {
    const tint = new Color(site.lot.tint).multiplyScalar(0.8);
    b.begin("cornice band");
    b.box("concrete", tint, L, 0.3, 0.16, 0, H - 0.4, 0.08);
    b.box("concrete", tint, L, 0.05, 0.19, 0, H - 0.52, 0.095);
    b.box("concrete", tint.clone().multiplyScalar(0.9), L, 0.02, 0.17, 0, H - 0.25 + 0.01, 0.085);
    b.end();
  } else {
    b.begin("roof flashing band");
    b.box("metal", GALV, L, 0.16, 0.035, 0, H - 0.28, 0.0175);
    b.box("metalFine", GALV, L, 0.02, 0.06, 0, H - 0.36 + 0.01, 0.03);
    b.end();
  }
  // Rust from the cap's joints, and water-borne grime off the band.
  b.begin("coping rust streaks", "flush");
  for (const x of joints) {
    if (rng() < 0.25) continue;
    const w = range(rng, 0.14, 0.32);
    if (band) b.decal("rust", w * 0.8, 0.22, x, H - 0.135, 0.165);
    const bottom = c.occ.clearDown(x - w / 2, x + w / 2, bandBottom, range(rng, 0.9, 2.2), ["window", "balcony", "ac", "sign"]);
    if (bandBottom - bottom > 0.3) b.decal(rng() < 0.6 ? "rust" : "grime", w, bandBottom - bottom, x, (bandBottom + bottom) / 2);
  }
  for (let k = 0; k < 2; k++) {
    const x = range(rng, -L / 2 + 0.5, L / 2 - 0.5), w = range(rng, 0.3, 0.7);
    const bottom = c.occ.clearDown(x - w / 2, x + w / 2, bandBottom, range(rng, 1, 2.6), ["window", "balcony", "ac", "sign"]);
    if (bandBottom - bottom > 0.3) b.decal("grime", w, bandBottom - bottom, x, (bandBottom + bottom) / 2);
  }
  b.end();
  c.occ.add(-L / 2, L / 2, bandBottom - 0.02, H + 1, "roofline");
}

/** A clamp round a vertical pipe at (x, y), the pipe's axis at depth zc. */
function clamp(c: Ctx, x: number, y: number, zc: number, r: number): void {
  const { b } = c;
  b.add("metalFine", new CylinderGeometry(r + 0.006, r + 0.006, 0.032, 12).translate(x, y, zc), GALV);
  b.box("metalFine", GALV, 0.022, 0.022, zc - r, x, y, (zc - r) / 2);
  b.box("metalFine", GALV, 0.06, 0.07, 0.006, x, y, 0.003);
}

/** Rain head and a second downpipe, or a horizontal run to the first. */
function drains(c: Ctx): void {
  const { b, rng, L, H, site, occ } = c;
  const lot = site.lot;
  const col = pick(rng, DRAIN);
  const r = 0.042;
  const zc = Math.max(c.zv + 0.005, 0.125);
  const headTop = H - 0.6, headBot = headTop - 0.26;
  // Where something below catches the water: the shop canopy, the portal's.
  const catchX: [number, number] | null = EATERY.has(lot.kind)
    ? [-(L - 0.2) / 2 + 0.1, (L - 0.2) / 2 - 0.1]
    : lot.kind === "residential" ? [L / 2 - 2.2, L / 2 - 0.4] : null;
  const head = (x: number) => {
    b.box("plastic", col, 0.24, 0.2, 0.2, x, headBot + 0.14, zc + 0.01);
    b.add("plastic", new CylinderGeometry(0.12, r + 0.01, 0.08, 10).translate(x, headBot + 0.02, zc), col);
    // The outlet from the roof drain, out of the wall under the band into the head's back.
    b.pipe("plastic", col, [V(x, headTop - 0.05, 0), V(x, headTop - 0.05, zc - 0.08)], 0.035);
  };
  if (catchX) {
    const cands = [L / 2 - 0.55, L / 2 - 0.92, L / 2 - 1.3, catchX[0] + 0.3, 0.4, -0.4, 0.15, -0.15].filter((x) => x > catchX[0] && x < catchX[1]);
    for (const x of cands) {
      // Down to the canopy, or to a shoe over the fascia board above it.
      const board = occ.hits(x - 0.1, x + 0.1, 2.9, 3.0, ["fascia"]);
      const bottom = board ? board.y1 + 0.06 : 2.95;
      if (!occ.free(x - 0.14, x + 0.14, Math.max(3.0, bottom), headTop - 0.01)) continue;
      if (occ.hits(x - 0.1, x + 0.1, bottom, 3.0, ["sign"])) continue;
      b.begin(board ? "downpipe from rain head to a shoe over the fascia" : "downpipe from rain head to the canopy");
      head(x);
      b.rod("plastic", col, V(x, headBot, zc), V(x, bottom + 0.06, zc), r, 12);
      // A shoe turning the water out over the canopy.
      b.ball("plastic", col, V(x, bottom + 0.06, zc), r * 1.3);
      b.rod("plastic", col, V(x, bottom + 0.06, zc), V(x, bottom - 0.04, zc + 0.12), r, 12);
      for (let y = headBot - 0.4; y > bottom + 0.3; y -= 1.05) clamp(c, x, y, zc, r);
      b.end();
      b.begin("downpipe stain", "flush");
      b.decal("grime", 0.36, Math.min(2.4, headBot - 3.1), x, headBot - Math.min(2.4, headBot - 3.1) / 2, 0.004);
      b.end();
      occ.add(x - 0.16, x + 0.16, bottom - 0.1, headTop, "drain");
      return;
    }
    return;
  }
  // A horizontal run under the band to street.ts's downpipe at -L/2 + 0.42.
  const y = headBot - 0.14;
  const xJoin = -L / 2 + 0.42;
  for (const x of [L / 2 - 0.6, L / 2 - 1.0, L / 2 - 1.45]) {
    if (!occ.free(x - 0.14, x + 0.14, y - 0.08, headTop - 0.01)) continue;
    const blocked = occ.rects.some((r) => r.tag !== "downpipe" && r.x0 < x && r.x1 > xJoin + 0.1 && r.y0 < y + 0.08 && r.y1 > y - 0.08);
    if (blocked) continue;
    b.begin("rain head and horizontal gutter run");
    head(x);
    const z = 0.085;
    b.pipe("plastic", col, [V(x, headBot, zc), V(x, y, zc), V(x - 0.1, y, z), V(xJoin + 0.07, y - 0.02, z)], r * 0.9);
    // The Y junction on the old downpipe.
    b.add("plastic", new CylinderGeometry(0.062, 0.062, 0.16, 12).translate(xJoin, y - 0.05, 0.08), col);
    for (let k = x - 0.6; k > xJoin + 0.4; k -= 1.0) {
      b.box("metalFine", GALV, 0.02, 0.08, z, k, y - 0.02, z / 2);
      b.add("metalFine", new CylinderGeometry(r + 0.004, r + 0.004, 0.03, 10).rotateZ(Math.PI / 2).translate(k, y - 0.02, z), GALV);
    }
    b.end();
    occ.add(xJoin, x + 0.15, y - 0.08, headTop, "drain");
    return;
  }
}

/** 給湯器 water heaters beside windows, their pipes, a gas riser and meters. */
function heaters(c: Ctx, budget: { n: number }): void {
  const { b, rng, site, occ, L } = c;
  const wins = site.windows.filter((w) => !w.balc);
  if (!wins.length || budget.n <= 0) return;
  const cy = (f: number) => f * FLOOR + 1.12;
  // Columns: a window index and a side; which floors have room there.
  const cols: { i: number; s: number; cx: number; floors: number[] }[] = [];
  const indices = [...new Set(wins.map((w) => w.i))];
  for (const i of indices) {
    for (const s of [-1, 1]) {
      const w0 = wins.find((w) => w.i === i)!;
      const cx = w0.x + s * (w0.w / 2 + 0.53);
      const floors = wins.filter((w) => w.i === i && occ.free(cx - 0.22, cx + 0.22, cy(w.f) - 0.5, cy(w.f) + 0.3)).map((w) => w.f);
      if (floors.length) cols.push({ i, s, cx, floors });
    }
  }
  if (!cols.length) return;
  cols.sort((p, q) => q.floors.length - p.floors.length || rng() - 0.5);
  const used = rng() < 0.45 && cols.length > 1 && L > 5.5 ? 2 : 1;
  for (const col of cols.slice(0, used)) {
    const { cx, s } = col;
    const floors = col.floors.filter((f) => !occ.hits(cx - 0.22, cx + 0.22, cy(f) - 0.5, cy(f) + 0.3));
    if (!floors.length) continue;
    budget.n--;
    const zr = c.zv;
    const xg = cx + s * 0.25;
    const top = Math.max(...floors), lowest = Math.min(...floors);
    // The riser leaves the wall above the ground floor, or at the lowest
    // unit's floor line where a balcony is in the way below.
    const riserFoot = Math.max(3.08, lowest * FLOOR + 0.12);
    const riser = floors.length > 1 && occ.free(xg - 0.05, xg + 0.05, riserFoot - 0.08, cy(top) - 0.35);
    for (const f of floors) {
      const y = cy(f);
      b.begin(`water heater ${f + 1}F`);
      b.box("plastic", HEATER, 0.36, 0.52, 0.19, cx, y, 0.125);
      b.box("plastic", "#d4d0c5", 0.34, 0.03, 0.18, cx, y + 0.27, 0.125);
      // Exhaust grille, its louvres and a cover over it on some.
      b.box("plasticFine", DARK, 0.27, 0.1, 0.01, cx, y + 0.17, 0.221);
      for (let k = 0; k < 3; k++) b.box("plasticFine", "#8d8b85", 0.27, 0.012, 0.016, cx, y + 0.135 + k * 0.034, 0.226);
      if (rng() < 0.4) b.box("plasticFine", HEATER, 0.3, 0.14, 0.08, cx, y + 0.2, 0.26);
      b.box("plasticFine", "#2f4f7a", 0.1, 0.03, 0.004, cx - 0.09, y - 0.18, 0.222);
      // Wall brackets.
      for (const dy of [0.22, -0.22]) b.box("metalFine", GALV, 0.32, 0.03, 0.03, cx, y + dy, 0.015);
      // Hot and cold lagged pipes down into the wall; gas inlet between.
      const yb = y - 0.26;
      for (const dx of [-0.1, 0.1]) b.pipe("plasticFine", LAGGING, [V(cx + dx, yb, 0.11), V(cx + dx, yb - 0.17, 0.11), V(cx + dx, yb - 0.17, 0)], 0.017);
      b.end();
      b.begin("water heater exhaust soot", "flush");
      b.decal("soot", 0.42, 0.62, cx, y + 0.26 + 0.31, 0.004, true);
      b.decal("grime", 0.3, 0.5, cx, yb - 0.25, 0.004);
      b.end();
      // The gas line in: from the riser, or out of the wall below with a meter.
      const meter = !riser && f === lowest && site.lot.kind !== "residential" && occ.free(cx - 0.15, cx + 0.15, f * FLOOR + 0.2, yb - 0.02);
      b.begin(meter ? `gas meter and line ${f + 1}F` : `gas line ${f + 1}F`);
      if (riser) {
        b.pipe("metalFine", GAS, [V(xg, yb - 0.1, zr), V(cx, yb - 0.1, zr), V(cx, yb, zr)], 0.012);
        b.ball("metalFine", GAS, V(xg, yb - 0.1, zr), 0.02);
      } else if (meter) {
        const my = f * FLOOR + 0.42;
        b.box("plastic", "#c7cac6", 0.21, 0.27, 0.13, cx, my, 0.085);
        b.box("plasticFine", "#1d2a33", 0.12, 0.07, 0.004, cx, my + 0.05, 0.152);
        b.box("plasticFine", "#d9b23a", 0.04, 0.03, 0.006, cx + 0.07, my - 0.08, 0.152);
        b.pipe("metalFine", GAS, [V(cx, my + 0.135, 0.085), V(cx, yb, 0.085)], 0.012);
        b.pipe("metalFine", GAS, [V(cx - 0.06, my - 0.135, 0.085), V(cx - 0.06, my - 0.2, 0.085), V(cx - 0.06, my - 0.2, 0)], 0.012);
        b.box("metalFine", "#b8331f", 0.06, 0.014, 0.02, cx - 0.06, my - 0.17, 0.11);
        occ.add(cx - 0.15, cx + 0.15, f * FLOOR + 0.2, yb, "heater");
      } else {
        b.pipe("metalFine", GAS, [V(cx, yb, 0.12), V(cx, yb - 0.24, 0.12), V(cx, yb - 0.24, 0)], 0.012);
        b.box("metalFine", "#b8331f", 0.06, 0.014, 0.02, cx, yb - 0.1, 0.15);
      }
      b.end();
      occ.add(cx - 0.24, cx + 0.24, y - 0.5, y + 0.32, "heater");
    }
    if (riser) {
      b.begin("gas riser");
      const y0 = riserFoot, y1 = cy(top) - 0.36;
      b.pipe("metal", GAS, [V(xg, y0, 0), V(xg, y0, zr), V(xg, y1, zr)], 0.016);
      for (let y = y0 + 0.5; y < y1 - 0.2; y += 0.9) clamp(c, xg, y, zr, 0.016);
      b.end();
      occ.add(xg - 0.06, xg + 0.06, y0 - 0.08, y1 + 0.02, "riser");
    }
  }
}

/** Range-hood outlets and round vent caps near windows, staining below. */
function vents(c: Ctx): void {
  const { b, rng, site, occ } = c;
  for (const w of site.windows) {
    if (w.balc || rng() < 0.35) continue;
    const f = w.f;
    for (const s of rng() < 0.5 ? [1, -1] : [-1, 1]) {
      const hx = w.x + s * (w.w / 2 + 0.47), hy = f * FLOOR + 2.08;
      if (!occ.free(hx - 0.16, hx + 0.16, hy - 0.14, hy + 0.14)) continue;
      b.begin(`range-hood outlet ${f + 1}F`);
      b.box("metalFine", "#a9adb0", 0.28, 0.24, 0.012, hx, hy, 0.006);
      b.box("metalFine", "#a9adb0", 0.24, 0.17, 0.13, hx, hy + 0.025, 0.077);
      b.box("metalFine", "#a9adb0", 0.25, 0.02, 0.15, hx, hy + 0.11, 0.082, 0.18);
      b.box("metalFine", DARK, 0.2, 0.012, 0.1, hx, hy - 0.06, 0.078);
      b.end();
      b.begin("range-hood grease stain", "flush");
      const len = Math.min(1.1, hy - 0.12 - (f * FLOOR + 0.2));
      b.decal("soot", range(rng, 0.34, 0.46), len, hx, hy - 0.12 - len / 2, 0.004);
      b.end();
      occ.add(hx - 0.17, hx + 0.17, hy - 0.15, hy + 0.15, "vent");
      break;
    }
    if (rng() < 0.5) {
      const s = rng() < 0.5 ? 1 : -1;
      const vx = w.x + s * (w.w / 2 + 0.38), vy = f * FLOOR + range(rng, 1.65, 2.3);
      if (!occ.free(vx - 0.1, vx + 0.1, vy - 0.1, vy + 0.1)) continue;
      b.begin("round vent cap");
      b.add("metalFine", new CylinderGeometry(0.07, 0.07, 0.07, 14).rotateX(Math.PI / 2).translate(vx, vy, 0.035), "#b7bbbe");
      b.add("metalFine", new SphereGeometry(0.075, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1, 0.8).rotateX(Math.PI / 2).translate(vx, vy, 0.07), "#b7bbbe");
      b.box("metalFine", DARK, 0.11, 0.02, 0.05, vx, vy - 0.065, 0.06);
      b.end();
      b.begin("vent stain", "flush");
      b.decal("grime", 0.18, 0.45, vx, vy - 0.08 - 0.225, 0.004);
      b.end();
      occ.add(vx - 0.1, vx + 0.1, vy - 0.1, vy + 0.1, "vent");
    }
  }
}

/** Conduit and cable runs along each upper floor, with pull boxes. */
function wiring(c: Ctx): void {
  const { b, rng, site, occ, L, H } = c;
  for (let f = 1; f < site.lot.floors; f++) {
    if (site.balconies.some((bal) => bal.f === f)) continue;
    const y = f * FLOOR + 2.64;
    const gaps = occ.gaps(-L / 2 + 0.55, L / 2 - 0.45, y - 0.08, y + 0.08).sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]));
    if (!gaps.length || gaps[0][1] - gaps[0][0] < 1.0) continue;
    const [g0, g1] = gaps[0];
    const a = g0 + 0.12, e = g1 - 0.1;
    const z = 0.03, r = 0.011;
    b.begin(`conduit run ${f + 1}F`);
    // Pull box at one end, entries into the wall along the run and at the other end.
    const boxX = rng() < 0.5 ? a + 0.09 : e - 0.09;
    const s = boxX < (a + e) / 2 ? 1 : -1;
    b.box("plastic", CONDUIT, 0.18, 0.18, 0.085, boxX, y, 0.043);
    b.box("plasticFine", "#9da09b", 0.19, 0.19, 0.008, boxX, y, 0.088);
    const far = boxX + s * (e - a - 0.18);
    b.pipe("plasticFine", PVC_GREY, [V(boxX + s * 0.09, y, z), V(far, y, z), V(far, y, 0)], r);
    for (let x = boxX + s * 0.4; s * (far - x) > 0.15; x += s * 0.55) {
      b.box("metalFine", GALV, 0.022, 0.034, 0.02, x, y, z + 0.004);
      if (rng() < 0.18) {
        // A branch down into the wall to an outlet.
        b.pipe("plasticFine", PVC_GREY, [V(x + s * 0.08, y, z), V(x + s * 0.08, y - 0.22, z), V(x + s * 0.08, y - 0.22, 0)], r);
        b.ball("plasticFine", PVC_GREY, V(x + s * 0.08, y, z), r * 1.6);
      }
    }
    // A black cable pair stapled below, sagging between staples.
    const cy = y - 0.065;
    let x0 = boxX + s * 0.05;
    while (s * (far - x0) > 0.3) {
      const x1 = x0 + s * Math.min(0.6, Math.abs(far - x0));
      const sag = range(rng, 0.008, 0.025);
      for (const dz of [0.014, 0.03]) b.pipe("plasticFine", CABLE, [V(x0, cy, dz), V((x0 + x1) / 2, cy - sag, dz), V(x1, cy, dz)], 0.006, 5, 1);
      b.box("metalFine", GALV, 0.014, 0.03, 0.045, x1, cy, 0.022);
      x0 = x1;
    }
    b.end();
    occ.add(Math.min(a, far) - 0.02, Math.max(e, far) + 0.02, y - 0.1, y + 0.1, "conduit");
    // Riser conduit from the pull box on stand-offs: up to the roof band
    // with the cables that come down from the roof, or else down into the
    // wall above the ground floor.
    const yTop = H - 0.58;
    const zr = c.zv - 0.02;
    const xr = boxX - s * 0.02;
    if (occ.free(xr - 0.05, xr + 0.08, y + 0.1, yTop)) {
      b.begin("riser conduit");
      b.pipe("plasticFine", PVC_GREY, [V(xr, y + 0.09, 0.043), V(xr, y + 0.14, zr), V(xr, yTop, zr), V(xr, yTop + 0.02, 0)], 0.014);
      for (let yy = y + 0.6; yy < yTop - 0.15; yy += 0.9) b.box("metalFine", GALV, 0.03, 0.03, zr, xr, yy, zr / 2);
      for (const dx of [0.035, 0.05]) b.rod("plasticFine", CABLE, V(xr + s * dx, y + 0.06, 0.02), V(xr + s * dx, yTop + 0.02, 0.02), 0.0055, 5);
      b.end();
      occ.add(xr - 0.06, xr + 0.08, y + 0.1, yTop, "conduit");
    } else if (occ.free(xr - 0.05, xr + 0.05, 3.05, y - 0.1)) {
      b.begin("drop conduit");
      b.pipe("plasticFine", PVC_GREY, [V(xr, y - 0.09, 0.043), V(xr, y - 0.14, zr), V(xr, 3.1, zr), V(xr, 3.1, 0)], 0.014);
      for (let yy = y - 0.6; yy > 3.3; yy -= 0.9) b.box("metalFine", GALV, 0.03, 0.03, zr, xr, yy, zr / 2);
      b.end();
      occ.add(xr - 0.06, xr + 0.06, 3.05, y - 0.1, "conduit");
    }
  }
}

/** Aluminium window grilles (面格子) on the bare upper windows nobody hangs
 * anything at, as facade.ts draws them. */
function grilles(c: Ctx): void {
  const { b, rng, site } = c;
  for (const w of site.windows) {
    if (w.balc || w.grille) continue;
    if (!(site.lot.facade === "iron" || windowLifeSkips(site, w))) continue;
    if (rng() < 0.25) continue;
    // Over an AC unit the grille stops at the sill rather than below it.
    const gz = 0.17, gw = w.w + 0.14, gh = w.ac ? w.h + 0.03 : w.h + 0.1;
    const gy = w.ac ? w.y + 0.035 : w.y;
    b.begin(`window grille ${w.f + 1}F`, "grille");
    const bars = rng() < 0.5;
    for (let bx = -gw / 2 + 0.04; bx <= gw / 2 - 0.035; bx += bars ? 0.085 : 0.11) b.box("metalFine", "#a9adb3", 0.02, gh, 0.03, w.x + bx, gy, gz);
    if (!bars) for (let by = -gh / 2 + 0.2; by < gh / 2 - 0.1; by += 0.3) b.box("metalFine", "#a9adb3", gw, 0.018, 0.022, w.x, gy + by, gz - 0.02);
    for (const s of [-1, 1]) {
      b.box("metalFine", "#a9adb3", gw, 0.035, 0.04, w.x, gy + s * (gh / 2), gz);
      for (const t of [-1, 1]) b.box("metalFine", "#a9adb3", 0.025, 0.025, gz, w.x + t * (gw / 2 - 0.05), gy + s * (gh / 2), gz / 2);
    }
    b.end();
  }
}

/** Joints: sealant expansion joints and pour joints on plaster, movement
 * joints on tile, galvanised floor-line flashing on corrugated iron. */
function joints(c: Ctx): void {
  const { b, rng, site, occ, L, H } = c;
  const lot = site.lot;
  const top = H - 0.58;
  const avoid = ["window", "balcony", "ac", "sign", "pole", "dish"];
  const vertical = (x: number, w: number) => {
    let y = 3.02;
    while (y < top - 0.2) {
      const hit = occ.rects.filter((r) => avoid.includes(r.tag) && x - w < r.x1 && x + w > r.x0 && r.y1 > y && r.y0 < top).sort((p, q) => p.y0 - q.y0)[0];
      const y1 = hit ? Math.max(y, hit.y0) : top;
      if (y1 - y > 0.25) {
        b.box("seam", SEAM, w, y1 - y, 0.004, x, (y + y1) / 2, 0.002);
        b.box("seam", SEALANT, w * 0.45, y1 - y, 0.005, x, (y + y1) / 2, 0.0025);
      }
      if (!hit) break;
      y = hit.y1 + 0.01;
    }
  };
  const horizontal = (y: number, w: number) => {
    for (const [p, q] of occ.gaps(-L / 2 + 0.36, L / 2 - 0.36, y - w, y + w)) if (q - p > 0.3) b.box("seam", SEAM, q - p, w, 0.004, (p + q) / 2, y, 0.002);
  };
  const count = Math.max(1, Math.floor((L - 0.6) / 1.9));
  const mids = Array.from({ length: count - 1 }, (_, i) => -L / 2 + (L / count) * (i + 1));
  if (lot.facade === "plaster") {
    b.begin("plaster expansion and pour joints", "flush");
    for (const x of mids) vertical(x, 0.02);
    if (!mids.length) vertical(range(rng, -0.4, 0.4), 0.02);
    for (let f = 1; f < lot.floors; f++) horizontal(f * FLOOR + 2.5, 0.012);
    b.end();
  } else if (lot.facade === "tiles") {
    b.begin("tile movement joints", "flush");
    for (const x of mids) vertical(x, 0.016);
    b.end();
  } else if (lot.facade === "iron") {
    b.begin("floor-line flashing");
    for (let f = 1; f < lot.floors; f++) {
      const y = f * FLOOR;
      for (const [p, q] of occ.gaps(-L / 2 + 0.05, L / 2 - 0.05, y - 0.1, y + 0.06)) {
        if (q - p < 0.3) continue;
        b.box("metal", GALV, q - p, 0.06, 0.012, (p + q) / 2, y, 0.03);
        b.box("metalFine", GALV, q - p, 0.012, 0.055, (p + q) / 2, y + 0.03, 0.0275);
      }
    }
    b.end();
  }
}

// ---- the set pieces ---------------------------------------------------------

/** A steep 外階段 up to a steel door on the first floor of the near
 * right-hand shutter building, x from 0.85 (landing) to 4.3 (foot). */
function stair(c: Ctx): void {
  const { b, rng, occ } = c;
  const top = 3.0, xl0 = 0.85, xl1 = 1.8, foot = 4.3;
  const n = 14, rise = top / n, go = (foot - xl1) / n;
  const zi = 0.33, zo = 1.06, zm = (zi + zo) / 2;
  const paint = STEEL_PAINT;
  const rust = () => pick(rng, RUST);
  b.begin("external steel stair");
  // Landing: checker plate deck on channels, knee-braced to the wall.
  b.box("metal", "#3d3833", xl1 - xl0, 0.035, zo + 0.02 - 0.05, (xl0 + xl1) / 2, top - 0.0175, (zo + 0.07) / 2);
  b.box("metal", paint, xl1 - xl0, 0.15, 0.04, (xl0 + xl1) / 2, top - 0.11, zo + 0.02);
  for (const x of [xl0 + 0.04, xl1 - 0.04]) {
    b.box("metal", paint, 0.05, 0.12, zo, x, top - 0.1, zo / 2);
    b.add("metal", barGeo(V(x, 2.45, 0.02), V(x, top - 0.16, zo - 0.05), 0.05, 0.04), paint);
    b.box("metalFine", paint, 0.12, 0.16, 0.01, x, 2.45, 0.005);
  }
  // Stringers: channels along the slope, one each side.
  for (const z of [zi, zo]) {
    const a = V(foot + 0.06, -0.08, z), e = V(xl1, top - 0.08, z);
    b.add("metal", barGeo(a, e, 0.2, 0.035), paint);
  }
  // Treads: plates with a bent nosing, on little angle seats.
  for (let k = 1; k < n; k++) {
    const y = k * rise, x = foot - (k - 0.5) * go;
    b.box("metal", "#3d3833", go + 0.03, 0.03, zo - zi - 0.04, x, y - 0.015, zm);
    b.box("metalFine", paint, 0.02, 0.05, zo - zi - 0.04, x - go / 2 - 0.005, y - 0.03, zm);
  }
  // Base plates and a concrete pad at the foot.
  for (const z of [zi, zo]) b.box("metalFine", rust(), 0.16, 0.015, 0.14, foot + 0.02, 0.0075, z);
  b.box("concrete", "#7e7d79", 0.34, 0.06, zo - zi + 0.24, foot + 0.02, 0.03, zm);
  // Handrails both sides of the flight, vertical balusters between.
  const rail = 0.88;
  for (const z of [zi, zo]) {
    const a = V(foot - 0.02, rail + 0.02, z), e = V(xl1, top + rail, z);
    b.rod("metal", paint, a, e, 0.021);
    b.rod("metalFine", paint, V(foot - 0.02, rail * 0.5, z), V(xl1, top + rail * 0.5, z), 0.01);
    for (let x = foot - 0.06; x > xl1 + 0.05; x -= 0.15) {
      const t = (foot - x) / (foot - xl1);
      const yb = t * top;
      b.rod("metalFine", paint, V(x, yb - 0.02, z), V(x, yb + rail, z), 0.008, 5);
    }
  }
  // The landing's rails: along its front and across its open end.
  b.rod("metal", paint, V(xl1, top + rail, zo), V(xl0, top + rail, zo), 0.021);
  b.rod("metal", paint, V(xl0, top + rail, zo), V(xl0, top + rail, 0.04), 0.021);
  b.rod("metal", paint, V(xl1, top + rail, zi), V(xl1, top + rail, 0.04), 0.021);
  for (let x = xl0 + 0.02; x <= xl1 + 0.001; x += 0.11) b.rod("metalFine", paint, V(x, top, zo), V(x, top + rail, zo), 0.008, 5);
  for (let z = 0.12; z < zo; z += 0.11) b.rod("metalFine", paint, V(xl0, top, z), V(xl0, top + rail, z), 0.008, 5);
  b.box("metal", paint, 0.05, rail, 0.05, xl0, top + rail / 2, zo);
  // Wall ties under the upper flight, where it clears the shutter boxes.
  for (const x of [2.15, 2.75]) {
    const y = ((foot - x) / (foot - xl1)) * top - 0.2;
    b.box("metalFine", paint, 0.04, 0.04, zi, x, y, zi / 2);
    b.box("metalFine", paint, 0.1, 0.14, 0.01, x, y, 0.005);
  }
  // The steel door it serves, with frame, lever, a hood and a dead lamp.
  const dx = (xl0 + xl1) / 2 + 0.04;
  b.box("metal", "#5d6063", 0.78, 1.95, 0.045, dx, top + 0.975, 0.0225);
  b.box("metalFine", "#3c3e40", 0.86, 0.05, 0.06, dx, top + 1.975, 0.03);
  for (const s of [-1, 1]) b.box("metalFine", "#3c3e40", 0.04, 2.0, 0.06, dx + s * 0.41, top + 1.0, 0.03);
  b.box("metalFine", "#c7c9cb", 0.12, 0.022, 0.035, dx - 0.27, top + 0.98, 0.06);
  b.box("metalFine", "#888b8e", 0.26, 0.03, 0.01, dx, top + 1.55, 0.05);
  b.box("metal", "#6f7275", 1.05, 0.04, 0.5, dx, top + 2.2, 0.25);
  b.box("plasticFine", "#e8e3d5", 0.12, 0.08, 0.08, dx + 0.32, top + 2.08, 0.06);
  b.end();
  b.begin("stair rust streaks", "flush");
  for (const x of [xl0 + 0.04, xl1 - 0.04]) b.decal("rust", 0.18, 0.6, x, 2.45 - 0.08 - 0.3);
  b.decal("blot", 0.3, 0.45, dx - 0.2, top + 0.4, 0.047);
  b.decal("rust", 0.7, 0.5, dx, top + 2.18 - 0.27);
  b.end();
  occ.add(xl0 - 0.05, foot + 0.1, -1, top + 2.3, "stair");
}

/** A caged steel ladder from above the shop window up over the parapet. */
function ladder(c: Ctx, x: number): void {
  const { b, rng, occ, H } = c;
  const y0 = 3.15, z = 0.21, hw = 0.21;
  const col = GALV;
  b.begin("caged roof-access ladder");
  for (const s of [-1, 1]) {
    const lx = x + s * hw;
    b.pipe("metal", col, [V(lx, y0, z), V(lx, H + 0.95, z), V(lx, H + 1.12, 0.04), V(lx, H + 1.12, -0.22), V(lx, H + 0.14, -0.3)], 0.019, 8, 1.2);
    // Stand-off brackets to the wall.
    for (let y = y0 + 0.35; y < H - 0.6; y += 1.5) {
      b.box("metalFine", col, 0.04, 0.012, z, lx, y, z / 2);
      b.box("metalFine", col, 0.08, 0.12, 0.008, lx, y, 0.004);
    }
  }
  for (let y = y0 + 0.25; y < H + 0.9; y += 0.3) b.rod("metalFine", col, V(x - hw, y, z), V(x + hw, y, z), 0.011, 6);
  // The cage: hoops and straps from 5.2 m up.
  const rc = 0.36, cz = z;
  const yc0 = 5.2, yc1 = H + 0.85;
  for (let y = yc0; y <= yc1 + 0.001; y += (yc1 - yc0) / Math.max(1, Math.round((yc1 - yc0) / 0.9))) {
    b.add("metal", new TorusGeometry(rc, 0.013, 4, 16, Math.PI).rotateX(Math.PI / 2).translate(x, y, cz), col);
  }
  for (const a of [0.12, 0.5, 0.88].map((t) => t * Math.PI)) {
    b.rod("metalFine", col, V(x + rc * Math.cos(a), yc0, cz + rc * Math.sin(a)), V(x + rc * Math.cos(a), yc1, cz + rc * Math.sin(a)), 0.01, 5);
  }
  b.end();
  b.begin("ladder rust streaks", "flush");
  for (const s of [-1, 1]) for (let y = y0 + 0.35; y < H - 0.6; y += 1.5) if (rng() < 0.7) b.decal("rust", 0.12, 0.7, x + s * hw, y - 0.38);
  b.end();
  occ.add(x - rc - 0.05, x + rc + 0.05, y0 - 0.05, H + 1, "ladder");
}

/** An empty billboard frame on the roof, edge-on to the lane at x, from
 * z0 back over the roof. Rusting angle steel, a few torn panels. */
function billboard(c: Ctx, x: number, W: number, z0: number): void {
  const { b, rng, H } = c;
  const z1 = z0 - W, zm = (z0 + z1) / 2;
  const yb = H + 1.25, yt = yb + 1.7;
  const rust = () => pick(rng, RUST);
  const ang = (a: Vector3, e: Vector3, w = 0.05) => b.add("metal", barGeo(a, e, w, w), rust());
  b.begin("rooftop billboard frame");
  // Legs, with back-stays out to both sides and diagonals between.
  const legs = [z0 - 0.08, zm, z1 + 0.08];
  for (const z of legs) {
    ang(V(x, H + 0.02, z), V(x, yt + 0.05, z), 0.06);
    for (const s of [-1, 1]) ang(V(x, yb + 0.5, z), V(x + s * 0.95, H + 0.02, z), 0.045);
    b.box("metalFine", rust(), 0.22, 0.02, 0.22, x, H + 0.01, z);
    for (const s of [-1, 1]) b.box("concrete", "#6f6e6a", 0.25, 0.12, 0.25, x + s * 0.95, H + 0.06, z);
  }
  for (let k = 0; k + 1 < legs.length; k++) {
    ang(V(x, H + 0.1, legs[k]), V(x, yb - 0.05, legs[k + 1]), 0.04);
    ang(V(x, yb - 0.05, legs[k]), V(x, H + 0.1, legs[k + 1]), 0.04);
  }
  // The face frame and its grid of panel bearers.
  ang(V(x, yb, z0), V(x, yb, z1));
  ang(V(x, yt, z0), V(x, yt, z1));
  ang(V(x, (yb + yt) / 2, z0), V(x, (yb + yt) / 2, z1), 0.04);
  for (let k = 0; k <= 4; k++) {
    const z = z0 + ((z1 - z0) * k) / 4;
    ang(V(x, yb, z), V(x, yt, z), k % 4 === 0 ? 0.05 : 0.04);
  }
  // A catwalk along the foot, with its rail.
  b.box("metalFine", rust(), 0.45, 0.025, W, x - 0.3, yb - 0.1, zm);
  for (let z = z0; z >= z1 - 0.001; z -= W / 4) b.rod("metalFine", rust(), V(x - 0.5, yb - 0.1, z), V(x - 0.5, yb + 0.85, z), 0.012, 5);
  b.rod("metalFine", rust(), V(x - 0.5, yb + 0.85, z0), V(x - 0.5, yb + 0.85, z1), 0.014, 6);
  // Dead floodlights on goose-necks above the face.
  for (const t of [0.2, 0.5, 0.8]) {
    const z = z0 + (z1 - z0) * t;
    b.pipe("metalFine", rust(), [V(x, yt, z), V(x, yt + 0.3, z), V(x - 0.45, yt + 0.42, z)], 0.014, 6, 1.2);
    b.box("metal", "#3b3d3e", 0.16, 0.12, 0.22, x - 0.5, yt + 0.38, z, 0, 0, -0.5);
  }
  // Torn remnants of the last advert, both faces, faded.
  for (const side of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      if (rng() < 0.4) continue;
      const pz = z0 + (z1 - z0) * (k + 0.5) / 4;
      const ph = range(rng, 0.25, 0.8);
      const py = rng() < 0.5 ? yt - ph / 2 - 0.03 : yb + ph / 2 + 0.03;
      b.box("plastic", pick(rng, ["#b4a684", "#8f9da3", "#c9c2b0", "#9b6e5c"]), 0.006, ph, W / 4 - range(rng, 0.05, 0.25), x + side * 0.035, py, pz, range(rng, -0.04, 0.04));
    }
  }
  b.end();
}

/** The shop kitchens' exhaust hoods over the canopy, where the steam is. */
function kitchenHood(c: Ctx): void {
  const { b, L } = c;
  const x = -L / 2 + 0.72;
  b.begin("kitchen exhaust hood");
  b.box("metalFine", "#a3a7aa", 0.34, 0.3, 0.012, x, 3.0, 0.006);
  b.box("metal", "#a3a7aa", 0.3, 0.22, 0.2, x, 3.0, 0.11);
  b.box("metalFine", "#a3a7aa", 0.32, 0.02, 0.24, x, 3.12, 0.13, 0.2);
  b.box("metalFine", DARK, 0.26, 0.012, 0.17, x, 2.885, 0.11);
  b.end();
  b.begin("kitchen grease stain", "flush");
  b.decal("soot", 0.62, 1.4, x, 3.12 + 0.7, 0.004, true);
  b.end();
  c.occ.add(x - 0.2, x + 0.2, 2.8, 4.5, "vent");
}

// ---- materials --------------------------------------------------------------

/** Rain: surfaces facing up hold a film of water (glossy, darker), and
 * every surface carries faint vertical runs where water has tracked down. */
function wet(mat: MeshStandardMaterial, top: number, darken: number, streak: number): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.wetTop = { value: top };
    shader.uniforms.wetDarken = { value: darken };
    shader.uniforms.wetStreak = { value: streak };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFdN;\nvarying vec3 vFdP;")
      .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nvFdN = mat3(modelMatrix) * objectNormal;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFdP = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
      varying vec3 vFdN;
      varying vec3 vFdP;
      uniform float wetTop;
      uniform float wetDarken;
      uniform float wetStreak;`).replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
      {
        float wetUp = smoothstep(0.35, 0.85, (gl_FrontFacing ? 1.0 : -1.0) * normalize(vFdN).y);
        float lane = floor((vFdP.x + vFdP.z) * 41.0);
        float h = fract(sin(lane * 12.9898) * 43758.5453);
        float run = smoothstep(0.2, 1.0, sin(vFdP.y * (1.3 + h * 2.0) + h * 40.0) * 0.5 + 0.5);
        float s = wetStreak * h * run;
        roughnessFactor = mix(roughnessFactor * (1.0 - 0.55 * s), wetTop, wetUp);
        diffuseColor.rgb *= mix(1.0, wetDarken, wetUp) * (1.0 - 0.18 * s);
      }`,
    );
  };
  mat.customProgramCacheKey = () => "facade-detail-wet";
}

function materials(): Record<Bucket, MeshStandardMaterial> {
  const metal = new MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.32 });
  wet(metal, 0.1, 0.9, 1);
  const plastic = new MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.38 });
  wet(plastic, 0.08, 0.85, 1);
  const concrete = new MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.82 });
  wet(concrete, 0.18, 0.7, 0.8);
  const seam = new MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const decal = new MeshStandardMaterial({
    map: decalAtlas(),
    roughness: 0.32,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return { metal, metalFine: metal, plastic, plasticFine: plastic, concrete, seam, decal };
}

// ---- entry point ------------------------------------------------------------

/** Lot indices of the set pieces. */
const STAIR_LOT = LOTS.findIndex((l) => l.side === 1 && l.from === 14);
const LADDER_LOT = LOTS.findIndex((l) => l.kind === "gallery");
const BILLBOARD_LOTS = [LOTS.findIndex((l) => l.kind === "ramen"), LOTS.findIndex((l) => l.kind === "yakitori"), LOTS.findIndex((l) => l.side === 1 && l.to === -46)];

function build(seed: number): Batch {
  const b = new Batch();
  const roofs = roofReplay();
  const sites = upperFloorSurvey();
  const budget = { n: 24 };
  sites.forEach((site, index) => {
    const lot = site.lot;
    const L = site.L, H = lot.floors * FLOOR + 0.5;
    b.setLot(index);
    const occ = survey(site);
    const masonry = lot.facade !== "iron";
    const c: Ctx = { b, rng: mulberry(seed * 977 + index * 131 + 7), site, occ, L, H, zv: masonry ? 0.155 : 0.06, masonry };
    roofline(c);
    if (index === STAIR_LOT) stair(c);
    if (index === LADDER_LOT) {
      // Up a clear strip between two window columns.
      const ws = site.windows.filter((w) => w.f === 1).sort((p, q) => p.x - q.x);
      const x = ws.slice(1).map((w, k) => (w.x + ws[k].x) / 2).find((m) => occ.free(m - 0.42, m + 0.42, 3.1, H - 0.6));
      if (x !== undefined) ladder(c, x);
    }
    if (BILLBOARD_LOTS.includes(index)) {
      // Clear of street.ts's water tank and aerial mast with its guy wires,
      // as near the front of the roof as they allow.
      const W = 3.2;
      const roof = roofs[index];
      const clear = (x: number, z0: number) => {
        const near = (p: { x: number; z: number } | null, r: number) =>
          p !== null && Math.abs(p.x - x) < r + 1.15 && p.z - r < z0 + 0.15 && p.z + r > z0 - W - 0.15;
        return !near(roof.tank, 0.7) && !near(roof.mast, 1.3);
      };
      let spot: [number, number] | null = null;
      for (const z0 of [-0.75, -4.7]) {
        for (let k = 0; k <= 20 && !spot; k++) {
          const x = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.1 + (lot.side < 0 ? -0.6 : 0.6);
          if (Math.abs(x) < L / 2 - 1.15 && clear(x, z0)) spot = [x, z0];
        }
        if (spot) break;
      }
      if (spot) billboard(c, spot[0], W, spot[1]);
    }
    if (lot.kind === "ramen" || lot.kind === "yakitori") kitchenHood(c);
    drains(c);
    heaters(c, budget);
    vents(c);
    wiring(c);
    grilles(c);
    joints(c);
  });
  return b;
}

/** Upper-facade secondary detail, in world space: add the group at the
 * origin. Seven meshes, no lights. `userData.items` lists every placed
 * piece with its bounds (lot frame and world), for checks. */
export function facadeDetail(seed = 23): Group {
  const b = build(seed);
  const mats = materials();
  const group = new Group();
  group.name = "facade-detail";
  const cast: Record<Bucket, boolean> = { metal: true, metalFine: false, plastic: true, plasticFine: false, concrete: true, seam: false, decal: false };
  for (const bucket of BUCKETS) {
    const parts = b.parts.get(bucket)!;
    if (!parts.length) continue;
    const geo = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!geo) continue;
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    const mesh = new Mesh(geo, mats[bucket]);
    mesh.name = `facade-detail-${bucket}`;
    mesh.castShadow = cast[bucket];
    mesh.receiveShadow = bucket !== "decal";
    if (bucket === "decal") mesh.renderOrder = 2;
    group.add(mesh);
  }
  group.userData.items = b.items;
  return group;
}
