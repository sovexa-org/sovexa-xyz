import type { ModeId } from "../content.svelte";
import type { WorldRect } from "../stations";
import { clamp01, easeOutCubic } from "../easing";

export const specimens = {
  cloud: "TREFOIL KNOT",
  team: "MENGER SPONGE",
  apps: "SIGNAL HELIX",
} as const;

export function sceneRect(mobile: boolean, expanded: boolean): WorldRect {
  if (expanded) return mobile
    ? { x: 3, y: 13, w: 46, h: 34 }
    : { x: 3, y: 7, w: 78, h: 31 };
  return mobile ? { x: 3, y: 15, w: 46, h: 12 } : { x: 3, y: 12, w: 52, h: 17 };
}

export interface LabFrame {
  mode: ModeId;
  time: number;
  yaw: number;
  pitch: number;
  zoom: number;
  silver: boolean;
  scan: number | null;
  reveal: number;
  mosaic: boolean;
}

const { sin, cos, hypot, PI } = Math;
const TAU = PI * 2;
type Vec = [number, number, number];
type Curve = (t: number) => Vec;
const models = new Map<ModeId, Float32Array>();

/** Sweep a circle along a space curve. Each sample stores position and outward normal. */
function tube(points: number[], curve: Curve, radius: number, steps: number, sides: number): void {
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const [x, y, z] = curve(t);
    const [x1, y1, z1] = curve(t + 0.0001);
    const length = hypot(x1 - x, y1 - y, z1 - z);
    const dx = (x1 - x) / length, dy = (y1 - y) / length, dz = (z1 - z) / length;
    const d = hypot(dx, dy);
    for (let j = 0; j < sides; j++) {
      const a = TAU * j / sides;
      const u = cos(a), v = sin(a);
      const nx = d ? (-dy * u - dx * dz * v) / d : u;
      const ny = d ? (dx * u - dy * dz * v) / d : v;
      const nz = d * v;
      points.push(x + radius * nx, y + radius * ny, z + radius * nz, nx, ny, nz);
    }
  }
}

/** Remove the center and the six face centers at each subdivision. */
function sponge(points: number[]): void {
  const solid = (x: number, y: number, z: number): boolean => {
    if (x < 0 || y < 0 || z < 0 || x >= 9 || y >= 9 || z >= 9) return false;
    for (const size of [1, 3]) {
      const middle = (n: number) => Number(Math.floor(n / size) % 3 === 1);
      if (middle(x) + middle(y) + middle(z) > 1) return false;
    }
    return true;
  };
  for (let x = 0; x < 9; x++) {
    for (let y = 0; y < 9; y++) {
      for (let z = 0; z < 9; z++) {
        if (!solid(x, y, z)) continue;
        for (const sign of [-1, 1]) {
          const drawX = !solid(x + sign, y, z);
          const drawY = !solid(x, y + sign, z);
          const drawZ = !solid(x, y, z + sign);
          const f = 0.5 * sign;
          for (let i = 0; i <= 8; i++) {
            const a = i / 8 - 0.5;
            for (let j = 0; j <= 8; j++) {
              const b = j / 8 - 0.5;
              if (drawX) points.push(x - 4 + f, y - 4 + a, z - 4 + b, sign, 0, 0);
              if (drawY) points.push(x - 4 + a, y - 4 + f, z - 4 + b, 0, sign, 0);
              if (drawZ) points.push(x - 4 + a, y - 4 + b, z - 4 + f, 0, 0, sign);
            }
          }
        }
      }
    }
  }
}

function model(mode: ModeId): Float32Array {
  const cached = models.get(mode);
  if (cached) return cached;
  const points: number[] = [];
  if (mode === "cloud") {
    tube(points, (t) => {
      const a = t * TAU;
      return [sin(a) + 2 * sin(2 * a), cos(a) - 2 * cos(2 * a) + 0.36, -sin(3 * a)];
    }, 0.58, 720, 72);
  } else if (mode === "team") {
    sponge(points);
  } else {
    const strand = (t: number, r: number): Vec =>
      [6.2 * (t - 0.5), r * sin(1.65 * TAU * t), r * cos(1.65 * TAU * t)];
    for (const side of [-1, 1]) tube(points, t => strand(t, side), 0.245, 450, 44);
    for (let i = 0; i <= 24; i++) {
      tube(points, t => strand(i / 24, t * 2 - 1), 0.052, 42, 10);
    }
  }
  const samples = new Float32Array(points);
  models.set(mode, samples);
  return samples;
}

const ramp = ".,:;!~=+x*ok%#@";
// Light, medium and dark shades, then a solid highlight. Half blocks resolve silhouettes.
const blocks = "\u2591\u2592\u2593\u2588";
const topHalf = "\u2580", bottomHalf = "\u2584";
const blockGlyphs = blocks + topHalf + bottomHalf;
const firstBlock = 95; // columns 0..94 hold printable ASCII

const shades = 16;

/** A z-buffer with exactly one printable character and one ink per terminal cell. */
export class GlyphVolume {
  readonly glyphs: Uint16Array;
  private readonly coverage: Uint8Array;
  readonly inks: Uint8Array;
  private readonly depth: Float32Array;

  constructor(readonly cols: number, readonly rows: number) {
    this.depth = new Float32Array(cols * rows);
    this.glyphs = new Uint16Array(cols * rows);
    this.coverage = new Uint8Array(cols * rows);
    this.inks = new Uint8Array(cols * rows);
  }

  project(frame: LabFrame): void {
    this.depth.fill(-Infinity);
    this.coverage.fill(0);
    this.glyphs.fill(32);
    this.inks.fill(0);
    const { mode, time, zoom, yaw, pitch, reveal, scan } = frame;
    const cube = mode === "team", helix = mode === "apps";
    const turn = yaw + (cube ? 0.54 + time * 0.32 : helix ? 0.12 * sin(time * 0.5) : 0.66 * sin(time * 0.57));
    const tilt = pitch + (cube ? -0.39 : helix ? time * 0.84 + 0.28 : 0.24 * sin(time * 0.82));
    const cy = cos(turn), sy = sin(turn), cx = cos(tilt), sx = sin(tilt);
    const unit = cube ? 8.1 : helix ? 1.5 : 3.65;
    const aspect = helix ? 1.60 : cube ? 2.12 : 2.34;
    const scale = Math.min(this.rows * 0.5, this.cols / (helix ? 8.6 : 4.9))
      * zoom * (0.75 + 0.25 * easeOutCubic(reveal));
    const samples = model(mode);
    const chars = frame.mosaic ? blocks : ramp;
    const cursor = scan === null ? -20 : scan * this.cols;
    for (let i = 0; i < samples.length; i += 6) {
      const nx = samples[i + 3], ny = samples[i + 4], nz = samples[i + 5];
      const n = nz * cy - nx * sy;
      const front = n * cx + ny * sx;
      if (front < -0.15) continue;
      const x = samples[i] / unit, y = samples[i + 1] / unit, z = samples[i + 2] / unit;
      const d = z * cy - x * sy;
      const depth = d * cx + y * sx;
      const lens = scale / (1 - depth * 0.14);
      const col = Math.floor(this.cols / 2 + (x * cy + z * sy) * lens * aspect);
      const projectedY = this.rows / 2 + (y * cx - d * sx) * lens;
      const row = Math.floor(projectedY);
      if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) continue;
      const index = row * this.cols + col;
      if (frame.mosaic) this.coverage[index] |= projectedY - row < 0.5 ? 1 : 2;
      if (depth <= this.depth[index]) continue;
      this.depth[index] = depth;
      const diffuse = -0.46 * (nx * cy + nz * sy) - 0.72 * (ny * cx - n * sx) + 0.52 * front;
      const rim = Math.max(0, 1 - 4 * front);
      const sweep = Math.max(0, 1 - Math.abs(col - cursor) / 5);
      // Recessed faces of the sponge receive very little direct light.
      const recessed = cube && Math.abs(nx * samples[i] + ny * samples[i + 1] + nz * samples[i + 2]) < 4.5;
      const shade = cube ? 0.4 + 0.5 * diffuse + 0.19 * depth
        : 0.27 + 0.62 * diffuse + 0.26 * depth + 0.17 * rim;
      const light = clamp01((recessed ? shade * 0.14 : shade) + sweep);
      const level = frame.mosaic ? Math.min(3, Math.floor(light * 4)) : Math.round(light * (chars.length - 1));
      this.glyphs[index] = chars.charCodeAt(level);
      this.inks[index] = 3 + Math.round(light * (shades - 4));
    }

    if (frame.mosaic) {
      for (let i = 0; i < this.coverage.length; i++) {
        if (this.coverage[i] === 1) this.glyphs[i] = topHalf.charCodeAt(0);
        if (this.coverage[i] === 2) this.glyphs[i] = bottomHalf.charCodeAt(0);
      }
    }

    // Keep a fixed frame of reference as the model moves underneath the reticle.
    const label = (col: number, row: number, text: string, ink: number) => {
      for (let i = 0; i < text.length; i++) {
        const cell = row * this.cols + col + i;
        if (this.glyphs[cell] !== 32) continue;
        this.glyphs[cell] = text.charCodeAt(i);
        this.inks[cell] = ink;
      }
    };
    for (const y of [0, this.rows - 1]) {
      label(0, y, "+--", 6);
      label(this.cols - 3, y, "--+", 6);
    }
    const mid = Math.floor(this.rows / 2);
    label(0, mid, "-->", 8);
    label(this.cols - 3, mid, "<--", 8);
    if (scan !== null) {
      const x = Math.min(this.cols - 1, Math.floor(cursor));
      for (let y = 0; y < this.rows; y++) label(x, y, "|", 13);
    }
    for (let y = 1; y < this.rows; y += 3) {
      for (let x = 1; x < this.cols; x += 6) label(x, y, ".", 1);
    }
  }
}

const W = 7, H = 11;

/** Render Unicode block elements on a fixed grid, independent of OS font support. */
function stampBlock(ctx: CanvasRenderingContext2D, glyph: string, x: number, y: number): void {
  const w = W - 1, h = H - 1;
  if (glyph === topHalf || glyph === bottomHalf) {
    ctx.fillRect(x, y + (glyph === topHalf ? 0 : h / 2), w, h / 2);
    return;
  }
  const density = blocks.indexOf(glyph) + 1;
  const order = [0, 2, 3, 1];
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      if (order[(row % 2) * 2 + col % 2] < density) ctx.fillRect(x + col, y + row, 1, 1);
    }
  }
}

/** Cache ASCII and Unicode blocks as a fixed-pitch font strip for the CRT compositor. */
function atlas(silver: boolean): HTMLCanvasElement {
  const sheet = document.createElement("canvas");
  sheet.width = W * (firstBlock + blockGlyphs.length);
  sheet.height = H * shades;
  const ctx = sheet.getContext("2d")!;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = "bold 11px monospace";
  for (let ink = 1; ink < shades; ink++) {
    const t = ink / (shades - 1);
    const green = Math.round(255 * Math.sqrt(t));
    const red = Math.round(38 * t + 211 * t ** 3);
    ctx.fillStyle = silver ? `rgb(${red},${green},${Math.round(green * 0.82)})`
      : `rgb(${green},${green},${green})`;
    for (let i = 0; i < firstBlock; i++) {
      ctx.fillText(String.fromCharCode(32 + i), (i + 0.5) * W, (ink + 0.5) * H);
    }
    for (let i = 0; i < blockGlyphs.length; i++) {
      stampBlock(ctx, blockGlyphs[i], (firstBlock + i) * W, ink * H);
    }
  }
  return sheet;
}

export class LabSurface {
  readonly canvas = document.createElement("canvas");
  private readonly ctx = this.canvas.getContext("2d", { alpha: false })!;
  private readonly sheets = new Map<boolean, HTMLCanvasElement>();
  private volume?: GlyphVolume;
  private lastFrame?: LabFrame;

  render(width: number, height: number, frame: LabFrame): HTMLCanvasElement {
    if (!this.volume || this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.volume = new GlyphVolume(Math.floor(width / W), Math.floor(height / H));
    } else {
      // The terminal caret and log keep repainting while the model is paused.
      const last = this.lastFrame;
      if (last && last.time === frame.time && last.mode === frame.mode &&
          last.yaw === frame.yaw && last.pitch === frame.pitch && last.zoom === frame.zoom &&
          last.silver === frame.silver && last.scan === frame.scan &&
          last.reveal === frame.reveal && last.mosaic === frame.mosaic) return this.canvas;
    }
    const volume = this.volume;
    volume.project(frame);
    let sheet = this.sheets.get(frame.silver);
    if (!sheet) {
      sheet = atlas(frame.silver);
      this.sheets.set(frame.silver, sheet);
    }
    const left = Math.floor((width - volume.cols * W) / 2);
    const top = Math.floor((height - volume.rows * H) / 2);
    this.ctx.fillStyle = "#000";
    this.ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < volume.glyphs.length; i++) {
      const code = volume.glyphs[i];
      if (code === 32) continue;
      const glyph = code < 127 ? code - 32 : firstBlock + blockGlyphs.indexOf(String.fromCharCode(code));
      const x = left + (i % volume.cols) * W, y = top + Math.floor(i / volume.cols) * H;
      this.ctx.drawImage(sheet, glyph * W, volume.inks[i] * H, W, H, x, y, W, H);
    }
    this.lastFrame = { ...frame };
    return this.canvas;
  }
}
