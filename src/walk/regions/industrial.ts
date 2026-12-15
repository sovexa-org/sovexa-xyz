import type { Builder } from "./builder";
import { serviceCovers } from "./pavement";

// A service road between a process yard and a warehouse perimeter.
// Coordinates and pipe paths are scenic compositions, not a plant layout.
const steel = "#687c81";
const dark = "#384448";
const light = "#bbbfb7";
const amber = "#d39233";
const rust = "#a95438";
const mint = "#bff5df";
const concrete = "#888782";

function deck(b: Builder, x: number, y: number, z: number, w: number, d: number): void {
  b.box(x, y, z, w, 0.18, d, steel, "metal");
  for (const side of [-1, 1]) {
    const ex = x + side * (w / 2 - 0.06);
    const ez = z + side * (d / 2 - 0.06);
    for (const h of [0.56, 1.1]) {
      b.rod(ex, y + h, z - d / 2, ex, y + h, z + d / 2, 0.027, amber);
      b.rod(x - w / 2, y + h, ez, x + w / 2, y + h, ez, 0.027, amber);
    }
    for (let i = 0; i < 4; i++) {
      b.rod(ex, y, ez, ex, y + 1.1, ez, 0.026, amber);
      const u = x + (i / 4 - 0.5) * (w - 0.12);
      const p = z + (i / 4 - 0.5) * (d - 0.12);
      b.rod(u, y, ez, u, y + 1.1, ez, 0.026, amber);
      b.rod(ex, y, p, ex, y + 1.1, p, 0.026, amber);
    }
  }
}

function tower(b: Builder, x: number, z: number, levels: number): void {
  const h = levels * 3.6;
  const pipes = [rust, steel, light, "#75a097", light];
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) {
      const px = x + s * 2.5;
      const pz = z + t * 3;
      b.box(px, h / 2, pz, 0.23, h, 0.24, steel, "metal");
      b.box(px, 0.4, pz, 0.66, 0.8, 0.68, concrete, "stone");
    }
  }
  b.rod(x, 0, z, x, h + 2.3, z, 1.56, light);
  b.ball(x, h + 2.28, z, 1.62, 0.63, 1.62, light, "metal");
  for (let i = 0; i < levels; i++) {
    const y = 3.6 * i;
    deck(b, x, y + 3.6, z, 5.6, 6.6);
    for (const s of [-1, 1]) {
      b.rod(x - 2.5, y, z + s * 3, x + 2.5, y + 3.6, z + s * 3, 0.076, steel);
      b.rod(x + 2.5 * s, y + 3.3, z + 1, x + 2.5 * s, y + 3.3, z + 2.45, 0.077, mint, "glow");
    }
    b.rod(x, y + 1.9, z, x, y + 2.04, z, 1.61, steel);
    const sign = i % 2 ? -1 : 1;
    for (let j = 0; j < 18; j++) {
      b.box(x + 3.34, y + (j + 1) * 0.2, z + (j - 8.5) * sign * 0.256, 1.14, 0.075, 0.27, steel, "metal");
    }
    b.box(x + 3.34, y + 3.6, z + sign * 2.76, 1.36, 0.15, 1.09, steel, "metal");
    for (const r of [-1, 1]) {
      const sx = x + 3.34 + r * 0.54;
      for (const j of [0, 0.5, 1]) {
        const p = z + sign * (j - 0.5) * 4.6;
        b.rod(sx, y + j * 3.6, p, sx, y + 1 + j * 3.6, p, 0.027, amber);
      }
      for (const dy of [0, 1]) b.rod(sx, y + dy, z - sign * 2.3, sx, y + dy + 3.6, z + sign * 2.3, 0.041, dy ? amber : dark);
    }
  }
  for (let i = 0; i < pipes.length; i++) {
    const p = z + i * 0.68 - 2.18;
    const top = h + 0.8 + i * 0.17;
    b.rod(x - 2.06, 0, p, x - 2.06, top, p, 0.18, pipes[i]);
    b.rod(x - 2.06, top, p, x, top, p, 0.18, pipes[i]);
  }
  for (const p of [-1, 1]) b.ball(x, h + 1.23, z + p * 3.23, 0.1, 0.16, 0.1, "#ff3222", "glow");
}

function gantry(b: Builder, z: number): void {
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) {
      b.box(5.9 * s, 3.7, z + t * 1.6, 0.33, 7.4, 0.26, steel, "metal");
      b.box(5.9 * s, 0.5, z + t * 1.6, 0.56, 1, 0.56, concrete, "stone");
      b.rod(5.9 * s, 4.9, z + 1.6 * t, 4.3 * s, 6.5, z + 1.6 * t, 0.1, steel);
    }
    for (const y of [6.5, 8.1]) b.box(0, y, z + s * 1.6, 25, 0.2, 0.18, steel, "metal");
    for (let j = -6; j < 6; j++) {
      const y = j % 2 ? 6.5 : 8.1;
      b.rod(j * 2, y, z + s * 1.6, j * 2 + 2, 14.6 - y, z + s * 1.6, 0.063, "#60777a");
    }
  }
  for (let i = -12; i <= 12; i += 3) b.box(i, 6.55, z, 0.18, 0.17, 3.4, steel, "metal");
  for (let j = 0; j < 4; j++) {
    const p = z - 1.12 + j * 0.74;
    const r = j === 2 ? 0.34 : 0.26;
    b.rod(-12.5, 6.64 + r, p, 12.5, 6.64 + r, p, r, j === 1 ? "#be7659" : light);
    for (let u = -11; u < 12; u += 3) b.rod(u, 6.64 + r, p, u + 0.12, 6.64 + r, p, r + 0.047, steel);
  }
  b.box(0, 6.41, z + 1.64, 2, 0.46, 0.13, dark);
  b.sign(0, 6.41, z + 1.72, 1.95, 0.43, "高さ制限 5.5 m", "#e7b33f", "#232b30");
}

function shed(b: Builder, z: number, i: number): void {
  const h = i % 2 ? 6.4 : 8.4;
  const paint = i % 2 ? "#b0b3a7" : "#77939b";
  b.box(18, h / 2, z, 12, h, 13.9, paint, "metal");
  b.gable(18, h, z, 14, 1.7, 12, steel, "metal", Math.PI / 2);
  b.box(11.6, 4.89, z, 2.37, 0.16, 13.94, dark, "metal");
  for (let j = -34; j <= 34; j++) b.box(11.96, h / 2, z + j * 0.2, 0.1, h, 0.042, paint, "metal");
  for (const s of [-1, 1]) {
    const p = z + s * 3.5;
    b.box(11.87, 2.1, p, 0.19, 4.2, 4.9, steel, "metal");
    for (let y = 0.08; y < 4.2; y += 0.17) b.box(11.76, y, p, 0.052, 0.146, 4.82, light, "metal");
    b.box(11.78, 5.68, p, 0.32, 0.81, 6.23, dark, "metal");
    for (let j = -3; j <= 3; j++) {
      const on = b.rand() > 0.7;
      b.box(11.6, 5.68, p + j * 0.87, 0.1, 0.69, 0.81, on ? "#f4da9c" : "#364949", on ? "glow" : "glass");
    }
    b.box(10.72, 4.75, p, 0.13, 0.1, 1.84, mint, "glow");
    b.sign(11.69, 4.49, p, 1.2, 0.43, "倉庫 " + (2 * i + (s > 0 ? 2 : 1)), "#213e54", "#ecebda", -Math.PI / 2);
    for (const t of [-1, 1]) {
      const u = p + t * 2.56;
      b.rod(10.8, 0, u, 10.8, 0.92, u, 0.093, amber);
      for (const y of [0.24, 0.63]) b.rod(10.8, y, u, 10.8, y + 0.15, u, 0.096, dark);
    }
  }
}

// Compact cab-over delivery truck parallel to the loading doors.
function delivery(b: Builder, z: number, paint: string) {
  const x = 7.46;
  const base = -0.026;
  const rubber = "#191c20";
  b.box(x, base + 0.39, z, 1.32, 0.27, 3.31, dark, "metal");
  b.box(x, base + 0.82, z + 1.04, 1.45, 0.77, 1.28, paint);
  b.box(x, base + 1.49, z + 1.05, 1.38, 0.66, 1.12, "#243239", "glass");
  b.box(x, base + 1.82, z + 1.03, 1.47, 0.094, 1.21, paint);
  b.box(x, base + 0.61, z - 0.63, 1.44, 0.13, 2.05, paint);
  b.box(x, base + 0.83, z - 1.65, 1.44, 0.36, 0.07, paint);
  b.box(x, base + 0.56, z + 1.69, 1.44, 0.15, 0.12, steel, "metal");
  b.sign(x, base + 0.56, z + 1.76, 0.32, 0.15, "48-20", "#e4bc47", "#272724");
  b.box(x, base + 0.88, z + 1.69, 0.7, 0.16, 0.055, dark, "metal");
  for (const dy of [-0.056, 0, 0.056]) b.box(x, base + 0.88 + dy, z + 1.72, 0.66, 0.012, 0.01, steel, "metal");
  b.sign(x, base + 0.88, z + 1.73, 0.31, 0.088, "SUZUKI", dark, "#e3e6ea");
  for (const s of [-1, 1]) {
    const u = x + s * 0.696;
    b.box(u, base + 0.83, z - 0.63, 0.058, 0.36, 2.07, paint);
    for (const p of [-1.08, 1.14]) {
      const y = base + 0.28;
      b.rod(u - 0.12 * s, y, z + p, u + 0.064 * s, y, z + p, 0.28, rubber, "paint");
      b.rod(u + 0.06 * s, y, z + p, u + 0.08 * s, y, z + p, 0.173, steel);
      b.rod(u + 0.08 * s, y, z + p, u + 0.09 * s, y, z + p, 0.071, dark);
    }
    for (const p of [0.47, 1.14, 1.6]) b.box(u, base + 1.5, z + p, 0.054, 0.65, 0.059, paint);
    b.box(u, base + 1.25, z + 1.44, 0.36, 0.046, 0.05, dark);
    b.box(u + s * 0.161, base + 1.35, z + 1.44, 0.126, 0.224, 0.081, dark);
    b.box(x + s * 0.52, base + 0.876, z + 1.69, 0.31, 0.15, 0.05, "#c0c4bb", "glass");
    b.box(x + s * 0.55, base + 0.53, z - 1.67, 0.22, 0.093, 0.044, "#aa342c");
    b.box(x, base + 0.87, z - 0.68 + s * 0.4, 1.18, 0.39, 0.75, "#465b50");
  }
}

export function industrial(b: Builder): void {
  b.box(0, -0.076, -8, 71, 0.1, 93, concrete, "stone");
  b.box(0, -0.057, -8, 7.62, 0.114, 93, "#414547", "road");
  for (let z = -52; z < 35; z += 6) b.box(0, 0.003, z, 0.12, 0.006, 3, "#e2dcca");
  for (const s of [-1, 1]) {
    b.box(3.5 * s, 0.004, -8, 0.13, 0.008, 93, "#e2dcca");
    b.box(4.55 * s, 0.023, -8, 1.49, 0.126, 93, concrete, "stone");
    for (let i = -54; i < 38; i++) {
      b.box(s * 3.88, 0.09, i, 0.17, 0.084, 0.985, light, "stone");
      if (i % 6 === 0) {
        b.box(s * 3.68, 0.004, i, 0.21, 0.008, 0.52, dark);
        for (let j = -4; j <= 4; j++) b.box(s * 3.68, 0.011, i + j * 0.057, 0.21, 0.014, 0.02, steel, "metal");
      }
    }
  }
  // Vertical welded bars keep the silhouette permeable at pedestrian eye height.
  for (const y of [0.31, 1.92]) b.box(-5.18, y, -8, 0.08, 0.07, 93, steel, "metal");
  for (let i = -54; i < 38; i++) {
    for (let j = 0; j < 6; j++) b.rod(-5.18, 0.12, i + j / 6, -5.18, 2.04, i + j / 6, i % 2 || j ? 0.012 : 0.044, steel);
    if (i % 14 === 0) b.sign(-5.1, 1.4, i, 1.15, 0.42, "立入禁止", "#ac3726", "#f8efe4", Math.PI / 2);
    if (b.rand() < 0.38) b.ball(-5.48, 0.19, i, 0.47, 0.28 + b.rand() * 0.4, 0.68, "#526439", "grass");
  }
  for (let i = 0; i < 6; i++) {
    const z = -43 + i * 14;
    shed(b, z, i);
    tower(b, -10.3, z, 3 + Math.floor(b.rand() * 4));
    const x = i % 2 ? -4.84 : 4.84;
    const lamp = i % 2 ? mint : "#ffba70";
    b.rod(x, 0, z, x, 5.2, z, 0.084, steel);
    b.rod(x, 5.15, z, x * 0.62, 5.46, z, 0.055, steel);
    b.box(x * 0.62, 5.46, z, 0.94, 0.18, 0.42, dark, "metal");
    b.box(x * 0.62, 5.35, z, 0.83, 0.084, 0.35, lamp, "glow");
    b.light(x * 0.62, 5.15, z, lamp, 55, 13);
    const h = b.rand() * 13 + 24;
    const px = i % 2 ? 28 : -19;
    for (let j = 0; j < 8; j++) b.rod(px, h * j / 8, z, px, h * (j + 1) / 8, z, 1.27 - j * 0.07, j % 2 ? rust : light);
    b.ball(px, h + 0.08, z, 0.2, 0.21, 0.2, "#ff4026", "glow");
    b.rod(-14, 0, z + 7, -14, 8.43, z + 7, 3.68, "#c3c7be", "paint");
    for (const y of [2, 7.96]) b.rod(-14, y, z + 7, -14, y + 0.22, z + 7, 3.72, steel);
  }
  for (const z of [-43, -15, 13]) gantry(b, z);
  delivery(b, 5, "#d5d4c8");
  delivery(b, -24, "#648995");
  for (const z of [2, 8, -27, -21, -20, -19]) {
    b.box(6.46, 0, z, 0.36, 0.06, 0.36, dark);
    for (let j = 0; j < 9; j++) {
      const y = j * 0.066 + 0.03;
      b.rod(6.46, y, z, 6.46, y + 0.066, z, 0.15 - j * 0.014, j === 3 || j === 6 ? light : "#df5624", "paint");
    }
  }
  tower(b, -1, -50, 7);
  b.box(0, 0.37, -45, 12, 0.38, 0.16, light, "metal");
  for (let x = -6; x <= 6; x += 2) b.box(x, 0.36, -45, 0.12, 0.72, 0.12, steel, "metal");
  serviceCovers(b, 1.22, 17, -44);
}
