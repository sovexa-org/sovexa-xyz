/** The small signage of the lane: everything a real Tokyo backstreet has
 * screwed, glued, taped and painted onto its walls and poles below the big
 * shop signs.
 *
 * - 街区表示板: blue enamel address plates ("柳町二丁目 4") on the building
 *   piers, and small 住居番号 house-number plates beside the shop doors.
 * - Printed metal prohibition signs: 駐輪禁止 on a wall and banded to a pole,
 *   駐車禁止 by the kissa, 私有地 by the far vending machines, and two
 *   防犯カメラ作動中 stickers.
 * - Lit tenant boards for the upstairs businesses: a projecting stacked
 *   board at the kissa (B1 / 2F / 3F, the mahjong parlour's tube failing),
 *   a flush board beside the izakaya and a small box over the near vending
 *   machines.
 * - Paper: rain-soaked posters wrapped round the poles and taped to the
 *   walls, torn, ink run, tear-off tabs gone, and a 町会 notice board with a
 *   wire mesh cover over its flyers.
 * - Old 琺瑯 enamel adverts (invented products) chipped and rusting, faded
 *   stencilled kanji on the walls, and the scraps of posters long torn off.
 * - 電柱広告: projecting vertical plates on three poles (an invented clinic,
 *   estate agent and bone-setter).
 *
 * All text is original: generic words and invented names. Artwork is drawn
 * into two canvas atlases (print, 2048²; lit, 1024²) plus a roughness
 * companion of the print atlas: enamel and vinyl are glossy, paper is matte
 * where dry and slick where it is soaked, rust is rough.
 *
 * Everything is placed against what street.ts, facade.ts, poles.ts,
 * umbrellas.ts and layout.ts already put on the walls and poles (doors,
 * fascias, canopies, lanterns, downpipes, piers, meters, letterboxes,
 * portals, shutters, vending machines, pole plates, sleeves, clamps and
 * step bolts), 1-3 cm off the surface. Below 2.2 m nothing stands more
 * than 5 cm proud of the wall or pole it is fixed to.
 *
 * Built in world space and merged per material: printed (alpha-tested),
 * decals (blended: stencils, rust streaks, mesh cover), lit faces
 * (emissive) and hardware (vertex colours). Four draw calls, no lights. */
import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  type IUniform,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  type Texture,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { POLES, STREET } from "./layout";

// ---- the street this is fixed to -------------------------------------------

/** Facade plane (|x|), pier depth (facade.ts piers) and pole shape (poles.ts). */
const WALL = STREET.half;
const PIER = 0.12;
const POLE_H = 8.4;
const R_FOOT = 0.165;
const R_TOP = 0.1;
const poleR = (y: number) => R_FOOT + (R_TOP - R_FOOT) * (y / POLE_H);
/** poles.ts: the トラ巻き sleeve stands 5 mm proud, on every pole but the second. */
const SLEEVE = 0.005;

const GOTHIC = '"Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", "IPAGothic", sans-serif';
const MINCHO = '"Hiragino Mincho ProN", "Noto Serif JP", "Yu Mincho", "IPAMincho", serif';

// ---- small tools -------------------------------------------------------------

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

/** Smooth value noise, for wrinkles. */
function noise2(x: number, y: number, seed: number): number {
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

// ---- atlases -----------------------------------------------------------------

type Ctx = CanvasRenderingContext2D;
/** u0, v0 (bottom-left), u1, v1 (top-right) in texture space. */
type UV = [number, number, number, number];

const PAD = 8;
const CELL = 8;

class Atlas {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: Ctx;
  readonly roughCanvas: HTMLCanvasElement | null;
  readonly rough: Ctx | null;
  /** Skyline packing: the filled height of each CELL-wide column. */
  private readonly sky: Int32Array;

  constructor(readonly size: number, withRough: boolean) {
    this.sky = new Int32Array(Math.floor(size / CELL));
    this.canvas = document.createElement("canvas");
    this.canvas.width = this.canvas.height = size;
    this.ctx = this.canvas.getContext("2d")!;
    if (withRough) {
      this.roughCanvas = document.createElement("canvas");
      this.roughCanvas.width = this.roughCanvas.height = size;
      this.rough = this.roughCanvas.getContext("2d")!;
      this.rough.fillStyle = "rgb(215,215,215)";
      this.rough.fillRect(0, 0, size, size);
    } else {
      this.roughCanvas = null;
      this.rough = null;
    }
  }

  /** A w x h pixel rectangle, packed lowest-first along a skyline. */
  alloc(w: number, h: number): { x: number; y: number; w: number; h: number } {
    w = Math.ceil(w);
    h = Math.ceil(h);
    const cells = Math.ceil((w + PAD) / CELL);
    let best = -1, bestTop = Infinity;
    for (let i = 0; i + cells <= this.sky.length; i++) {
      let top = 0;
      for (let k = i; k < i + cells; k++) top = Math.max(top, this.sky[k]);
      if (top < bestTop) {
        bestTop = top;
        best = i;
      }
    }
    if (best < 0 || bestTop + h + 2 * PAD > this.size) throw new Error(`signage: atlas ${this.size} is full`);
    this.sky.fill(bestTop + h + PAD, best, best + cells);
    return { x: best * CELL + PAD, y: bestTop + PAD, w, h };
  }

  texture(): Texture {
    const t = new CanvasTexture(this.canvas);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  }

  roughTexture(): Texture | null {
    if (!this.roughCanvas) return null;
    const t = new CanvasTexture(this.roughCanvas);
    t.needsUpdate = true;
    return t;
  }
}

/** One piece of artwork being drawn: both canvases translated to its
 * rectangle and clipped to it, in pixels. */
interface Art {
  c: Ctx;
  /** Roughness (grey, 255 = fully rough), or a throwaway when the atlas has none. */
  r: Ctx;
  w: number;
  h: number;
  x0: number;
  y0: number;
  rng: Rng;
}

let scratch: Ctx | null = null;
function region(atlas: Atlas, w: number, h: number, rng: Rng, draw: (a: Art) => void): UV {
  const rect = atlas.alloc(w, h);
  if (!atlas.rough && !scratch) {
    const c = document.createElement("canvas");
    c.width = c.height = 4;
    scratch = c.getContext("2d")!;
  }
  const r = atlas.rough ?? scratch!;
  for (const ctx of [atlas.ctx, r]) {
    ctx.save();
    ctx.translate(rect.x, rect.y);
    ctx.beginPath();
    ctx.rect(0, 0, rect.w, rect.h);
    ctx.clip();
  }
  draw({ c: atlas.ctx, r, w: rect.w, h: rect.h, x0: rect.x, y0: rect.y, rng });
  atlas.ctx.restore();
  r.restore();
  // Half a texel in from the edges, so neighbours never bleed in.
  const S = atlas.size;
  return [(rect.x + 0.5) / S, 1 - (rect.y + rect.h - 0.5) / S, (rect.x + rect.w - 0.5) / S, 1 - (rect.y + 0.5) / S];
}

/** A sub-rectangle of an atlas rectangle, in 0..1 of it (v up). */
const subUV = ([u0, v0, u1, v1]: UV, a: number, b: number, c: number, d: number): UV =>
  [u0 + (u1 - u0) * a, v0 + (v1 - v0) * b, u0 + (u1 - u0) * c, v0 + (v1 - v0) * d];

// ---- drawing helpers -----------------------------------------------------------

const grey = (v: number) => {
  const g = Math.max(0, Math.min(255, Math.round(v * 255)));
  return `rgb(${g},${g},${g})`;
};

interface SayOpts {
  align?: CanvasTextAlign;
  base?: CanvasTextBaseline;
  family?: string;
  weight?: number;
  maxW?: number;
}

/** One line of text, squeezed horizontally to fit maxW (the way sign
 * writers condense a long name rather than shrink it). */
function say(c: Ctx, s: string, x: number, y: number, size: number, color: string, o: SayOpts = {}): void {
  c.save();
  c.font = `${o.weight ?? 700} ${size}px ${o.family ?? GOTHIC}`;
  c.fillStyle = color;
  c.textAlign = o.align ?? "center";
  c.textBaseline = o.base ?? "middle";
  const m = c.measureText(s).width;
  if (o.maxW && m > o.maxW) {
    c.translate(x, y);
    c.scale(o.maxW / m, 1);
    c.fillText(s, 0, 0);
  } else {
    c.fillText(s, x, y);
  }
  c.restore();
}

/** Vertical writing, top to bottom; long marks turned to run down. */
function column(c: Ctx, s: string, cx: number, top: number, size: number, color: string, family = GOTHIC, weight = 700, maxH?: number): void {
  const chars = [...s];
  const pitch = 1.06;
  if (maxH) size = Math.min(size, maxH / (chars.length * pitch));
  c.save();
  c.font = `${weight} ${size}px ${family}`;
  c.fillStyle = color;
  c.textAlign = "center";
  c.textBaseline = "middle";
  chars.forEach((ch, i) => {
    const y = top + (i + 0.5) * size * pitch;
    if ("ー－〜-".includes(ch)) {
      c.save();
      c.translate(cx, y);
      c.rotate(Math.PI / 2);
      c.fillText(ch, 0, 0);
      c.restore();
    } else {
      c.fillText(ch, cx, y);
    }
  });
  c.restore();
}

function roundRect(c: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function blots(c: Ctx, rng: Rng, w: number, h: number, n: number, color: string, alpha: number, rMin: number, rMax: number): void {
  c.save();
  c.fillStyle = color;
  for (let i = 0; i < n; i++) {
    c.globalAlpha = alpha * (0.4 + 0.6 * rng());
    c.beginPath();
    c.ellipse(rng() * w, rng() * h, range(rng, rMin, rMax), range(rng, rMin, rMax), rng() * 3, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

/** Sun-bleach: the inks go pale and chalky, reds first. */
function bleach(a: Art, alpha: number, tint = "#f3efe6"): void {
  a.c.save();
  a.c.globalAlpha = alpha;
  a.c.fillStyle = tint;
  a.c.fillRect(0, 0, a.w, a.h);
  a.c.restore();
}

/** Dirt settled on the lower part and washed down in streaks. */
function grime(a: Art, strength: number): void {
  const { c, w, h, rng } = a;
  c.save();
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "rgba(40,34,26,0)");
  g.addColorStop(0.55, `rgba(40,34,26,${0.12 * strength})`);
  g.addColorStop(1, `rgba(40,34,26,${0.38 * strength})`);
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 10 + 20 * strength; i++) {
    const x = rng() * w, y = rng() * h * 0.6, len = range(rng, 0.15, 0.6) * h;
    const s = c.createLinearGradient(0, y, 0, y + len);
    s.addColorStop(0, `rgba(45,38,28,${0.22 * strength})`);
    s.addColorStop(1, "rgba(45,38,28,0)");
    c.fillStyle = s;
    c.fillRect(x, y, range(rng, 1, 3.5), len);
  }
  blots(c, rng, w, h, Math.round(30 * strength), "#3a3026", 0.12 * strength, 1, 4);
  c.restore();
}

/** Roughness for a surface that is drier at the top and wetter (glossier) below. */
function wetRough(a: Art, top: number, bottom: number): void {
  const g = a.r.createLinearGradient(0, 0, 0, a.h);
  g.addColorStop(0, grey(top));
  g.addColorStop(1, grey(bottom));
  a.r.fillStyle = g;
  a.r.fillRect(0, 0, a.w, a.h);
}

/** Rust round a metal plate: bloom along the edges, rings at the holes,
 * and the bleed running down the face from each. Rough where it is. */
function rust(a: Art, amount: number, holes: [number, number][] = []): void {
  const { c, r, w, h, rng } = a;
  c.save();
  r.save();
  const n = Math.round(60 * amount);
  for (let i = 0; i < n; i++) {
    // A point on the rim, pulled to the corners and the bottom edge.
    const side = rng();
    let x: number, y: number;
    if (side < 0.35) {
      x = rng() * w;
      y = h - rng() * 6;
    } else if (side < 0.55) {
      x = rng() * w;
      y = rng() * 5;
    } else if (side < 0.78) {
      x = rng() * 6;
      y = rng() * h;
    } else {
      x = w - rng() * 6;
      y = rng() * h;
    }
    const rad = range(rng, 2, 6 + 10 * amount);
    c.globalAlpha = range(rng, 0.35, 0.85);
    c.fillStyle = rng() < 0.5 ? "#6e3b1c" : "#8a4a22";
    c.beginPath();
    c.ellipse(x, y, rad, rad * range(rng, 0.5, 1), rng() * 3, 0, Math.PI * 2);
    c.fill();
    r.fillStyle = grey(0.88);
    r.beginPath();
    r.ellipse(x, y, rad, rad, 0, 0, Math.PI * 2);
    r.fill();
  }
  for (const [hx, hy] of holes) {
    const g = c.createRadialGradient(hx, hy, 1, hx, hy, 9 + 8 * amount);
    g.addColorStop(0, "rgba(70,36,16,0.95)");
    g.addColorStop(0.5, "rgba(120,62,26,0.6)");
    g.addColorStop(1, "rgba(120,62,26,0)");
    c.globalAlpha = 1;
    c.fillStyle = g;
    c.fillRect(hx - 20, hy - 20, 40, 40);
    // Bleed down from the hole.
    const len = range(rng, 0.1, 0.35) * h * (0.5 + amount);
    const s = c.createLinearGradient(0, hy, 0, hy + len);
    s.addColorStop(0, "rgba(120,62,26,0.55)");
    s.addColorStop(1, "rgba(120,62,26,0)");
    c.fillStyle = s;
    c.fillRect(hx - 2, hy, range(rng, 2, 5), len);
    r.fillStyle = grey(0.85);
    r.fillRect(hx - 6, hy - 6, 12, 12);
  }
  c.restore();
  r.restore();
}

/** Chipped enamel: flakes knocked out to the black iron, rusting. */
function chips(a: Art, n: number): void {
  const { c, r, w, h, rng } = a;
  c.save();
  for (let i = 0; i < n; i++) {
    const edge = rng() < 0.7;
    const x = edge ? (rng() < 0.5 ? rng() * 14 : w - rng() * 14) : rng() * w;
    const y = edge && rng() < 0.5 ? (rng() < 0.5 ? rng() * 12 : h - rng() * 12) : rng() * h;
    const s = range(rng, 2, 9);
    c.beginPath();
    for (let k = 0; k < 7; k++) {
      const t = (k / 7) * Math.PI * 2, rr = s * range(rng, 0.5, 1.2);
      c[k ? "lineTo" : "moveTo"](x + Math.cos(t) * rr, y + Math.sin(t) * rr);
    }
    c.closePath();
    c.fillStyle = "#1c1814";
    c.fill();
    c.globalAlpha = 0.7;
    c.fillStyle = "#7a3f1c";
    c.beginPath();
    c.arc(x, y, s * 0.6, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
    r.fillStyle = grey(0.9);
    r.beginPath();
    r.arc(x, y, s * 1.1, 0, Math.PI * 2);
    r.fill();
    // A rust tear running down from the chip.
    const len = range(rng, 8, 50);
    const g = c.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, "rgba(112,56,22,0.5)");
    g.addColorStop(1, "rgba(112,56,22,0)");
    c.fillStyle = g;
    c.fillRect(x - 1.5, y, 3, len);
  }
  c.restore();
}

/** Rain through paper: the ink runs down, tide lines dry in, and the
 * lower part is soaked dark and glossy. */
function soak(a: Art, amount: number): void {
  const { c, w, h, rng } = a;
  c.save();
  // Ink run: the artwork smeared a few pixels down onto itself.
  for (let k = 1; k <= 5; k++) {
    c.globalAlpha = 0.07 * amount;
    c.drawImage(c.canvas, a.x0, a.y0, w, h, 0, k * 2.5, w, h);
  }
  c.globalAlpha = 1;
  const g = c.createLinearGradient(0, h * 0.3, 0, h);
  g.addColorStop(0, "rgba(60,58,60,0)");
  g.addColorStop(1, `rgba(60,58,60,${0.3 * amount})`);
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  // Tide lines.
  c.strokeStyle = `rgba(110,95,70,${0.35 * amount})`;
  c.lineWidth = 1.5;
  for (let i = 0; i < 3; i++) {
    const y0 = h * range(rng, 0.45, 0.85);
    c.beginPath();
    for (let x = 0; x <= w; x += 6) c.lineTo(x, y0 + Math.sin(x * 0.05 + i * 3) * 4 + (rng() - 0.5) * 3);
    c.stroke();
  }
  c.restore();
  wetRough(a, 0.82 - 0.2 * amount, 0.62 - 0.4 * amount);
  blots(a.r, rng, w, h, 25, grey(0.3), 0.6, 2, 10);
}

/** Paper fibre and the faint mottling of wet pulp. */
function pulp(a: Art): void {
  blots(a.c, a.rng, a.w, a.h, 80, "#8b806c", 0.05, 2, 14);
  a.c.save();
  a.c.strokeStyle = "rgba(120,110,90,0.08)";
  for (let i = 0; i < 40; i++) {
    const x = a.rng() * a.w, y = a.rng() * a.h;
    a.c.beginPath();
    a.c.moveTo(x, y);
    a.c.lineTo(x + range(a.rng, -8, 8), y + range(a.rng, -8, 8));
    a.c.stroke();
  }
  a.c.restore();
}

/** Rip paper away: a ragged bite out of an edge or corner (alpha cut). */
function rip(a: Art, edge: "top" | "bottom" | "left" | "right" | "tl" | "tr" | "bl" | "br", depth: number, span = 1, at = 0.5): void {
  const { c, w, h, rng } = a;
  c.save();
  c.globalCompositeOperation = "destination-out";
  c.beginPath();
  const jag = (n: number) => (rng() - 0.5) * n;
  if (edge === "top" || edge === "bottom") {
    const y = edge === "top" ? 0 : h;
    const sgn = edge === "top" ? 1 : -1;
    const x0 = w * Math.max(0, at - span / 2), x1 = w * Math.min(1, at + span / 2);
    c.moveTo(x0 - 2, y - sgn * 2);
    for (let x = x0; x <= x1; x += 4) {
      const t = (x - x0) / Math.max(1, x1 - x0);
      c.lineTo(x, y + sgn * (depth * Math.sin(Math.PI * t) * (0.6 + 0.4 * rng()) + jag(5)));
    }
    c.lineTo(x1 + 2, y - sgn * 2);
  } else if (edge === "left" || edge === "right") {
    const x = edge === "left" ? 0 : w;
    const sgn = edge === "left" ? 1 : -1;
    const y0 = h * Math.max(0, at - span / 2), y1 = h * Math.min(1, at + span / 2);
    c.moveTo(x - sgn * 2, y0 - 2);
    for (let y = y0; y <= y1; y += 4) {
      const t = (y - y0) / Math.max(1, y1 - y0);
      c.lineTo(x + sgn * (depth * Math.sin(Math.PI * t) * (0.6 + 0.4 * rng()) + jag(5)), y);
    }
    c.lineTo(x - sgn * 2, y1 + 2);
  } else {
    // A corner torn off along a ragged diagonal.
    const cx = edge[1] === "l" ? 0 : w, cy = edge[0] === "t" ? 0 : h;
    const sx = edge[1] === "l" ? 1 : -1, sy = edge[0] === "t" ? 1 : -1;
    const ax = cx + sx * depth * range(rng, 0.8, 1.3), by = cy + sy * depth * range(rng, 0.8, 1.3);
    c.moveTo(cx - sx * 2, cy - sy * 2);
    c.lineTo(ax, cy - sy * 2);
    const steps = 14;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      c.lineTo(ax + (cx - ax) * t + jag(7), cy + (by - cy) * t + jag(7));
    }
    c.lineTo(cx - sx * 2, by);
  }
  c.closePath();
  c.fill();
  c.restore();
}

/** The ragged outline of a whole sheet: nibbled edges (alpha), never straight. */
function ragged(a: Art, amount: number): void {
  const { c, w, h, rng } = a;
  c.save();
  c.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 40 * amount; i++) {
    const side = Math.floor(rng() * 4);
    const t = rng();
    const x = side === 0 ? t * w : side === 1 ? w : side === 2 ? t * w : 0;
    const y = side === 0 ? 0 : side === 1 ? t * h : side === 2 ? h : t * h;
    c.beginPath();
    c.arc(x, y, range(rng, 1, 4 + 4 * amount), 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

/** Strips of clear tape at the corners, dull and grimy. */
function tape(a: Art, corners: ("tl" | "tr" | "bl" | "br")[]): void {
  const { c, r, w, h, rng } = a;
  for (const k of corners) {
    const x = k[1] === "l" ? 10 : w - 10, y = k[0] === "t" ? 10 : h - 10;
    c.save();
    c.translate(x, y);
    c.rotate((k === "tl" || k === "br" ? -1 : 1) * 0.75 + (rng() - 0.5) * 0.3);
    c.fillStyle = "rgba(225,220,190,0.35)";
    c.fillRect(-22, -7, 44, 14);
    c.strokeStyle = "rgba(90,80,60,0.25)";
    c.strokeRect(-22, -7, 44, 14);
    c.restore();
    r.fillStyle = grey(0.2);
    r.fillRect(x - 14, y - 14, 28, 28);
  }
}

/** Grey bars standing in for small body text. */
function bodyLines(c: Ctx, rng: Rng, x: number, y: number, w: number, n: number, lh: number, color: string): void {
  c.save();
  c.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const len = w * (i === n - 1 ? range(rng, 0.3, 0.7) : range(rng, 0.8, 1));
    let cx = x;
    while (cx < x + len) {
      const word = range(rng, 6, 22);
      c.globalAlpha = 0.7;
      c.fillRect(cx, y + i * lh, Math.min(word, x + len - cx), lh * 0.45);
      cx += word + 4;
    }
  }
  c.restore();
}

// ---- the artwork: printed atlas -----------------------------------------------

/** 街区表示板: blue enamel, the town and 丁目, the block number, romaji. */
function addressPlate(a: Art, town: string, chome: string, num: string, roman: string): void {
  const { c, w, h } = a;
  roundRect(c, 0, 0, w, h, 10);
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#2559a8");
  g.addColorStop(1, "#1a4589");
  c.fillStyle = g;
  c.fill();
  c.strokeStyle = "#eef1f4";
  c.lineWidth = 3;
  roundRect(c, 7, 7, w - 14, h - 14, 6);
  c.stroke();
  say(c, town + chome, 22, h * 0.42, 44, "#f4f6f8", { align: "left", maxW: w * 0.6 });
  c.fillStyle = "#eef1f4";
  c.fillRect(w * 0.69, 16, 3, h - 32);
  say(c, num, w * 0.845, h * 0.47, 74, "#f4f6f8", { maxW: w * 0.26 });
  say(c, roman, 22, h * 0.8, 17, "#dfe6ee", { align: "left", weight: 500, maxW: w * 0.6 });
  wetRough(a, 0.22, 0.12);
  bleach(a, 0.08 + 0.1 * a.rng(), "#c9d3e0");
  grime(a, 0.6);
  chips(a, 4);
  rust(a, 0.25, [[12, h / 2], [w - 12, h / 2]]);
  for (const x of [12, w - 12]) {
    c.fillStyle = "#9a9a96";
    c.beginPath();
    c.arc(x, h / 2, 4, 0, Math.PI * 2);
    c.fill();
  }
}

/** 住居番号: small white aluminium plate, blue lettering. */
function houseNumber(a: Art, town: string, num: string): void {
  const { c, w, h } = a;
  roundRect(c, 0, 0, w, h, 8);
  c.fillStyle = "#efede5";
  c.fill();
  c.strokeStyle = "#24407e";
  c.lineWidth = 4;
  roundRect(c, 5, 5, w - 10, h - 10, 5);
  c.stroke();
  say(c, town, w / 2, h * 0.27, 22, "#24407e", { maxW: w - 30 });
  say(c, num, w / 2, h * 0.65, 50, "#1c3470", { maxW: w - 30 });
  wetRough(a, 0.35, 0.18);
  grime(a, 0.8);
  rust(a, 0.15, [[12, h / 2], [w - 12, h / 2]]);
}

/** A circle-and-slash with a bicycle in it. */
function noBikeIcon(c: Ctx, cx: number, cy: number, r: number): void {
  c.save();
  c.strokeStyle = "#141414";
  c.lineWidth = r * 0.07;
  const wr = r * 0.27;
  for (const s of [-1, 1]) {
    c.beginPath();
    c.arc(cx + s * r * 0.36, cy + r * 0.18, wr, 0, Math.PI * 2);
    c.stroke();
  }
  c.beginPath();
  c.moveTo(cx - r * 0.36, cy + r * 0.18);
  c.lineTo(cx - r * 0.1, cy - r * 0.2);
  c.lineTo(cx + r * 0.25, cy - r * 0.2);
  c.lineTo(cx + r * 0.36, cy + r * 0.18);
  c.moveTo(cx - r * 0.1, cy - r * 0.2);
  c.lineTo(cx + 0.02 * r, cy + r * 0.18);
  c.lineTo(cx + r * 0.25, cy - r * 0.2);
  c.moveTo(cx - r * 0.14, cy - r * 0.32);
  c.lineTo(cx - r * 0.02, cy - r * 0.32);
  c.moveTo(cx + r * 0.25, cy - r * 0.2);
  c.lineTo(cx + r * 0.2, cy - r * 0.36);
  c.lineTo(cx + r * 0.32, cy - r * 0.38);
  c.stroke();
  c.strokeStyle = "#d4201c";
  c.lineWidth = r * 0.13;
  c.beginPath();
  c.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
  c.moveTo(cx - r * 0.64, cy - r * 0.64);
  c.lineTo(cx + r * 0.64, cy + r * 0.64);
  c.stroke();
  c.restore();
}

/** 駐輪禁止, printed on white-painted steel. */
function noBikesWall(a: Art): void {
  const { c, w, h, rng } = a;
  c.fillStyle = "#f1efe8";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#c8231d";
  c.fillRect(0, 0, w, h * 0.22);
  say(c, "駐輪禁止", w / 2, h * 0.115, 66, "#fbf8f2", { maxW: w - 24 });
  noBikeIcon(c, w / 2, h * 0.44, h * 0.15);
  say(c, "この場所に自転車を", w / 2, h * 0.66, 23, "#151515", { maxW: w - 30 });
  say(c, "置かないでください", w / 2, h * 0.73, 23, "#151515", { maxW: w - 30 });
  say(c, "放置自転車は撤去します", w / 2, h * 0.82, 21, "#c8231d", { maxW: w - 30 });
  say(c, "管理者", w * 0.8, h * 0.92, 18, "#151515", { weight: 500 });
  c.strokeStyle = "#c8231d";
  c.lineWidth = 4;
  c.strokeRect(5, 5, w - 10, h - 10);
  wetRough(a, 0.4, 0.2);
  bleach(a, 0.18, "#f6e9e6");
  grime(a, 0.9);
  rust(a, 0.6, [[14, 14], [w - 14, 14], [14, h - 14], [w - 14, h - 14]]);
  blots(c, rng, w, h, 12, "#7b4524", 0.3, 1, 3);
}

/** 自転車放置禁止, the 町会 version banded to a pole. */
function noBikesPole(a: Art): void {
  const { c, w, h } = a;
  c.fillStyle = "#f3f1ea";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#1f4c9a";
  c.fillRect(0, 0, w, h * 0.16);
  say(c, "柳町町会", w / 2, h * 0.085, 30, "#f3f1ea", { maxW: w - 20 });
  say(c, "自転車", w / 2, h * 0.3, 56, "#c71f1a", { maxW: w - 26 });
  say(c, "放置禁止", w / 2, h * 0.47, 58, "#c71f1a", { maxW: w - 20 });
  noBikeIcon(c, w / 2, h * 0.7, h * 0.12);
  say(c, "見つけ次第 撤去します", w / 2, h * 0.9, 20, "#141414", { maxW: w - 20 });
  wetRough(a, 0.38, 0.18);
  bleach(a, 0.22, "#f4ece8");
  grime(a, 1);
  rust(a, 0.45, [[w / 2, 8], [w / 2, h - 8]]);
}

/** 駐車禁止 by a garage door: the blue roundel with the red ring and bar. */
function noParking(a: Art): void {
  const { c, w, h } = a;
  c.fillStyle = "#f2f0ea";
  c.fillRect(0, 0, w, h);
  const cx = w / 2, cy = h * 0.27, r = h * 0.19;
  c.fillStyle = "#2457b0";
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "#cf231d";
  c.lineWidth = r * 0.2;
  c.beginPath();
  c.arc(cx, cy, r * 0.92, 0, Math.PI * 2);
  c.moveTo(cx - r * 0.65, cy - r * 0.65);
  c.lineTo(cx + r * 0.65, cy + r * 0.65);
  c.stroke();
  say(c, "出入口につき", w / 2, h * 0.54, 30, "#151515", { maxW: w - 30 });
  say(c, "駐車禁止", w / 2, h * 0.66, 62, "#cf231d", { maxW: w - 22 });
  say(c, "24時間", w / 2, h * 0.78, 28, "#151515");
  say(c, "ご協力をお願いします", w / 2, h * 0.88, 20, "#151515", { weight: 500, maxW: w - 30 });
  wetRough(a, 0.4, 0.22);
  bleach(a, 0.2, "#efe9e2");
  grime(a, 0.8);
  rust(a, 0.5, [[14, 14], [w - 14, 14], [14, h - 14], [w - 14, h - 14]]);
}

/** 私有地につき 無断駐車・駐輪禁止. */
function privateLand(a: Art): void {
  const { c, w, h } = a;
  c.fillStyle = "#f0eee7";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#c61e19";
  c.fillRect(0, 0, w, h * 0.17);
  say(c, "私有地につき", w / 2, h * 0.09, 44, "#fbf8f1", { maxW: w - 24 });
  say(c, "無断駐車", w / 2, h * 0.3, 60, "#151515", { maxW: w - 24 });
  say(c, "無断駐輪", w / 2, h * 0.45, 60, "#151515", { maxW: w - 24 });
  say(c, "固くお断りします", w / 2, h * 0.6, 34, "#c61e19", { maxW: w - 24 });
  c.fillStyle = "#151515";
  c.fillRect(20, h * 0.68, w - 40, 2);
  say(c, "違反車両は警察に通報します", w / 2, h * 0.76, 21, "#151515", { maxW: w - 30 });
  say(c, "レッカー移動の費用は請求します", w / 2, h * 0.83, 18, "#151515", { weight: 500, maxW: w - 30 });
  say(c, "管理者", w * 0.78, h * 0.93, 20, "#151515", { weight: 500 });
  wetRough(a, 0.45, 0.2);
  bleach(a, 0.26, "#efe6df");
  grime(a, 1.1);
  rust(a, 0.7, [[14, 14], [w - 14, 14], [14, h - 14], [w - 14, h - 14]]);
}

/** 防犯カメラ作動中: yellow vinyl sticker, upright or long. */
function cameraSticker(a: Art, upright: boolean): void {
  const { c, w, h } = a;
  roundRect(c, 0, 0, w, h, 10);
  c.fillStyle = "#f1cf1d";
  c.fill();
  c.strokeStyle = "#141414";
  c.lineWidth = 4;
  roundRect(c, 5, 5, w - 10, h - 10, 7);
  c.stroke();
  const cam = (x: number, y: number, s: number) => {
    c.fillStyle = "#141414";
    c.fillRect(x - s, y - s * 0.4, s * 1.6, s * 0.8);
    c.beginPath();
    c.moveTo(x + s * 0.6, y - s * 0.2);
    c.lineTo(x + s, y - s * 0.4);
    c.lineTo(x + s, y + s * 0.4);
    c.lineTo(x + s * 0.6, y + s * 0.2);
    c.fill();
    c.fillRect(x - s * 0.3, y + s * 0.4, s * 0.15, s * 0.5);
    c.fillStyle = "#d8231c";
    c.beginPath();
    c.arc(x - s * 0.7, y - s * 0.1, s * 0.12, 0, Math.PI * 2);
    c.fill();
  };
  if (upright) {
    cam(w / 2, h * 0.24, w * 0.24);
    say(c, "防犯カメラ", w / 2, h * 0.58, 30, "#141414", { maxW: w - 20 });
    say(c, "作動中", w / 2, h * 0.79, 40, "#c81d18", { maxW: w - 20 });
  } else {
    cam(h * 0.48, h / 2, h * 0.26);
    say(c, "防犯カメラ作動中", w * 0.6, h / 2, 34, "#141414", { maxW: w * 0.68 });
  }
  wetRough(a, 0.28, 0.14);
  bleach(a, 0.12, "#f6efd0");
  grime(a, 0.5);
}

/** The felt behind the notice board's mesh, with its header. */
function noticeFelt(a: Art): void {
  const { c, w, h, rng } = a;
  c.fillStyle = "#33503f";
  c.fillRect(0, 0, w, h);
  blots(c, rng, w, h, 300, "#28402f", 0.35, 1, 4);
  blots(c, rng, w, h, 200, "#4d6b57", 0.2, 1, 3);
  c.fillStyle = "#e9e6dc";
  c.fillRect(0, 0, w, 44);
  say(c, "白鷺三丁目町会　掲示板", w / 2, 23, 28, "#1f3b2a", { maxW: w - 30 });
  // Pin holes, scraps of old tape, glue marks.
  blots(c, rng, w, h, 140, "#0e1811", 0.6, 0.6, 1.4);
  for (let i = 0; i < 9; i++) {
    c.fillStyle = `rgba(214,205,170,${range(rng, 0.3, 0.6)})`;
    c.save();
    c.translate(rng() * w, 50 + rng() * (h - 60));
    c.rotate((rng() - 0.5) * 1.2);
    c.fillRect(-10, -4, 20, 8);
    c.restore();
  }
  grime(a, 0.5);
  wetRough(a, 0.92, 0.85);
}

/** A flyer pinned in the notice board. */
function flyer(a: Art, paper: string, title: string, titleInk: string, lines: string[], ink: string, extra?: (a: Art) => void): void {
  const { c, w, h, rng } = a;
  c.fillStyle = paper;
  c.fillRect(0, 0, w, h);
  pulp(a);
  say(c, title, w / 2, h * 0.13, Math.min(34, w * 0.17), titleInk, { maxW: w - 16 });
  c.fillStyle = titleInk;
  c.fillRect(10, h * 0.22, w - 20, 2);
  lines.forEach((s, i) => say(c, s, 12, h * 0.31 + i * h * 0.085, Math.min(16, w * 0.08), ink, { align: "left", weight: 500, maxW: w - 24 }));
  bodyLines(c, rng, 12, h * 0.33 + lines.length * h * 0.085, w - 24, 4, h * 0.05, ink);
  extra?.(a);
  bleach(a, 0.1);
  soak(a, 0.5);
  ragged(a, 0.4);
}

/** The wire mesh in front of the flyers (blended decal). */
function meshCover(a: Art): void {
  const { c, w, h, rng } = a;
  c.save();
  c.strokeStyle = "rgba(150,156,160,0.75)";
  c.lineWidth = 1.6;
  const p = 11;
  for (let k = -h; k < w + h; k += p) {
    c.beginPath();
    c.moveTo(k, 0);
    c.lineTo(k + h, h);
    c.moveTo(k + h, 0);
    c.lineTo(k, h);
    c.stroke();
  }
  // Grime caught in the wire, thicker toward the bottom.
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "rgba(60,52,40,0.02)");
  g.addColorStop(1, "rgba(60,52,40,0.22)");
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  blots(c, rng, w, h, 40, "#d0d8de", 0.35, 1, 2.5);
  c.restore();
  a.r.fillStyle = grey(0.4);
  a.r.fillRect(0, 0, w, h);
}

/** Gig poster wrapped round the second pole. */
function livePoster(a: Art): void {
  const { c, w, h, rng } = a;
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#151022");
  g.addColorStop(1, "#2a0f2e");
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 30; i++) {
    c.strokeStyle = `rgba(120,200,255,${range(rng, 0.05, 0.2)})`;
    c.beginPath();
    const x = rng() * w;
    c.moveTo(x, 0);
    c.lineTo(x - 30, h);
    c.stroke();
  }
  say(c, "LIVE", w / 2, h * 0.12, 40, "#7fe3ff", { family: "Impact, Arial Black, sans-serif" });
  say(c, "雨音ナイト", w / 2, h * 0.3, 74, "#ff5fb0", { maxW: w - 30, family: MINCHO, weight: 900 });
  say(c, "12.19 SAT", w / 2, h * 0.47, 40, "#f4f1ea", { family: "Arial Black, sans-serif" });
  say(c, "OPEN 18:00 / START 18:30", w / 2, h * 0.56, 20, "#f4f1ea", { weight: 500 });
  ["ネオン鯨", "夜光虫", "三日月団地"].forEach((s, i) => say(c, s, w / 2, h * (0.66 + i * 0.075), 26, "#ffe28a", { maxW: w - 40 }));
  say(c, "白鷺 地下ホール  前売 2,000円", w / 2, h * 0.91, 18, "#cfc9d8", { weight: 500, maxW: w - 30 });
  bleach(a, 0.08, "#ffffff");
  soak(a, 0.9);
  rip(a, "br", 90);
  rip(a, "left", 14, 0.5, 0.7);
  rip(a, "top", 10, 0.3, 0.2);
  ragged(a, 1);
}

/** 不用品回収 flyer, yellow. */
function junkFlyer(a: Art): void {
  const { c, w, h } = a;
  c.fillStyle = "#f3dc3a";
  c.fillRect(0, 0, w, h);
  pulp(a);
  say(c, "不用品 回収", w / 2, h * 0.24, 44, "#d01d16", { maxW: w - 20 });
  say(c, "家具・家電なんでも", w / 2, h * 0.5, 22, "#141414", { maxW: w - 20 });
  say(c, "無料お見積り", w / 2, h * 0.67, 24, "#141414", { maxW: w - 20 });
  say(c, "TEL 0120-000-000", w / 2, h * 0.86, 22, "#d01d16", { maxW: w - 20 });
  soak(a, 0.7);
  rip(a, "tr", 34);
  ragged(a, 0.8);
}

/** 迷い猫: lost cat, with tear-off tabs half gone. */
function lostCat(a: Art): void {
  const { c, w, h } = a;
  c.fillStyle = "#f4f2ec";
  c.fillRect(0, 0, w, h);
  pulp(a);
  say(c, "迷い猫", w / 2, h * 0.11, 38, "#141414", { maxW: w - 16 });
  say(c, "さがしています", w / 2, h * 0.22, 17, "#141414", { maxW: w - 16 });
  // A grey photocopy of the cat.
  c.fillStyle = "#77736c";
  c.beginPath();
  c.ellipse(w / 2, h * 0.45, w * 0.22, h * 0.1, 0, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.arc(w * 0.68, h * 0.37, w * 0.1, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.moveTo(w * 0.6, h * 0.34);
  c.lineTo(w * 0.63, h * 0.28);
  c.lineTo(w * 0.67, h * 0.32);
  c.lineTo(w * 0.72, h * 0.27);
  c.lineTo(w * 0.76, h * 0.34);
  c.fill();
  say(c, "茶トラ オス 5才", w / 2, h * 0.61, 15, "#141414", { maxW: w - 16 });
  say(c, "赤い首輪", w / 2, h * 0.68, 15, "#141414", { maxW: w - 16 });
  const n = 6, tw = w / n;
  for (let i = 0; i < n; i++) {
    c.strokeStyle = "rgba(0,0,0,0.4)";
    c.setLineDash([3, 3]);
    c.strokeRect(i * tw, h * 0.76, tw, h * 0.24);
    c.setLineDash([]);
    c.save();
    c.translate(i * tw + tw / 2, h * 0.88);
    c.rotate(Math.PI / 2);
    say(c, "000-0000", 0, 0, 11, "#141414", { weight: 500 });
    c.restore();
  }
  // Tabs already taken.
  c.save();
  c.globalCompositeOperation = "destination-out";
  for (const i of [1, 2, 4]) c.fillRect(i * tw + 1, h * 0.77, tw - 2, h * 0.23);
  c.restore();
  soak(a, 0.8);
  ragged(a, 0.6);
}

function jobFlyer(a: Art): void {
  const { c, w, h } = a;
  c.fillStyle = "#f2f4f7";
  c.fillRect(0, 0, w, h);
  pulp(a);
  c.fillStyle = "#1f58b4";
  c.fillRect(0, 0, w, h * 0.24);
  say(c, "アルバイト募集", w / 2, h * 0.12, 28, "#ffffff", { maxW: w - 14 });
  say(c, "時給 1,200円〜", w / 2, h * 0.38, 26, "#d0241c", { maxW: w - 14 });
  say(c, "深夜歓迎・週2日〜", w / 2, h * 0.53, 17, "#141414", { maxW: w - 14 });
  say(c, "居酒屋スタッフ", w / 2, h * 0.65, 17, "#141414", { maxW: w - 14 });
  bodyLines(c, a.rng, 12, h * 0.74, w - 24, 3, h * 0.06, "#555");
  soak(a, 0.9);
  rip(a, "tr", 60);
  rip(a, "bottom", 18, 0.6, 0.3);
  ragged(a, 0.9);
}

function roomFlyer(a: Art): void {
  const { c, w, h } = a;
  c.fillStyle = "#e6f0df";
  c.fillRect(0, 0, w, h);
  pulp(a);
  say(c, "空室あり", w / 2, h * 0.14, 38, "#1d6a3a", { maxW: w - 14 });
  say(c, "1K 5.2万円", w / 2, h * 0.36, 26, "#141414", { maxW: w - 14 });
  say(c, "駅徒歩8分・南向き", w / 2, h * 0.5, 16, "#141414", { maxW: w - 14 });
  c.strokeStyle = "#1d6a3a";
  c.strokeRect(w * 0.2, h * 0.58, w * 0.6, h * 0.2);
  c.beginPath();
  c.moveTo(w * 0.5, h * 0.58);
  c.lineTo(w * 0.5, h * 0.78);
  c.stroke();
  say(c, "鍛冶町ハウジング", w / 2, h * 0.88, 17, "#1d6a3a", { maxW: w - 14 });
  soak(a, 0.7);
  rip(a, "bl", 40);
  ragged(a, 0.7);
}

/** 電柱広告: a projecting vertical plate, header, name, direction. */
function poleAd(a: Art, bg: string, band: string, bandInk: string, ink: string, head: string, name: string, foot: string, arrow: string): void {
  const { c, w, h } = a;
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  c.fillStyle = band;
  c.fillRect(0, 0, w, h * 0.15);
  c.fillRect(0, h * 0.8, w, h * 0.2);
  say(c, head, w / 2, h * 0.075, 46, bandInk, { maxW: w - 20 });
  column(c, name, w / 2, h * 0.17, 74, ink, MINCHO, 900, h * 0.6);
  say(c, foot, w / 2, h * 0.85, 24, bandInk, { maxW: w - 16 });
  say(c, arrow, w / 2, h * 0.935, 34, bandInk, { maxW: w - 16 });
  c.strokeStyle = "rgba(20,20,20,0.6)";
  c.lineWidth = 3;
  c.strokeRect(3, 3, w - 6, h - 6);
  wetRough(a, 0.4, 0.2);
  bleach(a, 0.12 + 0.1 * a.rng());
  grime(a, 1);
  rust(a, 0.6, [[14, 14], [w - 14, 14], [14, h - 14], [w - 14, h - 14]]);
}

/** Old 琺瑯 enamel advert, upright: an invented stomach remedy. */
function enamelTall(a: Art): void {
  const { c, w, h } = a;
  c.fillStyle = "#1b2c5c";
  c.fillRect(0, 0, w, h);
  c.strokeStyle = "#eae4d2";
  c.lineWidth = 6;
  c.strokeRect(10, 10, w - 20, h - 20);
  // The plum mark.
  c.fillStyle = "#eae4d2";
  c.beginPath();
  c.arc(w / 2, h * 0.13, w * 0.17, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#c22a22";
  for (let k = 0; k < 5; k++) {
    const t = (k / 5) * Math.PI * 2 - Math.PI / 2;
    c.beginPath();
    c.arc(w / 2 + Math.cos(t) * w * 0.07, h * 0.13 + Math.sin(t) * w * 0.07, w * 0.055, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = "#c22a22";
  c.fillRect(w * 0.12, h * 0.25, w * 0.2, h * 0.4);
  column(c, "胃腸に", w * 0.22, h * 0.27, 30, "#f3eee0", GOTHIC, 700, h * 0.35);
  column(c, "白梅丸", w * 0.6, h * 0.25, 100, "#f3eee0", MINCHO, 900, h * 0.5);
  c.fillStyle = "#eae4d2";
  c.fillRect(10, h * 0.82, w - 20, h * 0.18 - 10);
  say(c, "白梅製薬", w / 2, h * 0.9, 40, "#1b2c5c", { family: MINCHO, weight: 900, maxW: w - 40 });
  wetRough(a, 0.16, 0.08);
  bleach(a, 0.1, "#d8dde8");
  chips(a, 26);
  rust(a, 1, [[20, 20], [w - 20, 20], [20, h - 20], [w - 20, h - 20]]);
  grime(a, 1.1);
}

/** Old enamel advert, landscape: an invented sauce. */
function enamelWide(a: Art): void {
  const { c, w, h } = a;
  c.fillStyle = "#efc624";
  c.fillRect(0, 0, w, h);
  c.strokeStyle = "#b8241c";
  c.lineWidth = 8;
  c.strokeRect(9, 9, w - 18, h - 18);
  say(c, "アサナギ", w / 2, h * 0.33, 78, "#b8241c", { family: MINCHO, weight: 900, maxW: w - 50 });
  say(c, "ソース", w / 2, h * 0.62, 58, "#1a1a1a", { weight: 900, maxW: w - 60 });
  say(c, "洋食の味方", w / 2, h * 0.84, 24, "#1a1a1a", { maxW: w - 60 });
  wetRough(a, 0.18, 0.08);
  bleach(a, 0.14, "#f4ecd2");
  chips(a, 18);
  rust(a, 0.8, [[18, 18], [w - 18, 18], [18, h - 18], [w - 18, h - 18]]);
  grime(a, 1);
}

/** 古本市 poster, cream. */
function bookFair(a: Art): void {
  const { c, w, h } = a;
  c.fillStyle = "#efe6d2";
  c.fillRect(0, 0, w, h);
  pulp(a);
  say(c, "冬の", w / 2, h * 0.1, 30, "#7a2018", { family: MINCHO });
  say(c, "古本市", w / 2, h * 0.25, 78, "#2a1e16", { family: MINCHO, weight: 900, maxW: w - 20 });
  c.fillStyle = "#7a2018";
  c.fillRect(20, h * 0.37, w - 40, 3);
  say(c, "12/19(土)・20(日)", w / 2, h * 0.46, 28, "#2a1e16", { maxW: w - 20 });
  say(c, "10:00〜16:00", w / 2, h * 0.54, 22, "#2a1e16");
  say(c, "白鷺公民館 1F", w / 2, h * 0.63, 24, "#7a2018", { maxW: w - 20 });
  bodyLines(c, a.rng, 22, h * 0.72, w - 44, 4, h * 0.045, "#4a3d30");
  bleach(a, 0.12);
  soak(a, 0.9);
  rip(a, "bottom", 50, 0.7, 0.62);
  rip(a, "tl", 26);
  tape(a, ["tr"]);
  ragged(a, 0.8);
}

/** ギター教室, with its tabs. */
function guitarFlyer(a: Art): void {
  const { c, w, h } = a;
  c.fillStyle = "#f5f6f6";
  c.fillRect(0, 0, w, h);
  pulp(a);
  say(c, "ギター教室", w / 2, h * 0.12, 30, "#1f4d8c", { maxW: w - 14 });
  say(c, "生徒募集", w / 2, h * 0.26, 34, "#d0241c", { maxW: w - 14 });
  bodyLines(c, a.rng, 12, h * 0.38, w - 24, 5, h * 0.055, "#333");
  const n = 6, tw = w / n;
  for (let i = 0; i < n; i++) {
    c.strokeStyle = "rgba(0,0,0,0.35)";
    c.strokeRect(i * tw, h * 0.78, tw, h * 0.22);
  }
  c.save();
  c.globalCompositeOperation = "destination-out";
  for (const i of [0, 3]) c.fillRect(i * tw + 1, h * 0.79, tw - 2, h * 0.21);
  c.restore();
  soak(a, 0.7);
  tape(a, ["tl", "tr"]);
  ragged(a, 0.5);
}

function handymanFlyer(a: Art): void {
  const { c, w, h } = a;
  c.fillStyle = "#f6a43a";
  c.fillRect(0, 0, w, h);
  pulp(a);
  say(c, "便利屋", w / 2, h * 0.17, 30, "#1a1a1a", { maxW: w - 12 });
  say(c, "猫の手", w / 2, h * 0.36, 26, "#ffffff", { maxW: w - 12 });
  bodyLines(c, a.rng, 10, h * 0.5, w - 20, 4, h * 0.07, "#2a2a2a");
  soak(a, 0.8);
  rip(a, "br", 30);
  ragged(a, 0.7);
}

/** Scraps of old posters, mostly torn off, glue and tape left. */
function scraps(a: Art): void {
  const { c, r, w, h, rng } = a;
  const papers = ["#e9e2cf", "#d9c8a8", "#c9d6dd", "#e4c7c0", "#ddd7a8"];
  for (let i = 0; i < 7; i++) {
    const cx = range(rng, 0.15, 0.85) * w, cy = range(rng, 0.15, 0.85) * h;
    const rx = range(rng, 0.1, 0.28) * w, ry = range(rng, 0.08, 0.25) * h;
    c.beginPath();
    const steps = 22;
    for (let k = 0; k < steps; k++) {
      const t = (k / steps) * Math.PI * 2;
      const j = 0.6 + 0.5 * rng();
      c[k ? "lineTo" : "moveTo"](cx + Math.cos(t) * rx * j, cy + Math.sin(t) * ry * j);
    }
    c.closePath();
    c.fillStyle = papers[i % papers.length];
    c.globalAlpha = 1;
    c.fill();
    // A ghost of what was printed.
    c.save();
    c.clip();
    c.globalAlpha = 0.35;
    c.fillStyle = rng() < 0.5 ? "#b23a2a" : "#2b3a5a";
    c.fillRect(cx - rx, cy - ry * 0.3, rx * 2, ry * 0.25);
    bodyLines(c, rng, cx - rx, cy + ry * 0.1, rx * 1.6, 3, 8, "#3a3530");
    c.restore();
  }
  c.globalAlpha = 1;
  bleach(a, 0.3);
  soak(a, 0.8);
  r.fillStyle = grey(0.55);
  r.fillRect(0, 0, w, h);
}

// ---- decals (blended) ------------------------------------------------------------

/** Stencilled paint, worn: bridges in the letters, pitted and faded. */
function stencil(a: Art, text: string, color: string, vertical: boolean, alpha: number): void {
  const { c, w, h, rng } = a;
  c.save();
  c.globalAlpha = alpha;
  if (vertical) column(c, text, w / 2, 4, w * 0.9, color, GOTHIC, 900, h - 8);
  else say(c, text, w / 2, h / 2, h * 0.82, color, { weight: 900, maxW: w - 10 });
  c.restore();
  c.save();
  c.globalCompositeOperation = "destination-out";
  // Stencil bridges: thin gaps through every letter.
  c.fillStyle = "#000";
  if (vertical) for (let x = w * 0.5 - 1; x < w; x += w) c.fillRect(x, 0, 2.5, h);
  else for (let y = h * 0.5 - 1; y < h; y += h) c.fillRect(0, y, w, 2.5);
  for (let i = 0; i < 260; i++) {
    c.globalAlpha = range(rng, 0.3, 1);
    c.beginPath();
    c.arc(rng() * w, rng() * h, range(rng, 0.6, 4), 0, Math.PI * 2);
    c.fill();
  }
  // Washed thin toward one end.
  const g = vertical ? c.createLinearGradient(0, 0, 0, h) : c.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(0,0,0,0.5)");
  c.globalAlpha = 1;
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  c.restore();
  a.r.fillStyle = grey(0.75);
  a.r.fillRect(0, 0, w, h);
}

/** Rust weeping down a wall from under a steel plate. */
function rustStreak(a: Art): void {
  const { c, r, w, h, rng } = a;
  for (let i = 0; i < 16; i++) {
    const x = range(rng, 0.05, 0.95) * w, len = range(rng, 0.3, 1) * h, wd = range(rng, 1.5, 6);
    const g = c.createLinearGradient(0, 0, 0, len);
    const tone = rng() < 0.5 ? "120,64,28" : "92,52,30";
    g.addColorStop(0, `rgba(${tone},${range(rng, 0.35, 0.7)})`);
    g.addColorStop(0.4, `rgba(${tone},${range(rng, 0.15, 0.3)})`);
    g.addColorStop(1, `rgba(${tone},0)`);
    c.fillStyle = g;
    c.fillRect(x - wd / 2, 0, wd, len);
  }
  const top = c.createLinearGradient(0, 0, 0, h * 0.25);
  top.addColorStop(0, "rgba(98,54,26,0.45)");
  top.addColorStop(1, "rgba(98,54,26,0)");
  c.fillStyle = top;
  c.fillRect(0, 0, w, h * 0.25);
  r.fillStyle = grey(0.7);
  r.fillRect(0, 0, w, h);
}

// ---- the artwork: lit atlas --------------------------------------------------------

/** How a tenant panel has aged (0 new .. 1 old) and whether its tubes are on. */
interface PanelWear {
  age: number;
  lit: boolean;
}

/** One acrylic tenant panel: floor tag, trade, name; then its age (bleached
 * inks, yellowed acrylic, grime settled low and washed down in tracks) and,
 * if it is lit, the light inside the box baked over it: brighter along the
 * tubes, dim and warm at the rim. */
function tenantPanel(a: Art, bg: string, ink: string, floor: string, trade: string, name: string, tagBg = ink, tagInk = bg, wear: PanelWear = { age: 0.3, lit: true }): void {
  const { c, w, h } = a;
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  const wide = w > h * 1.8;
  if (floor) {
    c.fillStyle = tagBg;
    const tw = wide ? h * 0.9 : w * 0.3;
    c.fillRect(0, 0, tw, h);
    say(c, floor, tw / 2, h / 2, Math.min(tw * 0.55, h * 0.45), tagInk, { family: "Arial Black, sans-serif", maxW: tw - 8 });
    const x0 = tw + 8, ww = w - x0 - 8;
    if (trade) say(c, trade, x0 + ww / 2, h * 0.27, Math.min(h * 0.22, 40), ink, { maxW: ww, weight: 500 });
    say(c, name, x0 + ww / 2, trade ? h * 0.64 : h * 0.5, Math.min(h * 0.46, 120), ink, { family: MINCHO, weight: 900, maxW: ww });
  } else {
    if (trade) say(c, trade, w / 2, h * 0.36, Math.min(h * 0.3, 60), ink, { maxW: w - 16 });
    say(c, name, w / 2, trade ? h * 0.72 : h * 0.5, Math.min(h * 0.24, 46), ink, { maxW: w - 16, weight: 500 });
  }
  // Age: the print bleaches, the acrylic yellows, dirt settles.
  bleach(a, 0.1 + 0.15 * wear.age);
  c.save();
  c.globalCompositeOperation = "multiply";
  c.fillStyle = `rgb(255,${Math.round(255 - 40 * wear.age)},${Math.round(255 - 105 * wear.age)})`;
  c.fillRect(0, 0, w, h);
  c.restore();
  grime(a, 0.25 + 0.75 * wear.age);
  if (!wear.lit) {
    blots(c, a.rng, w, h * 0.15, 10, "#2a2520", 0.4, 1, 3);
    return;
  }
  // Tubes run along the panel's long side.
  c.save();
  c.globalCompositeOperation = "multiply";
  const tubes = wide ? c.createLinearGradient(0, 0, 0, h) : c.createLinearGradient(0, 0, w, 0);
  tubes.addColorStop(0, "rgb(150,140,128)");
  tubes.addColorStop(0.3, "rgb(250,250,250)");
  tubes.addColorStop(0.5, "rgb(222,222,222)");
  tubes.addColorStop(0.7, "rgb(250,250,250)");
  tubes.addColorStop(1, "rgb(150,140,128)");
  c.fillStyle = tubes;
  c.fillRect(0, 0, w, h);
  const ends = wide ? c.createLinearGradient(0, 0, w, 0) : c.createLinearGradient(0, 0, 0, h);
  ends.addColorStop(0, "rgb(170,160,150)");
  ends.addColorStop(0.12, "rgb(255,255,255)");
  ends.addColorStop(0.88, "rgb(255,255,255)");
  ends.addColorStop(1, "rgb(170,160,150)");
  c.fillStyle = ends;
  c.fillRect(0, 0, w, h);
  c.restore();
  // Dead insects and dust in the bottom of the box.
  blots(c, a.rng, w, h * 0.15, 10, "#2a2520", 0.4, 1, 3);
}

// ---- geometry ------------------------------------------------------------------------

/** A subdivided sheet in the xy plane facing +z, w x h, centred, mapped to
 * an atlas rectangle; z(u, v) bends it (u right, v up, 0..1). */
function sheet(w: number, h: number, nx: number, ny: number, uv: UV, z?: (u: number, v: number) => number): BufferGeometry {
  const pos: number[] = [], tex: number[] = [], idx: number[] = [];
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const u = i / nx, v = j / ny;
      pos.push((u - 0.5) * w, (v - 0.5) * h, z ? z(u, v) : 0);
      tex.push(uv[0] + (uv[2] - uv[0]) * u, uv[1] + (uv[3] - uv[1]) * v);
    }
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new Float32BufferAttribute(tex, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

interface PaperWarp {
  /** Wet-paper wrinkle amplitude (m). */
  wrinkle: number;
  /** A peeled corner: which, how far it reaches (0..1 of the diagonal) and its lift (m). */
  curl?: { corner: "tl" | "tr" | "bl" | "br"; size: number; lift: number };
  /** The bottom edge, come unstuck, standing off the wall (m). */
  sag?: number;
  seed: number;
}

/** Offset out of the surface for a sheet of wet paper (or bent tin, with
 * wrinkle 0 and a sag/curl for the warp). Never more than about 2 cm. */
function paperZ(w: number, h: number, p: PaperWarp): (u: number, v: number) => number {
  return (u, v) => {
    const glued = Math.sin(Math.PI * u) * Math.pow(Math.sin(Math.PI * v), 0.6);
    let z = p.wrinkle * glued * (noise2(u * w * 9, v * h * 9, p.seed) - 0.35) * 2;
    z += p.wrinkle * 0.6 * glued * Math.sin(u * w * 40 + noise2(u * 3, v * 3, p.seed + 1) * 6) * (noise2(u * 2, v * 5, p.seed + 2) > 0.55 ? 1 : 0);
    if (p.curl) {
      const cu = p.curl.corner[1] === "l" ? 0 : 1, cv = p.curl.corner[0] === "t" ? 1 : 0;
      const d = Math.hypot((u - cu) * w, (v - cv) * h) / Math.hypot(w, h);
      if (d < p.curl.size) z += p.curl.lift * Math.pow(1 - d / p.curl.size, 2);
    }
    if (p.sag) z += p.sag * Math.pow(Math.max(0, 1 - v / 0.4), 2);
    return Math.max(0, z);
  };
}

/** A matrix placing a sheet's frame (x along, y up, z out) on a facade:
 * `side` -1 left wall (x = -3), +1 right; `d` is the distance off the facade
 * plane (piers and portals stand proud of it). Text reads left to right
 * for someone standing in the lane. */
const onWall = (side: number, z: number, y: number, d: number) =>
  new Matrix4().makeRotationY(-side * Math.PI / 2).setPosition(side * (WALL - d), y, z);

/** A frame on a pole's surface at angle a (0 = +z, pi/2 = +x), `off` from it. */
const onPole = (px: number, pz: number, y: number, a: number, off: number) => {
  const r = poleR(y) + off;
  return new Matrix4().makeRotationY(a).setPosition(px + Math.sin(a) * r, y, pz + Math.cos(a) * r);
};

/** A sheet wrapped round a pole from y0 to y1 between angles a0 and a1,
 * `off` from its surface, wrinkled out by z(u, v). */
function wrapped(px: number, pz: number, y0: number, y1: number, a0: number, a1: number, off: number, uv: UV, z: (u: number, v: number) => number): BufferGeometry {
  const nx = 18, ny = 10;
  const pos: number[] = [], tex: number[] = [], idx: number[] = [];
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const u = i / nx, v = j / ny;
      const a = a0 + (a1 - a0) * u, y = y0 + (y1 - y0) * v;
      const r = poleR(y) + off + z(u, v);
      pos.push(px + Math.sin(a) * r, y, pz + Math.cos(a) * r);
      tex.push(uv[0] + (uv[2] - uv[0]) * u, uv[1] + (uv[3] - uv[1]) * v);
    }
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new Float32BufferAttribute(tex, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---- materials -----------------------------------------------------------------------

/** Per-vertex `flick` value of a lit face whose tube is failing. */
const FAILING = 2;

/** Lit faces: an emissive material whose print is also its diffuse albedo
 * (so a panel that is off still shows, by street light), each panel's
 * brightness, or its failing tube, on a per-vertex value. */
function litMaterial(map: Texture, flick: IUniform<number>, breath: IUniform<number>): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    map,
    color: "#7a7670",
    emissive: new Color("#ffffff"),
    emissiveMap: map,
    emissiveIntensity: 1.6,
    roughness: 0.12,
    metalness: 0,
    envMapIntensity: 1.1,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.signageFlick = flick;
    shader.uniforms.signageBreath = breath;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float flick;\nvarying float vFlick;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFlick = flick;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float signageFlick;\nuniform float signageBreath;\nvarying float vFlick;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= (vFlick > 1.5 ? signageFlick : vFlick) * signageBreath;",
      );
  };
  m.customProgramCacheKey = () => "signage-lit";
  return m;
}

/** A failing fluorescent tube: steady for most of a 9-17 s cycle, then a
 * stutter of 0.4-1.6 s and a dim re-strike. Deterministic in t. */
function flickerAt(t: number): number {
  const h = (a: number, b: number) => {
    const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const period = 13;
  const k = Math.floor(t / period);
  const local = t - k * period;
  if (h(k, 1) < 0.2) return 1;
  const start = period * (0.2 + 0.5 * h(k, 2));
  const len = 0.4 + 1.2 * h(k, 3);
  const since = local - start;
  if (since < 0) return 1;
  if (since > len) {
    const r = (since - len) / 0.4;
    return r >= 1 ? 1 : 0.5 + 0.5 * r;
  }
  const step = Math.floor(since * (14 + 16 * h(k, 4)));
  return h(step, k + 7) > 0.45 ? 0.7 + 0.3 * h(step, 3) : 0.04 + 0.15 * h(step, 5);
}

/** 電柱広告: pole index, colours, header, name, foot line, arrow, bottom height. */
const POLE_ADS: [number, string, string, string, string, string, string, string, string, number][] = [
  [0, "#f3f1ea", "#1f6a45", "#f3f1ea", "#1f6a45", "内科・小児科", "柳台クリニック", "この先", "50m ↑", 2.5],
  [2, "#e9c62c", "#1b2a5e", "#e9c62c", "#1b2a5e", "不動産", "鍛冶町ハウジング", "賃貸・売買", "← 120m", 2.48],
  [3, "#1f4a8c", "#f2f0ea", "#1f4a8c", "#f6f4ee", "整骨院", "しらさぎ接骨院", "各種保険取扱", "30m →", 2.47],
];

// ---- assembly ------------------------------------------------------------------------

interface Item {
  name: string;
  /** World centre of everything built for it. */
  at: [number, number, number];
  box: Box3;
}

type Bucket = "print" | "decal" | "lit" | "hard";

class Build {
  readonly parts: Record<Bucket, BufferGeometry[]> = { print: [], decal: [], lit: [], hard: [] };
  readonly items: Item[] = [];
  private box: Box3 | null = null;
  private name = "";

  begin(name: string): void {
    this.name = name;
    this.box = new Box3();
  }

  end(): void {
    const box = this.box!;
    const c = box.getCenter(new Vector3());
    this.items.push({ name: this.name, at: [+c.x.toFixed(3), +c.y.toFixed(3), +c.z.toFixed(3)], box });
    this.box = null;
  }

  /** `flick` is the brightness of a lit face (0..1+), or FAILING. */
  add(bucket: Bucket, g: BufferGeometry, m?: Matrix4, color?: string, flick = 1): void {
    if (m) g.applyMatrix4(m);
    const n = g.attributes.position.count;
    if (bucket === "hard") {
      g.deleteAttribute("uv");
      const c = new Color(color ?? "#888888");
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.toArray(col, i * 3);
      g.setAttribute("color", new Float32BufferAttribute(col, 3));
    }
    if (bucket === "lit") g.setAttribute("flick", new Float32BufferAttribute(new Float32Array(n).fill(flick), 1));
    g.computeBoundingBox();
    this.box?.union(g.boundingBox!);
    this.parts[bucket].push(g);
  }

  /** A box of hardware in a frame. */
  hbox(w: number, h: number, d: number, m: Matrix4, color: string, x = 0, y = 0, z = 0): void {
    this.add("hard", new BoxGeometry(w, h, d).translate(x, y, z), m, color);
  }

  /** A screw or rivet head on the face of a frame, z its base. */
  screw(m: Matrix4, x: number, y: number, z: number, color = "#8b8a84"): void {
    this.add("hard", new CylinderGeometry(0.006, 0.0065, 0.004, 8).rotateX(Math.PI / 2).translate(x, y, z + 0.002), m, color);
  }

  /** A clamp band round a pole at y; `arc` (radians, centred on angle `at`)
   * for a strap that only shows in front of what it holds. */
  band(px: number, pz: number, y: number, extra: number, color = "#7e8186", at = 0, arc = Math.PI * 2): void {
    const r = poleR(y) + extra;
    this.add("hard", new CylinderGeometry(r, r, 0.022, 20, 1, true, at - arc / 2, arc).translate(px, y, pz), undefined, color);
  }
}

/** Small signage, stickers, posters and lit tenant boards for the lane, in
 * world space: add `group` at the origin and call `tick(t)` every frame with
 * the elapsed time in seconds. */
export function streetSignage(seed = 17): { group: Group; tick(t: number): void } {
  const rng = mulberry(seed);
  const art = new Atlas(2048, true);
  const lightAtlas = new Atlas(1024, false);
  const b = new Build();
  const R = (k: number) => mulberry(seed * 977 + k);

  // ---- metal plates on walls ------------------------------------------------
  /** A printed steel/enamel/aluminium plate on a wall, its back on a thin
   * steel sheet, screwed at the corners or the sides, rust weeping below. */
  // The tallest artwork is packed first; the skyline then stays level.
  const adUV = POLE_ADS.map(([, bg, band, bandInk, ink, head, name, foot, arrow], k) =>
    region(art, 224, 660, R(95 + k), (a) => poleAd(a, bg, band, bandInk, ink, head, name, foot, arrow)));
  const enamelTallUV = region(art, 264, 540, R(33), enamelTall);
  const privateUV = region(art, 324, 450, R(32), privateLand);
  const noBikesUV = region(art, 300, 420, R(30), noBikesWall);
  const noParkingUV = region(art, 300, 420, R(31), noParking);
  const loadingUV = region(art, 100, 375, R(61), (a) => stencil(a, "搬入口", "#2a2a2c", true, 0.7));
  const feltUV = region(art, 540, 372, R(70), noticeFelt);
  const meshUV = region(art, 540, 372, R(75), meshCover);
  const liveUV = region(art, 414, 372, R(80), livePoster);
  const bookUV = region(art, 252, 360, R(51), bookFair);
  const poleBikesUV = region(art, 220, 350, R(90), noBikesPole);
  const streak = region(art, 96, 256, R(1), rustStreak);
  const wallPlate = (name: string, side: -1 | 1, z: number, y: number, w: number, h: number, base: number, uv: UV, o: { screws: "corners" | "sides" | "none"; streak: number; bow?: number; standoff?: number }) => {
    b.begin(name);
    const standoff = o.standoff ?? 0.012;
    const m = onWall(side, z, y, base);
    const bow = o.bow ?? 0.002;
    const warp = paperZ(w, h, { wrinkle: 0, curl: rng() < 0.5 ? { corner: rng() < 0.5 ? "bl" : "br", size: 0.35, lift: 0.004 } : undefined, seed: rng() * 99 });
    b.add("print", sheet(w, h, 6, 6, uv, (u, v) => standoff + 0.002 + bow * Math.sin(Math.PI * u) * Math.sin(Math.PI * v) + warp(u, v)), m);
    b.hbox(w - 0.004, h - 0.004, 0.0025, m, "#5d5852", 0, 0, standoff + 0.0005);
    // Spacers behind it, so it stands off the wall the way plates do on rawlplugs.
    const holes: [number, number][] = o.screws === "corners"
      ? [[-w / 2 + 0.018, h / 2 - 0.018], [w / 2 - 0.018, h / 2 - 0.018], [-w / 2 + 0.018, -h / 2 + 0.018], [w / 2 - 0.018, -h / 2 + 0.018]]
      : o.screws === "sides" ? [[-w / 2 + 0.012, 0], [w / 2 - 0.012, 0]] : [];
    for (const [x, yy] of holes) {
      b.add("hard", new CylinderGeometry(0.008, 0.008, standoff, 8).rotateX(Math.PI / 2).translate(x, yy, standoff / 2), m, "#4d4a45");
      b.screw(m, x, yy, standoff + 0.003);
    }
    if (o.streak > 0) {
      const sw = w * range(rng, 0.6, 0.95), sh = o.streak;
      b.add("decal", sheet(sw, sh, 1, 1, streak), onWall(side, z + (rng() - 0.5) * w * 0.1, y - h / 2 - sh / 2 + 0.02, base + 0.003));
    }
    b.end();
  };

  // 街区表示板 on the piers (facade.ts piers: 0.32 m wide, 0.12 m proud).
  const addresses: [string, -1 | 1, number, number, string, string, string, string][] = [
    ["address plate 柳町二丁目 4", -1, 1.16, 2.3, "柳町", "二丁目", "4", "Yanagichō 2"],
    ["address plate 鍛冶町一丁目 9", 1, -11.16, 2.38, "鍛冶町", "一丁目", "9", "Kajichō 1"],
    ["address plate 鍛冶町二丁目 15", -1, -27.84, 2.25, "鍛冶町", "二丁目", "15", "Kajichō 2"],
    ["address plate 白鷺三丁目 2", 1, -30.84, 2.35, "白鷺", "三丁目", "2", "Shirasagi 3"],
    ["address plate 白鷺三丁目 7", -1, -35.16, 2.28, "白鷺", "三丁目", "7", "Shirasagi 3"],
  ];
  addresses.forEach(([name, side, z, y, town, chome, num, roman], i) => {
    const uv = region(art, 384, 124, R(10 + i), (a) => addressPlate(a, town, chome, num, roman));
    wallPlate(name, side, z, y, 0.28, 0.09, PIER, uv, { screws: "sides", streak: 0.1 + 0.1 * rng(), standoff: 0.01 });
  });

  // 住居番号 beside the four eateries' doors.
  const numbers: [string, -1 | 1, number, number, string, string][] = [
    ["house number 4-12 (izakaya)", -1, 0.08, 1.62, "柳町二丁目", "4-12"],
    ["house number 11-3 (yakitori)", 1, -21.95, 1.58, "鍛冶町二丁目", "11-3"],
    ["house number 9-21 (kissa)", 1, -9.85, 1.6, "鍛冶町一丁目", "9-21"],
    ["house number 15-6 (ramen)", -1, -21.45, 1.6, "鍛冶町二丁目", "15-6"],
  ];
  numbers.forEach(([name, side, z, y, town, num], i) => {
    const uv = region(art, 210, 140, R(20 + i), (a) => houseNumber(a, town, num));
    wallPlate(name, side, z, y, 0.15, 0.1, 0, uv, { screws: "sides", streak: 0, standoff: 0.008 });
  });

  // Printed prohibition plates.
  wallPlate("駐輪禁止 plate (wall)", -1, -24.5, 1.95, 0.3, 0.42, 0, noBikesUV, { screws: "corners", streak: 0.32 });
  wallPlate("駐車禁止 plate (kissa)", 1, -4.45, 1.75, 0.3, 0.42, 0, noParkingUV, { screws: "corners", streak: 0.25 });
  wallPlate("私有地 plate (far vending)", 1, -39.3, 1.55, 0.36, 0.5, 0, privateUV, { screws: "corners", streak: 0.38 });
  // Enamel adverts, old and rusting through.
  wallPlate("enamel advert 白梅丸 (kissa)", 1, -5.25, 1.7, 0.44, 0.9, 0, enamelTallUV, { screws: "corners", streak: 0.5, bow: 0.006 });
  wallPlate("enamel advert アサナギソース (yakitori)", 1, -22.9, 1.75, 0.6, 0.4, 0, region(art, 360, 240, R(34), enamelWide), { screws: "corners", streak: 0.4, bow: 0.005 });

  // ---- stickers ------------------------------------------------------------------
  const sticker = (name: string, side: -1 | 1, z: number, y: number, w: number, h: number, base: number, uv: UV) => {
    b.begin(name);
    const warp = paperZ(w, h, { wrinkle: 0.0006, curl: { corner: "tr", size: 0.4, lift: 0.006 }, seed: rng() * 99 });
    b.add("print", sheet(w, h, 6, 6, uv, (u, v) => 0.002 + warp(u, v)), onWall(side, z, y, base));
    b.end();
  };
  // On the residential portal column (facade.ts entrance, 0.35 m proud), under its house number.
  sticker("防犯カメラ sticker (portal column)", -1, 3.025, 1.6, 0.18, 0.072, 0.35, region(art, 240, 96, R(40), (a) => cameraSticker(a, false)));
  // On the shuttered shop's pier at the start of the lane.
  sticker("防犯カメラ sticker (pier)", 1, 0.16, 1.5, 0.1, 0.14, PIER, region(art, 160, 224, R(41), (a) => cameraSticker(a, true)));

  // ---- paper on walls -------------------------------------------------------------
  const poster = (name: string, side: -1 | 1, z: number, y: number, w: number, h: number, base: number, uv: UV, warp: Omit<PaperWarp, "seed">) => {
    b.begin(name);
    const f = paperZ(w, h, { ...warp, seed: rng() * 99 });
    b.add("print", sheet(w, h, 12, 16, uv, (u, v) => 0.006 + f(u, v)), onWall(side, z, y, base));
    b.end();
  };
  const scrapUV = region(art, 300, 240, R(50), scraps);
  poster("poster scraps (far vending)", 1, -44.5, 1.15, 0.5, 0.4, 0, scrapUV, { wrinkle: 0.001 });
  poster("poster scraps (pier)", 1, 0.16, 1.02, 0.28, 0.24, PIER, subUV(scrapUV, 0.2, 0.15, 0.75, 0.75), { wrinkle: 0.001 });
  poster("poster 古本市 (far vending)", 1, -44.15, 1.55, 0.42, 0.6, 0, bookUV, { wrinkle: 0.004, curl: { corner: "bl", size: 0.35, lift: 0.01 }, sag: 0.006 });
  poster("flyer ギター教室 (far vending)", 1, -44.78, 1.78, 0.3, 0.42, 0, region(art, 180, 252, R(52), guitarFlyer), { wrinkle: 0.003, sag: 0.008 });
  poster("flyer 便利屋 (far vending)", 1, -45.2, 1.32, 0.21, 0.3, 0, region(art, 126, 180, R(53), handymanFlyer), { wrinkle: 0.003, curl: { corner: "tr", size: 0.45, lift: 0.012 } });

  // Stencils painted straight on the walls.
  const paint = (name: string, side: -1 | 1, z: number, y: number, w: number, h: number, uv: UV) => {
    b.begin(name);
    b.add("decal", sheet(w, h, 1, 1, uv), onWall(side, z, y, 0.003));
    b.end();
  };
  paint("stencil 駐車禁止 (far vending)", 1, -44.6, 0.55, 1.0, 0.28, region(art, 500, 140, R(60), (a) => stencil(a, "駐車禁止", "#efeee8", false, 0.8)));
  paint("stencil 搬入口 (gallery)", -1, -16.52, 1.25, 0.2, 0.75, loadingUV);
  paint("stencil 駐輪禁止 (residential)", -1, -25.25, 0.55, 0.7, 0.22, region(art, 350, 110, R(62), (a) => stencil(a, "駐輪禁止", "#8a1d16", false, 0.75)));

  // ---- the 町会 notice board ----------------------------------------------------------
  {
    const side = -1, z = -41.75, y = 1.8, w = 0.9, h = 0.62;
    b.begin("町会 notice board 掲示板");
    const m = onWall(side, z, y, 0);
    const frame = "#3b4a40";
    b.hbox(w, h, 0.012, m, "#2b2f2a", 0, 0, 0.006);
    b.add("print", sheet(w - 0.02, h - 0.02, 1, 1, feltUV), m.clone().multiply(new Matrix4().makeTranslation(0, 0, 0.0125)));
    const flyers: [number, number, number, number, number, (a: Art) => void, number, number][] = [
      [-0.3, -0.04, 0.21, 0.3, -0.03, (a) => flyer(a, "#f6f5f0", "夜警のお知らせ", "#141414", ["年末夜警を実施します", "12月26日〜30日", "午後8時 町会会館前"], "#202020"), 168, 240],
      [-0.06, -0.02, 0.21, 0.3, 0.02, (a) => flyer(a, "#f6e27a", "餅つき大会", "#c5221a", ["12月27日(日) 10時〜", "白鷺公園にて", "どなたでもどうぞ"], "#2a2a2a", (q) => {
        q.c.fillStyle = "#8a6a44";
        q.c.beginPath();
        q.c.ellipse(q.w / 2, q.h * 0.86, q.w * 0.22, q.h * 0.06, 0, 0, Math.PI * 2);
        q.c.fill();
      }), 168, 240],
      [0.23, 0.05, 0.27, 0.19, -0.015, (a) => flyer(a, "#dbe9f2", "資源ごみ 収集日の変更", "#1d4d82", ["年末年始は収集日が", "変わります"], "#1a1a1a"), 240, 168],
      [0.25, -0.17, 0.15, 0.2, 0.03, (a) => flyer(a, "#f4d9de", "防災訓練", "#b01e3a", ["1月17日(日)", "9時 公園集合"], "#222"), 120, 168],
    ];
    for (const [fx, fy, fw, fh, rot, draw, pw, ph] of flyers) {
      const f = paperZ(fw, fh, { wrinkle: 0.002, curl: { corner: rng() < 0.5 ? "bl" : "br", size: 0.35, lift: 0.006 }, seed: rng() * 99 });
      const g = sheet(fw, fh, 8, 10, region(art, pw, ph, R(71 + fx * 10), draw), (u, v) => 0.014 + f(u, v)).rotateZ(rot).translate(fx, fy - 0.02, 0);
      b.add("print", g, m);
      // Drawing pins.
      for (const [px, py] of [[-fw / 2 + 0.012, fh / 2 - 0.012], [fw / 2 - 0.012, fh / 2 - 0.012]]) {
        const c = Math.cos(rot), s = Math.sin(rot);
        b.add("hard", new CylinderGeometry(0.006, 0.006, 0.004, 8).rotateX(Math.PI / 2).translate(fx + px * c - py * s, fy - 0.02 + px * s + py * c, 0.017), m, ["#c8231d", "#e8c21c", "#2a6fd0"][Math.floor(rng() * 3)]);
      }
    }
    // Mesh cover, its frame, the little rain hood above it.
    b.add("decal", sheet(w - 0.03, h - 0.03, 1, 1, meshUV), m.clone().multiply(new Matrix4().makeTranslation(0, 0, 0.034)));
    for (const [bw, bh, bx, by] of [[w + 0.04, 0.03, 0, h / 2], [w + 0.04, 0.03, 0, -h / 2], [0.03, h, -w / 2, 0], [0.03, h, w / 2, 0]]) b.hbox(bw, bh, 0.04, m, frame, bx, by, 0.02);
    // The hood sits wholly above 2.2 m, so it may reach 10 cm out; its
    // cheeks below it stay within 4.5 cm.
    b.hbox(w + 0.12, 0.018, 0.1, m, frame, 0, h / 2 + 0.105, 0.05);
    for (const s of [-1, 1]) b.hbox(0.012, 0.07, 0.045, m, frame, s * (w / 2 + 0.03), h / 2 + 0.06, 0.0225);
    b.add("decal", sheet(w * 0.8, 0.2, 1, 1, streak), onWall(side, z, y - h / 2 - 0.1, 0.003));
    b.end();
  }

  // ---- lit tenant boards ----------------------------------------------------------------
  /** Lit panels stacked down a face (frame: x across, y up, z out). Returns nothing;
   * adds one quad per panel at its brightness `lit` (0 = off), the failing one flickering. */
  const stack = (m: Matrix4, w: number, rows: { h: number; uv: UV; flick?: boolean; lit?: number }[], gap: number, z: number) => {
    const total = rows.reduce((s, r) => s + r.h, 0) + gap * (rows.length - 1);
    let top = total / 2;
    for (const r of rows) {
      b.add("lit", sheet(w, r.h, 1, 1, r.uv).translate(0, top - r.h / 2, z), m, undefined, r.flick ? FAILING : (r.lit ?? 1));
      top -= r.h + gap;
    }
  };
  const PX = 600; // lit atlas pixels per metre
  const panel = (w: number, h: number, k: number, draw: (a: Art) => void) => region(lightAtlas, w * PX, h * PX, R(k), draw);

  // The kissa's projecting tenant board (袖看板), at the end of its frontage.
  {
    b.begin("lit tenant board 柳月ビル (projecting, kissa)");
    const z = -10.8, yc = 4.35, H = 1.6, D = 0.45, T = 0.12;
    const xc = WALL - 0.15 - D / 2;
    const housing = new Matrix4().makeTranslation(xc, yc, z);
    b.hbox(D, H, T, housing, "#d9d6cf");
    b.hbox(D + 0.02, 0.03, T + 0.02, housing, "#7d7f82", 0, H / 2 + 0.015);
    b.hbox(D + 0.02, 0.03, T + 0.02, housing, "#7d7f82", 0, -H / 2 - 0.015);
    for (const y of [yc + 0.6, yc - 0.6]) {
      b.hbox(0.17, 0.04, 0.04, new Matrix4().makeTranslation(WALL - 0.085, y, z), "#3a3b3d");
      b.hbox(0.012, 0.16, 0.1, new Matrix4().makeTranslation(WALL - 0.006, y, z), "#3a3b3d");
    }
    // Feed conduit down the wall into the top bracket.
    b.add("hard", new CylinderGeometry(0.012, 0.012, 0.6, 8).translate(WALL - 0.02, yc + H / 2 + 0.25, z), undefined, "#8f9193");
    const fw = D - 0.03;
    const rows = [
      { h: 0.24, uv: panel(fw, 0.24, 100, (a) => tenantPanel(a, "#3a2414", "#f6e7c8", "", "", "柳月ビル", undefined, undefined, { age: 0.8, lit: true })), lit: 0.5 },
      { h: 0.31, uv: panel(fw, 0.31, 101, (a) => tenantPanel(a, "#f6c25a", "#2a1608", "B1", "BAR", "灯", undefined, undefined, { age: 0.15, lit: true })), lit: 1.15 },
      { h: 0.31, uv: panel(fw, 0.31, 102, (a) => tenantPanel(a, "#f3e6f7", "#6a1f86", "2F", "スナック", "夜想", undefined, undefined, { age: 0.5, lit: true })), lit: 0.7 },
      { h: 0.31, uv: panel(fw, 0.31, 103, (a) => tenantPanel(a, "#1e6b3e", "#f4f1e6", "3F", "雀荘", "東風", undefined, undefined, { age: 0.9, lit: true })), flick: true },
      { h: 0.31, uv: panel(fw, 0.31, 104, (a) => tenantPanel(a, "#f4f4f1", "#303030", "", "テナント募集", "TEL 000-000-0000", undefined, undefined, { age: 0.6, lit: false })), lit: 0 },
    ];
    const scale = (H - 0.04) / (rows.reduce((s, r) => s + r.h, 0) + 0.012 * 4);
    for (const r of rows) r.h *= scale;
    // Both faces, toward +z and -z.
    stack(new Matrix4().makeTranslation(xc, yc, z + T / 2), fw, rows, 0.012 * scale, 0.002);
    stack(new Matrix4().makeRotationY(Math.PI).setPosition(xc, yc, z - T / 2), fw, rows, 0.012 * scale, 0.002);
    b.add("decal", sheet(0.1, 0.35, 1, 1, streak), onWall(1, z, yc - 0.6 - 0.2, 0.003));
    b.end();
  }
  // Flush board for the izakaya's upstairs, beside the entrance.
  {
    b.begin("lit tenant board 2F (flush, izakaya)");
    const side = -1, z = -4.55, yc = 1.85, W = 0.4, H = 1.2, D = 0.034;
    const m = onWall(side, z, yc, 0);
    b.hbox(W + 0.03, H + 0.03, D, m, "#bdbab2", 0, 0, D / 2);
    for (const [x, y] of [[-W / 2 - 0.005, H / 2 + 0.005], [W / 2 + 0.005, H / 2 + 0.005], [-W / 2 - 0.005, -H / 2 - 0.005], [W / 2 + 0.005, -H / 2 - 0.005]]) b.screw(m, x, y, D);
    const rows = [
      { h: 0.22, uv: panel(W, 0.22, 110, (a) => tenantPanel(a, "#20262e", "#e9eef4", "", "", "第三柳ビル 2F", undefined, undefined, { age: 0.7, lit: true })), lit: 0.45 },
      { h: 0.31, uv: panel(W, 0.31, 111, (a) => tenantPanel(a, "#f3f6f1", "#24603a", "2F", "整体", "ゆらり", undefined, undefined, { age: 0.5, lit: false })), lit: 0 },
      { h: 0.31, uv: panel(W, 0.31, 112, (a) => tenantPanel(a, "#f4f4f4", "#1d3c74", "2F", "事務所", "三葉企画", undefined, undefined, { age: 0.85, lit: false })), lit: 0 },
      { h: 0.31, uv: panel(W, 0.31, 113, (a) => tenantPanel(a, "#fbe9ef", "#b0245a", "2F", "ネイル", "ミモザ", undefined, undefined, { age: 0.3, lit: true })), lit: 0.8 },
    ];
    const scale = (H - 0.01) / (rows.reduce((s, r) => s + r.h, 0) + 0.01 * 3);
    for (const r of rows) r.h *= scale;
    stack(m, W, rows, 0.01 * scale, D + 0.002);
    b.add("decal", sheet(W * 0.7, 0.22, 1, 1, streak), onWall(side, z, yc - H / 2 - 0.12, 0.003));
    b.end();
  }
  // A small box over the near vending machines (machines are 1.83 m; this is above 2.2 m).
  {
    b.begin("lit box スナック澪 2F (over vending)");
    const side = 1, z = -2.0, yc = 2.43, W = 0.9, H = 0.3, D = 0.07;
    const m = onWall(side, z, yc, 0);
    b.hbox(W + 0.03, H + 0.03, D, m, "#2b2c2f", 0, 0, D / 2);
    b.add("lit", sheet(W, H, 1, 1, panel(W, H, 120, (a) => tenantPanel(a, "#fbf6fa", "#c0157a", "2F", "スナック", "澪  →", "#c0157a", "#ffffff", { age: 0.45, lit: true }))).translate(0, 0, D + 0.002), m, undefined, 0.9);
    b.add("decal", sheet(0.5, 0.25, 1, 1, streak), onWall(side, z, yc - H / 2 - 0.13, 0.003));
    b.end();
  }

  // ---- poles --------------------------------------------------------------------------
  const pole = (i: number) => ({ px: POLES[i][0], pz: POLES[i][1], lane: -Math.sign(POLES[i][0]) || 1, sleeve: i !== 1 });

  // Posters and flyers wrapped round the shafts, under the clamp bands at
  // 0.6 and 1.5 m (poles.ts) and above the sleeve.
  const wrap = (name: string, i: number, y0: number, y1: number, ac: number, span: number, uv: UV, warp: Omit<PaperWarp, "seed">) => {
    const p = pole(i);
    b.begin(name);
    const r = poleR((y0 + y1) / 2);
    const f = paperZ(span * r, y1 - y0, { ...warp, seed: rng() * 99 });
    const off = (p.sleeve && y1 < 1.83 ? SLEEVE : 0) + 0.003;
    b.add("print", wrapped(p.px, p.pz, y0, y1, ac - span / 2, ac + span / 2, off, uv, (u, v) => f(u, v)));
    b.end();
  };
  wrap("pole poster 雨音ナイト (pole 2)", 1, 0.68, 1.42, 0, Math.PI * 1.2, liveUV, { wrinkle: 0.003, curl: { corner: "br", size: 0.3, lift: 0.012 } });
  wrap("pole flyer 不用品回収 (pole 2)", 1, 1.57, 1.9, -0.6, Math.PI * 0.5, region(art, 240, 150, R(81), junkFlyer), { wrinkle: 0.002, sag: 0.004 });
  wrap("pole flyer 迷い猫 (pole 1)", 0, 0.72, 1.36, 0, Math.PI * 0.45, region(art, 180, 192, R(82), lostCat), { wrinkle: 0.002, sag: 0.006 });
  wrap("pole flyer アルバイト募集 (pole 3)", 2, 0.75, 1.35, 0.35, Math.PI * 0.45, region(art, 180, 192, R(83), jobFlyer), { wrinkle: 0.003, curl: { corner: "tr", size: 0.4, lift: 0.01 } });
  wrap("pole flyer 空室あり (pole 5)", 4, 0.8, 1.4, 0.2, Math.PI * 0.45, region(art, 180, 192, R(84), roomFlyer), { wrinkle: 0.002, sag: 0.005 });

  // 自転車放置禁止 banded flat to the fourth pole, facing up the lane.
  {
    const p = pole(3), y = 1.72, w = 0.22, h = 0.35;
    b.begin("pole plate 自転車放置禁止 (pole 4)");
    // Rolled to the shaft's curve, the way these tin plates are, 1.3 cm off the sleeve.
    const off = SLEEVE + 0.013, rc = poleR(y) + off;
    const m = onPole(p.px, p.pz, y, 0, off);
    b.add("print", sheet(w, h, 10, 4, poleBikesUV, (u) => {
      const x = (u - 0.5) * w;
      return Math.sqrt(rc * rc - x * x) - rc;
    }), m);
    // Its straps pass round the front of the shaft only as far as the plate's edges.
    for (const dy of [h / 2 - 0.05, -h / 2 + 0.05]) b.band(p.px, p.pz, y + dy, SLEEVE + 0.014, "#8d9095", 0, Math.PI * 0.9);
    b.end();
  }

  // 電柱広告: projecting plates on poles 1, 3 and 4, out over the lane
  // between the step bolts, below the lamp arm.
  POLE_ADS.forEach(([i, , , , , , name, , , y0], k) => {
    const p = pole(i), W = 0.32, Hh = 0.95, T = 0.012;
    b.begin(`pole ad ${name} (pole ${i + 1})`);
    const uv = adUV[k];
    const yc = y0 + Hh / 2;
    const inner = poleR(yc) + 0.045;
    const xc = p.px + p.lane * (inner + W / 2);
    // Frame, two faces (each reads correctly from its side), arms and clamps.
    b.hbox(W + 0.016, Hh + 0.016, T, new Matrix4().makeTranslation(xc, yc, p.pz), "#4a4b4d");
    b.add("print", sheet(W, Hh, 2, 4, uv), new Matrix4().makeTranslation(xc, yc, p.pz + T / 2 + 0.0015));
    b.add("print", sheet(W, Hh, 2, 4, uv), new Matrix4().makeRotationY(Math.PI).setPosition(xc, yc, p.pz - T / 2 - 0.0015));
    for (const dy of [Hh / 2 - 0.07, -Hh / 2 + 0.07]) {
      const y = yc + dy;
      const r0 = poleR(y);
      const armL = inner - r0 + 0.01;
      b.hbox(armL, 0.03, 0.02, new Matrix4().makeTranslation(p.px + p.lane * (r0 + armL / 2 - 0.005), y, p.pz), "#55575a");
      b.band(p.px, p.pz, y, (p.sleeve && y < 1.83 ? SLEEVE : 0) + 0.008, "#6e7176");
    }
    b.end();
  });

  // ---- merge ------------------------------------------------------------------------------
  const flick: IUniform<number> = { value: 1 };
  const breath: IUniform<number> = { value: 1 };
  const printMap = art.texture();
  const printRough = art.roughTexture()!;
  const mats: Record<Bucket, MeshStandardMaterial> = {
    print: new MeshStandardMaterial({
      map: printMap,
      roughnessMap: printRough,
      roughness: 1,
      metalness: 0,
      alphaTest: 0.5,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    decal: new MeshStandardMaterial({
      map: printMap,
      roughnessMap: printRough,
      roughness: 1,
      metalness: 0,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    lit: litMaterial(lightAtlas.texture(), flick, breath),
    hard: new MeshStandardMaterial({ vertexColors: true, metalness: 0.45, roughness: 0.42 }),
  };
  const group = new Group();
  group.name = "street-signage";
  for (const bucket of ["hard", "print", "lit", "decal"] as Bucket[]) {
    const list = b.parts[bucket];
    if (!list.length) continue;
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new Mesh(merged, mats[bucket]);
    mesh.name = `signage-${bucket}`;
    mesh.castShadow = bucket === "hard";
    mesh.receiveShadow = bucket !== "lit";
    if (bucket === "decal") mesh.renderOrder = 2;
    group.add(mesh);
  }
  group.userData.items = b.items.map((it) => ({ name: it.name, at: it.at, min: it.box.min.toArray(), max: it.box.max.toArray() }));

  return {
    group,
    tick(t: number) {
      flick.value = flickerAt(t);
      breath.value = 1 + 0.012 * Math.sin(t * 0.7) + 0.006 * Math.sin(t * 2.3 + 1);
    },
  };
}
