import emblem from "../../../glyphs/logos/emblem-silver.svg?raw";
import type { ModeId } from "../content.svelte";
import type { WorldRect } from "../stations";
import { easeOutCubic } from "../easing";

export const specimens = {
  cloud: "NEURAL IRIS",
  team: "COMPUTE STACK",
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

type Point = [x: number, y: number, z: number];
type Pen = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
const { sin, cos } = Math;
const mark = new Path2D(emblem.match(/ d="([^"]+)"/)?.[1] ?? "");

/** Perspective in the terminal's pixel plane, before the glass and phosphor passes.
 * Positive z points toward the viewer. Depth controls both scale and light falloff.
 */
class Projector {
  readonly mint: string;
  readonly ice: string;
  readonly violet: string;
  readonly white = "#f5ffff";
  readonly scale: number;
  private readonly cy: number;
  private readonly sy: number;
  private readonly cx: number;
  private readonly sx: number;

  constructor(readonly ctx: Pen, frame: LabFrame, span: number) {
    const { time, mode, silver, yaw, pitch, zoom, reveal } = frame;
    const turn = yaw + (mode === "team" ? 0.62 + time * 0.23 : 0.24 * cos(time * 0.54));
    const tilt = pitch + (mode === "team" ? -0.37 : 0.12 * sin(time * 0.8) - 0.11);
    this.cy = cos(turn);
    this.sy = sin(turn);
    this.cx = cos(tilt);
    this.sx = sin(tilt);
    this.scale = span * zoom * (0.72 + 0.28 * easeOutCubic(reveal));
    this.mint = silver ? "#50ffc6" : "#ffffff";
    this.ice = silver ? "#60cfff" : "#bbbbbb";
    this.violet = silver ? "#8b86ff" : "#999999";
  }

  at(x: number, y: number, z: number): Point {
    const depth = z * this.cy - x * this.sy;
    const distance = depth * this.cx + y * this.sx;
    const scale = this.scale / (1 - distance / 6);
    return [(x * this.cy + z * this.sy) * scale, (y * this.cx - depth * this.sx) * scale, distance];
  }

  path(points: Point[], color: string, alpha: number, width = 1, fill?: string): void {
    const ctx = this.ctx;
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.globalAlpha = alpha;
    if (fill) {
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  node([x, y, z]: Point, color: string, r: number, alpha = 1): void {
    const ctx = this.ctx;
    const size = r * Math.max(0.5, 1 + z * 0.21);
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    ctx.fillRect(x - size, y - size, size * 2, size * 2);
  }

  glow([x, y]: Point, radius: number, color: string, alpha: number): void {
    const ctx = this.ctx;
    const halo = ctx.createRadialGradient(x, y, 0, x, y, radius);
    halo.addColorStop(0, color);
    halo.addColorStop(1, color + "00");
    ctx.globalAlpha = alpha;
    ctx.fillStyle = halo;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
}

function arc(p: Projector, r: number, z: number, start = 0, length = TAU): Point[] {
  const steps = Math.ceil(18 * length);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = start + length * i / steps;
    return p.at(r * cos(angle), r * sin(angle), z);
  });
}

/** The wings split into fine filaments at the sides of the lens. */
function filaments(p: Projector, time: number): void {
  for (const side of [-1, 1]) {
    for (let lane = 0; lane < 18; lane++) {
      const phase = lane / 18 * TAU + time * 0.42;
      const strand: Point[] = [];
      for (let i = 0; i <= 48; i++) {
        const t = i / 48;
        const a = phase + t * 3.6;
        const spread = 0.08 + sin(t * Math.PI) * 0.25;
        const y = sin(a) * spread + sin(t * 5 - time * 0.64) * 0.16 - t * 0.29;
        strand.push(p.at(side * (0.55 + t * 1.83), y, cos(a) * spread));
      }
      const color = lane % 3 === 0 ? p.mint : p.ice;
      p.path(strand, color, 0.13 + 0.09 * cos(phase), 0.9);
      const packet = Math.floor(48 * ((time * 0.26 + lane * 0.618) % 1));
      p.node(strand[packet], color, 1.35, 0.85);
      if (lane % 3 === 0) p.glow(strand[packet], 8, color, 0.55);
    }
  }
}

function iris(p: Projector, time: number): void {
  filaments(p, time);
  const ctx = p.ctx;
  const front = p.at(0, 0, 1)[2] >= 0 ? 1 : -1;
  // A deep lens barrel with independently turning segmented races.
  for (let layer = -3; layer <= 3; layer++) {
    const z = layer * front * 0.119;
    const r = 0.99 - Math.abs(layer) * 0.062;
    p.path(arc(p, r, z), layer === 0 ? p.mint : p.ice, 0.48, 1, "#03111b");
    if (layer < 0) continue;
    const count = layer === 1 ? 96 : 36;
    const direction = layer % 2 === 0 ? 1 : -1;
    for (let i = 0; i < count; i++) {
      const angle = TAU * i / count + time * 0.22 * direction;
      const lit = (i + layer) % 9 < 3;
      const color = lit ? p.mint : layer % 2 ? p.ice : p.violet;
      const span = TAU * (lit ? 0.86 : 0.65) / count;
      const a = p.at(r * cos(angle), r * sin(angle), z);
      const b = p.at((r - 0.035) * cos(angle), (r - 0.035) * sin(angle), z + front * 0.097);
      p.path([a, b], color, 0.36);
      p.path(arc(p, r - 0.019, z, angle, span), color, lit ? 0.94 : 0.52, lit ? 2.6 : 1.3);
      if (i % 9 === 0) {
        p.glow(a, 11, color, 0.6);
        p.node(a, p.white, 1.5);
      }
    }
  }

  // Two nested sets of vanes open and close around the etched face.
  for (let i = 0; i < 72; i++) {
    const a = TAU * i / 72 - time * 0.17;
    const twist = 0.28 + sin(time * 1.25) * 0.1;
    const spoke = [p.at(0.78 * cos(a), 0.78 * sin(a), 0.35 * front),
      p.at(0.55 * cos(a + twist), 0.55 * sin(a + twist), 0.55 * front)];
    p.path(spoke, i % 3 ? p.ice : p.mint, i % 3 ? 0.33 : 0.88, i % 3 ? 1 : 2);
  }
  const z = front * 0.55;
  p.path(arc(p, 0.55, z), p.mint, 0.95, 1.5, "#020910");
  p.path(arc(p, 0.51, z), p.ice, 0.56);
  const origin = p.at(0, 0, z);
  p.glow(origin, p.scale * 0.53, p.mint, 0.23);
  const right = p.at(0.46 * front, 0, z);
  const down = p.at(0, 0.46, z);
  ctx.save();
  ctx.transform((right[0] - origin[0]) / 500, (right[1] - origin[1]) / 500,
    (down[0] - origin[0]) / 500, (down[1] - origin[1]) / 500, origin[0], origin[1]);
  ctx.translate(-500, -155);
  ctx.globalAlpha = 1;
  ctx.fillStyle = p.white;
  ctx.shadowColor = p.mint;
  ctx.shadowBlur = 9;
  ctx.fill(mark);
  ctx.restore();
}

/** A separated die, interposer and routing planes with moving vertical connections. */
function stack(p: Projector, time: number): void {
  const gap = 0.26 + sin(time * 1.15) * 0.043;
  const direction = p.at(0, 1, 0)[2] > 0 ? 1 : -1;
  for (let index = -2; index <= 2; index++) {
    const y = index * direction * gap;
    const r = 0.89 - (Math.abs(index) === 2 ? 0.16 : 0);
    const color = index === 0 ? p.white : index % 2 ? p.mint : p.ice;
    const square = (size: number, level: number) =>
      [p.at(-size, level, -size), p.at(size, level, -size), p.at(size, level, size), p.at(-size, level, size)];
    p.path(square(r, y), color, 0.8, 1.4, "#081426");
    p.path(square(r - 0.04, y), color, 0.55, 0.8, "#031015");
    const corners = square(r, y);
    for (const point of corners) {
      p.glow(point, 12, color, 0.65);
      p.node(point, p.white, 1.7);
    }
    for (let i = -6; i <= 6; i++) {
      const offset = i * r / 8;
      for (const side of [-1, 1]) {
        const outer = p.at(offset, y, side * r);
        const tip = p.at(side * r, y, offset);
        const inner = side * (0.39 + Math.abs(i) * 0.02);
        p.path([outer, p.at(offset, y, inner), p.at(offset * 0.56, y, side * 0.28)], color, 0.53);
        p.path([tip, p.at(inner, y, offset), p.at(side * 0.28, y, offset * 0.56)], color, 0.53);
        if (index < 2 && i % 3 === 0) {
          p.path([outer, p.at(offset, y + direction * gap, side * r)], color, 0.5);
          const t = (time * 0.85 + (i + 6) * 0.14) % 1;
          p.node(p.at(offset, y + t * direction * gap, side * r), p.white, 1.4);
        }
      }
    }
    p.path(square(0.31, y), p.mint, 1, 2, "#153935");
    for (let i = -3; i <= 3; i++) {
      for (let j = -3; j <= 3; j++) {
        const light = 0.6 + 0.4 * cos(i - j - time * 3);
        p.node(p.at(i * 0.075, y, j * 0.075), p.mint, 2.8, light);
      }
    }
  }
}

/** A pair of counterposed helical cables linked by transmitting crossbars. */
function helix(p: Projector, time: number): void {
  const point = (t: number, phase: number, radius: number): Point => {
    const angle = TAU * 1.72 * t + time * 0.78 + phase;
    return p.at((t - 0.5) * 3.4, radius * sin(angle) - (t - 0.5) * 0.42, radius * cos(angle));
  };
  for (let i = 0; i <= 42; i++) {
    const t = i / 42;
    const a = point(t, 0, 0.61);
    const b = point(t, Math.PI, 0.61);
    p.path([a, b], p.ice, 0.42, 1.4);
    const phase = (time * 0.56 + t * 1.8) % 1;
    p.node(point(t, 0, (phase - 0.5) * 1.22), p.white, 1.2, 0.8);
  }
  for (const lane of [0, Math.PI]) {
    const color = lane === 0 ? p.mint : p.violet;
    for (let band = -5; band <= 5; band++) {
      const points = Array.from({ length: 145 }, (_, i) =>
        point(i / 144, lane + band * 0.033, 0.64 + 0.11 * cos(band * 0.63)));
      p.path(points, color, band === 0 ? 1 : 0.43, band === 0 ? 2 : 1.1);
    }
    for (let i = 0; i <= 42; i++) {
      const node = point(i / 42, lane, 0.75);
      p.node(node, p.white, 1.65);
      if (i % 6 === 0) p.glow(node, 12, color, 0.87);
    }
  }
}

function drawLab(ctx: Pen, width: number, height: number, frame: LabFrame): void {
  // Leave room for near-side perspective, including the outer glow at full tilt.
  const span = Math.min(width / (frame.mode === "apps" ? 4.48 : 3.15),
    height / (frame.mode === "cloud" ? 2.25 : 2.4));
  const p = new Projector(ctx, frame, span);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);
  ctx.translate(width / 2, height / 2);
  ctx.scale(1.08, 1);
  ctx.lineJoin = "round";
  p.glow([0, 0, 0], span * 1.6, p.ice, 0.09);
  for (let i = -12; i <= 12; i++) {
    for (let j = -10; j <= 10; j++) {
      p.node([i * width / 27, j * 24, 0], p.ice, 0.85, 0.29);
    }
  }
  const scene = { cloud: iris, team: stack, apps: helix }[frame.mode];
  scene(p, frame.time);
  if (frame.scan !== null) {
    const x = (frame.scan - 0.5) * width;
    const sweep = ctx.createLinearGradient(x - 60, 0, x, 0);
    sweep.addColorStop(0, p.mint + "00");
    sweep.addColorStop(1, p.mint);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.32;
    ctx.fillStyle = sweep;
    ctx.fillRect(x - 60, -height / 2, 60, height);
    ctx.globalAlpha = 0.96;
    ctx.fillStyle = p.mint;
    ctx.fillRect(x, -height / 2, 1.6, height);
  }
}

/** Reuse one drawing surface for each runtime across resizes and scene changes. */
export class LabSurface {
  readonly canvas = document.createElement("canvas");
  private readonly ctx = this.canvas.getContext("2d", { alpha: false })!;

  render(width: number, height: number, frame: LabFrame): HTMLCanvasElement {
    const factor = frame.mosaic ? 4 : 1;
    const w = Math.ceil(width / factor);
    const h = Math.ceil(height / factor);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.save();
    this.ctx.scale(w / width, h / height);
    drawLab(this.ctx, width, height, frame);
    this.ctx.restore();
    return this.canvas;
  }
}
