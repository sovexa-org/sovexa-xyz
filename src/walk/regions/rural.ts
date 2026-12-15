import type { Builder } from "./builder";
import { leafDrifts } from "./pavement";

const cedar = "#50352a", beam = "#362722", straw = "#9e8053", stone = "#747168";

function farmhouse(b: Builder, side: number, z: number, face: number, inn: boolean) {
  const half = 3.95 + b.rand() * 0.8;
  const depth = 11 + b.rand() * 3;
  const eave = 3.1;
  const rise = half * 1.45;
  const cx = side * (face + depth / 2);
  const x = (out: number) => side * (face - out);
  b.box(cx, 0.27, z, depth, 0.58, half * 2, stone, "stone");
  b.box(cx, 1.8, z, depth, 2.6, half * 2, cedar, "wood");
  b.gable(cx, eave, z, half * 2, rise, depth, "#64432f", "wood", Math.PI / 2);

  // Dense thatch follows the rafters past the eave. Individual courses
  // vary together in depth and colour, with a bundled cap over the ridge.
  const angle = Math.atan2(rise, half);
  const run = Math.hypot(rise, half);
  const courses = 19;
  for (const dir of [-1, 1]) {
    const cover = run + 0.94;
    const pitch = dir * angle;
    const tint = ["#7f6844", "#886d47", "#89704c", "#897350", "#947951"];
    for (let j = 0; j < courses; j++) {
      const t = (j + 0.5) * cover / courses;
      const y = eave + rise + 0.29 - t * Math.sin(angle);
      const dz = dir * t * Math.cos(angle);
      const thickness = 0.56 + b.rand() * 0.065;
      b.box(cx, y, z + dz, depth + 1.55 + b.rand() * 0.09, thickness, cover / courses + 0.04,
        tint[Math.floor(b.rand() * tint.length)], "wood", 0, pitch);
    }
    b.rod(x(0.63), eave - 0.32, z + dir * (half + 0.24), x(0.63), eave + rise, z, 0.12, beam, "wood");
    b.box(cx, 0.57, z + half * dir, depth + 0.3, 0.17, 0.19, beam, "wood");
    for (let j = 0; j <= 7; j++) {
      b.box(x(-j * depth / 7), 1.83, z + dir * half, 0.14, 2.55, 0.16, beam, "wood");
      if (j === 7) continue;
      b.box(x(-(j + 0.5) * depth / 7), 1.84, z + dir * half, depth / 7 - 0.15, 1.47, 0.05, "#47413b", "glass");
    }
  }
  b.box(cx, eave + rise + 0.56, z, depth + 1.76, 0.42, 0.68, straw, "wood");
  for (let i = 0; i <= 10; i++) b.box(x(0.7 - i * (depth + 1.4) / 10), eave + rise + 0.58, z, 0.08, 0.44, 0.72, beam, "wood");

  // Gable windows ventilate the loft on both levels. Ground-floor
  // sliding screens share a vertical grid with posts and low stone plinths.
  for (let j = -8; j <= 8; j++) {
    const y = rise * (1 - Math.abs(j) / 9);
    b.box(x(0.03), eave + y / 2, z + j * half / 9, 0.08, y, 0.047, beam, "wood");
  }
  for (let level = 0; level < 3; level++) {
    const n = 3 - level;
    const y = [1.72, 4.17, 6.03][level];
    const h = [1.75, 1.19, 0.92][level];
    const width = (half - 0.29) * 2 / 7;
    for (let j = -n; j <= n; j++) {
      const dz = j * width;
      const door = level === 0 && j === 0;
      const lit = !level && (door || (j > 0) === inn);
      const pane = lit ? (door ? "#efb973" : "#d29a62") : "#393838";
      b.box(x(0.12), y, z + dz, 0.11, h + 0.22, width, beam, "wood");
      b.box(x(0.19), y, z + dz, 0.045, h, width - 0.11, pane, lit ? "glow" : "glass");
      for (const k of [-1, 0, 1]) {
        b.box(x(0.23), y, z + dz + k * width / 4, 0.04, h, 0.032, cedar, "wood");
        b.box(x(0.24), y + k * h / 4, z + dz, 0.05, 0.035, width, cedar, "wood");
      }
    }
    b.box(x(0.24), y + h / 2 + 0.12, z, 0.43, 0.13, width * (2 * n + 1) + 0.21, beam, "wood");
  }
  b.box(x(0.54), 0.4, z, 1.15, 0.13, half * 2, "#78523e", "wood");
  for (let j = -3; j <= 3; j++) b.box(x(0.94), 0.19, z + j * 1.13, 0.12, 0.4, 0.12, beam, "wood");
  b.box(x(1.33), 0.15, z, 0.57, 0.31, 1.58, stone, "stone");
  b.box(x(0.8), 2.53, z, 1.7, 0.13, half * 2 + 0.23, "#493f37", "roof", 0, 0, side * 0.18);
  b.ball(x(0.88), 2.08, z - 0.87, 0.18, 0.27, 0.18, "#ffc487", "glow");
  b.rod(x(0.88), 2.31, z - 0.87, x(0.88), 2.56, z - 0.87, 0.026, beam);
  if (inn) {
    b.box(x(1.44), 1.04, z + 1.92, 0.16, 2.07, 0.56, beam, "wood");
    b.sign(x(1.532), 1.31, z + 1.92, 0.53, 1.28, "民宿", "#453427", "#f1e0b2", -side * Math.PI / 2);
    b.box(x(1.45), 0.43, z + 1.92, 0.18, 0.31, 0.6, "#bcb4a3", "metal");
    b.sign(x(1.55), 0.43, z + 1.92, 0.57, 0.29, "飛騨牛乳", "#eee9d5", "#194177", -side * Math.PI / 2, "飛騨高山");
    b.light(x(1.23), 2, z - 0.81, "#ffa453", 11, 5);
  }
  // An approach to a house beyond the rice runs along the bund rather
  // than cutting a concrete strip through the submerged seedlings.
  const field = face > 12;
  const pathZ = field ? z + 6.15 : z;
  const bridge = face - 3.51;
  b.box(side * (2 + bridge / 2), 0.025, pathZ, bridge, 0.095, field ? 0.92 : 1.7, "#a59a7d", "stone");
  if (field) b.box(side * (face - 2), 0.026, z + 2.84, 0.95, 0.095, 5.71, "#a59a7d", "stone");
  for (let j = 0; j < 8; j++) {
    b.box(side * (2.15 + j * 0.14), 0.092, pathZ, 0.133, 0.062, field ? 1.02 : 1.86, "#866348", "wood");
  }
  for (const dz of field ? [-0.49, 0.49] : [-0.87]) {
    for (const u of [2.22, 3.03]) b.rod(side * u, 0.11, pathZ + dz, side * u, 0.78, pathZ + dz, 0.035, beam, "wood");
    b.rod(side * 2.15, 0.76, pathZ + dz, side * 3.1, 0.76, pathZ + dz, 0.034, cedar, "wood");
  }
  for (let k = 0; k < 4; k++) for (let j = 0; j < 6 - k; j++) {
    const dz = (j + 0.5 * k) * 0.19 - 3.35;
    b.rod(x(0.6), 0.56 + k * 0.17, z + dz, x(1.24 + b.rand() * 0.1), 0.56 + k * 0.17, z + dz, 0.094, "#987352", "wood");
  }
}

function ricePlot(b: Builder, side: number, z: number) {
  const cx = side * 8;
  b.box(cx, 0.042, z, 9.8, 0.045, 11, "#617663", "water");
  for (const s of [-1, 1]) {
    b.box(cx + 4.92 * s, 0.09, z, 0.28, 0.21, 11.5, "#788141", "grass");
    b.box(cx, 0.09, z + 5.53 * s, 9.8, 0.21, 0.32, "#71823b", "grass");
  }
  for (let j = -11; j <= 11; j++) for (let i = -13; i <= 13; i++) {
    const x = cx + j * 0.4 + 0.05 * b.rand();
    const dz = z + i * 0.39 + 0.07 * b.rand();
    const h = 0.16 + 0.19 * b.rand();
    for (const s of [-1, 0, 1]) {
      const length = s === 0 ? h : h * 0.76;
      b.box(x + s * length * 0.24, 0.06 + length * 0.43, dz, 0.012, length, 0.023,
        s < 0 ? "#93a347" : "#5d7d2e", "grass", 0, 0.23 * Math.sin(i + j), -s * 0.51);
    }
  }
}

export function rural(b: Builder): void {
  b.box(0, -0.06, -7, 4.3, 0.12, 92, "#897f70", "road");
  b.box(0, -0.17, -7, 110, 0.22, 135, "#626e39", "grass");
  for (const side of [-1, 1]) {
    b.box(side * 2.55, -0.037, -7, 0.75, 0.041, 92, "#537478", "water");
    for (const x of [2.16, 2.93]) b.box(side * x, 0.016, -7, 0.13, 0.12, 92, stone, "stone");
    for (let j = 0; j < 6; j++) {
      const z = 24 - j * 12.6;
      const field = (side > 0 ? 1 : 2) === j || (side > 0 ? 4 : 5) === j;
      if (field) {
        ricePlot(b, side, z);
        farmhouse(b, side, z, 15.7, false);
      } else {
        farmhouse(b, side, z, 6.5 + b.rand() * 2, j % 2 === 1);
      }
      for (let k = 0; k < 4; k++) b.tree(side * (30 + b.rand() * 4), z + k * 3, 10 + b.rand() * 12, "pine");
      if (!field) b.tree(side * 4.3, z + 4.7, 4 + b.rand() * 2, "leaf");
    }
    for (let i = 0; i < 135; i++) {
      const z = -47 + i * 0.58;
      const atBridge = Math.abs((24 - z) / 12.6 - Math.round((24 - z) / 12.6)) < 0.085;
      const atBund = Math.abs((30.15 - z) / 12.6 - Math.round((30.15 - z) / 12.6)) < 0.065;
      if (!atBridge && !atBund) b.ball(side * (3.02 + 0.1 * b.rand()), 0.036, z, 0.18, b.rand() * 0.22, 0.32, stone, "stone");
    }
    for (let i = -9; i <= 9; i++) {
      b.tree(i * 3.1, side < 0 ? -52 : 36, 9 + b.rand() * 12, i % 3 ? "pine" : "leaf");
      const h = 18 + b.rand() * 20;
      b.ball(i * 6, -8, side < 0 ? -73 : 59, 17, h, 19, "#384c40", "grass");
      b.ball(side * 56, -5, i * 6 - 8, 18, h, 19, "#405449", "grass");
    }
  }
  leafDrifts(b, 2.1);
}
