/** Drinks vending machines (自動販売機) for the vending lots.
 *
 * Each machine is built the way the real ones are: a steel cabinet with a
 * deep door. The door's upper half is a recessed display, a white backboard
 * lit by a fluorescent tube under the header, three shelves of sample cans and
 * PET bottles, each shelf fronted by a price rail with a lamp button under
 * every sample (a few showing the red 売切), and a pane of rain-beaded glass
 * between the rails. Above it a backlit header carries the (made-up) drinks
 * company; below it a lit poster, the payment column (IC reader, coin slot,
 * return lever, note acceptor, change cup) and the take-out bin with its
 * flap. The sides carry the company livery, stickers and a vent, all of it
 * streaked and grimy at the foot. One bank gets a plastic recycling box.
 *
 * Draw calls: every static part is merged into one mesh per material for the
 * whole bank; the samples are two instanced meshes (cans, bottles) that pick
 * their label from a shared atlas per instance. Emissive materials keep
 * emissive / emissiveMap / emissiveIntensity set so the CPU light bake sees
 * them; the glass is transparent below the bake's opacity cut so the bake
 * looks through it. */
import {
  AdditiveBlending,
  BufferAttribute,
  BoxGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Vector2,
  Vector3,
  type BufferGeometry,
  type IUniform,
  type Material,
  type Texture,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  STOCK_GRID,
  STOCK_LABEL_V,
  STOCK_SWATCH,
  vendingGlow,
  vendingSkin,
  vendingStock,
  wetGlass,
  type GlowRow,
  type StockItem,
  type UVRect,
  type VendingBrand,
} from "./textures";
import { wetFixture } from "./weathering";

// ---- dimensions (machine-local metres: x across, y up, z out of the wall) --
/** Cabinet footprint; the machine's centre sits `z` out from the wall. */
const W = 1.0, H = 1.83, D = 0.72;
/** Front face of the door. The cabinet runs from the back to DOOR_Z. */
const FRONT = D / 2, DOOR_Z = 0.14;
/** Display window: half width, bottom, row pitch, rows and columns. */
const WIN_X = 0.43, WIN_Y = 1.025, ROW = 0.205, ROWS = 3, COLS = 9;
const BOARD_Z = 0.145, GLASS_Z = 0.341, RAIL_Z = 0.3445;
/** How bright the inside of the machine glows (emissiveIntensity). */
const GLOW = 1.5;
/** Chance a selection shows 売切. */
const SOLD_OUT = 0.09;

// ---- the stock ---------------------------------------------------------------
type Shape = "can" | "pet";
interface Product extends StockItem {
  supplier?: VendingBrand;
  shape: Shape;
  /** Radius and height scale of the base can / bottle. */
  scale: [number, number];
  price: number;
  hot?: boolean;
  hotOnly?: boolean;
}

const BRANDS = {
  white: { campaign: "tea", jp: "伊藤園", en: "ITO EN", tag: "お〜いお茶", bg: "#f6f9fc", ink: "#007441", accent: "#94c65f" },
  blue: { campaign: "coffee", jp: "サントリー", en: "SUNTORY", tag: "天然水  ・  BOSS", bg: "#063b92", ink: "#ffffff", accent: "#50c8ea" },
  red: { campaign: "cola", jp: "コカ・コーラ", en: "Coca-Cola", tag: "コールドドリンク", bg: "#cf101c", ink: "#ffffff", accent: "#ffe6d8" },
  dark: { campaign: "coffee", jp: "アサヒ飲料", en: "Asahi", tag: "WONDA  ・  十六茶", bg: "#102e58", ink: "#f6f8ff", accent: "#38aee6" },
} satisfies Record<string, VendingBrand>;

/** One cell per product. Unmarked staples can appear in any cabinet. */
const PRODUCTS: Product[] = [
  { supplier: BRANDS.white, name: "お〜いお茶", sub: "伊藤園", size: "525ml", bg: "#3f8f2a", fg: "#f4ffe0", cap: "#2f7a2a", liquid: "#a5b84e", shape: "pet", scale: [1, 0.95], price: 160, hot: true },
  { supplier: BRANDS.blue, name: "天然水", sub: "SUNTORY", size: "550ml", bg: "#e8f4fb", fg: "#1268a8", cap: "#1d74c4", liquid: "#cfe6f2", shape: "pet", scale: [1.03, 0.97], price: 120 },
  { supplier: BRANDS.blue, name: "BOSS", sub: "無糖ブラック", size: "185g", bg: "#141518", fg: "#d9b27a", cap: "#c7cbd0", liquid: "#2a1a10", shape: "can", scale: [0.82, 0.86], price: 130, hot: true },
  { supplier: BRANDS.dark, name: "WONDA", sub: "金の微糖", size: "185g", bg: "#7a3b16", fg: "#ffe0a0", cap: "#c7cbd0", liquid: "#2a1a10", shape: "can", scale: [0.82, 0.86], price: 130, hot: true },
  { name: "SODA", sub: "強炭酸水", size: "350ml", bg: "#1240c8", fg: "#ffffff", cap: "#c7cbd0", liquid: "#dfe8ff", shape: "can", scale: [1, 1], price: 140 },
  { supplier: BRANDS.red, name: "Coca-Cola", sub: "コカ・コーラ", size: "350ml", bg: "#a40f1a", fg: "#fff2e8", cap: "#c7cbd0", liquid: "#2a1208", shape: "can", scale: [1, 1], price: 140 },
  { name: "LEMON", sub: "レモン炭酸", size: "350ml", bg: "#f2d21c", fg: "#1d5a33", cap: "#c7cbd0", liquid: "#f6ec9a", shape: "can", scale: [1, 1], price: 140 },
  { supplier: BRANDS.red, name: "AQUARIUS", sub: "アクエリアス", size: "500ml", bg: "#9fdcf0", fg: "#0a3f9a", cap: "#1a4fb0", liquid: "#e6f3f7", shape: "pet", scale: [1, 0.95], price: 160 },
  { name: "紅茶", sub: "ミルクティー", size: "430ml", bg: "#f0d2b0", fg: "#8a2a14", cap: "#ffffff", liquid: "#c88a55", shape: "pet", scale: [0.97, 0.88], price: 160, hot: true },
  { name: "ほうじ茶", sub: "香ばし焙煎", size: "500ml", bg: "#6b3a1c", fg: "#f6e7c8", cap: "#6b3a1c", liquid: "#8a4b1e", shape: "pet", scale: [1, 0.95], price: 160, hot: true },
  { supplier: BRANDS.dark, name: "十六茶", sub: "ノンカフェイン", size: "600ml", bg: "#e0b24a", fg: "#5a2a0c", cap: "#d8a23a", liquid: "#b0702a", shape: "pet", scale: [1.06, 1], price: 150 },
  { name: "ENERGY", sub: "炭酸飲料", size: "500ml", bg: "#101010", fg: "#b6ff2a", cap: "#c7cbd0", liquid: "#e8ff9a", shape: "can", scale: [1, 1.3], price: 210 },
  { name: "MELON", sub: "メロンソーダ", size: "350ml", bg: "#3fbf5a", fg: "#ffffff", cap: "#c7cbd0", liquid: "#7ee08e", shape: "can", scale: [1, 1], price: 140 },
  { name: "みかん", sub: "果汁30%", size: "350ml", bg: "#f07c1d", fg: "#ffffff", cap: "#c7cbd0", liquid: "#ffb04a", shape: "can", scale: [1, 1], price: 140 },
  { name: "コーン", sub: "ポタージュ", size: "185g", bg: "#f4d24a", fg: "#7a3a10", cap: "#c7cbd0", liquid: "#f4d24a", shape: "can", scale: [0.84, 0.88], price: 140, hot: true, hotOnly: true },
  { supplier: BRANDS.white, name: "しるこ", sub: "伊藤園", size: "185g", bg: "#5a1e2a", fg: "#f3e2c8", cap: "#c7cbd0", liquid: "#5a1e2a", shape: "can", scale: [0.84, 0.88], price: 140, hot: true, hotOnly: true },
];

function brandFor(body: string, i: number): VendingBrand {
  const c = new Color(body);
  if (c.r > 0.6 && c.g > 0.6 && c.b > 0.6) return i % 2 ? BRANDS.dark : BRANDS.white;
  if (c.b > c.r) return BRANDS.blue;
  if (c.r > c.b) return BRANDS.red;
  return BRANDS.dark;
}

// ---- sample geometry: lathed profiles with atlas-cell UVs ---------------------
type Part = "label" | "lid" | "cap" | "liquid";
const CAN: [number, number, Part][] = [
  [0, 0.002, "lid"], [0.024, 0, "lid"], [0.031, 0.006, "lid"], [0.033, 0.013, "lid"],
  [0.033, 0.0135, "label"], [0.033, 0.106, "label"],
  [0.033, 0.1065, "lid"], [0.0295, 0.116, "lid"], [0.0285, 0.1215, "lid"], [0.026, 0.1205, "lid"], [0, 0.119, "lid"],
];
const PET: [number, number, Part][] = [
  [0, 0.003, "liquid"], [0.025, 0, "liquid"], [0.031, 0.007, "liquid"], [0.031, 0.03, "liquid"],
  [0.031, 0.0305, "label"], [0.031, 0.092, "label"],
  [0.031, 0.0925, "liquid"], [0.029, 0.108, "liquid"], [0.021, 0.124, "liquid"], [0.0125, 0.135, "liquid"], [0.0115, 0.139, "liquid"],
  [0.0128, 0.1395, "cap"], [0.0128, 0.157, "cap"], [0.011, 0.16, "cap"], [0, 0.16, "cap"],
];

/** A lathed sample with cell-local UVs: the label wraps (u = 0.5 faces +z),
 * everything else samples its flat swatch. */
function sampleGeometry(profile: [number, number, Part][]): LatheGeometry {
  const n = profile.length;
  const geo = new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), 18, Math.PI);
  const ys = profile.filter((p) => p[2] === "label").map((p) => p[1]);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  const uv = geo.attributes.uv;
  for (let k = 0; k < uv.count; k++) {
    const [, y, part] = profile[k % n];
    if (part === "label") uv.setY(k, STOCK_LABEL_V[0] + ((y - y0) / (y1 - y0)) * (STOCK_LABEL_V[1] - STOCK_LABEL_V[0]));
    else uv.setXY(k, STOCK_SWATCH[part], STOCK_SWATCH.v);
  }
  return geo;
}

let shared: { atlas: Texture; can: LatheGeometry; pet: LatheGeometry } | null = null;
function stock() {
  shared ??= { atlas: vendingStock(PRODUCTS), can: sampleGeometry(CAN), pet: sampleGeometry(PET) };
  return shared;
}

/** Sample material: picks its atlas cell per instance, glows a little where
 * it faces the tube-lit glass, and dims with the bank's failing tube. */
function stockMaterial(map: Texture, flick: IUniform<number>, can: boolean): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    map,
    emissiveMap: map,
    emissive: new Color("#ffffff"),
    emissiveIntensity: 0.9,
    roughness: can ? 0.3 : 0.14,
    metalness: can ? 0.55 : 0,
  });
  const scale = (1 / STOCK_GRID).toFixed(4);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.stockFlick = flick;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec2 stockCell;\nattribute float stockLit;\nuniform float stockFlick;\nvarying float vStockLight;",
      )
      .replace(
        "#include <uv_vertex>",
        `#include <uv_vertex>
        #ifdef USE_MAP
          vMapUv = vMapUv * ${scale} + stockCell;
        #endif
        #ifdef USE_EMISSIVEMAP
          vEmissiveMapUv = vEmissiveMapUv * ${scale} + stockCell;
        #endif`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
        vStockLight = (0.25 + 0.75 * smoothstep(-0.3, 0.9, objectNormal.z)) * mix(stockFlick, 1.0, stockLit);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vStockLight;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vStockLight;");
  };
  m.customProgramCacheKey = () => "vending-stock";
  return m;
}

// ---- the fluorescent tube -----------------------------------------------------
const hash = (a: number, b = 0) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** An ageing tube: steady nearly always; every 16-38 s (most cycles skip) a
 * brief stutter of 0.1-0.7 s, then a quick dim re-strike. 0..1. */
function hum(seed: number, t: number): number {
  const period = 16 + 22 * hash(seed, 1);
  const k = Math.floor(t / period);
  const local = t - k * period;
  if (hash(seed + k, 2) < 0.45) return 1;
  const start = period * (0.1 + 0.7 * hash(seed + k, 3));
  const len = 0.1 + 0.6 * hash(seed + k, 4);
  const since = local - start;
  if (since < 0) return 1;
  if (since > len) {
    const r = (since - len) / 0.4;
    return r >= 1 ? 1 : 0.8 + 0.2 * r;
  }
  const step = Math.floor(since * (30 + 40 * hash(seed + k, 5)));
  const h = hash(seed * 2.3 + step, k);
  return h > 0.3 ? 0.86 + 0.14 * h : 0.3 + 0.3 * h;
}

// ---- merging ------------------------------------------------------------------
/** Collects transformed copies of geometry per material and merges each set
 * into one mesh. Materials in `colored` get a per-part vertex colour. */
class Merger {
  private readonly buckets = new Map<Material, BufferGeometry[]>();
  constructor(private readonly colored: Set<Material>) {}

  add(mat: Material, geo: BufferGeometry, m: Matrix4, color?: Color, rect?: UVRect): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
    g.morphAttributes = {};
    g.clearGroups();
    if (rect) {
      const uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, rect[0] + uv.getX(k) * (rect[2] - rect[0]), rect[1] + uv.getY(k) * (rect[3] - rect[1]));
    }
    g.applyMatrix4(m);
    if (this.colored.has(mat)) {
      const c = color ?? new Color(1, 1, 1);
      const n = g.attributes.position.count;
      const arr = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) c.toArray(arr, k * 3);
      g.setAttribute("color", new BufferAttribute(arr, 3));
    }
    const list = this.buckets.get(mat);
    if (list) list.push(g);
    else this.buckets.set(mat, [g]);
  }

  build(parent: Group, shadows: Set<Material>): void {
    for (const [mat, list] of this.buckets) {
      const geo = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!geo) continue;
      const mesh = new Mesh(geo, mat);
      mesh.castShadow = shadows.has(mat);
      mesh.receiveShadow = shadows.has(mat);
      parent.add(mesh);
    }
  }
}

const unitBox = new BoxGeometry(1, 1, 1);
const unitPlane = new PlaneGeometry(1, 1);
const button = new CapsuleGeometry(0.005, 0.02, 2, 6);
const disc = new CylinderGeometry(1, 1, 1, 22);

export interface VendingOptions {
  /** Any number; picks the brands, stock, sold-outs and which tube fails. */
  seed: number;
  /** Body colour of each machine, left to right. */
  bodies: string[];
  /** Spacing of the machines along the wall, centred on x = 0. */
  pitch: number;
  /** Distance of each machine's centre from the wall. */
  z: number;
  /** Where along the wall to stand a recycling box, or null for none. */
  recycleX: number | null;
}

export interface VendingBank {
  group: Group;
  /** Combined display and header emitter, in the bank's local coordinates. */
  display: { width: number; height: number; y: number; z: number; intensity: number };
  /** Advance the failing tube; returns the bank's light output, 0..1. */
  tick(t: number): number;
}

/** A row of vending machines against a wall (the group's +z faces the street). */
export function vendingBank(o: VendingOptions): VendingBank {
  const group = new Group();
  const n = o.bodies.length;
  let s = (Math.abs(Math.floor(o.seed)) % 233280) + 1;
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const brands = o.bodies.map((b, i) => brandFor(b, i + Math.abs(o.seed)));
  const failing = Math.floor(rand() * n);

  // What each machine sells, row by row (row 0 at the bottom).
  const cold = PRODUCTS.map((p, i) => ({ p, i })).filter((x) => !x.p.hotOnly);
  const hot = PRODUCTS.map((p, i) => ({ p, i })).filter((x) => x.p.hot);
  const layout = o.bodies.map((_, k) =>
    Array.from({ length: ROWS }, (_r, r) => {
      // Winter: the bottom row of most machines is あったか〜い.
      const isHot = r === 0 && (k + o.seed) % 3 !== 2;
      const pool = (isHot ? hot : cold).filter(({ p }) => !p.supplier || p.supplier === brands[k]);
      const start = Math.floor(rand() * pool.length);
      const items = Array.from({ length: COLS }, (_c, c) => pool[(start + c + Math.floor(rand() * 2)) % pool.length]);
      // Reserve a pair of facing slots for the advertised range.
      const featured = pool.filter(({ p }) => p.supplier === brands[k]);
      if (featured.length) {
        const slot = (start + r) % (COLS - 1);
        items.fill(featured[r % featured.length], slot, slot + 2);
      }
      const sold = items.map(() => rand() < SOLD_OUT);
      return { hot: isHot, items, sold };
    }),
  );
  const rows: GlowRow[][] = layout.map((m) => m.map((r) => ({ hot: r.hot, prices: r.items.map((x) => x.p.price), sold: r.sold })));
  const glowArt = vendingGlow(brands, rows, Math.abs(o.seed));
  const skinArt = vendingSkin(o.bodies, brands, Math.abs(o.seed));
  const wet = wetGlass(Math.abs(o.seed));

  // ---- materials ----
  const paint = new MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.3 });
  const skin = new MeshStandardMaterial({ map: skinArt.texture, roughness: 0.4, metalness: 0.2 });
  wetFixture(paint, 0.13, 0.92, 0.7);
  wetFixture(skin, 0.15, 0.94, 0.55);
  const glow = new MeshStandardMaterial({
    color: "#000000",
    emissive: new Color("#ffffff"),
    emissiveMap: glowArt.texture,
    emissiveIntensity: GLOW,
    roughness: 0.25,
  });
  const tube = glow.clone();
  const metal = new MeshStandardMaterial({ color: "#b9bec4", metalness: 0.9, roughness: 0.28 });
  const black = new MeshStandardMaterial({ color: "#121316", metalness: 0.2, roughness: 0.32 });
  // Two layers of glass: a faint tinted film carrying the beads and the dust
  // (normal blending), and the reflection alone, added on top (black base, so
  // only the specular of the street and the drops comes through).
  const film = new MeshStandardMaterial({ color: "#ffffff", map: wet.map, roughness: 0.3, transparent: true, opacity: 0.5, depthWrite: false });
  const sheen = new MeshStandardMaterial({
    color: "#000000",
    normalMap: wet.normal,
    roughness: 0.04,
    metalness: 0,
    transparent: true,
    opacity: 0.5,
    blending: AdditiveBlending,
    depthWrite: false,
    envMapIntensity: 3,
  });
  const flick: IUniform<number> = { value: 1 };

  const merge = new Merger(new Set([paint]));
  const m4 = new Matrix4(), q = new Quaternion(), e = new Euler(), p = new Vector3(), sc = new Vector3();
  let ox = 0, oz = 0;
  const place = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
    m4.compose(p.set(x + ox, y, z + oz), q.setFromEuler(e.set(rx, ry, rz)), sc.set(sx, sy, sz));
  const box = (mat: Material, w: number, h: number, d: number, x: number, y: number, z: number, color?: Color, rect?: UVRect, rx = 0) =>
    merge.add(mat, unitBox, place(x, y, z, rx, 0, 0, w, h, d), color, rect);
  const plane = (mat: Material, w: number, h: number, x: number, y: number, z: number, rect?: UVRect, ry = 0) =>
    merge.add(mat, unitPlane, place(x, y, z, 0, ry, 0, w, h, 1), undefined, rect);
  const uvG = glowArt.uv, uvS = skinArt.uv;
  const trim = new Color("#2a2c30");
  const cabinet = new RoundedBoxGeometry(W, H, FRONT + DOOR_Z, 3, 0.03);
  const samples: Record<Shape, { m: Matrix4; cell: number; lit: number }[]> = { can: [], pet: [] };

  o.bodies.forEach((hex, k) => {
    ox = (k - (n - 1) / 2) * o.pitch;
    oz = o.z;
    const body = new Color(hex);
    const lit = k === failing ? tube : glow;

    // Cabinet, top cap and the deep door around the display.
    merge.add(paint, cabinet, place(0, H / 2, (DOOR_Z - FRONT) / 2), body);
    box(paint, W, 0.03, D + 0.01, 0, H + 0.015, 0, trim);
    const dz = (DOOR_Z + FRONT) / 2, dd = FRONT - DOOR_Z;
    box(paint, W - 0.02, WIN_Y - 0.08, dd, 0, (WIN_Y + 0.08) / 2, dz, body);
    box(black, W - 0.02, 0.08, dd - 0.01, 0, 0.04, dz - 0.005);
    const winTop = WIN_Y + ROWS * ROW;
    for (const sx of [-1, 1]) box(paint, 0.06, winTop - WIN_Y, dd, sx * (WIN_X + 0.03), (WIN_Y + winTop) / 2, dz, body);
    box(paint, W - 0.02, H - winTop, dd, 0, (winTop + H) / 2, dz, body);

    // Backlit header.
    const hy = (winTop + H) / 2;
    box(paint, W - 0.05, H - winTop - 0.03, 0.012, 0, hy, FRONT + 0.006, trim);
    plane(glow, W - 0.07, H - winTop - 0.05, 0, hy, FRONT + 0.0125, uvG[`header${k}`]);

    // The display: backboard, side walls, the tube and its reflector.
    const wy = (WIN_Y + winTop) / 2, wh = winTop - WIN_Y;
    plane(lit, WIN_X * 2, wh, 0, wy, BOARD_Z, uvG.board);
    plane(lit, FRONT - BOARD_Z, wh, -WIN_X + 0.0005, wy, (FRONT + BOARD_Z) / 2, uvG.wall, Math.PI / 2);
    plane(lit, FRONT - BOARD_Z, wh, WIN_X - 0.0005, wy, (FRONT + BOARD_Z) / 2, uvG.wall, -Math.PI / 2);
    box(lit, WIN_X * 2 - 0.06, 0.014, 0.014, 0, winTop - 0.012, 0.3, undefined, uvG.white);
    box(metal, WIN_X * 2 - 0.04, 0.004, 0.05, 0, winTop - 0.002, 0.3);

    // Shelves, price rails, buttons, glass; and the samples.
    const pitch = (WIN_X * 2) / COLS;
    for (let r = 0; r < ROWS; r++) {
      const yb = WIN_Y + r * ROW;
      const row = layout[k][r];
      box(metal, WIN_X * 2, 0.006, 0.19, 0, yb + 0.041, 0.24);
      box(black, WIN_X * 2, 0.044, 0.012, 0, yb + 0.021, RAIL_Z - 0.006);
      plane(glow, WIN_X * 2, 0.042, 0, yb + 0.021, RAIL_Z + 0.0005, uvG[`price${k}-${r}`]);
      const paneH = ROW - 0.044;
      const v0 = (yb + 0.044 - WIN_Y) / wh, v1 = (yb + ROW - WIN_Y) / wh;
      for (const mat of [film, sheen]) plane(mat, WIN_X * 2, paneH, 0, yb + 0.044 + paneH / 2, GLASS_Z, [0, v0, 1, v1]);
      for (let c = 0; c < COLS; c++) {
        const x = -WIN_X + (c + 0.5) * pitch;
        merge.add(glow, button, place(x, yb + 0.0095, RAIL_Z + 0.002, 0, 0, Math.PI / 2, 1, 1, 0.55), undefined, row.sold[c] ? uvG.sold : uvG.button);
        const { p: prod, i: cell } = row.items[c];
        const turn = (rand() - 0.5) * 0.3 + (rand() < 0.1 ? (rand() - 0.5) * 1.2 : 0);
        samples[prod.shape].push({
          m: place(x, yb + 0.044, 0.245 + (rand() - 0.5) * 0.01, 0, turn, 0, prod.scale[0], prod.scale[1], prod.scale[0]).clone(),
          cell,
          lit: k === failing ? 0 : 1,
        });
      }
    }

    // Lower door: poster, payment column, change cup, take-out bin.
    box(metal, 0.6, 0.44, 0.006, -0.15, 0.73, FRONT + 0.003);
    plane(glow, 0.58, 0.42, -0.15, 0.73, FRONT + 0.0065, uvG[`ad${k}`]);
    plane(glow, 0.075, 0.075, 0.265, 0.885, FRONT + 0.004, uvG.ic);
    box(metal, 0.075, 0.11, 0.016, 0.4, 0.885, FRONT + 0.008);
    box(black, 0.008, 0.042, 0.006, 0.4, 0.893, FRONT + 0.017);
    box(metal, 0.05, 0.02, 0.026, 0.4, 0.8, FRONT + 0.013);
    box(black, 0.15, 0.075, 0.05, 0.335, 0.7, FRONT + 0.025);
    box(metal, 0.11, 0.008, 0.006, 0.335, 0.717, FRONT + 0.0505);
    plane(glow, 0.05, 0.014, 0.335, 0.688, FRONT + 0.0505, uvG.bill);
    box(metal, 0.11, 0.09, 0.01, 0.4, 0.3, FRONT + 0.005);
    box(black, 0.085, 0.065, 0.03, 0.4, 0.3, FRONT + 0.012);
    box(metal, 0.62, 0.24, 0.012, -0.12, 0.27, FRONT + 0.006);
    box(black, 0.57, 0.19, 0.02, -0.12, 0.27, FRONT + 0.008);
    box(black, 0.55, 0.15, 0.006, -0.12, 0.29, FRONT + 0.023, undefined, undefined, -0.12);
    box(metal, 0.3, 0.012, 0.014, -0.12, 0.205, FRONT + 0.03);
    plane(skin, W - 0.02, 0.9, 0, 0.53, FRONT + 0.0015, uvS[`front${k}`]);

    // Side livery on the cabinet.
    const cz = (DOOR_Z - FRONT) / 2, cw = FRONT + DOOR_Z - 0.06;
    plane(skin, cw, H - 0.11, W / 2 + 0.0015, H / 2 + 0.015, cz, uvS[`side${k}`], Math.PI / 2);
    plane(skin, cw, H - 0.11, -W / 2 - 0.0015, H / 2 + 0.015, cz, uvS[`side${k}`], -Math.PI / 2);
  });

  // A plastic recycling box: cans and bottles left, PET right.
  if (o.recycleX !== null) {
    ox = o.recycleX;
    oz = 0;
    const bz = 0.3;
    const blue = new Color("#2c6ea8"), lid = new Color("#3a7fbc"), rim = new Color("#c9ccc8");
    merge.add(paint, new RoundedBoxGeometry(0.4, 0.66, 0.34, 2, 0.02), place(0, 0.39, bz), blue);
    box(black, 0.38, 0.06, 0.32, 0, 0.03, bz);
    merge.add(paint, new RoundedBoxGeometry(0.42, 0.14, 0.36, 2, 0.025), place(0, 0.79, bz), lid);
    for (const sx of [-1, 1]) {
      merge.add(paint, disc, place(sx * 0.1, 0.79, bz + 0.186, Math.PI / 2, 0, 0, 0.056, 0.012, 0.056), rim);
      merge.add(black, disc, place(sx * 0.1, 0.79, bz + 0.1925, Math.PI / 2, 0, 0, 0.045, 0.004, 0.045));
    }
    plane(skin, 0.36, 0.225, 0, 0.52, bz + 0.1715, uvS.recycle);
  }

  merge.build(group, new Set([paint, black, metal]));

  // The samples: one instanced mesh per shape.
  const { atlas, can, pet } = stock();
  for (const shape of ["can", "pet"] as const) {
    const list = samples[shape];
    if (!list.length) continue;
    const geo = (shape === "can" ? can : pet).clone();
    const cells = new Float32Array(list.length * 2);
    const lits = new Float32Array(list.length);
    list.forEach((it, j) => {
      cells[j * 2] = (it.cell % STOCK_GRID) / STOCK_GRID;
      cells[j * 2 + 1] = 1 - (Math.floor(it.cell / STOCK_GRID) + 1) / STOCK_GRID;
      lits[j] = it.lit;
    });
    geo.setAttribute("stockCell", new InstancedBufferAttribute(cells, 2));
    geo.setAttribute("stockLit", new InstancedBufferAttribute(lits, 1));
    const mesh = new InstancedMesh(geo, stockMaterial(atlas, flick, shape === "can"), list.length);
    list.forEach((it, j) => mesh.setMatrixAt(j, it.m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  const seed = 17 + (Math.abs(o.seed) % 89) * 1.37;
  return {
    group,
    display: {
      width: (n - 1) * o.pitch + 2 * WIN_X,
      height: H - WIN_Y,
      y: (H + WIN_Y) / 2,
      z: o.z + FRONT,
      intensity: GLOW,
    },
    tick(t: number) {
      const f = hum(seed, t);
      tube.emissiveIntensity = GLOW * f;
      flick.value = f;
      return 1 - (1 - f) / n;
    },
  };
}
