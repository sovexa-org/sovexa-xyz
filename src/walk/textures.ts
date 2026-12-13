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

/** A floor tile for one basic block, drawn like the terminal's graph nodes. */
export function blockTile(address: string, instruction: string): CanvasTexture {
  const [canvas, ctx, texture] = surface(512, 192);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#e7e7eb";
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
  ctx.fillStyle = "#6b6c78";
  ctx.font = `500 34px ${FONT}`;
  ctx.fillText(address, 34, 72);
  ctx.fillStyle = "#e7e7eb";
  ctx.font = `500 54px ${FONT}`;
  ctx.fillText(instruction, 34, 146);
  texture.needsUpdate = true;
  return texture;
}

/** A single glyph on the floor, used for the T and F branch labels. */
export function glyph(char: string): CanvasTexture {
  const [, ctx, texture] = surface(128, 128);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = "#e7e7eb";
  ctx.font = `500 96px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(char, 64, 68);
  texture.needsUpdate = true;
  return texture;
}

/** The big SOVEXA wordmark over the far wall. */
export function wordmark(): CanvasTexture {
  const [canvas, ctx, texture] = surface(1024, 256);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#e7e7eb";
  ctx.font = `500 190px ${FONT}`;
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
