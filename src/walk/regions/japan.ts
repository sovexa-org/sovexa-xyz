import type { Builder, Finish } from "./builder";
import { leafDrifts, serviceCovers } from "./pavement";

const ink = "#38251f", tile = "#45434a", copper = "#5b6155", bamboo = "#b58b54";
const shops = ["京菓子", "染工房", "和紙", "茶房", "京料理", "お香", "陶芸", "手ぬぐい"];
const cotton = ["#713231", "#38455b", "#716438", "#3f5146", "#5b3b54"];
const half = 3.8;

// Plan in 1.8 m modules. One bay always stays free of projecting lattice
// and bamboo so the entrance can lead down the length of the plot.
function house(b: Builder, side: number, z: number, bays: number, index: number, lamp: boolean) {
  const width = bays * 1.8;
  const yaw = -side * Math.PI / 2;
  const timber = ["#603b2a", "#422b23", "#713e2a", "#4b3024"][index % 4];
  const plaster = ["#e3d6b9", "#c5ac83", "#e8deca"][index % 3];
  const low = b.rand() < 0.53;
  const top = low ? 4.82 : 5.72;
  const shop = lamp || index % 4 !== 1;
  const door = index % 2 ? 0 : bays - 1;
  const cloth = cotton[index % cotton.length];
  const box = (u: number, y: number, v: number, w: number, h: number, d: number, color: string, finish: Finish = "wood", pitch = 0) =>
    b.box(side * (half - v), y, z + side * u, w, h, d, color, finish, yaw, pitch);
  const bay = (j: number) => (j + 0.5) * 1.8 - width / 2;
  box(0, top / 2, -5.19, width - 0.015, top, 9.6, timber);
  box(0, 0.16, -0.12, width, 0.32, 0.65, "#87796b", "stone");
  box(0, (top + 2.8) / 2, -0.21, width, top - 2.8, 0.4, low ? plaster : timber, low ? "stone" : "wood");
  for (let j = 0; j <= bays; j++) {
    const u = j * 1.8 - width / 2;
    box(u, 1.49, -0.12, 0.115, 2.6, 0.45, ink);
    box(u, 2.57, 0.28, 0.115, 0.16, 1.08, timber, "wood", 0.16);
    if (!low) box(u, (top + 2.8) / 2, 0, 0.095, top - 2.8, 0.16, ink);
  }
  box(0, 2.48, 0, width, 0.19, 0.21, ink);
  box(0, 2.75, 0.38, width, 0.12, 1.28, tile, "roof", 0.24);
  box(0, top - 0.07, 0.16, width, 0.19, 0.92, ink);
  b.gable(side * (half + 4.63), top, z, 10.68, 2, width, tile);
  box(0, top + 2, -4.63, width, 0.18, 0.31, "#353338", "roof");
  // Continuous runoff from the lower tiled eave to the side channel.
  box(0, 2.55, 0.98, width, 0.11, 0.13, copper, "metal");
  const pipe = -width / 2 + 0.09;
  box(pipe, 2.44, 0.54, 0.08, 0.086, 0.96, copper, "metal", 0.19);
  box(pipe, 1.19, 0.093, 0.085, 2.38, 0.08, copper, "metal");
  box(pipe, 0.08, 0.46, 0.087, 0.08, 0.77, copper, "metal", 0.08);
  for (let k = 0; k < bays * 7; k++) {
    const u = (k + 0.5) * width / (bays * 7) - width / 2;
    box(u, 2.83, 0.38, 0.078, 0.063, 1.26, "#545258", "roof", 0.24);
    box(u, top + 1.06, -1.96, 0.078, 0.068, 5.72, "#555258", "roof", 0.358);
  }

  for (let j = 0; j < bays; j++) {
    const u = bay(j);
    if (low) {
      box(u, 3.86, 0.015, 1.29, 0.86, 0.09, "#302922");
      for (let k = -4; k <= 4; k++) box(u + k * 0.15, 3.86, 0.082, 0.08, 0.92, 0.14, plaster, "stone");
      for (const a of [-1, 1]) box(u, 3.86 + a * 0.46, 0.072, 1.48, 0.097, 0.21, plaster, "stone");
    } else {
      const blinds = b.rand() < 0.42;
      const lit = !blinds && b.rand() < 0.22;
      box(u, 4.21, 0, 1.61, 1.85, 0.08, lit ? "#db9a54" : "#3e3935", lit ? "glow" : "glass");
      for (let k = -5; k <= 5; k++) box(u + k * 0.15, 4.21, 0.07, 0.04, 1.85, 0.055, timber);
      for (const y of [3.33, 3.83, 5.13]) box(u, y, 0.11, 1.79, 0.075, 0.12, ink);
      if (blinds) {
        box(u, 4.46, 0.19, 1.57, 1.59, 0.035, "#97754c");
        for (let k = 0; k < 24; k++) box(u, 3.7 + k * 0.066, 0.22, 1.55, 0.041, 0.032, bamboo);
        for (const a of [-1, 1]) box(u + a * 0.49, 4.46, 0.24, 0.027, 1.61, 0.035, ink);
      }
    }
    if (j === door) {
      box(u, 0.09, 0.26, 1.68, 0.18, 1, "#978879", "stone");
      box(u, 1.36, -0.29, 1.71, 2.21, 0.09, shop ? "#e4a253" : "#46362d", shop ? "glow" : "glass");
      for (let k = -7; k <= 7; k++) box(u + k * 0.11, 1.35, -0.21, 0.051, 2.22, 0.078, timber);
      for (const y of [0.46, 1.28, 2.26]) box(u, y, -0.16, 1.76, 0.099, 0.09, ink);
      if (!shop) continue;
      box(u, 2.28, 0.13, 1.93, 0.04, 0.048, bamboo);
      for (let k = -1; k <= 1; k++) box(u + k * 0.55, 1.89, 0.14, 0.528, 0.8, 0.029, cloth, "paint");
      b.sign(side * (half - 0.16), 1.89, z + side * u, 0.47, 0.58, shops[index % shops.length], cloth, "#eee3c8", yaw);
      const lz = z + side * (u + (door ? -1 : 1));
      const lx = side * (half - 0.72);
      b.rod(lx, 2.16, lz, lx, 2.62, lz, 0.018, ink);
      b.ball(lx, 1.91, lz, 0.228, 0.35, 0.228, index % 3 ? "#ffae59" : "#ff6540", "glow");
      // The wire binding interrupts the paper glow in silhouette.
      for (let k = -5; k <= 5; k++) {
        const dy = k * 0.053;
        const radius = 0.227 * Math.sqrt(1 - (dy / 0.35) ** 2);
        b.rod(lx, 1.906 + dy, lz, lx, 1.914 + dy, lz, radius, "#93442b", "wood");
      }
      const offset = door ? -1 : 1;
      if (index % 3 !== 2) {
        const board = u + offset * 1.22;
        for (const s of [-1, 1]) {
          box(board + s * 0.23, 0.48, 1.18, 0.042, 0.96, 0.042, timber);
          box(board + s * 0.23, 0.48, 1.03, 0.042, 0.99, 0.042, timber, "wood", 0.3);
        }
        box(board, 0.57, 1.18, 0.51, 0.72, 0.05, timber);
        const supplier = index % shops.length === 3 || index % shops.length === 4;
        b.sign(side * (half - 1.211), supplier ? 0.46 : 0.57, z + side * board, 0.44, supplier ? 0.42 : 0.65,
          shops[index % shops.length] + "\n―\n営業中", "#282b27", "#f1e7d1", yaw);
        if (supplier) {
          const tea = index % shops.length === 3;
          box(board, 0.82, 1.23, 0.48, 0.23, 0.032, timber);
          b.sign(side * (half - 1.25), 0.82, z + side * board, 0.46, 0.21,
            tea ? "福寿園" : "月桂冠", tea ? "#294432" : "#872823", "#ffecc0", yaw, tea ? "宇治茶" : "京都  伏見");
        }
      }
      for (const y of [1.59, 2.23]) b.box(lx, y, lz, 0.25, 0.08, 0.25, ink, "wood");
      if (lamp) b.light(lx - side * 0.23, 1.85, lz, "#ffae64", 28, 7);
      continue;
    }
    const lit = b.rand() < (shop ? 0.65 : 0.16);
    box(u, 1.35, -0.09, 1.71, 1.98, 0.13, lit ? "#f9b869" : "#413733", lit ? "glow" : "glass");
    for (const y of [0.55, 1.14, 2.07, 2.33]) box(u, y, 0.11, 1.76, 0.09, 0.26, timber);
    const slats = index % 2 ? 18 : 13;
    for (let k = 0; k < slats; k++) box(u - 0.83 + k * 1.66 / (slats - 1), 1.35, 0.206, k % 4 ? 0.048 : 0.077, 2.06, 0.09, timber);
    if (index % 3 === 1 || (j === 1 && index % 2 === 0)) {
      const count = 2 + (index + j) % 3;
      for (let k = 0; k < count; k++) {
        const pz = z + side * (u + (k - (count - 1) / 2) * 0.38);
        const px = side * (half - 0.53);
        const height = 0.2 + (index + k * 2) % 3 * 0.065;
        const clay = ["#854d38", "#5f6659", "#713f28"][(index + k) % 3];
        b.rod(px, 0.027, pz, px, height, pz, 0.132, clay, "paint");
        b.rod(px, height - 0.045, pz, px, height, pz, 0.157, clay, "paint");
        b.rod(px, height, pz, px, height + 0.008, pz, 0.13, ink, "stone");
        b.rod(px, height, pz, px, height * 2.4, pz, 0.015, timber, "wood");
        b.ball(px, height * 2.4, pz, 0.19, height * 1.13, 0.19, k % 2 ? "#506936" : "#657346", "grass");
      }
    } else {
      // The bowed barrier stands clear of the timber grid.
      for (let k = -6; k <= 6; k++) {
        const uz = z + side * (u + k * 0.13);
        b.rod(side * (half - 0.68), 0, uz, side * (half - 0.58), 0.46, uz, 0.032, bamboo, "wood");
        b.rod(side * (half - 0.58), 0.46, uz, side * (half - 0.25), 0.73, uz, 0.032, bamboo, "wood");
      }
      box(u, 0.42, 0.57, 1.79, 0.056, 0.067, ink);
    }
  }
}

export function machiya(b: Builder): void {
  b.box(0, -0.063, -7, 8, 0.09, 86, "#423f3a", "stone");
  for (let k = -4; k <= 4; k++) {
    for (let j = 0; j < 92; j++) {
      const tone = ["#77736e", "#827f79", "#7f7971", "#6f6f6c"][Math.floor(b.rand() * 4)];
      b.box(k * 0.68, -0.03, -49 + j * 0.92 + Math.abs(k % 2) * 0.46, 0.67, 0.06, 0.91, tone, "stone");
    }
  }
  for (const s of [-1, 1]) {
    b.box(s * 3.52, 0, -7, 0.61, 0.055, 86, "#8a8071", "stone");
    for (let j = 0; j < 90; j++) b.box(s * 3.14, -0.014, -49 + j * 0.95, 0.144, 0.025, 0.88, "#545357", "metal");
    let start = -46;
    const plots = s > 0 ? [4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4] : [3, 4, 4, 5, 3, 4, 5, 3, 4, 4, 4];
    plots.forEach((n, i) => {
      const center = start + n * 0.9;
      start += n * 1.8;
      if (i === (s > 0 ? 4 : 8)) {
        b.box(s * 8, -0.04, center, 9, 0.1, 10, "#5a6638", "grass");
        b.box(s * half, 0.89, center, 0.29, 1.78, n * 1.8, "#d7c5a5", "stone");
        b.gable(s * half, 1.78, center, 0.79, 0.19, n * 1.8, tile);
        for (const d of [-1, 1]) b.tree(s * 5.7, center + d * 1.32, d > 0 ? 7 : 5, "leaf");
      } else {
        house(b, s, center, n, i + (s > 0 ? 0 : 3), s > 0 ? [1, 5, 9].includes(i) : [2, 6, 7].includes(i));
      }
    });
    const z = s > 0 ? 34 : -48;
    b.box(0, 1.16, z, 24, 2.36, 0.5, "#d7c7ae", "stone");
    b.gable(0, 2.34, z, 1.17, 0.33, 24, tile, "roof", Math.PI / 2);
    b.box(0, 1.37, z, 3.44, 2.78, 0.79, ink, "wood");
    b.hip(0, 2.76, z, 4.9, 1.24, 2.88, tile);
    for (let i = -5; i <= 5; i++) b.tree(i * 2.1, z + s * (3 + b.rand() * 5), 6 + b.rand() * 5, i % 3 ? "leaf" : "pine");
  }
  serviceCovers(b, 0.66, 21, -37);
  leafDrifts(b, 2.92);
}
