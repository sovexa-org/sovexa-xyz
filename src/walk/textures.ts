/** Canvas-painted surfaces: the CRT screens, the specimen placards and the
 * basic-block tiles on the floor. Everything is drawn in the site's terminal
 * face so the 3D lab reads in the same type as the 2D one. */
import { CanvasTexture, SRGBColorSpace } from "three";
import type { Terminal } from "./layout";

const FONT = '"Terminal", ui-monospace, monospace';

function surface(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D, CanvasTexture] {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return [canvas, ctx, texture];
}

/** Split copy to fit a column count without breaking words. */
function wrap(text: string, cols: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && line.length + 1 + word.length > cols) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out;
}

/** A placard: a dim frame, a small index line and a title. */
export function placard(index: string, title: string, note: string): CanvasTexture {
  const [canvas, ctx, texture] = surface(512, 256);
  const inset = 36;
  const textWidth = canvas.width - 2 * inset;
  ctx.fillStyle = "#0b0c10";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#3a3b44";
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
  ctx.fillStyle = "#8a8a94";
  ctx.font = `500 30px ${FONT}`;
  ctx.fillText(index, inset, 66, textWidth);
  ctx.fillStyle = "#e7e7eb";
  ctx.font = `500 52px ${FONT}`;
  ctx.fillText(title, inset, 140, textWidth);
  ctx.fillStyle = "#8a8a94";
  ctx.font = `500 26px ${FONT}`;
  ctx.fillText(note, inset, 204, textWidth);
  texture.needsUpdate = true;
  return texture;
}

/** Scuff a painted surface: knock random flecks out of the alpha so floor
 * paint reads as worn rather than printed. */
function wear(ctx: CanvasRenderingContext2D, width: number, height: number, amount: number): void {
  ctx.globalCompositeOperation = "destination-out";
  for (let i = 0; i < width * height * amount; i++) {
    ctx.globalAlpha = Math.random() * 0.8;
    const r = Math.random() * 3 + 0.5;
    ctx.fillRect(Math.random() * width, Math.random() * height, r, r);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}

/** A stencilled floor marking for one basic block: a taped frame with the
 * address and instruction painted inside, on a transparent background. */
export function blockDecal(address: string, instruction: string): CanvasTexture {
  const [canvas, ctx, texture] = surface(1024, 384);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#ecebe4";
  ctx.lineWidth = 22;
  ctx.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);
  ctx.fillStyle = "#ecebe4";
  ctx.font = `500 64px ${FONT}`;
  ctx.globalAlpha = 0.7;
  const innerWidth = canvas.width - 140;
  ctx.fillText(address, 70, 140, innerWidth);
  ctx.globalAlpha = 1;
  ctx.font = `500 120px ${FONT}`;
  ctx.fillText(instruction, 70, 290, innerWidth);
  wear(ctx, canvas.width, canvas.height, 0.012);
  texture.needsUpdate = true;
  return texture;
}

/** A single stencilled glyph, for the T and F branch labels. */
export function stencil(char: string): CanvasTexture {
  const [, ctx, texture] = surface(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  ctx.fillStyle = "#ecebe4";
  ctx.font = `500 200px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(char, 128, 136);
  wear(ctx, 256, 256, 0.02);
  texture.needsUpdate = true;
  return texture;
}

/** The soft halo a backlit metal sign throws onto the wall behind it. */
export function halo(color: string): CanvasTexture {
  const [, ctx, texture] = surface(512, 256);
  const g = ctx.createRadialGradient(256, 128, 10, 256, 128, 250);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);
  texture.needsUpdate = true;
  return texture;
}

/** Key legends for the terminal keyboards. */
export function keycaps(): CanvasTexture {
  const [canvas, ctx, texture] = surface(512, 160);
  ctx.fillStyle = "#1b1c20";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const rows = [14, 14, 13, 12];
  rows.forEach((count, r) => {
    const w = (canvas.width - 20) / 14.5;
    for (let i = 0; i < count; i++) {
      const x = 10 + r * w * 0.35 + i * w;
      ctx.fillStyle = "#2c2d33";
      ctx.fillRect(x + 2, 10 + r * 30 + 2, w - 4, 26);
    }
  });
  ctx.fillStyle = "#2c2d33";
  ctx.fillRect(130, 132, 250, 22);
  texture.needsUpdate = true;
  return texture;
}

/** The big SOVEXA wordmark over the far wall. */
export function wordmark(): CanvasTexture {
  const [canvas, ctx, texture] = surface(1024, 256);
  ctx.fillStyle = "#08080a";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#f4f4f8";
  ctx.font = `500 170px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.letterSpacing = "28px";
  ctx.fillText("SOVEXA", 526, 134);
  texture.needsUpdate = true;
  return texture;
}

const COLS = 30;
const ROW = 34;

/** A CRT screen that types its tool's copy out and then waits on a prompt.
 * `paint` is cheap enough to call every frame; it redraws only when the visible
 * state changes (a new character typed or the cursor blinking). */
export function terminalScreen(terminal: Terminal) {
  const [canvas, ctx, texture] = surface(640, 480);
  const { tool, ink, glow } = terminal;
  const script = [
    `SOVEXA LAB // ${tool.name}`,
    `[${tool.status}] ${tool.surface}`,
    "",
    ...wrap(tool.tagline.toUpperCase(), COLS),
    "",
    ...tool.lines.flatMap((line) => wrap(`> ${line}`, COLS)),
  ];
  const total = script.reduce((sum, line) => sum + line.length + 1, 0);
  let last = "";

  function paint(time: number, focused: boolean): void {
    const typed = Math.min(total, Math.floor(time * 38));
    const blink = Math.floor(time * 2.2) % 2 === 0;
    const key = `${typed}|${blink}|${focused}`;
    if (key === last) return;
    last = key;

    ctx.fillStyle = "#020203";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = `500 28px ${FONT}`;
    ctx.shadowColor = glow;
    ctx.shadowBlur = 10;
    let budget = typed;
    let y = 52;
    for (const [i, line] of script.entries()) {
      if (budget <= 0) break;
      const shown = line.slice(0, budget);
      budget -= line.length + 1;
      ctx.fillStyle = i === 0 ? ink : i === 1 ? glow : ink;
      ctx.globalAlpha = i === 1 ? 1 : i > 1 && line.startsWith(">") ? 0.82 : 1;
      ctx.fillText(shown, 28, y);
      y += ROW;
    }
    ctx.globalAlpha = 1;
    if (typed >= total) {
      const prompt = focused ? "PRESS E / CLICK TO OPEN" : "WALK UP TO CONNECT";
      ctx.fillStyle = ink;
      ctx.fillText(`$ ${prompt}${blink ? " █" : ""}`, 28, canvas.height - 34);
    }
    // Scanlines: every other row a touch darker, like the 2D CRT pass.
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    for (let row = 0; row < canvas.height; row += 3) ctx.fillRect(0, row, canvas.width, 1);
    texture.needsUpdate = true;
  }

  return { texture, paint };
}

// ---- the street ---------------------------------------------------------

const JP = '"Hiragino Kaku Gothic ProN", "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic", "Meiryo", "IPAGothic", sans-serif';
const MINCHO = '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", "Noto Serif CJK JP", "IPAMincho", serif';

/** Paper lantern skin: red washi with black brush lettering, wrapped twice. */
export function lanternSkin(text: string, paper = "#d8321f"): CanvasTexture {
  const [canvas, ctx, texture] = surface(512, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#5a0f08");
  g.addColorStop(0.18, paper);
  g.addColorStop(0.82, paper);
  g.addColorStop(1, "#5a0f08");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // The lamp warms the middle of the paper, falling off toward both caps.
  const glow = ctx.createLinearGradient(0, 0, 0, 256);
  glow.addColorStop(0, "rgba(255,165,68,0)");
  glow.addColorStop(0.5, "rgba(255,165,68,0.34)");
  glow.addColorStop(1, "rgba(255,165,68,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 512, 256);
  for (let y = 8; y < 256; y += 12) {
    ctx.fillStyle = "rgba(60,0,0,0.26)";
    ctx.fillRect(0, y, 512, 2);
    ctx.fillStyle = "rgba(255,211,145,0.14)";
    ctx.fillRect(0, y + 2, 512, 1);
  }
  ctx.fillStyle = "#140504";
  ctx.font = `700 ${text.length > 2 ? 64 : 92}px ${MINCHO}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const cx of [128, 384]) {
    [...text].forEach((ch, i) => {
      const n = text.length;
      ctx.fillText(ch, cx, 128 + (i - (n - 1) / 2) * (n > 2 ? 60 : 84));
    });
  }
  texture.needsUpdate = true;
  return texture;
}

/** A noren: indigo cloth, a white mon and the shop's name across the panels. */
export function norenCloth(text: string, cloth = "#1d2a4a"): CanvasTexture {
  const [canvas, ctx, texture] = surface(512, 320);
  ctx.fillStyle = cloth;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(255,255,255,0.05)";
  for (let x = 0; x < 512; x += 3) ctx.fillRect(x, 0, 1, 320);
  ctx.fillStyle = "#f1ede2";
  ctx.font = `700 ${Math.min(130, 420 / text.length)}px ${MINCHO}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const step = 512 / text.length;
  [...text].forEach((ch, i) => ctx.fillText(ch, step * (i + 0.5), 175));
  texture.needsUpdate = true;
  return texture;
}

/** A vertical lit sign box (tategaki): characters stacked top to bottom. */
export function verticalSign(text: string, bg: string, ink: string): CanvasTexture {
  const n = [...text].length;
  const [canvas, ctx, texture] = surface(160, Math.max(320, n * 150 + 40));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
  ctx.fillStyle = ink;
  ctx.font = `700 118px ${JP}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const step = (canvas.height - 40) / n;
  [...text].forEach((ch, i) => ctx.fillText(ch, 80, 20 + step * (i + 0.5)));
  texture.needsUpdate = true;
  return texture;
}

/** A horizontal fascia sign over a shopfront. */
export function fascia(text: string, bg: string, ink: string, sub = ""): CanvasTexture {
  const [canvas, ctx, texture] = surface(1024, 192);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${sub ? 104 : 124}px ${JP}`;
  ctx.fillText(text, 512, sub ? 82 : 100);
  if (sub) {
    ctx.font = `500 40px ${FONT}`;
    ctx.globalAlpha = 0.8;
    ctx.fillText(sub, 512, 160);
  }
  texture.needsUpdate = true;
  return texture;
}

// ---- vending machines ----------------------------------------------------

/** A rectangle in texture space: u0, v0, u1, v1 (v up, as three samples it). */
export type UVRect = [number, number, number, number];

/** A drinks company: its header panel, side livery and posters. */
export interface VendingBrand {
  campaign: "tea" | "coffee" | "cola";
  jp: string;
  en: string;
  tag: string;
  bg: string;
  ink: string;
  accent: string;
}

/** One sample in the display: its wrap-around label and the colours of its
 * lid, cap and contents. */
export interface StockItem {
  name: string;
  sub: string;
  bg: string;
  fg: string;
  cap: string;
  liquid: string;
  size: string;
}

/** Product atlas layout: a 4 x 4 grid of square cells. In each cell the
 * label wraps the top band and three flat colour swatches (lid metal, cap,
 * contents) sit along the bottom. Cell-local texture coordinates: */
export const STOCK_GRID = 4;
export const STOCK_LABEL_V: [number, number] = [1 - 200 / 256, 1 - 6 / 256];
export const STOCK_SWATCH = { v: 1 - 232 / 256, lid: 42 / 256, cap: 128 / 256, liquid: 214 / 256 };

/** Pixel rects to texture rects, for a canvas of the given size. */
function regions(width: number, height: number) {
  const uv: Record<string, UVRect> = {};
  const add = (name: string, x: number, y: number, w: number, h: number) => {
    uv[name] = [x / width, 1 - (y + h) / height, (x + w) / width, 1 - y / height];
  };
  return { uv, add };
}

/** Lighten (k > 0) or darken (k < 0) a #rrggbb colour. */
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k));
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

function seeded(seed: number) {
  let s = Math.abs(Math.floor(seed)) % 233280;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
}

/** Rain-washed paint: dark runs from the top, a grimy splash band at the foot. */
function weather(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rand: () => number, foot = 0.2): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  for (let i = 0; i < w / 9; i++) {
    const sx = x + rand() * w;
    const sy = y + rand() * h * 0.6;
    const g = ctx.createLinearGradient(0, sy, 0, y + h);
    g.addColorStop(0, "rgba(30,28,24,0)");
    g.addColorStop(0.3, `rgba(30,28,24,${0.04 + rand() * 0.08})`);
    g.addColorStop(1, "rgba(30,28,24,0)");
    ctx.fillStyle = g;
    ctx.fillRect(sx, sy, 1 + rand() * 2.5, y + h - sy);
  }
  const g = ctx.createLinearGradient(0, y + h * (1 - foot), 0, y + h);
  g.addColorStop(0, "rgba(46,38,30,0)");
  g.addColorStop(0.6, "rgba(46,38,30,0.32)");
  g.addColorStop(1, "rgba(30,24,18,0.62)");
  ctx.fillStyle = g;
  ctx.fillRect(x, y + h * (1 - foot), w, h * foot);
  // Splash speckle and the odd rust bloom along the bottom edge.
  for (let i = 0; i < w * 0.9; i++) {
    const py = y + h - Math.pow(rand(), 2.2) * h * foot * 1.3;
    ctx.fillStyle = `rgba(${rand() < 0.15 ? "120,62,28" : "28,24,20"},${0.1 + rand() * 0.3})`;
    const r = 0.6 + rand() * 1.8;
    ctx.fillRect(x + rand() * w, py, r, r);
  }
  ctx.restore();
}

/** Sample labels for the display, one per atlas cell (up to 16). */
export function vendingStock(items: StockItem[]): CanvasTexture {
  const [, ctx, texture] = surface(1024, 1024);
  items.slice(0, STOCK_GRID * STOCK_GRID).forEach((it, i) => {
    ctx.save();
    ctx.translate((i % STOCK_GRID) * 256, Math.floor(i / STOCK_GRID) * 256);
    ctx.fillStyle = it.bg;
    ctx.fillRect(0, 0, 256, 206);
    // The front of the wrap is the middle of the cell (u = 0.5 faces out).
    ctx.fillStyle = it.fg;
    ctx.fillRect(0, 14, 256, 5);
    ctx.fillRect(0, 186, 256, 9);
    ctx.globalAlpha = 0.18;
    ctx.beginPath();
    ctx.arc(128, 104, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `600 17px ${JP}`;
    ctx.fillText(it.sub, 128, 34);
    const chars = [...it.name];
    if (/^[^A-Za-z]/.test(it.name)) {
      const size = Math.min(46, 128 / chars.length);
      ctx.font = `800 ${size}px ${MINCHO}`;
      chars.forEach((ch, j) => ctx.fillText(ch, 128, 108 + (j - (chars.length - 1) / 2) * size * 1.02));
    } else {
      ctx.save();
      ctx.translate(128, 106);
      ctx.scale(1, 1.7);
      ctx.font = `900 ${Math.min(40, 230 / chars.length)}px ${JP}`;
      ctx.fillText(it.name, 0, 0, 146);
      ctx.restore();
    }
    ctx.font = `600 14px ${JP}`;
    ctx.fillText(it.size, 128, 172);
    // The back of the wrap: the white nutrition panel and a barcode.
    ctx.fillStyle = "#f4f4f0";
    ctx.fillRect(6, 44, 44, 110);
    ctx.fillRect(206, 44, 44, 110);
    ctx.fillStyle = "#222";
    for (let k = 0; k < 14; k++) ctx.fillRect(212 + k * 2.6, 120, 1 + (k % 3 === 0 ? 1 : 0), 26);
    for (let k = 0; k < 6; k++) ctx.fillRect(10, 52 + k * 10, 34, 2);
    // Swatches: lid metal, cap, contents.
    ctx.fillStyle = it.bg;
    ctx.fillRect(0, 196, 256, 12);
    ctx.fillStyle = "#c7cbd0";
    ctx.fillRect(0, 208, 86, 48);
    ctx.fillStyle = it.cap;
    ctx.fillRect(86, 208, 84, 48);
    ctx.fillStyle = it.liquid;
    ctx.fillRect(170, 208, 86, 48);
    ctx.restore();
  });
  texture.needsUpdate = true;
  return texture;
}

export interface GlowRow {
  hot: boolean;
  prices: number[];
  sold: boolean[];
}

/** Everything a bank of machines lights from inside, in one atlas: the
 * fluorescent tube, the white display backboard and walls, the selection
 * buttons, the IC reader and note-acceptor lamps, a header panel, three price
 * rails and a poster per machine. */
export function vendingGlow(brands: VendingBrand[], rows: GlowRow[][], seed: number): { texture: CanvasTexture; uv: Record<string, UVRect> } {
  const W = 1024, H = 1280;
  const [, ctx, texture] = surface(W, H);
  const { uv, add } = regions(W, H);
  const rand = seeded(seed * 7 + 3);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  // Tube and plain white.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 64, 64);
  add("white", 8, 8, 48, 48);
  // Backboard: brightest under the tube, a soft shadow above each shelf.
  {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(1, "#cfdbe6");
    ctx.fillStyle = g;
    ctx.fillRect(64, 0, 256, 256);
    for (let r = 0; r < 3; r++) {
      const y0 = (r / 3) * 256;
      const s = ctx.createLinearGradient(0, y0, 0, y0 + 256 / 3);
      s.addColorStop(0, "rgba(255,255,255,0.25)");
      s.addColorStop(0.75, "rgba(120,140,160,0)");
      s.addColorStop(1, "rgba(70,90,110,0.35)");
      ctx.fillStyle = s;
      ctx.fillRect(64, y0, 256, 256 / 3);
    }
    add("board", 66, 2, 252, 252);
    const w = ctx.createLinearGradient(0, 0, 0, 256);
    w.addColorStop(0, "#eef3f8");
    w.addColorStop(1, "#a9b6c2");
    ctx.fillStyle = w;
    ctx.fillRect(320, 0, 64, 256);
    add("wall", 322, 2, 60, 252);
  }
  // Selection-button lamps and the sold-out lamp.
  const pill = (y: number, core: string, rim: string) => {
    const g = ctx.createLinearGradient(0, y, 0, y + 32);
    g.addColorStop(0, rim);
    g.addColorStop(0.5, core);
    g.addColorStop(1, rim);
    ctx.fillStyle = g;
    ctx.fillRect(384, y, 64, 32);
  };
  pill(0, "#f4fcff", "#7cc8f2");
  add("button", 388, 2, 56, 28);
  pill(32, "#ff8a7a", "#e0160c");
  add("sold", 388, 34, 56, 28);
  // IC reader.
  ctx.fillStyle = "#0c1a30";
  ctx.fillRect(448, 0, 128, 128);
  ctx.fillStyle = "#2aa4de";
  ctx.beginPath();
  ctx.roundRect(462, 12, 100, 74, 12);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `800 44px ${JP}`;
  ctx.fillText("IC", 512, 50);
  ctx.font = `600 15px ${JP}`;
  ctx.fillText("タッチ", 512, 106);
  add("ic", 450, 2, 124, 124);
  // Note acceptor: a green arrow lamp.
  ctx.fillStyle = "#06140a";
  ctx.fillRect(576, 0, 64, 32);
  ctx.fillStyle = "#3dff72";
  ctx.beginPath();
  ctx.moveTo(586, 10);
  ctx.lineTo(616, 10);
  ctx.lineTo(616, 4);
  ctx.lineTo(632, 16);
  ctx.lineTo(616, 28);
  ctx.lineTo(616, 22);
  ctx.lineTo(586, 22);
  ctx.fill();
  add("bill", 578, 2, 60, 28);

  brands.forEach((b, k) => {
    // Header: a backlit acrylic panel with the company's name.
    const y = 256 + k * 140;
    const g = ctx.createLinearGradient(0, y, 0, y + 140);
    g.addColorStop(0, shade(b.bg, 0.18));
    g.addColorStop(1, shade(b.bg, -0.08));
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 1024, 140);
    ctx.fillStyle = b.accent;
    ctx.fillRect(0, y + 122, 1024, 12);
    ctx.beginPath();
    ctx.arc(88, y + 64, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = b.bg;
    ctx.font = `900 52px ${JP}`;
    ctx.fillText(b.en[0], 88, y + 66);
    ctx.fillStyle = b.ink;
    ctx.textAlign = "left";
    ctx.font = `800 66px ${JP}`;
    ctx.fillText(b.jp, 156, y + 62);
    ctx.textAlign = "right";
    ctx.font = `700 28px ${JP}`;
    ctx.fillText(b.en, 1000, y + 40);
    ctx.font = `500 24px ${JP}`;
    ctx.fillText(b.tag, 1000, y + 90);
    ctx.textAlign = "center";
    add(`header${k}`, 2, y + 2, 1020, 136);

    // Price rails: a cold-blue or hot-red band, a white price tag over each
    // sample (or a red 売切), and a darker strip where the buttons sit.
    rows[k].forEach((row, r) => {
      const ry = 676 + (k * 3 + r) * 36;
      ctx.fillStyle = row.hot ? "#c3221a" : "#1859c0";
      ctx.fillRect(0, ry, 1024, 36);
      ctx.fillStyle = "rgba(0,0,0,0.38)";
      ctx.fillRect(0, ry + 18, 1024, 18);
      const n = row.prices.length;
      for (let c = 0; c < n; c++) {
        const x0 = (c * 1024) / n;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.roundRect(x0 + 14, ry + 2, 1024 / n - 28, 15, 3);
        ctx.fill();
        ctx.fillStyle = row.sold[c] ? "#d0160e" : "#141414";
        ctx.font = `800 14px ${JP}`;
        ctx.fillText(row.sold[c] ? "売切" : `${row.prices[c]}円`, x0 + 512 / n, ry + 10);
      }
      add(`price${k}-${r}`, 0, ry + 1, 1024, 34);
    });

    // Poster in the lower door.
    const px = k * 341, py = 1000, pw = 340, ph = 240;
    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, pw, ph);
    ctx.clip();
    const tea = b.campaign === "tea";
    const coffee = b.campaign === "coffee";
    const bg = ctx.createLinearGradient(px, py, px + pw, py + ph);
    const [c0, c1] = tea ? ["#08452c", "#8ebb50"] : coffee ? ["#1a100a", "#84532b"] : ["#810c16", "#ed2423"];
    bg.addColorStop(0, c0);
    bg.addColorStop(1, c1);
    ctx.fillStyle = bg;
    ctx.fillRect(px, py, pw, ph);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.05 + rand() * 0.12})`;
      const r = 2 + rand() * 12;
      ctx.beginPath();
      ctx.arc(px + rand() * pw, py + rand() * ph, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // A big bottle or can on the right.
    ctx.fillStyle = coffee ? "#d9b27a" : "#f4fbff";
    ctx.beginPath();
    if (tea) {
      ctx.roundRect(px + 236, py + 60, 62, 150, 18);
      ctx.roundRect(px + 254, py + 34, 26, 30, 4);
    } else ctx.roundRect(px + 232, py + 70, 70, 130, 10);
    ctx.fill();
    ctx.fillStyle = b.accent;
    ctx.fillRect(px + 232, py + 110, 70, 46);
    const foil = ctx.createLinearGradient(px + 232, py, px + 302, py);
    foil.addColorStop(0, "rgba(0,0,0,.43)");
    foil.addColorStop(0.32, "rgba(255,255,255,.46)");
    foil.addColorStop(0.63, "rgba(255,255,255,0)");
    foil.addColorStop(1, "rgba(0,0,0,.5)");
    ctx.fillStyle = foil;
    ctx.fill();
    ctx.fillStyle = b.bg;
    ctx.font = `900 16px ${JP}`;
    ctx.textAlign = "center";
    ctx.fillText(b.en, px + 267, py + 133, 56);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    const lines = tea ? ["お〜いお茶", "緑茶"] : coffee ? ["挽きたての", "香り。"] : ["冷たい一本、", "どうぞ。"];
    ctx.font = `800 34px ${MINCHO}`;
    lines.forEach((l, i) => ctx.fillText(l, px + 18, py + 60 + i * 46));
    ctx.font = `700 18px ${JP}`;
    ctx.fillText(b.en, px + 18, py + 206);
    if (coffee) {
      ctx.strokeStyle = "rgba(255,255,255,0.7)";
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(px + 248 + i * 18, py + 62);
        ctx.bezierCurveTo(px + 238 + i * 18, py + 48, px + 260 + i * 18, py + 40, px + 248 + i * 18, py + 24);
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.textAlign = "center";
    add(`ad${k}`, px + 2, py + 2, pw - 4, ph - 4);
  });
  texture.needsUpdate = true;
  return { texture, uv };
}

/** The painted skins of a bank: each machine's lower door (payment-panel
 * labels, stickers, grime) and its side livery, plus the recycling box label. */
export function vendingSkin(bodies: string[], brands: VendingBrand[], seed: number): { texture: CanvasTexture; uv: Record<string, UVRect> } {
  const W = 2048, H = 1280;
  const [, ctx, texture] = surface(W, H);
  const { uv, add } = regions(W, H);
  const rand = seeded(seed * 13 + 5);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // Lower-door canvas: 512 x 480 px for x -0.49..0.49, y 0.98..0.08 m.
  const dx = (x: number) => ((x + 0.49) / 0.98) * 512;
  const dy = (y: number) => ((0.98 - y) / 0.9) * 480;
  bodies.forEach((body, k) => {
    const b = brands[k];
    const ox = k * 512;
    ctx.save();
    ctx.translate(ox, 0);
    const g = ctx.createLinearGradient(0, 0, 0, 480);
    g.addColorStop(0, shade(body, 0.06));
    g.addColorStop(1, shade(body, -0.08));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 480);
    // Slogan band along the top of the door.
    ctx.fillStyle = shade(body, -0.35);
    ctx.fillRect(0, 0, 512, 22);
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 13px ${JP}`;
    ctx.fillText(`${b.jp}  ·  ${b.en}`, 256, 11);
    // Poster frame shadow.
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fillRect(dx(-0.45), dy(0.955), dx(0.15) - dx(-0.45), dy(0.505) - dy(0.955));
    // Payment bezel and its labels.
    ctx.fillStyle = "#24262b";
    ctx.beginPath();
    ctx.roundRect(dx(0.205), dy(0.965), dx(0.475) - dx(0.205), dy(0.395) - dy(0.965), 8);
    ctx.fill();
    ctx.fillStyle = "#d9dde2";
    ctx.font = `600 11px ${JP}`;
    ctx.fillText("硬貨", dx(0.40), dy(0.945));
    ctx.fillText("返却", dx(0.40), dy(0.765));
    ctx.font = `600 10px ${JP}`;
    ctx.fillText("10・50・100・500円", dx(0.34), dy(0.745));
    ctx.font = `600 12px ${JP}`;
    ctx.fillText("千円札", dx(0.335), dy(0.645));
    ctx.fillText("おつり", dx(0.40), dy(0.415));
    ctx.fillStyle = "#ffd23a";
    ctx.fillRect(dx(0.22), dy(0.60), dx(0.46) - dx(0.22), 14);
    ctx.fillStyle = "#1a1a1a";
    ctx.font = `700 10px ${JP}`;
    ctx.fillText("つり銭切れの時は", dx(0.34), dy(0.60) + 7);
    ctx.fillStyle = "#d9dde2";
    ctx.font = `600 10px ${JP}`;
    ctx.fillText("ちょうどの金額で", dx(0.34), dy(0.565));
    // 取出口 plate over the take-out bin.
    ctx.fillStyle = "#1b1c20";
    ctx.fillRect(dx(-0.2), dy(0.425), dx(-0.04) - dx(-0.2), 18);
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 13px ${JP}`;
    ctx.fillText("取出口", dx(-0.12), dy(0.425) + 9);
    // Management sticker.
    ctx.fillStyle = "#f2f2ec";
    ctx.fillRect(dx(0.27), dy(0.215), dx(0.47) - dx(0.27), dy(0.13) - dy(0.215));
    ctx.fillStyle = b.accent;
    ctx.fillRect(dx(0.27), dy(0.215), dx(0.47) - dx(0.27), 10);
    ctx.fillStyle = "#222";
    ctx.font = `600 9px ${JP}`;
    ctx.fillText("管理番号", dx(0.37), dy(0.215) + 19);
    ctx.font = `700 12px ${FONT}`;
    ctx.fillText(`VM-${String(1000 + Math.floor(rand() * 8999))}`, dx(0.37), dy(0.215) + 33);
    weather(ctx, 0, 0, 512, 480, rand, 0.24);
    ctx.restore();
    add(`front${k}`, ox, 0, 512, 480);

    // Side livery: 256 x 640 for the cabinet's side, front edge on the left.
    const sx = k * 256, sy = 512;
    ctx.save();
    ctx.translate(sx, sy);
    const sg = ctx.createLinearGradient(0, 0, 0, 640);
    sg.addColorStop(0, shade(body, 0.04));
    sg.addColorStop(1, shade(body, -0.12));
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, 256, 640);
    ctx.save();
    ctx.translate(128, 250);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = shade(body, body === "#d8dde3" ? -0.2 : 0.22);
    ctx.font = `900 64px ${JP}`;
    ctx.fillText(b.en.split(" ")[0], 0, 0);
    ctx.restore();
    ctx.fillStyle = "#f5f5f0";
    ctx.fillRect(40, 400, 176, 70);
    ctx.fillStyle = "#1f5fa8";
    ctx.fillRect(40, 400, 176, 16);
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 11px ${JP}`;
    ctx.fillText("自動販売機", 128, 408);
    ctx.fillStyle = "#222";
    ctx.font = `600 10px ${JP}`;
    ctx.fillText("故障・お問い合わせは", 128, 430);
    ctx.fillText("管理番号をお知らせください", 128, 446);
    ctx.fillStyle = "#1e8f4e";
    ctx.beginPath();
    ctx.arc(128, 82, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 10px ${JP}`;
    ctx.fillText("空き容器は", 128, 76);
    ctx.fillText("回収箱へ", 128, 90);
    // Louvred vent near the foot.
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.roundRect(48, 520 + i * 9, 160, 4, 2);
      ctx.fill();
    }
    weather(ctx, 0, 0, 256, 640, rand, 0.16);
    ctx.restore();
    add(`side${k}`, sx, sy, 256, 640);
  });

  // Recycling box label: cans/bottles on the left, PET on the right.
  {
    const x = 768, y = 512;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "#f3f3ee";
    ctx.fillRect(0, 0, 512, 320);
    ctx.fillStyle = "#1f62b8";
    ctx.fillRect(0, 0, 256, 74);
    ctx.fillStyle = "#1d8a4a";
    ctx.fillRect(256, 0, 256, 74);
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 34px ${JP}`;
    ctx.fillText("あき缶・びん", 128, 38);
    ctx.fillText("ペットボトル", 384, 38);
    for (const [cx, col] of [[128, "#1f62b8"], [384, "#1d8a4a"]] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = 9;
      for (let a = 0; a < 3; a++) {
        const a0 = (a * Math.PI * 2) / 3 + 0.3;
        ctx.beginPath();
        ctx.arc(cx, 150, 44, a0, a0 + 1.5);
        ctx.stroke();
        const ex = cx + Math.cos(a0 + 1.5) * 44, ey = 150 + Math.sin(a0 + 1.5) * 44;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(ex, ey, 9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = col;
      ctx.font = `800 26px ${JP}`;
      ctx.fillText(cx < 256 ? "CANS" : "PET", cx, 150);
    }
    ctx.fillStyle = "#c01a14";
    ctx.font = `700 21px ${JP}`;
    ctx.fillText("キャップ・ラベルははずしてください", 256, 236);
    ctx.fillStyle = "#333";
    ctx.font = `600 17px ${JP}`;
    ctx.fillText("この箱は自動販売機専用の回収箱です", 256, 272);
    weather(ctx, 0, 0, 512, 320, rand, 0.3);
    ctx.restore();
    add("recycle", x, y, 512, 320);
  }
  texture.needsUpdate = true;
  return { texture, uv };
}

/** Rain on a display window: a scatter of beads, a few runs that have
 * streaked down leaving a trail of droplets, more water collected along the
 * bottom edge, and a film of street dust there. Returns a colour/alpha map
 * and a matching tangent-space normal map. */
export function wetGlass(seed: number): { map: CanvasTexture; normal: CanvasTexture } {
  const W = 512, H = 384;
  const rand = seeded(seed * 31 + 11);
  const h = new Float32Array(W * H);
  const drop = (x: number, y: number, r: number) => {
    const r2 = r * r;
    for (let py = Math.max(0, Math.floor(y - r)); py <= Math.min(H - 1, Math.ceil(y + r)); py++) {
      for (let px = Math.max(0, Math.floor(x - r)); px <= Math.min(W - 1, Math.ceil(x + r)); px++) {
        const d2 = ((px - x) ** 2 + (py - y) ** 2) / r2;
        if (d2 >= 1) continue;
        const i = py * W + px;
        h[i] = Math.max(h[i], Math.sqrt(1 - d2) * r * 0.6);
      }
    }
  };
  for (let i = 0; i < 1500; i++) {
    const y = H * (1 - Math.pow(rand(), 1.6));
    drop(rand() * W, y, 0.7 + Math.pow(rand(), 3) * 3.5);
  }
  for (let i = 0; i < 18; i++) {
    let x = rand() * W, y = rand() * H * 0.5;
    const len = 50 + rand() * 260;
    for (let s = 0; s < len && y < H - 2; s += 1) {
      y += 1;
      x += (rand() - 0.5) * 0.6;
      drop(x, y, 0.8);
      if (rand() < 0.07) drop(x + (rand() - 0.5) * 2, y, 1 + rand() * 1.2);
    }
    drop(x, y, 2.5 + rand() * 2);
  }
  const norm = document.createElement("canvas");
  norm.width = W;
  norm.height = H;
  const nctx = norm.getContext("2d")!;
  const nimg = nctx.createImageData(W, H);
  const [, mctx, map] = surface(W, H);
  const mimg = mctx.createImageData(W, H);
  const at = (x: number, y: number) => h[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      // Canvas rows run down, texture v runs up.
      let nx = -(at(x + 1, y) - at(x - 1, y)) * 0.9;
      let ny = (at(x, y + 1) - at(x, y - 1)) * 0.9;
      const l = Math.hypot(nx, ny, 1);
      nx /= l;
      ny /= l;
      nimg.data[i * 4] = (nx * 0.5 + 0.5) * 255;
      nimg.data[i * 4 + 1] = (ny * 0.5 + 0.5) * 255;
      nimg.data[i * 4 + 2] = (0.5 / l + 0.5) * 255;
      nimg.data[i * 4 + 3] = 255;
      const wet = Math.min(1, h[i] * 1.4);
      const dust = Math.max(0, (y / H - 0.82) / 0.18) ** 1.5 + Math.max(0, 1 - Math.min(x, W - x) / 14) * 0.25;
      mimg.data[i * 4] = 150 + 40 * wet - 30 * dust;
      mimg.data[i * 4 + 1] = 166 + 36 * wet - 40 * dust;
      mimg.data[i * 4 + 2] = 182 + 30 * wet - 52 * dust;
      mimg.data[i * 4 + 3] = Math.min(255, (0.2 + 0.65 * wet + 0.5 * dust) * 255);
    }
  }
  nctx.putImageData(nimg, 0, 0);
  mctx.putImageData(mimg, 0, 0);
  map.needsUpdate = true;
  const normal = new CanvasTexture(norm);
  normal.anisotropy = 8;
  normal.needsUpdate = true;
  return { map, normal };
}

/** The arcade cabinet marquee for a tool. */
export function marquee(name: string, glow: string): CanvasTexture {
  const [canvas, ctx, texture] = surface(512, 128);
  const g = ctx.createLinearGradient(0, 0, 512, 0);
  g.addColorStop(0, "#07070a");
  g.addColorStop(0.5, "#15151c");
  g.addColorStop(1, "#07070a");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.shadowColor = glow;
  ctx.shadowBlur = 18;
  ctx.fillStyle = "#f4f4f8";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // Fit the name inside the panel with a margin for the glow: shrink the
  // type until it measures narrow enough (a long name ran off both edges).
  let px = 64;
  ctx.font = `500 ${px}px ${FONT}`;
  while (px > 24 && ctx.measureText(name).width > 440) {
    px -= 2;
    ctx.font = `500 ${px}px ${FONT}`;
  }
  ctx.fillText(name, 256, 66);
  texture.needsUpdate = true;
  return texture;
}

/** A tiled noise mask for puddles on the asphalt: soft blobs, mostly along
 * the gutters and in the dips down the middle of the lane. */
export function puddles(): CanvasTexture {
  const [canvas, ctx, texture] = surface(256, 1024);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.filter = "blur(10px)";
  let s = 12345;
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 140; i++) {
    const edge = rand() < 0.55;
    const x = edge ? (rand() < 0.5 ? rand() * 40 : 256 - rand() * 40) : 60 + rand() * 136;
    const y = rand() * 1024;
    ctx.fillStyle = `rgba(255,255,255,${0.5 + rand() * 0.5})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 8 + rand() * 26, 14 + rand() * 46, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.filter = "none";
  texture.needsUpdate = true;
  return texture;
}
