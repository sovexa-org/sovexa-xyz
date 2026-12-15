import type { Builder } from "./builder";
import { leafDrifts, serviceCovers } from "./pavement";

const iron = "#353d3e", stone = "#ded2b7", frame = "#eee6d4", amber = "#ffcc89";
type Finish = Parameters<Builder["box"]>[7];

// u follows the frontage, v is measured towards the pavement. A zero yaw
// closes the view across the end of the street using the same building kit.
function frontage(b: Builder, x: number, z: number, yaw: number) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return (u: number, y: number, v: number, w: number, h: number, d: number, color: string, mat?: Finish, tilt = 0) =>
    b.box(x + c * u + s * v, y, z - s * u + c * v, w, h, d, color, mat, yaw, 0, tilt);
}
type Front = ReturnType<typeof frontage>;

function sash(b: Builder, box: Front, u: number, y: number, old: boolean): void {
  const w = old ? 1.23 : 1.65, h = old ? 2.02 : 1.43;
  const lit = b.rand() < (old ? 0.31 : 0.18);
  const trim = old ? "#5c4332" : frame;
  box(u, y, 0.03, w + 0.15, h + 0.15, 0.11, trim, "wood");
  box(u, y, 0.095, w, h, 0.035, lit ? (b.rand() < 0.5 ? amber : "#ffe4af") : (b.rand() < 0.6 ? "#354553" : "#52606a"), lit ? "glow" : "glass");
  box(u, y - h / 2 - 0.09, 0.12, w + 0.37, 0.115, 0.36, old ? stone : "#989693", "stone");
  for (const f of old ? [0] : [-0.16, 0.21]) box(u + f * w, y, 0.13, 0.052, h, 0.05, trim, "wood");
  box(u, y + h * 0.21, 0.14, w, 0.055, 0.04, trim, "wood");
  if (old) {
    for (const a of [-1, 1]) box(u + a * 0.76, y, 0.09, 0.17, h + 0.2, 0.22, stone, "stone");
    box(u, y + 1.16, 0.12, 1.72, 0.23, 0.26, stone, "stone");
    box(u, y + 1.32, 0.16, 1.92, 0.1, 0.38, frame, "stone");
  }
}

function slab(b: Builder, x: number, z: number, yaw: number, bays: number, number: number) {
  const box = frontage(b, x, z, yaw);
  const width = bays * 3.2;
  const enamel = ["#5d8a87", "#78839a", "#b18464"][number % 3];
  box(0, 6.05, -5.55, width, 12.2, 10.9, "#928e84", "stone");
  box(0, 0.43, -0.03, width, 0.92, 0.27, "#746f69", "stone");
  box(0, 12.2, -5.4, width + 0.52, 0.28, 11.6, "#6e6a64", "stone");
  for (let i = 0; i < bays; i++) {
    const u = (i + 0.5) * 3.2 - width / 2;
    const stair = i % 6 === 2;
    for (let j = 0; j < 4; j++) {
      const y = 2.29 + j * 2.8;
      box(u, y, -0.09, 3.166, 2.768, 0.18, stair ? enamel : b.rand() > 0.55 ? "#c7bba6" : "#d4cab6", "stone");
      if (stair && j === 0) continue;
      sash(b, box, u, y - (stair ? 0.65 : 0), false);
      if (j && (i % 6 === 0 || i % 6 === 4)) {
        box(u, y - 1.1, 0.51, 2.7, 0.15, 1.07, "#bdb5a5", "stone");
        box(u, y - 0.56, 1, 2.58, 0.75, 0.05, enamel, "metal");
        box(u, y - 0.05, 1, 2.62, 0.05, 0.05, iron, "metal");
        for (const a of [-1, 1]) {
          box(u + a * 1.28, y - 0.55, 1, 0.045, 1, 0.045, iron, "metal");
          box(u + a * 1.28, y - 0.55, 0.5, 0.055, 0.92, 1, enamel, "metal");
        }
        if (b.rand() < 0.35) {
          for (const a of [-1, 1]) box(u + a * 1.18, y + 0.4, 0.92, 0.032, 1, 0.032, iron, "metal");
          box(u, y + 0.9, 0.92, 2.38, 0.012, 0.012, iron, "metal");
          for (let k = -1; k <= 1; k++) {
            const length = 0.49 + b.rand() * 0.43;
            box(u + k * 0.69, y + 0.9 - length / 2, 0.92, 0.63, length, 0.019, [frame, "#8aa4b4", "#e0ba93"][k+1]);
            for (const a of [-1, 1]) box(u + k * 0.69 + a * 0.23, y + 0.9, 0.93, 0.027, 0.084, 0.032, "#986c43", "wood");
          }
        }
      }
    }
    if (stair) {
      box(u, 1.24, 0.06, 1.66, 2.48, 0.17, "#443531", "wood");
      for (const a of [-1, 1]) box(u + a * 0.38, 1.7, 0.16, 0.59, 1.08, 0.05, "#a99a77", "glass");
      box(u, 2.74, 0.91, 3.35, 0.18, 1.94, "#acac9f", "stone");
      box(u, 2.57, 0.63, 0.55, 0.13, 0.25, amber, "glow");
      box(u, 0.1, 0.75, 2.9, 0.2, 1.55, "#949284", "stone");
      box(u - 1.16, 1.54, 0.1, 0.62, 0.82, 0.11, "#755b42", "wood");
      for (let k = 0; k < 5; k++) box(u - 1.32 + 0.17 * (k % 3), 1.68 - Math.floor(k / 3) * 0.31, 0.16, 0.145, 0.25, 0.015, k === 2 ? "#c5b88a" : frame);
      box(u, 12.68, -3, 1.9, 0.78, 1.06, "#a88c74", "brick");
      if (x) {
        b.sign(x - Math.sign(x) * 0.09, 1.9, z + Math.sign(x) * (u + 1.18), 0.46, 0.31, String(number), "#254774", frame, yaw);
        if (number === 5 && i === 2) {
          box(u + 1.18, 1.24, 0.16, 0.45, 0.56, 0.31, "#204a76", "metal");
          box(u + 1.18, 1.54, 0.18, 0.49, 0.054, 0.38, "#183857", "metal");
          box(u + 1.18, 1.43, 0.32, 0.34, 0.041, 0.02, "#14181d");
          b.sign(x - Math.sign(x) * 0.323, 1.24, z + Math.sign(x) * (u + 1.18),
            0.39, 0.23, "ПОЧТА", "#204a76", "#efdfae", yaw, "СССР");
        }
        const path = Math.abs(x) - 2.45;
        b.box(x - Math.sign(x) * path / 2, -0.06, z + Math.sign(x) * u, path, 0.12, 2.4, "#8e887b", "stone");
      }
    }
  }
}

export function soviet(b: Builder): void {
  b.box(0, -0.1, -6, 84, 0.14, 122, "#73844c", "grass");
  b.box(0, -0.05, -7, 4.9, 0.1, 87, "#817e78", "road");
  slab(b, 0, -50, 0, 12, 12);
  slab(b, 0, 36, Math.PI, 12, 8);
  for (const s of [-1, 1]) {
    for (const z of [-28, 15]) slab(b, s * 16, z, -s * Math.PI / 2, 12, (s > 0 ? 2 : 1) + (z > 0 ? 4 : 0));
    for (let i = 0; i < 13; i++) {
      const z = -43 + i * 6 + b.rand() * 1.6;
      if (s > 0 && (Math.abs(z + 26) < 3 || Math.abs(z) < 3)) continue;
      if (s < 0 && Math.abs(z - 5) < 4) continue;
      b.tree(s * (6.6 + b.rand() * 2), z, 5 + b.rand() * 5, i % 5 === 2 ? "pine" : "leaf");
      b.ball(s * 5, 0.34, z, 1.2, 0.64, 1.42, "#506638", "grass");
    }
    for (const z of [-33, -17, -2, 14]) {
      const x = s * 3.06;
      b.box(x, -0.02, z, 1.22, 0.04, 2.64, "#827c6e", "stone");
      for (const a of [-1,1]) b.rod(x + s * 0.265, 0.31, z + a * 0.66, x + s * 0.265, 0.98, z + a * 0.66, 0.036, iron);
      for (let k = 0; k < 4; k++) {
        b.box(x + s * (k - 1.5) * 0.12, 0.48, z, 0.106, 0.05, 1.86, "#a06638", "wood");
        if (k < 3) b.box(x + s * 0.24, 0.69 + k * 0.12, z, 0.055, 0.1, 1.86, "#a06638", "wood");
      }
      for (const a of [-1, 1]) b.box(x, 0.21, z + a * 0.67, 0.43, 0.5, 0.14, "#85898a", "stone");
      if (s < 0) {
        b.rod(x, -0.05, z - 1.5, x, 3.7, z - 1.5, 0.062, iron, "metal");
        b.ball(x, 3.88, z - 1.5, 0.23, 0.23, 0.23, "#ffe1a6", "glow");
        b.light(x, 3.6, z - 1.5, amber, 36, 10);
      }
    }
  }
  // The courtyard drying yard is reachable without crossing the play area.
  b.box(-5.54, -0.027, 5, 6.2, 0.052, 6.3, "#a89571", "stone");
  for (const z of [2.36, 7.64]) {
    b.rod(-6, -0.03, z, -6, 2.22, z, 0.046, "#4c736c");
    b.rod(-7.4, 2.18, z, -4.6, 2.18, z, 0.042, "#4c736c");
    for (const s of [-1, 1]) b.rod(-6, 1.44, z, -6 + s * 0.84, 2.18, z, 0.025, "#4c736c");
  }
  for (let j = -1; j <= 1; j++) {
    const x = -6 + j * 1.28;
    b.rod(x, 2.19, 2.36, x, 2.19, 7.64, 0.009, iron);
    for (let k = 0; k < 5; k++) {
      if (b.rand() < 0.28) continue;
      const z = 2.87 + 1.05 * k, height = 0.52 + b.rand() * 1.13;
      const cloth = [frame, "#c89988", "#ded7c1", "#a6b6ba"][(k + 1 + j) % 4];
      for (let n = -5; n <= 5; n++) {
        const dx = Math.sin(n * 1.3 + k) * 0.024;
        b.box(x + dx, 2.19 - height / 2, z + n * 0.081, 0.028, height, 0.085, cloth, "paint", Math.cos(n * 1.3 + k) * 0.33);
      }
      for (const d of [-0.35,0.35]) b.box(x, 2.19, z + d, 0.08, 0.11, 0.029, "#bc8855", "wood");
    }
  }
  // Shared play yard. Opposing ladders terminate at the overhead bars.
  for (const z of [-26, 0]) {
    b.box(6.2, -0.05, z, 6.4, 0.13, 4.2, "#c0a678", "stone");
    for (const x of [4.6, 7.8]) {
      for (const d of [-0.55, 0.55]) b.rod(x, 0, z + d, x, 2.15, z + d, 0.05, "#aa4132", "metal");
      for (let j = 1; j <= 7; j++) b.rod(x, j * 0.305, z - 0.55, x, j * 0.305, z + 0.55, 0.027, "#387791", "metal");
    }
    for (const d of [-0.55, 0.55]) b.rod(4.6, 2.15, z + d, 7.8, 2.15, z + d, 0.046, "#aa4132", "metal");
    for (let j = 1; j < 10; j++) b.rod(4.6 + j * 0.32, 2.15, z - 0.55, 4.6 + j * 0.32, 2.15, z + 0.55, 0.03, "#387791", "metal");
  }
  leafDrifts(b, 2.41);
}

const shops = ["КНИГИ", "КАВ’ЯРНЯ", "АПТЕКА", "ПЕКАРНЯ", "КВІТИ", "ГАЛЕРЕЯ", "КРАМНИЦЯ", "КЕРАМІКА"];
const washes = ["#b57853", "#dfc198", "#96a089", "#bf9384", "#ddd1aa", "#929d9e", "#ce9d56", "#dab39a"];

function townhouse(b: Builder, x: number, z: number, yaw: number, index: number) {
  const box = frontage(b, x, z, yaw);
  const floors = b.rand() < 0.46 ? 2 : 3;
  const h = 4.38 + floors * 3.6;
  const color = washes[index % washes.length];
  const trim = ["#493528", "#374d3f", "#4e3333"][index % 3];
  box(0, h / 2, -5, 9, h, 10, color, "stone");
  box(0, 1.96, 0.03, 8.99, 3.92, 0.14, "#b09b80", "stone");
  for (const a of [-1, 1]) {
    const u = a * 4.26;
    for (let j = 0; j < 8; j++) box(u, 0.25 + j * 0.49, 0.135, 0.46, 0.455, 0.23, stone, "stone");
    box(u, h / 2 + 2, 0.09, 0.34, h - 4, 0.21, stone, "stone");
    const v = -5 + a * 2.55;
    b.box(x + Math.sin(yaw) * v, h + 0.91, z + Math.cos(yaw) * v, 9.05, 0.21, 5.57, "#775043", "roof", yaw, a * 0.36);
  }
  box(-2.9, h + 2, -4.8, 0.87, 2.5, 0.83, "#945437", "brick");
  box(-2.9, h + 3.25, -4.8, 1.04, 0.2, 1, "#513c32", "stone");
  for (const y of [4, h - 0.22, h]) box(0, y, 0.16, 9, 0.18, y === h ? 0.61 : 0.39, stone, "stone");
  for (let k = 0; k < 18; k++) box(-4.25 + k * 0.5, h - 0.42, 0.19, 0.21, 0.24, 0.27, frame, "stone");
  for (let j = 0; j < floors; j++) {
    for (const u of [-2.66, 0, 2.66]) {
      const y = 5.8 + j * 3.6;
      sash(b, box, u, y, true);
      if (j === 0 && index % 2 === 1) {
        for (const a of [-1, 1]) box(u + a * 0.44, y + 1.56, 0.2, 1.02, 0.11, 0.36, stone, "stone", -a * 0.4);
      }
    }
  }
  if (index % 3 !== 1) {
    const w = index % 3 ? 2.32 : 7.5;
    box(0, 4.38, 0.56, w, 0.17, 1.14, frame, "stone");
    for (const y of [4.58, 5.43]) box(0, y, 1.07, w, 0.06, 0.065, iron, "metal");
    for (let u = -w / 2; u <= w / 2; u += 0.17) box(u, 4.92, 1.07, 0.032, 1, 0.035, iron, "metal");
    for (const a of [-1, 1]) {
      box(a * w / 2, 5.43, 0.56, 0.06, 0.065, 1.07, iron, "metal");
      box(a * w * 0.37, 4.15, 0.49, 0.21, 0.49, 0.82, stone, "stone");
    }
  }
  // Stone voussoirs around the timber portal and a glazed fanlight.
  box(0, 1.13, 0.15, 1.98, 2.26, 0.16, trim, "wood");
  for (let j = 0; j < 9; j++) {
    const rise = (j + 0.5) * 0.11;
    box(0, 2.26 + rise, 0.15, 2 * Math.sqrt(1 - rise * rise), 0.11, 0.14, "#724d34", "glass");
  }
  for (const a of [-1, 1]) {
    box(a * 1.13, 1.13, 0.18, 0.32, 2.26, 0.33, stone, "stone");
    for (const y of [0.63, 1.62]) box(a * 0.46, y, 0.24, 0.77, 0.83, 0.055, "#684337", "wood");
    box(a * 2.69, 1.7, 0.13, 2.42, 2.98, 0.19, stone, "stone");
    box(a * 2.69, 1.73, 0.24, 2.12, 2.53, 0.13, trim, "wood");
    for (const offset of [-0.5, 0.5]) {
      const lit = b.rand() < 0.66;
      const center = a * 2.69 + offset;
      box(center, 1.73, 0.315, 0.93, 2.35, 0.04, lit ? "#f7b678" : "#464d4f", lit ? "glow" : "glass");
      const books = index % 8 === 0;
      const rows = books ? 4 : 2;
      for (let j = 0; j < rows; j++) {
        const y = 0.63 + j * (books ? 0.4 : 0.53);
        box(center, y, 0.421, 0.95, 0.044, 0.18, trim, "wood");
        const count = books ? 10 : 3;
        for (let n = 0; n < count; n++) {
          const p = center + ((n + 0.5) / count - 0.5) * 0.85, height = 0.18 + b.rand() * 0.15;
          const tone = washes[Math.floor(b.rand() * washes.length)];
          box(p, y + 0.022 + height / 2, 0.41, books ? 0.078 : 0.19, height, 0.14, tone);
          box(p, y + height * 0.74, 0.484, books ? 0.049 : 0.15, 0.045, 0.013, frame);
        }
      }
    }
    box(a * 2.69, 0.48, 0.415, 2.23, 0.11, 0.4, stone, "stone");
    for (const k of [-1,0,1]) box(a * 2.69 + k * 0.987, 1.52, 0.48, 0.061, 1.94, 0.07, trim, "wood");
    box(a * 2.69, 2.42, 0.34, 2.07, 0.065, 0.08, trim, "wood");
    if (index % 4 !== 2) {
      for (let k = 0; k < 8; k++) {
        const cloth = k % 2 ? trim : "#ded1ae";
        const u = a * 2.69 + (k - 3.5) * 0.34;
        b.box(x + Math.cos(yaw) * u + Math.sin(yaw) * 0.82, 3.02, z - Math.sin(yaw) * u + Math.cos(yaw) * 0.82, 0.34, 0.06, 1.47, cloth, "paint", yaw, 0.32);
        box(u, 2.7, 1.51, 0.34, 0.21, 0.064, cloth);
      }
    }
  }
  for (let i = 0; i < 13; i++) {
    const theta = Math.PI * (i + 0.5) / 13;
    box(Math.cos(theta) * 1.125, 2.26 + Math.sin(theta) * 1.125, 0.23, i === 6 ? 0.49 : 0.34, 0.27, 0.36, stone, "stone", theta);
  }
  const bookseller = index === 8 && x > 0;
  b.sign(x + Math.sin(yaw) * 0.38, 3.59, z + Math.cos(yaw) * 0.38, 2.66, 0.56,
    bookseller ? "КНИГАРНЯ Є" : shops[index % shops.length], bookseller ? "#a51f28" : trim, frame, yaw);
  box(-3.95, h / 2, 0.29, 0.11, h, 0.12, "#626258", "metal");
  if (x && Math.abs(x) === 6.5 && (index % 8 === 1 || index % 8 === 3)) {
    for (const side of [-1, 1]) {
      const tx = x - Math.sign(x) * 1.38, tz = z + 2.56 * side;
      b.rod(tx, 0.06, tz, tx, 0.13, tz, 0.213, iron);
      b.rod(tx, 0.13, tz, tx, 0.78, tz, 0.047, iron);
      b.rod(tx, 0.78, tz, tx, 0.846, tz, 0.395, "#855433", "wood");
      b.rod(tx, 0.846, tz, tx, 0.989, tz, 0.078, "#b4764d", "stone");
      b.ball(tx, 1.015, tz, 0.119, 0.092, 0.109, "#6f834a", "grass");
      for (const d of [-1, 1]) {
        const cz = tz + d * 0.66;
        for (const s of [-1, 1]) {
          const cx = tx + s * 0.194;
          b.rod(cx, 0.06, cz - d * 0.19, cx, 0.54, cz + d * 0.156, 0.019, iron);
          b.rod(cx, 0.06, cz + d * 0.19, cx, 0.54, cz - d * 0.156, 0.019, iron);
          b.rod(cx, 0.54, cz + d * 0.156, cx, 0.98, cz + d * 0.246, 0.019, iron);
        }
        for (let n = -2; n <= 2; n++) b.box(tx, 0.547, cz + n * 0.085, 0.445, 0.038, 0.074, "#805337", "wood");
        for (const y of [0.79,0.93]) b.box(tx, y, cz + d * (0.156 + (y - 0.54) * 0.205), 0.44, 0.096, 0.042, "#805337", "wood");
      }
    }
  }
}

export function historic(b: Builder): void {
  b.box(0, -0.066, -6, 13, 0.12, 90, "#473e37", "stone");
  // Offset dressed setts, with a shallow crown directing runoff to the kerbs.
  const paving = ["#837970", "#776f69", "#837970", "#908679", "#76716c", "#978c7e"];
  for (let row = 0; row < 360; row++) {
    for (let col = -9; col <= 9; col++) {
      const x = col * 0.4 + (row % 2) * 0.2;
      const y = -0.022 - 0.004 * Math.abs(x) + b.rand() * 0.004;
      b.box(x, y, -50.875 + row * 0.25, 0.39, 0.08, 0.24, paving[Math.floor(b.rand() * paving.length)], "stone");
    }
  }
  for (const s of [-1, 1]) {
    b.box(5.16 * s, 0.015, -6, 2.77, 0.09, 90, "#ab9a82", "stone");
    for (let i = 0; i < 80; i++) b.box(3.7 * s, 0.02, -50 + i * 1.12, 0.21, 0.12, 1.11, "#bfb2a0", "stone");
    for (let i = 0; i < 9; i++) townhouse(b, s * 6.5, -42 + 9 * i, -s * Math.PI / 2, i + (s > 0 ? 3 : 0));
    for (let i = 0; i < 5; i++) {
      const x = s * 4, z = -38 + 16 * i;
      b.rod(x, 0, z, x, 3.56, z, 0.067, iron, "metal");
      b.rod(x, 0, z, x, 0.73, z, 0.17, iron, "metal");
      b.box(x, 3.8, z, 0.38, 0.56, 0.38, "#ffdb8f", "glow");
      for (const y of [3.52, 4.1]) b.box(x, y, z, 0.52, 0.08, 0.52, iron, "metal");
      for (const a of [-0.19, 0.19]) for (const d of [-0.19, 0.19]) b.box(x + a, 3.8, z + d, 0.034, 0.58, 0.034, iron, "metal");
      b.ball(x, 4.2, z, 0.31, 0.18, 0.31, iron, "metal");
      if (i % 2 === 0) b.light(x, 3.42, z, amber, 52, 12);
      b.box(x, 0.33, z + 1.44, 0.81, 0.54, 0.81, "#744a36", "wood");
      b.ball(x, 0.93, z + 1.44, 0.56, 0.61, 0.56, "#455c30", "grass");
    }
    for (const x of [-9, 0, 9]) townhouse(b, x, s > 0 ? 38 : -50, s > 0 ? Math.PI : 0, 5 + x / 9);
  }
  serviceCovers(b, -1.7, 24, -41, 0.016);
}
