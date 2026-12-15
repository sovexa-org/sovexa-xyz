import type { Builder } from "./builder";
import { leafDrifts, serviceCovers } from "./pavement";

const iron = "#263538";
const chalk = "#e9dec7";
const stone = "#8b867c";
const wood = "#503830";
const water = -0.55;
const half = Math.PI / 2;

function frontage(b: Builder, x: number, z: number, w: number, i: number, bergen: boolean): void {
  // Local depth grows towards the harbour from either bank.
  const side = Math.sign(x);
  const at = (depth: number) => x - side * depth;
  const close = side > 0;
  const palette = bergen
    ? ["#8c392a", "#e7d7b4", "#b14a34", "#cea050", "#6c342b", "#ae713e"]
    : ["#562f27", "#874b3b", "#382e2d", "#654037", "#483934", "#955849"];
  const paint = palette[(i + (close ? 0 : 2)) % palette.length];
  const trim = bergen && i % 3 === 1 ? "#784139" : chalk;
  const surface = bergen ? "wood" : "brick";
  const floors = bergen ? 3 : b.rand() < 0.55 ? 4 : 3;
  const storey = (bergen ? 2.76 : 3.28) + b.rand() * 0.28;
  const h = floors * storey;
  const rise = w * (bergen ? 0.49 : 0.61);
  const roof = bergen ? "#563e34" : "#81493a";
  b.box(at(-6), h / 2, z, 12, h, w, paint, surface);
  b.box(at(0.045), 0.21, z, 0.11, 0.42, w, "#4e4540", "stone");
  b.gable(at(-6), h, z, w, rise, 12, paint, surface, half);
  for (const s of [-1, 1]) {
    const slope = -s * Math.atan2(rise, w / 2);
    const len = Math.hypot(w / 2, rise);
    b.box(at(-6), h + rise / 2 + 0.055, z + s * w / 4, 12.2, 0.13, len + 0.12, roof, "roof", 0, -slope);
    if (bergen) {
      b.box(at(0.17), h + rise / 2, z + s * w / 4, 0.24, 0.19, len + 0.3, trim, "wood", 0, -slope);
      b.box(at(0.055), h / 2, z + s * (w / 2 - 0.1), 0.14, h, 0.2, trim, "wood");
    }
  }
  if (bergen) {
    // Overlapping weatherboard edges, following the rake to the apex.
    for (let y = 0.5; y < h + rise; y += 0.21) {
      const width = w * Math.min(1, (h + rise - y) / rise);
      b.box(at(0.013), y, z, 0.038, 0.024, width, paint, "wood");
    }
    b.box(at(0.1), h, z, 0.24, 0.14, w, trim, "wood");
  } else {
    const steps = i % 3 === 1 ? 2 : 5;
    for (let k = 0; k < steps; k++) {
      const width = Math.max(1.6, w * (1 - k / steps));
      const y = h + k * rise / steps;
      b.box(at(0.11), y + rise / steps / 2, z, 0.28, rise / steps, width, paint, "brick");
      b.box(at(0.12), y + rise / steps, z, 0.38, 0.12, width, trim, "stone");
    }
    b.box(at(0.1), h, z, 0.4, 0.24, w, trim, "stone");
    b.box(at(0.82), h + rise - 0.42, z, 1.3, 0.19, 0.16, wood, "wood");
    b.rod(at(1.34), h + rise - 0.46, z, at(1.34), h + rise - 0.85, z, 0.035, iron, "metal");
    b.box(at(-4), h + rise, z + 0.88, 0.72, 2, 0.57, paint, "brick");
    b.box(at(-4), h + rise + 1, z + 0.88, 0.83, 0.13, 0.68, stone, "stone");
  }
  const sash = (y: number, p: number, width: number, height: number, d: number) => {
    const lit = b.rand() < 0.28;
    b.box(at(d), y, p, 0.09, height + 0.21, width + 0.19, trim, "wood");
    b.box(at(d + 0.057), y, p, 0.035, height, width, lit ? "#ffbf77" : "#32424a", lit ? "glow" : "glass");
    b.box(at(d + 0.1), y, p, 0.06, 0.07, width, trim);
    b.box(at(d + 0.1), y, p, 0.06, height, 0.052, trim);
    if (close) {
      b.box(at(d + 0.06), y - height / 2 - 0.08, p, 0.28, 0.09, width + 0.28, trim, "stone");
      for (const s of [-1, 1]) b.box(at(d + 0.084), y + s * height / 4, p, 0.025, 0.026, width, trim);
      if (y < 6 && Math.sin(8 * p + 3 * i) > 0.16) {
        const sill = y - height / 2;
        b.box(at(d + 0.24), sill + 0.04, p, 0.24, 0.18, width, "#73523c", "wood");
        for (const s of [-1, 1]) {
          const end = p + s * width * 0.36;
          b.box(at(d + 0.24), sill - 0.065, end, 0.29, 0.025, 0.038, iron, "metal");
          b.box(at(d + 0.377), sill + 0.04, end, 0.025, 0.2, 0.038, iron, "metal");
        }
        for (let k = 0; k < 7; k++) {
          const t = p + (k - 3) * width / 7;
          b.ball(at(d + 0.25), sill + 0.17, t, 0.16, 0.18, 0.22, "#436635", "grass");
          for (let j = 0; j < 4; j++) {
            b.ball(at(d + 0.36 + 0.05 * Math.sin(j + t)), sill + 0.23 + 0.055 * Math.cos(k + j * 3),
              t + 0.045 * (j - 1.5), 0.026, 0.034, 0.028, i % 2 ? "#db5555" : "#f5ddd1");
          }
        }
      }
    }
  };
  sash(h + rise * 0.32, z, 0.95, 1.18, bergen ? 0.09 : 0.32);
  const bays = bergen ? 4 : 3;
  for (let level = 0; level < floors; level++) {
    for (let j = 0; j < bays; j++) {
      const p = z + (j - (bays - 1) / 2) * w / bays;
      if (!level && j === (bergen ? 1 : 0)) {
        const step = bergen ? 0.08 : 0.48;
        b.box(at(0.09), step + 1.18, p, 0.2, 2.36, 1.37, trim, "wood");
        b.box(at(0.2), step + 1.12, p, 0.07, 2.24, 1.12, iron, "wood");
        b.box(at(0.25), step + 1.61, p, 0.05, 0.89, 0.87, "#693d28", "glass");
        b.ball(at(0.3), step + 1, p + 0.4, 0.052, 0.052, 0.052, "#b89d6c", "metal");
        for (const s of [-1,1]) {
          b.box(at(.245),step+.53,p+.242*s,.048,.67,.4,trim,"wood");
          b.box(at(.274),step+.53,p+.242*s,.022,.61,.34,iron,"wood");
        }
        b.box(at(.261),step+1.02,p,.045,.085,.36,"#917245","metal");
        b.box(at(.287),step+1.02,p,.008,.032,.29,iron);
        if (close) {
          b.sign(at(.18),step+1.64,p+.83,.28,.18,String(12+i*2),iron,chalk,-half);
          b.box(at(.33),step+2.54,p,.53,.06,.06,iron,"metal");
          b.box(at(.53),step+2.39,p,.19,.26,.22,"#ffce83","glow");
          for (const dy of [-.145,.145]) b.box(at(.53),step+2.39+dy,p,.25,.035,.28,iron,"metal");
        }
        for (let k = 0; k < (bergen ? 1 : 3); k++) {
          const height = step - k * 0.16;
          b.box(at(0.42 + k * 0.3), height / 2, p, 0.47, height, 1.48, stone, "stone");
        }
      } else {
        sash((level + 0.52) * storey, p, w / bays * 0.59, level ? storey * 0.52 : 1.77, 0.086);
      }
    }
  }
  if (!close) return;
  const drain = z + w / 2 - 0.13;
  b.rod(at(0.2), 0.19, drain, at(0.2), h, drain, 0.066, iron, "metal");
  for (let y=.36;y<h;y+=1.78) b.rod(at(.2),y,drain,at(.2),y+.045,drain,.081,stone,"metal");
  b.rod(at(0.2), 0.19, drain, at(0.41), 0.08, drain, 0.06, iron, "metal");
  const names = bergen ? ["ULL", "KAFFE", "VERKSTED", "BØKER", "GALLERI", "FISK"] : ["BOEKEN", "KOFFIE", "BLOEMEN", "BAKKERIJ"];
  if (bergen || i % 3 === 0) {
    b.sign(at(0.28), storey, z, w * 0.61, 0.52, names[i % names.length], bergen ? wood : iron, chalk, -half);
    if (i % names.length === 1) {
      const p = z + w * 0.33;
      b.box(at(0.66), storey + 0.12, p, 1.34, 0.066, 0.06, iron, "metal");
      for (const d of [0.48, 1.12]) b.rod(at(d), storey - 0.12, p, at(d), storey + 0.12, p, 0.016, iron);
      b.box(at(0.8), storey - 0.4, p, 1, 0.6, 0.1, iron, "metal");
      for (const dir of [-1, 1]) {
        b.sign(at(0.8), storey - 0.4, p + dir * 0.055, 0.97, 0.57, bergen ? "Friele" : "Douwe Egberts",
          bergen ? "#64211c" : "#9e1d22", "#ffebc3", dir > 0 ? 0 : Math.PI, bergen ? "KAFFE  ·  BERGEN" : "KOFFIE  ·  1753");
      }
    }
  }
}

function boat(b: Builder, x: number, z: number, mast: boolean): void {
  const hull = mast ? chalk : "#263c46";
  b.box(x, water + 0.21, z, 2.3, 0.65, 6.75, hull, "paint");
  b.ball(x, water + 0.27, z - 3.3, 1.15, 0.27, 1.62, hull);
  b.box(x, water + 0.56, z, 2.34, 0.1, 6.78, wood, "wood");
  b.box(x, water + 1, z + 0.63, 1.78, 0.82, 3.46, chalk, "wood");
  b.box(x, water + 1.45, z + 0.63, 1.94, 0.11, 3.58, "#944133", "metal");
  for (const s of [-1, 1]) {
    for (let j = 0; j < 4; j++) {
      b.box(x + s * 0.9, water + 1.09, z - 0.55 + j * 0.79, 0.05, 0.43, 0.63, "#253944", "glass");
      b.ball(x + s * 1.18, water + 0.4, z - 2.6 + j * 1.71, 0.12, 0.32, 0.12, iron);
    }
  }
  if (mast) {
    b.rod(x, 0, z - 1.68, x, 8.2, z - 1.68, 0.053, chalk, "metal");
    for (const p of [-4, 3]) b.rod(x, 8, z - 1.68, x, 0.04, z + p, 0.015, iron, "metal");
  }
}

function quay(b: Builder, bergen: boolean): void {
  const bank = bergen ? -46 : -16;
  b.box(0.5, -0.55, -7, 9, 1.1, 92, bergen ? "#978675" : "#74645a", "stone");
  // A band of edging stones beside the drainage channel, with iron sumps.
  for (let j = -51; j < 38; j++) {
    for (const x of [-3.39, 3.61]) {
      b.box(x,.006,j+.5,.42,.018,.987,j%3 ? "#827b6e" : "#756d62","stone");
      if (j%7===0) {
        b.box(x,.02,j+.48,.29,.02,.48,"#24272a","metal");
        for (let k=-4;k<=4;k++) b.box(x,.034,j+.48+.048*k,.29,.013,.021,"#727474","metal");
      }
    }
  }
  b.box((bank - 4) / 2, water - 0.06, -7, -4 - bank, 0.12, 92, bergen ? "#315669" : "#425d5d", "water");
  b.box(bank - 3, -0.58, -7, 6, 1.16, 92, stone, "stone");
  for (let z = -52; z < 38; z++) {
    b.box(-3.82, 0.035, z + 0.5, 0.36, 0.08, 0.988, stone, "stone");
    if (z % 4 === 0) {
      b.rod(-3.78, 0.06, z, -3.78, 0.41, z, 0.106, iron, "metal");
      b.rod(-3.78, 0.4, z, -3.78, 0.46, z, 0.157, iron, "metal");
    }
  }
  for (let i = 0; i < 6; i++) {
    const z = 20 - i * 12;
    const x = -2.81;
    b.rod(x, 0, z, x, 3.45, z, 0.065, iron, "metal");
    b.rod(x, 0, z, x, 0.54, z, 0.135, iron, "metal");
    b.box(x, 3.68, z, 0.32, 0.48, 0.32, "#ffbd75", "glow");
    for (const s of [-1, 1]) {
      b.box(x, 3.68 + s * 0.26, z, 0.48, 0.055, 0.48, iron, "metal");
      for (const t of [-1, 1]) b.rod(x + s * 0.165, 3.43, z + t * 0.165, x + s * 0.165, 3.92, z + t * 0.165, 0.017, iron, "metal");
    }
    b.light(x, 3.32, z, "#ffc387", 32, 9);
    if (!bergen) b.tree(-2.93, z - 6, 7.5 + b.rand() * 3);
    if (i % 2 === 0 || bergen) {
      const p = z - 5;
      boat(b, -5.67, p, bergen && i % 2 === 0);
      b.rod(-4.53, 0.06, p - 2.75, -3.78, 0.33, z - 8, 0.027, wood);
      b.rod(-4.53, 0.06, p + 2.75, -3.78, 0.33, z, 0.027, wood);
    }
  }
  for (let z = -52, i = 0; z < 38; i++) {
    const width = (bergen ? 7 : 5.6) + b.rand() * 1.43;
    frontage(b, 4.64 + b.rand() * 0.24, z + width / 2, width - 0.03, i, bergen);
    z += width + (bergen && i % 2 === 1 ? 1.7 : 0);
  }
  b.box(0, -0.58, -57, 104, 1.16, 8, stone, "stone");
  for (let i = 0; i < 9; i++) {
    const x = -30 + i * 7;
    const h = 7 + 7 * b.rand();
    b.box(x, h / 2, -58, 6.8, h, 6, i % 2 ? "#a88f73" : "#774a38", bergen ? "wood" : "brick");
    b.gable(x, h, -58, 6.8, 3, 6, "#503831", "roof");
    for (let y = 2; y < h - 1; y += 3) {
      for (const dx of [-2, 0, 2]) b.box(x + dx, y, -54.9, 1.12, 1.63, 0.21, b.rand() < 0.17 ? "#f3b678" : iron, "glass");
    }
  }
}

function cycle(b: Builder, x: number, z: number, frame: string): void {
  for (const hub of [-0.54, 0.54]) {
    const cz = z + hub;
    const radius = 0.338;
    for (let i = 0; i < 18; i++) {
      const a = Math.PI * i / 9, next = a + Math.PI / 9;
      const y = 0.36 + radius * Math.sin(a), p = cz + radius * Math.cos(a);
      b.rod(x, y, p, x, 0.36 + radius * Math.sin(next), cz + radius * Math.cos(next), 0.023, "#161819");
      if (!(i % 2)) b.rod(x, y, p, x, 0.36, cz, 0.005, stone, "metal");
    }
  }
  const members = [
    [-0.54, 0.36, -0.39, 1.09], [-0.41, 0.84, 0.17, 0.86],
    [-0.41, 0.84, 0.06, 0.33], [0.06, 0.33, 0.2, 0.95],
    [0.06, 0.33, 0.54, 0.36], [0.17, 0.86, 0.54, 0.36],
  ];
  for (const [p, h, q, k] of members) b.rod(x, h, z + p, x, k, z + q, 0.023, frame, "metal");
  b.rod(x - 0.28, 1.09, z - 0.39, x + 0.28, 1.09, z - 0.39, 0.02, iron, "metal");
  b.ball(x, 0.97, z + 0.2, 0.11, 0.045, 0.16, wood);
  b.rod(x, 0.33, z + 0.06, x - 0.16, 0, z + 0.2, 0.013, iron, "metal");
}

export function canal(b: Builder): void {
  quay(b, false);
  for (const z of [-32, -19, -8, 4, 16]) {
    cycle(b, -2.86, z, iron);
    if (z > -20) cycle(b, -3.37, z + 0.52, "#783129");
  }
  for (let i = 0; i < 14; i++) frontage(b, -20.2, -49 + i * 6.4, 6.37, i, false);
  for (let z = -46; z < 30; z += 10) b.tree(-17.6, z, 6 + b.rand() * 3);
  for (const z of [-41, 27]) {
    b.box(-10, -0.02, z, 12, 0.36, 4, "#695043", "brick");
    for (const s of [-1, 1]) {
      for (let x = -16; x <= -4; x += 0.48) b.rod(x, 0.14, z + 1.96 * s, x, 1.18, z + 1.96 * s, 0.029, iron, "metal");
      b.rod(-16, 1.18, z + 1.96 * s, -4, 1.18, z + 1.96 * s, 0.057, iron, "metal");
    }
  }
  leafDrifts(b, 2.96);
}

export function nordic(b: Builder): void {
  quay(b, true);
  // Slatted fish boxes set back from the bollards and the walking strip.
  for (const z of [-31, -18, -7, 5, 17]) {
    for (let stack = 0; stack < 2; stack++) {
      const p = z + stack * 0.83;
      for (let k = 0; k <= stack; k++) {
        const y = k * 0.38;
        b.box(-2.91, y + 0.03, p, 0.55, 0.06, 0.75, wood, "wood");
        for (const s of [-1, 1]) {
          for (const t of [-1, 1]) b.box(-2.91 + 0.23 * s, y + 0.2, p + t * 0.33, 0.06, 0.36, 0.06, wood, "wood");
          for (const h of [0.1, 0.21, 0.32]) {
            b.box(-2.91 + s * 0.27, y + h, p, 0.03, 0.09, 0.75, "#ae8256", "wood");
            b.box(-2.91, y + h, p + s * 0.37, 0.52, 0.09, 0.03, "#ae8256", "wood");
          }
        }
      }
    }
  }
  for (let z = -50; z < 38; z += 4) {
    const h = 4 + b.rand() * 5;
    b.box(-50, h / 2, z, 5, h, 3.9, z % 3 ? chalk : "#8d432a", "wood");
    b.gable(-50, h, z, 4, 2, 5, "#643f36", "roof", half);
    b.tree(-46.6, z, 6 + b.rand() * 5, "pine");
    b.ball(-78, -3, z, 22, 24 + 6 * b.rand(), 25, "#35473f", "grass");
  }
  serviceCovers(b, 2.48, 23, -38);
}
