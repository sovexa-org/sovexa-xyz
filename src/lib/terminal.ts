import type { DialogId, ModeId, Phosphor, Story } from "./content";

type ArtTone = 0 | 1 | 2 | 3 | 4;

interface ArtCell {
  glyph: string;
  tone: ArtTone;
}

export interface TerminalState {
  cols: number;
  rows: number;
  mode: ModeId;
  dialog: DialogId;
  story: Story | null;
  palette: Phosphor;
  focus: string;
  hover: string;
  command: string;
  status: string;
  page: number;
  saved: string[];
  mosaic: boolean;
  gain: number;
  cameraDistance: number;
  autoRotate: boolean;
  intro: boolean;
  reducedMotion: boolean;
  startedAt: number;
  scanning: boolean;
  scanProgress: number;
  sound: boolean;
  crt: boolean;
}

export interface TerminalArtRun {
  x: number;
  y: number;
  width: number;
  text: string;
  tone: ArtTone;
}

const glyphs = " .,:;+=*%#@";
const blocks = " ░▒▓█";
let worldScratch: HTMLCanvasElement | null = null;
let worldScratchContext: CanvasRenderingContext2D | null = null;

/** Writes non-space glyphs into a bounded terminal grid.
 * @param cells ArtCell[] mutable destination cells
 * @param state TerminalState current grid bounds
 * @param x number zero-based column
 * @param y number zero-based row
 * @param text string glyph sequence to write
 * @param tone ArtTone phosphor intensity tier
 * @param width number maximum number of columns
 * @returns void
 */
function write(
  cells: ArtCell[],
  state: TerminalState,
  x: number,
  y: number,
  text: string,
  tone: ArtTone = 2,
  width = state.cols,
): void {
  if (y < 0 || y >= state.rows || x >= state.cols || x + width <= 0) return;
  const start = Math.max(0, x);
  const end = Math.min(state.cols, x + Math.min(width, text.length));
  for (let column = start; column < end; column += 1) {
    const glyph = text[column - x];
    if (glyph !== " ") cells[y * state.cols + column] = { glyph, tone };
  }
}

/** Groups adjacent same-tone grid cells into DOM-friendly text runs.
 * @param cells ArtCell[] terminal glyph grid
 * @param state TerminalState grid dimensions
 * @returns TerminalArtRun[] positioned monochrome text fragments
 */
function collectRuns(cells: ArtCell[], state: TerminalState): TerminalArtRun[] {
  const runs: TerminalArtRun[] = [];
  for (let y = 0; y < state.rows; y += 1) {
    let x = 0;
    while (x < state.cols) {
      const cell = cells[y * state.cols + x];
      if (cell.glyph === " ") {
        x += 1;
        continue;
      }
      const start = x;
      const tone = cell.tone;
      let text = "";
      while (x < state.cols) {
        const next = cells[y * state.cols + x];
        if (next.glyph === " " || next.tone !== tone) break;
        text += next.glyph;
        x += 1;
      }
      runs.push({ x: start, y, width: text.length, text, tone });
    }
  }
  return runs;
}

/** Converts the Threlte frame into phosphor glyphs in the world viewport.
 * @param cells ArtCell[] terminal glyph grid
 * @param state TerminalState grid, palette and gain
 * @param source HTMLCanvasElement rendered WebGL source or null
 * @returns void
 */
function drawWorld(cells: ArtCell[], state: TerminalState, source: HTMLCanvasElement | null): void {
  const mobile = state.cols < 60;
  const rect = mobile
    ? { x: 2, y: 14, width: 36, height: 17 }
    : { x: 3, y: 14, width: 54, height: 18 };
  if (!source || !source.width || !source.height) {
    drawFallbackWorld(cells, state, rect.x, rect.y, rect.width);
    return;
  }
  worldScratch ??= document.createElement("canvas");
  if (worldScratch.width !== source.width) worldScratch.width = source.width;
  if (worldScratch.height !== source.height) worldScratch.height = source.height;
  worldScratchContext ??= worldScratch.getContext("2d", { willReadFrequently: true });
  if (!worldScratchContext) {
    drawFallbackWorld(cells, state, rect.x, rect.y, rect.width);
    return;
  }
  worldScratchContext.clearRect(0, 0, source.width, source.height);
  worldScratchContext.drawImage(source, 0, 0);
  const pixels = worldScratchContext.getImageData(0, 0, source.width, source.height).data;
  const characters = state.mosaic ? blocks : glyphs;
  let visible = 0;
  for (let y = 0; y < rect.height; y += 1) {
    const top = Math.floor((y * source.height) / rect.height);
    const bottom = Math.max(top + 1, Math.floor(((y + 1) * source.height) / rect.height));
    for (let x = 0; x < rect.width; x += 1) {
      const left = Math.floor((x * source.width) / rect.width);
      const right = Math.max(left + 1, Math.floor(((x + 1) * source.width) / rect.width));
      let brightness = 0;
      for (let py = top; py < bottom; py += 1) {
        for (let px = left; px < right; px += 1) {
          const offset = (py * source.width + px) * 4;
          brightness = Math.max(brightness, pixels[offset], pixels[offset + 1], pixels[offset + 2]);
        }
      }
      brightness = Math.min(255, Math.round(brightness * state.gain));
      if (brightness < 18) continue;
      const level = Math.max(
        1,
        Math.min(characters.length - 1, Math.floor((brightness / 255) * characters.length)),
      );
      write(
        cells,
        state,
        rect.x + x,
        rect.y + y,
        characters[level] || "*",
        brightness > 210 ? 4 : brightness > 130 ? 3 : 2,
        1,
      );
      visible += 1;
    }
  }
  if (visible < 12) drawFallbackWorld(cells, state, rect.x, rect.y, rect.width);
}

/** Draws the fallback ASCII cloud, laptop and phone before WebGL initializes.
 * @param cells ArtCell[] terminal glyph grid
 * @param state TerminalState grid bounds
 * @param x number viewport column
 * @param y number viewport row
 * @param width number viewport width in cells
 * @returns void
 */
function drawFallbackWorld(
  cells: ArtCell[],
  state: TerminalState,
  x: number,
  y: number,
  width: number,
): void {
  const cloud = [
    "        +*******+          ",
    "    +*************+       ",
    "  +*******************+   ",
    " +*********************+  ",
    "  +*******************+   ",
    "     +*************+      ",
  ];
  const laptop = [
    "  +****************+  ",
    "  |##+####+####+##|  ",
    "  |##+####+####+##|  ",
    "  |################|  ",
    "  +################+  ",
    "   ++++++++++++++++   ",
    " ++++++++++++++++++++ ",
  ];
  const phone = [
    "  +********+  ",
    "  |##+##+##|  ",
    "  |########|  ",
    "  |##+##+##|  ",
    "  |########|  ",
    "  +********+  ",
    "     +++      ",
  ];
  const center = Math.floor(x + width / 2);
  cloud.forEach((line, row) =>
    write(cells, state, center - Math.floor(line.length / 2), y + row, line, 2, line.length),
  );
  laptop.forEach((line, row) =>
    write(
      cells,
      state,
      center - 17 - Math.floor(line.length / 2),
      y + 8 + row,
      line,
      2,
      line.length,
    ),
  );
  phone.forEach((line, row) =>
    write(
      cells,
      state,
      center + 13 - Math.floor(line.length / 2),
      y + 8 + row,
      line,
      2,
      line.length,
    ),
  );
}

const signalGlyphs = " .,:;-=+*ox%#@MW";

/** Generates the animated signal-genesis field in the terminal grid.
 * @param cells ArtCell[] terminal glyph grid
 * @param state TerminalState grid, palette and animation start time
 * @param now number requestAnimationFrame timestamp in milliseconds
 * @returns void
 */
function drawSignalGenesis(cells: ArtCell[], state: TerminalState, now: number): void {
  const { cols, rows } = state;
  const elapsed = Math.max(0, now - state.startedAt);
  const seconds = elapsed / 1000;
  const progress = Math.min(1, elapsed / 5200);
  const centerX = (cols - 1) / 2;
  const centerY = rows * 0.47;
  const presentationX = Math.floor(centerX) - 5;
  const presentationY = Math.floor(centerY) - 3;
  const depth = new Float32Array(cols * rows).fill(Number.NEGATIVE_INFINITY);
  const intensity = new Float32Array(cols * rows);
  const pulse = (Math.sin(seconds * 0.92 - 1.2) + 1) * 0.5;
  const yaw = seconds * 0.39;
  const pitch = seconds * 0.31;
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);
  const visibility = progress > 0.74 ? 1 - Math.min(1, (progress - 0.74) / 0.22) : 1;
  const scale =
    Math.min(cols * 0.28, rows * 0.45) *
    (0.48 + Math.min(1, seconds * 0.9) * 0.52) *
    (0.35 + visibility * 0.65);

  /** Smooths one normalized phase interval.
   * @param start number normalized phase start
   * @param end number normalized phase end
   * @returns number eased progress in the interval
   */
  const ease = (start: number, end: number): number => {
    const value = Math.max(0, Math.min(1, (progress - start) / (end - start)));
    return value * value * (3 - 2 * value);
  };

  /** Projects a signal point and keeps the frontmost glyph in its cell.
   * @param x number world-space horizontal coordinate
   * @param y number world-space vertical coordinate
   * @param z number world-space depth coordinate
   * @param brightness number point brightness before perspective gain
   * @returns void
   */
  const plot = (x: number, y: number, z: number, brightness: number): void => {
    const rotatedY = y * cosYaw - z * sinYaw;
    const rotatedZ = y * sinYaw + z * cosYaw;
    const projectedX = x * cosPitch + rotatedZ * sinPitch;
    const projectedDepth = rotatedZ * cosPitch - x * sinPitch;
    const perspective = 6.9 / (6.9 - projectedDepth);
    const cellX = Math.round(centerX + projectedX * scale * 0.65 * perspective);
    const cellY = Math.round(centerY - rotatedY * scale * 0.4 * perspective);
    if (cellX < 2 || cellX >= cols - 2 || cellY < 7 || cellY >= rows - 8) return;
    const index = cellY * cols + cellX;
    if (projectedDepth > depth[index]) {
      depth[index] = projectedDepth;
      intensity[index] = Math.min(1, brightness * (0.56 + perspective * 0.35));
    }
  };

  for (let segment = 0; segment < 210; segment += 1) {
    const angle = (segment / 210) * Math.PI * 2;
    const radius = 1.5 + 0.52 * Math.cos(angle * 3 + seconds * 0.24);
    const ringX = radius * Math.cos(angle * 2);
    const ringY = radius * Math.sin(angle * 2);
    const ringDepth = 0.78 * Math.sin(angle * 3);
    for (let point = 0; point < 15; point += 1) {
      const theta = (point / 15) * Math.PI * 2 + seconds * 0.23;
      const bend = 0.26 + 0.15 * pulse;
      const ringOffset = bend * Math.cos(theta);
      const longitudeX = Math.cos(angle);
      const longitudeY = Math.sin(angle);
      plot(
        (1.65 + ringOffset) * longitudeX * (1 - pulse) + (ringX + ringOffset * longitudeX) * pulse,
        (1.65 + ringOffset) * longitudeY * (1 - pulse) + (ringY + ringOffset * longitudeY) * pulse,
        bend * Math.sin(theta) + ringDepth * pulse,
        0.27 + (0.65 * (Math.cos(theta - 0.65) + 1)) / 2,
      );
    }
  }

  for (let ring = 0; ring < 3; ring += 1) {
    const rotation = ring * 0.86 + seconds * 0.12;
    const radius = 2.35 + ring * 0.13;
    for (let segment = 0; segment < 160; segment += 1) {
      const angle = (segment / 160) * Math.PI * 2 + seconds * (ring % 2 ? -0.3 : 0.3);
      plot(
        Math.cos(angle) * radius,
        Math.sin(angle) * radius * Math.cos(rotation),
        Math.sin(angle) * radius * Math.sin(rotation),
        0.2 + ring * 0.06,
      );
    }
  }

  for (let index = 0; index < intensity.length; index += 1) {
    if (intensity[index] <= 0.015) continue;
    const strength = intensity[index] * (progress > 0.85 ? Math.max(0, (1 - progress) / 0.15) : 1);
    const x = index % cols;
    const y = Math.floor(index / cols);
    const distance = Math.hypot(x + 0.5 - presentationX - 5, (y + 0.5 - presentationY - 3.5) * 1.5);
    const edge = Math.max(0, Math.min(1, (distance - 7.2) / 7.2));
    const clearance = 1 - ease(0.66, 0.765) * (1 - edge * edge * (3 - 2 * edge));
    const glyphIndex = Math.floor(
      Math.max(0, Math.min(1, strength)) * clearance * (signalGlyphs.length - 1),
    );
    const glyph = signalGlyphs[glyphIndex];
    if (glyph !== " ")
      write(cells, state, x, y, glyph, strength > 0.72 ? 3 : strength > 0.38 ? 1 : 2, 1);
  }
}

/** Builds DOM-ready phosphor art from the animated signal or live Threlte frame.
 * @param state TerminalState current grid, palette and scene settings
 * @param source HTMLCanvasElement rendered Threlte scene or null before initialization
 * @param now number animation-frame timestamp in milliseconds
 * @returns TerminalArtRun[] grid-positioned text runs for the Svelte renderer
 */
export function renderTerminalArt(
  state: TerminalState,
  source: HTMLCanvasElement | null,
  now: number,
): TerminalArtRun[] {
  const cells = Array.from({ length: state.cols * state.rows }, (): ArtCell => ({
    glyph: " ",
    tone: 2,
  }));
  if (state.intro) drawSignalGenesis(cells, state, now);
  else drawWorld(cells, state, source);
  return collectRuns(cells, state);
}
