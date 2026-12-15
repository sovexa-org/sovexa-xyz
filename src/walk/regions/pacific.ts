import type { Builder } from "./builder";
import { leafDrifts, serviceCovers } from "./pavement";

const cream = "#dfd3b9", iron = "#32343a", amber = "#ffd59a", zinc = "#878683";

// Coordinates on a lot run rightward along the facade and outward toward the street.
function lot(b: Builder, side: number, center: number, setback: number) {
  const yaw = -side * Math.PI / 2;
  const x = (out: number) => side * (setback - out);
  const z = (u: number) => center + side * u;
  function slab(u: number, y: number, out: number, width: number, height: number, depth: number, color: string, surface?: Parameters<Builder["box"]>[7]) {
    b.box(x(out), y, z(u), depth, height, width, color, surface);
  }
  function label(u: number, y: number, out: number, width: number, height: number, text: string, bg: string, fg: string) {
    b.sign(x(out), y, z(u), width, height, text, bg, fg, yaw);
  }
  return { slab, label, x, z };
}

function carriageway(b: Builder, edge: number) {
  b.box(0, -0.05, -8, edge * 2, 0.1, 90, "#505056", "road");
  for (const s of [-1, 1]) {
    b.box(s * (edge + 0.08), 0.04, -8, 0.16, 0.16, 90, "#aaa498", "stone");
    for (let z = -42; z <= 30; z += 12) {
      b.box(s * (edge - 0.22), 0.005, z, 0.4, 0.015, 0.6, iron, "metal");
      for (let k = -3; k <= 3; k++) b.box(s * (edge - 0.22), 0.018, z + k * 0.076, 0.38, 0.018, 0.027, zinc, "metal");
    }
  }
}

const shops = [
  ["金華茶餐廳", "#a72826", "#fff2c8"], ["永安藥房", "#174c42", "#fbeca8"],
  ["美心鮮果", "#f2cf6b", "#a32d1b"], ["新星冰室", "#225077", "#dffefd"],
  ["富記雲吞麵", "#b62718", "#ffed92"], ["文昌書局", "#f0e8cd", "#2d3d56"],
  ["明記五金", "#25454c", "#ffd67a"], ["德興餅家", "#814131", "#ffefe2"],
  ["華光眼鏡", "#355f83", "#f4efcf"], ["家樂洗衣", "#dfdfc8", "#17354c"],
  ["新發電器", "#9b1828", "#ffeaca"], ["廣源涼茶", "#216041", "#ffebac"],
];

// One branch per street. Keep Chinese lettering on the narrow blade signs.
const branches: Record<number, string[]> = {
  1: ["屈臣氏", "#007f87", "#fffaf2", "watsons"],
  5: ["商務印書館", "#174763", "#fff5da", "THE COMMERCIAL PRESS"],
  7: ["美心西餅", "#b75225", "#fff4db", "Maxim’s Cakes"],
  10: ["豐澤", "#16459a", "#fff8e8", "FORTRESS"],
};

function tenement(b: Builder, side: number, i: number) {
  const center = 26.5 - 7 * i;
  const { slab, label, x, z } = lot(b, side, center, 6.6);
  const arcade = (i + (side > 0 ? 1 : 0)) % 4 === 0;
  const floors = arcade ? 3 : 5 + Math.floor(4 * b.rand());
  const h = 4 + 3 * floors;
  const wall = ["#ad9c89", "#b7b5a5", "#92a59c", "#b59487", "#c1b092"][Math.floor(b.rand() * 5)];
  const shop = (i + (side > 0 ? 5 : 0)) % shops.length;
  const branch = side < 0 ? branches[shop] : shop === 8 ? ["眼鏡８８", "#26448b", "#fff8ec", "OPTICAL 88"] : undefined;
  const [name, bg, fg, english] = branch ?? shops[shop];
  slab(0, h / 2, -6, 7, h, 12, wall, "stone");
  slab(0, h, -5.96, 7, 0.26, 12.6, cream, "stone");
  slab(1.2, h + 0.94, -3, 2.8, 1.8, 3, zinc, "stone");
  for (const u of [-3.25, 3.25]) {
    slab(u, 2, 0.2, 0.44, 4, 0.42, cream, "stone");
    b.rod(x(0.32), 3.8, z(u), x(0.32), h, z(u), 0.061, zinc, "metal");
    if (arcade) slab(u, h / 2, 1.76, 0.36, h, 0.38, wall, "stone");
  }
  const canopy = arcade ? 1.99 : 1.45;
  slab(0, 3.93, canopy / 2, 7, 0.17, canopy, cream);
  slab(0, 3.42, canopy, 6.78, 0.89, 0.15, bg);
  label(0, 3.42, canopy + 0.09, 6.7, 0.84, english ? name + "   " + english : name, bg, fg);
  slab(0, 1.53, 0.08, 6, 2.86, 0.1, "#304247", "glass");
  // Leave a clear door to the right of the displays. Half-down metal
  // shutters and notices break up the repeated plate-glass fronts.
  slab(2.66, 1.2, 0.18, 0.055, 0.5, 0.05, cream, "metal");
  label(2.66, 1.72, 0.19, 0.47, 0.21, "營業中", "#fff3dd", "#903428");
  const shutter = shop === 9 || shop === 6;
  const drop = shutter ? 1.64 : 0.16;
  slab(-0.01, 2.96 - drop / 2, 0.73, 4.82, drop, 0.045, "#858583", "metal");
  for (let j = 0; j < drop; j += 0.083) slab(-0.01, 2.96 - j, 0.76, 4.82, 0.018, 0.03, "#575f63", "metal");
  if (shutter) label(-0.03, 2.13, 0.79, 1.05, 0.35, "午膳時間", cream, iron);
  if (shop === 2 || shop === 7) {
    for (const u of [-1.42, 0, 1.42]) {
      const fruit = shop === 2 ? (u > 0 ? "#80a338" : u < 0 ? "#d34b23" : "#ec9824") : "#c88339";
      for (let j = 0; j < 3; j++) {
        slab(u, 0.244 + 0.26 * j, 1.13, 1.31, 0.254, 0.79, "#836440", "wood");
        for (const dy of [-0.082, 0.082]) slab(u, 0.244 + 0.26 * j + dy, 1.53, 1.31, 0.042, 0.04, cream, "wood");
      }
      for (let k = -4; k <= 4; k++) for (let r = 0; r < 5; r++) {
        b.ball(x(0.84 + r * 0.14), 0.947 + 0.028 * b.rand(), z(u + k * 0.14), 0.072, 0.069, 0.074, fruit);
      }
      label(u, 0.75, 1.56, 0.48, 0.22, "$" + Math.round(18 + u * 5), "#ffef92", "#912827");
    }
  }
  for (let j = -2; j <= 2; j++) {
    slab(j * 1.18, 1.55, 0.18, 0.07, 2.86, 0.09, zinc, "metal");
    if (j === 0) continue;
    const u = j * 1.18 - Math.sign(j) * 0.59;
    slab(u, 2.51, 0.24, 1.05, 0.12, 0.12, amber, "glow");
    for (let tier = 0; tier < 3; tier++) {
      const y = 0.48 + tier * 0.55;
      slab(u, y, 0.35, 1.12, 0.055, 0.55, "#765443", "wood");
      for (let n = -2; n <= 2; n++) {
        const height = 0.16 + 0.28 * b.rand();
        const pos = u + n * 0.197;
        const body = [bg, fg, "#d58540", "#59856e"][Math.floor(4 * b.rand())];
        if (shop === 0 || shop === 3 || shop === 11) {
          b.rod(x(0.45), y + 0.03, z(pos), x(0.45), y + height, z(pos), 0.081, body);
          b.rod(x(0.45), y + height, z(pos), x(0.45), y + height + 0.06, z(pos), 0.04, cream);
        } else {
          slab(pos, y + 0.03 + height / 2, 0.38, 0.17, height, 0.24, body);
          slab(pos, y + 0.78 * height, 0.505, 0.14, 0.056, 0.012, cream);
        }
      }
      slab(u, y, 0.64, 1.12, 0.048, 0.03, zinc, "metal");
    }
  }
  for (const y of [3.03, 3.13, 3.23]) {
    const sag = 0.12 + b.rand() * 0.2;
    for (let k = 0; k < 8; k++) {
      const dropAt = (t: number) => y - sag * Math.sin(Math.PI * t / 8);
      b.rod(x(0.94), dropAt(k), z((k - 4) * 0.81), x(0.94), dropAt(k + 1), z((k - 3) * 0.81), 0.014, iron);
    }
  }
  for (let f = 0; f < floors; f++) {
    const base = 4 + 3 * f;
    slab(0, base + 2.91, arcade ? 0.97 : 0.19, 6.99, 0.18, arcade ? 2.05 : 0.46, cream);
    if (arcade) {
      slab(0, base + 0.48, 1.77, 6.6, 0.94, 0.19, wall, "stone");
      slab(0, base + 0.98, 1.77, 6.6, 0.11, 0.26, cream);
    }
    for (const u of [-2.12, 0, 2.12]) {
      const lit = b.rand() < 0.28;
      slab(u, base + 1.57, 0.06, 1.93, 1.76, 0.14, iron, "metal");
      slab(u, base + 1.57, 0.14, 1.79, 1.62, 0.04, lit ? (b.rand() < 0.5 ? amber : "#bbd6cc") : "#42515a", lit ? "glow" : "glass");
      for (const k of [-0.31, 0.31]) slab(u + k, base + 1.57, 0.18, 0.041, 1.7, 0.05, zinc, "metal");
      slab(u, base + 1.97, 0.18, 1.86, 0.041, 0.05, zinc, "metal");
      if (!arcade && b.rand() < 0.6) {
        slab(u - 0.39, base + 0.55, 0.34, 0.91, 0.56, 0.65, "#b9ae98", "metal");
        for (let j = -2; j <= 2; j++) slab(u - 0.39, base + 0.55 + j * 0.075, 0.674, 0.74, 0.032, 0.03, iron);
      }
    }
  }
  if (shop === 3) {
    slab(-2.74, 2.17, 0.34, 1.1, 0.48, 0.1, zinc, "metal");
    b.sign(x(0.397), 2.17, z(-2.74), 1.06, 0.45, "維他奶", "#b92124", "#ffefd9", -side * Math.PI / 2, "VITASOY");
  }
  if (i % 3 === 1) {
    const p = z(-2.43);
    for (const y of [5.2, 8.4]) slab(-2.43, y, 1.39, 0.1, 0.12, 2.78, iron, "metal");
    slab(-2.43, 6.8, 2.51, 0.22, 4.42, 1.06, bg);
    for (const dir of [-1, 1]) b.sign(x(2.51), 6.8, p + dir * 0.12, 1, 4.3, name, bg, fg, dir > 0 ? 0 : Math.PI);
  } else {
    const y = 5.3 + b.rand() * 1.8;
    const u = side * 2.5;
    for (const dy of [-0.58, 0.58]) slab(u, y + dy, 1.86, 0.1, 0.1, 3.72, iron, "metal");
    slab(u, y, 3, 0.22, 1.14, 2.7, bg);
    for (const dir of [-1, 1]) b.sign(x(3), y, z(u) + dir * 0.12, 2.68, 1.1, name, bg, fg, dir > 0 ? 0 : Math.PI, english);
  }
  if (i === 2 || i === 5 || i === 8) b.light(x(1.4), 2.8, center, side > 0 ? "#ffb378" : "#a2efff", 22, 6);
}

export function asia(b: Builder): void {
  carriageway(b, 3.55);
  for (const s of [-1, 1]) {
    b.box(s * 5.2, 0.025, -8, 3, 0.18, 90, "#898582", "stone");
    for (const d of [3.17, 3.36]) b.box(s * d, 0.006, -8, 0.085, 0.011, 90, "#e9bf3e");
    for (let i = 0; i < 11; i++) tenement(b, s, i);
    for (let z = -42; z < 30; z += 6) {
      b.box(s * 3.84, 0.66, z, 0.075, 1.1, 0.075, zinc, "metal");
      b.box(s * 3.84, 0.66, z + 2, 0.075, 1.1, 0.075, zinc, "metal");
      for (const y of [0.48, 0.84, 1.2]) b.box(s * 3.84, y, z + 1, 0.062, 0.06, 2.06, zinc, "metal");
    }
  }
  for (let z = -42; z < 32; z += 5) b.box(0, 0.006, z, 0.1, 0.01, 2.4, cream);
  for (const end of [-52, 39]) {
    const dir = end < 0 ? 1 : -1;
    for (let i = -2; i <= 2; i++) {
      const h = 18 + b.rand() * 28;
      b.box(i * 8, h / 2, end, 8, h, 10, "#918982", "stone");
      for (let y = 2; y < h - 1; y += 3) for (let x = -3; x <= 3; x += 2) {
        const lit = b.rand() < 0.2;
        b.box(i * 8 + x, y, end + dir * 5.05, 1.45, 1.45, 0.15, lit ? amber : iron, lit ? "glow" : "glass");
      }
    }
  }
  serviceCovers(b, -0.85, 16, -40);
}

function bungalow(b: Builder, side: number, i: number) {
  const center = 25 - i * 9.4;
  const setback = 12.2 + b.rand() * 0.95;
  const { slab, x, z, label } = lot(b, side, center, setback);
  const hand = b.rand() > 0.5 ? 1 : -1;
  const entry = 2.32 * hand;
  const bay = -1.18 * hand;
  const brick = ["#95553b", "#c89567", "#8d4938", "#b87e4f", "#856046"][Math.floor(b.rand() * 5)];
  const roof = ["#504844", "#51464b", "#3e4645"][i % 3];
  const trim = b.rand() < 0.5 ? "#ebe3ca" : "#ced1c2";
  const h = 4.18 + b.rand() * 0.28;
  // Elevated main floor, limestone belt course, basement lights and porch.
  slab(0, 0.55, -7, 7.7, 1.15, 14, "#94877c", "stone");
  slab(0, (h + 1) / 2, -7, 7.66, h - 1, 14, brick, "brick");
  slab(0, 1.1, 0.07, 7.84, 0.17, 0.17, trim, "stone");
  slab(0, h, -7, 8.53, 0.22, 15, trim);
  b.hip(x(-7), h + 0.1, center, 15.2, 2.28, 8.72, roof);
  slab(hand * 2.9, h + 1.4, -3.2, 0.71, 3, 0.76, brick, "brick");
  slab(hand * 2.9, h + 2.92, -3.2, 0.84, 0.15, 0.89, trim, "stone");
  if (i % 3 !== 1) {
    slab(0, h + 0.7, -1.5, 2.55, 1.16, 1.82, trim, "wood");
    b.hip(x(-1.5), h + 1.28, center, 2.2, 0.49, 2.84, roof);
    for (const u of [-0.74, 0, 0.74]) slab(u, h + 0.75, -0.55, 0.62, 0.71, 0.12, iron, "glass");
  }
  slab(bay, 1.19, 0.24, 4.28, 2.19, 0.52, brick, "brick");
  for (const k of [-1, 0, 1]) {
    const u = bay + k * 1.28;
    slab(u, 0.66, 0.52, 0.94, 0.42, 0.08, iron, "glass");
    slab(u, 0.66, 0.58, 0.04, 0.42, 0.05, trim);
    const lit = b.rand() < 0.53;
    slab(u, 2.56, 0.38, 1.29, 1.94, 0.35, trim, "wood");
    slab(u, 2.56, 0.58, 1.12, 1.76, 0.08, lit ? amber : "#354251", lit ? "glow" : "glass");
    for (const y of [2.49, 3.01]) slab(u, y, 0.64, 1.18, 0.052, 0.064, trim);
    for (const j of [-1, 0, 1]) slab(u + j * 0.29, 3.21, 0.64, 0.033, 0.43, 0.055, trim);
  }
  for (const y of [1.56, 3.57]) slab(bay, y, 0.36, 4.27, 0.13, 0.75, trim, "stone");
  slab(entry, 2.29, 0.07, 1.3, 2.27, 0.15, trim);
  slab(entry, 2.25, 0.17, 1.05, 2.13, 0.1, "#453829", "wood");
  slab(entry, 2.75, 0.24, 0.83, 0.84, 0.07, "#ffc778", "glow");
  slab(entry, 0.61, 0.65, 2.13, 1.1, 1.31, brick, "brick");
  slab(entry, 3.6, 0.7, 2.44, 0.17, 1.7, trim, "wood");
  for (let j = 0; j < 6; j++) {
    const rise = 0.175 * (6 - j);
    slab(entry, 0.11 + rise / 2, 1.46 + j * 0.31, 1.72, rise, 0.31, "#afa99b", "stone");
  }
  for (const sign of [-1, 1]) {
    const u = entry + sign * 0.91;
    slab(u, 2.29, 1.19, 0.32, 2.48, 0.31, brick, "brick");
    b.rod(x(1.28), 2.03, z(u), x(3.14), 1.02, z(u), 0.04, iron, "metal");
    b.rod(x(3.14), 0.09, z(u), x(3.14), 1.02, z(u), 0.035, iron, "metal");
    slab(sign * 3.74, h / 2, 0.14, 0.105, h, 0.11, trim, "metal");
  }
  const path = setback - 7.7 - 3.16;
  label(entry + hand * 0.91, 1.88, 1.36, 0.31, 0.15, String(3820 + i * 2 + (side > 0 ? 1 : 0)), iron, cream);
  slab(entry + hand * 0.91, 1.52, 1.44, 0.39, 0.28, 0.19, iron, "metal");
  slab(entry + hand * 0.91, 1.66, 1.44, 0.43, 0.042, 0.231, zinc, "metal");
  slab(entry, 0.06, 3.16 + path / 2, 1.48, 0.1, path, "#bbb4a4", "stone");
  for (let k = -2; k < 3; k++) {
    const r = 0.4 + 0.36 * b.rand();
    b.ball(x(1.54 + 0.18 * b.rand()), 0.09 + 0.74 * r, z(bay + k * 0.79), r, 0.83 * r, r, "#475735", "grass");
  }
}

// Keep the wheel envelopes between the curb and the walking corridor.
function parked(b: Builder, side: number, center: number, paint: string, wagon: boolean) {
  const x = side * 3.32;
  const z = (d: number) => center - side * d;
  const tyre = "#181a1f", window = "#20303b";
  const rear = wagon ? -1.66 : -1.08;
  const roof = wagon ? 1.57 : 1.42;
  b.box(x, 0.527, center, 1.72, 0.55, 4.23, paint, "metal");
  b.box(x, 0.228, center, 1.62, 0.11, 4.11, tyre);
  b.box(x, 0.83, center, 1.68, 0.12, 4.02, paint, "metal");
  b.box(x, roof, z((rear + 0.42) / 2), 1.48, 0.078, 0.42 - rear, paint, "metal");
  for (const end of [-1, 1]) {
    const top = end > 0 ? 0.42 : rear;
    const base = end > 0 ? 1.24 : -1.89;
    const dy = roof - 0.88;
    // Rotation about X sends local +Z toward -Y; increasing car depth is -side in world Z.
    b.box(x, roof - dy / 2, z((top + base) / 2), 1.53, 0.065, Math.hypot(top - base, dy), window, "glass", 0, Math.atan(-side * dy / (base - top)));
    b.box(x, 0.4, z(end * 2.11), 1.69, 0.22, 0.14, paint, "metal");
    b.box(x, 0.648, z(end * 2.12), 1.05, 0.26, 0.04, tyre);
    b.box(x, 0.614, z(end * 2.145), 0.33, 0.17, 0.02, cream);
    b.sign(x, 0.614, z(end * 2.158), 0.324, 0.159, "ILLINOIS\n" + (710 + Math.abs(center) * 2) + " LX", cream, "#17284d", end * side > 0 ? Math.PI : 0);
    b.box(x, 0.282, z(end * 2.114), 1.64, 0.064, 0.133, iron);
    b.box(x, 0.383, z(end * 2.184), 0.92, 0.128, 0.012, tyre);
    for (let j = 0; j < 4; j++) b.box(x, 0.543 + j * 0.065, z(end * 2.144), 1.015, 0.018, 0.007, zinc, "metal");
    b.box(x, 0.812, z(end * 2.125), 1.67, 0.028, 0.034, zinc, "metal");
    if (end > 0) for (const s of [-1, 1]) {
      b.rod(x + s * 0.37 - 0.27, 0.929, z(1.243), x + s * 0.37 + 0.27, 0.968, z(1.188), 0.014, tyre);
    }
    for (const a of [-1, 1]) {
      const edge = x + a * 0.76;
      b.rod(edge, 0.875, z(base), edge, roof, z(top), 0.05, paint);
      b.box(x + a * 0.663, 0.714, z(end * 2.116), 0.346, 0.144, 0.05, end > 0 ? "#c4c8ca" : "#9d211c", "glass");
      b.box(x + a * 0.799, 0.714, z(end * 2.145), 0.061, 0.119, 0.018, "#c17b26", "glass");
      b.ball(x + a * 0.633, 0.714, z(end * 2.143), 0.091, 0.055, 0.017, end > 0 ? cream : "#b81313", "glass");
      b.box(x + a * 0.671, 0.38, z(end * 2.183), 0.174, 0.063, 0.016, end > 0 ? "#56616a" : "#982422", "glass");
      const axle = z(end * 1.36);
      b.rod(edge, 0.33, axle, x + a * 0.91, 0.33, axle, 0.33, tyre, "paint");
      b.rod(x + a * 0.91, 0.33, axle, x + a * 0.921, 0.33, axle, 0.213, zinc);
      b.rod(x + a * 0.921, 0.33, axle, x + a * 0.924, 0.33, axle, 0.173, iron);
      for (let k = 0; k < 6; k++) b.box(x + a * 0.929, 0.33, axle, 0.017, 0.397, 0.028, zinc, "metal", 0, k * Math.PI / 6);
      b.box(edge, 0.763, z(end * 0.58), 0.245, 0.044, 0.185, zinc, "metal");
    }
  }
  // Layer glass across the taper, keeping the pillars outside its edges.
  for (let i = 0; i < 14; i++) {
    const t = (i + 0.5) / 14;
    const a = -1.89 + t * (1.89 + rear), c = 1.24 - 0.82 * t;
    b.box(x, 0.88 + (roof - 0.88) * t, z((a + c) / 2), 1.58 - 0.12 * t, (roof - 0.88) / 14 + 0.001, c - a, window, "glass");
  }
  for (const a of [-1, 1]) {
    b.box(x + a * 0.762, (roof + 0.88) / 2, z(-0.22), 0.078, roof - 0.88, 0.106, tyre);
    b.box(x + a * 0.861, 0.58, z(-0.22), 0.011, 0.432, 0.015, iron);
    b.box(x + a * 0.851, 0.817, center, 0.021, 0.028, 3.83, zinc, "metal");
    b.ball(x + a * 0.87, 0.95, z(0.92), 0.134, 0.078, 0.088, paint, "metal");
  }
}

export function america(b: Builder): void {
  carriageway(b, 4.4);
  parked(b, -1, 4.5, "#6f2730", false);
  parked(b, 1, -5, "#344660", true);
  parked(b, 1, -11.5, "#d2ccc0", false);
  parked(b, -1, -21, "#383a3b", true);
  parked(b, 1, -32, "#7e8587", false);
  for (const side of [-1, 1]) {
    b.box(side * 14.56, 0, -8, 20, 0.15, 90, "#677440", "grass");
    for (let z = -51; z <= 36; z += 1.5) b.box(side * 6.9, 0.065, z, 1.6, 0.1, 1.484, "#bab4a5", "stone");
    for (let i = 0; i < 8; i++) {
      bungalow(b, side, i);
      const z = 25 - i * 9.4;
      if (side === 1 && i === 3) {
        const post = z - 0.5;
        b.box(8.32, 0.81, post, 0.09, 1.62, 0.09, cream, "wood");
        b.box(8.32, 1.43, post + 0.39, 0.09, 0.09, 1.16, cream, "wood");
        for (const dz of [0.23, 0.79]) b.rod(8.32, 1.27, post + dz, 8.32, 1.43, post + dz, 0.012, iron);
        b.box(8.32, 1, post + 0.51, 0.04, 0.58, 0.85, "#123b70", "metal");
        b.sign(8.295, 1, post + 0.51, 0.81, 0.53, "RE/MAX", "#f4f1ea", "#193d80", -Math.PI / 2, "FOR SALE");
        b.box(8.29, 1.26, post + 0.51, 0.013, 0.058, 0.84, "#bb282d");
      }
      if (i % 3 !== 0) b.tree(side * 5.38, z + 2.8 * side, 7 + b.rand() * 4, "leaf");
      else {
        const x = side * 4.98;
        b.rod(x, 0, z, x, 6.34, z, 0.092, zinc, "metal");
        b.rod(x, 6.1, z, side * 3.45, 6.83, z, 0.061, zinc, "metal");
        b.ball(side * 3.4, 6.79, z, 0.47, 0.14, 0.22, amber, "glow");
        b.light(side * 3.4, 6.58, z, "#ffd7a3", 68, 13);
      }
    }
    for (let x = -20; x <= 20; x += 4) b.tree(x + b.rand(), side < 0 ? -49 : 33, 7 + b.rand() * 6, "leaf");
  }
  serviceCovers(b, 1.32, 22, -38);
  leafDrifts(b, 4.08);
}
