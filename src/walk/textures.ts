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
  ctx.fillStyle = "#0b0c10";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#3a3b44";
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
  ctx.fillStyle = "#8a8a94";
  ctx.font = `500 30px ${FONT}`;
  ctx.fillText(index, 36, 66);
  ctx.fillStyle = "#e7e7eb";
  ctx.font = `500 52px ${FONT}`;
  ctx.fillText(title, 36, 140);
  ctx.fillStyle = "#8a8a94";
  ctx.font = `500 26px ${FONT}`;
  ctx.fillText(note, 36, 204);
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
  ctx.fillText(address, 70, 140);
  ctx.globalAlpha = 1;
  ctx.font = `500 120px ${FONT}`;
  ctx.fillText(instruction, 70, 290);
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
  // The ribs of the frame show through the paper as faint bands.
  ctx.fillStyle = "rgba(60,0,0,0.22)";
  for (let y = 10; y < 256; y += 16) ctx.fillRect(0, y, 512, 2);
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

/** The lit front of a drinks vending machine: three rows of sample cans behind
 * the display glass, prices, buttons and the dispensing slot. */
export function vendingFront(seed: number, body: string): CanvasTexture {
  const [, ctx, texture] = surface(512, 940);
  let s = seed * 9301 + 49297;
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  ctx.fillStyle = body;
  ctx.fillRect(0, 0, 512, 940);
  // Display window.
  ctx.fillStyle = "#f6f8ff";
  ctx.fillRect(28, 40, 456, 520);
  const palette = ["#d62b2b", "#1f5fd6", "#f2b705", "#2a9d4b", "#f07c1d", "#6b3fa0", "#e8e8e8", "#1b1b1b", "#c48a2c", "#16a3b8"];
  for (let row = 0; row < 3; row++) {
    const y = 60 + row * 168;
    ctx.fillStyle = "#dfe4ee";
    ctx.fillRect(28, y + 126, 456, 30);
    for (let i = 0; i < 6; i++) {
      const x = 44 + i * 74;
      const c = palette[Math.floor(rand() * palette.length)];
      const tall = rand() > 0.5;
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.roundRect(x, y + (tall ? 8 : 36), 46, tall ? 112 : 84, 10);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.fillRect(x + 8, y + (tall ? 18 : 46), 6, tall ? 88 : 60);
      ctx.fillStyle = "#222";
      ctx.font = `600 20px ${FONT}`;
      ctx.fillText(`${(Math.floor(rand() * 8) + 10) * 10}`, x + 4, y + 148);
      ctx.fillStyle = rand() > 0.3 ? "#2fd65a" : "#ff3b3b";
      ctx.fillRect(x + 30, y + 140, 10, 8);
    }
  }
  // Banner and coin panel.
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 46px ${JP}`;
  ctx.textAlign = "center";
  ctx.fillText(seed % 2 ? "つめた〜い" : "あったか〜い", 256, 620);
  ctx.fillStyle = "#101114";
  ctx.fillRect(360, 660, 110, 150);
  ctx.fillStyle = "#3a3d44";
  ctx.fillRect(375, 680, 80, 24);
  ctx.fillStyle = "#e33";
  ctx.fillRect(375, 720, 80, 16);
  ctx.fillStyle = "#0a0a0c";
  ctx.fillRect(60, 840, 300, 70);
  ctx.textAlign = "start";
  texture.needsUpdate = true;
  return texture;
}

/** A lit upper-floor window: curtains, a blind or a bare fluorescent room.
 * Returns null for a dark window. */
export function windowGlow(seed: number): CanvasTexture | null {
  let s = seed * 7919 + 104729;
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const kind = rand();
  if (kind < 0.32) return null;
  const [, ctx, texture] = surface(128, 128);
  if (kind < 0.55) {
    // Warm curtains drawn, light leaking at the gap.
    ctx.fillStyle = "#3a2410";
    ctx.fillRect(0, 0, 128, 128);
    const g = ctx.createLinearGradient(0, 0, 128, 0);
    g.addColorStop(0, "#7a4b1e");
    g.addColorStop(0.45, "#ffcf8a");
    g.addColorStop(0.55, "#ffcf8a");
    g.addColorStop(1, "#7a4b1e");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    for (let x = 0; x < 128; x += 10) ctx.fillRect(x, 0, 3, 128);
  } else if (kind < 0.8) {
    // Cool fluorescent room behind a half-open blind.
    ctx.fillStyle = "#cfe3ff";
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "rgba(40,50,70,0.75)";
    for (let y = 0; y < 70; y += 7) ctx.fillRect(0, y, 128, 4);
  } else {
    // Dim, with a television flicker.
    ctx.fillStyle = "#151a2a";
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "#4a6cff";
    ctx.fillRect(40 + rand() * 40, 60, 30, 22);
  }
  texture.needsUpdate = true;
  return texture;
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
  ctx.font = `500 ${name.length > 10 ? 50 : 64}px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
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
