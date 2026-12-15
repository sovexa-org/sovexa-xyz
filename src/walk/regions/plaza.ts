import type { Builder } from "./builder";
import { leafDrifts } from "./pavement";

const trim = "#939fa6",
  frame = "#374951",
  stone = "#bcb9b1";

function tower(b: Builder, x: number, z: number, floors: number, pale: boolean) {
  const h = 3.85 * floors;
  const ribs = pale ? stone : frame;
  b.box(x, h / 2, z, 24, h, 24, pale ? "#455967" : "#293b4e", "glass");
  b.box(x, h + 1.4, z, 19, 2.8, 17, frame, "metal");
  for (const s of [-1, 1]) {
    for (let i = -6; i <= 6; i++) {
      b.box(x + i * 2, h / 2, z + 12 * s, 0.14, h, 0.44, ribs, "metal");
      b.box(x + 12 * s, h / 2, z + i * 2, 0.44, h, 0.14, ribs, "metal");
    }
    for (let f = 1; f <= floors; f++) {
      const y = 3.85 * f - 0.52;
      b.box(x, y, z, 24.2, 1.05, 24.2, ribs, "metal");
      if (f <= 2) continue;
      for (let i = -5; i <= 5; i += 2) {
        if (b.rand() < 0.68) continue;
        const light = b.rand() < 0.5 ? "#f2d4a6" : "#b0c9d0";
        b.box(x + i * 2, y - 1.93, z + 12 * s, 3.87, 2.67, 0.045, light, "glow");
        b.box(x + 12 * s, y - 1.93, z - i * 2, 0.045, 2.67, 3.87, light, "glow");
      }
    }
  }
}

// A pedestrian deck folds around two retail podiums. The axis stays open
// beneath the link bridge, with the station-side garden off to the west.
export function plaza(b: Builder) {
  for (let i = -8; i <= 8; i++) {
    for (let j = -38; j <= 23; j++) {
      const tint = ["#8b8a88", "#989997", "#95928e"][Math.floor(b.rand() * 3)];
      b.box(i * 1.5, -0.07, j * 1.5, 1.49, 0.14, 1.49, tint, "stone");
    }
  }
  // Tactile guidance through the open deck. Keep it clear of benches and planting.
  for (let j = -158; j < 112; j++) {
    const z = j * 0.3;
    const warning = Math.abs(j + 63) < 2 || Math.abs(j - 16) < 2;
    b.box(-1.33, 0.002, z, 0.3, 0.005, 0.295, j % 4 ? "#bc943c" : "#c49c46");
    if (warning) {
      for (let i = -2; i <= 2; i++) {
        for (let k = -2; k <= 2; k++) {
          const x = -1.33 + i * 0.055;
          const p = z + k * 0.055;
          b.rod(x, 0.004, p, x, 0.011, p, 0.014, "#deb85b", "paint");
        }
      }
    } else {
      for (let i = 0; i < 4; i++) b.box(-1.42 + i * 0.06, 0.007, z, 0.028, 0.006, 0.27, "#dab253");
    }
  }
  for (const z of [-18.9, 4.8]) {
    b.box(-2.65, 0.075, z, 1.17, 0.15, 0.49, frame, "metal");
    b.box(-2.65, 1.14, z, 0.96, 2.14, 0.23, "#202f41", "metal");
    b.box(-2.65, 2.23, z, 0.98, 0.044, 0.25, "#d4e5ef", "glow");
    for (const s of [-1, 1]) {
      b.sign(-2.65, 1.5, z + s * 0.119, 0.88, 0.93,
        s > 0 ? "西口広場  ↑\nWEST PLAZA\n\n←  書店\n珈琲  →" : "駅方面  ↑\nSTATION\n\n←  珈琲\n書店  →",
        "#243649", "#ecf1f6", s > 0 ? 0 : Math.PI);
      b.box(-2.65, 0.92, z + s * 0.12, 0.88, 0.05, 0.02, "#db9952");
    }
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) tower(b, side * 23, -36 + i * 28, 15 + Math.floor(b.rand() * 20), (i + side) % 3 === 0);
    b.box(side * 15, 3.4, -7, 12, 6.8, 86, "#2e404c", "glass");
    b.box(side * 11, 5, -7, 9, 0.4, 86, stone, "stone");
    const tenants =
      side < 0 ? ["書店   BOOKS", "文具   PAPER", "ギャラリー"] : ["珈琲   CAFÉ", "花屋   FLOWERS", "茶房   TEA"];
    for (let z = -45; z < 35; z += 3) {
      b.box(side * 8.91, 2.48, z, 0.25, 4.96, 0.15, trim, "metal");
      b.box(side * 7.35, 4.76, z, 0.12, 0.08, 2.65, "#ffe7c5", "glow");
      const bay = z + 1.5;
      b.box(side * 8.96, 1.57, bay, 0.06, 2.98, 2.82, side < 0 ? "#ffd093" : "#ffdfba", "glow");
      b.box(side * 8.89, 2.95, bay, 0.12, 0.1, 2.9, frame, "metal");
      if (z % 9 === 0) {
        for (const s of [-1, 1]) {
          b.box(side * 8.81, 1.48, bay + s * 0.68, 0.13, 2.94, 1.31, "#526472", "glass");
          b.rod(side * 8.71, 0.85, bay + s * 0.15, side * 8.71, 1.54, bay + s * 0.15, 0.023, trim);
        }
        b.rod(side * 6.85, 0, z, side * 6.85, 4.8, z, 0.24, stone, "stone");
        const chain = z === 0;
        b.box(side * 8.82, 3.38, bay, 0.16, 0.6, 3, trim, "metal");
        b.sign(
          side * 8.73,
          3.38,
          z + 1.5,
          2.9,
          0.51,
          chain ? (side < 0 ? "紀伊國屋書店" : "DOUTOR") : tenants[((z + 45) / 9) % tenants.length],
          chain ? (side < 0 ? "#103d7a" : "#261e19") : frame,
          chain && side > 0 ? "#ffce47" : "#eae5d8",
          (-side * Math.PI) / 2,
          chain ? (side < 0 ? "BOOKS KINOKUNIYA" : "ドトールコーヒーショップ") : undefined,
        );
      } else if (side < 0) {
        for (let row = 0; row < 4; row++) {
          const y = 0.38 + row * 0.41;
          b.box(-8.7, y, bay, 0.43, 0.055, 2.65, "#79513a", "wood");
          for (let j = -11; j <= 11; j++) {
            const h = 0.2 + b.rand() * 0.15;
            b.box(
              -8.67,
              y + 0.027 + h / 2,
              bay + j * 0.11,
              0.28,
              h,
              0.1,
              ["#893927", "#e6dbc4", "#4d5e60", "#273854"][Math.floor(b.rand() * 4)],
            );
          }
        }
      } else {
        b.box(8.6, 0.41, bay, 0.62, 0.82, 2.5, "#614231", "wood");
        for (const dz of [-0.72, 0.72]) {
          b.rod(8.55, 2.05, bay + dz, 8.55, 3, bay + dz, 0.012, frame);
          b.ball(8.55, 2.02, bay + dz, 0.19, 0.15, 0.19, "#fff1cd", "glow");
          b.rod(8.56, 0.82, bay + dz, 8.56, 1.07, bay + dz, 0.13, "#946749", "stone");
          b.ball(8.56, 1.17, bay + dz, 0.23, 0.24, 0.23, "#53843c", "grass");
        }
      }
    }
    for (let i = 0; i < 6; i++) {
      const z = -39 + 12 * i + (side > 0 ? 4 : 0),
        x = side * 4.6;
      b.box(x, 0.24, z, 2.46, 0.48, 6.4, "#595957", "stone");
      b.box(x, 0.49, z, 2.12, 0.09, 6.05, "#536238", "grass");
      b.tree(x, z, 4.8 + 2 * b.rand());
      for (let j = -3; j <= 3; j++) b.ball(x + 0.35, 0.78, z + j * 0.79, 0.63, 0.42, 0.58, "#435f3a", "grass");
      for (let k = 0; k < 4; k++) b.box(x - side * (1.06 + k * 0.115), 0.5, z, 0.1, 0.09, 4.6, "#99653c", "wood");
      b.box(x, 0.22, z + 3.22, 2, 0.09, 0.05, "#fed8a2", "glow");
      if (i % 2 === 0) b.light(x - side * 1.4, 1.4, z + 3.4, "#ffbd80", 14, 8);
    }
  }
  for (const z of [-19, 26]) {
    b.box(0, 6.6, z, 22, 0.48, 4, trim, "metal");
    b.box(0, 9.7, z, 22, 0.25, 4.3, frame, "metal");
    for (const side of [-1, 1]) {
      b.box(0, 8.14, z + side * 1.94, 22, 2.7, 0.06, "#45616c", "glass");
      for (let i = -8; i <= 8; i++) b.box(i * 1.32, 8.14, z + side * 2, 0.075, 2.83, 0.15, trim, "metal");
    }
  }
  b.sign(0, 6.62, -16.96, 5.2, 0.42, "↑  西口広場   WEST PLAZA", "#132b42", "#f8fafc");
  tower(b, 3, -65, 26, true);
  tower(b, -4, 53, 16, false);
  leafDrifts(b, 3.12);
}
