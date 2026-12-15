import type { Builder } from "./builder";

// Covers sit a few millimetres proud of the surrounding road. The ring and
// raised iron treads catch grazing light independently of the recess.
export function serviceCovers(b: Builder, offset: number, spacing: number, z0: number, grade = 0) {
  for (let z = z0; z <= 24; z += spacing) {
    b.ball(offset, grade - 0.013, z, 0.35, 0.022, 0.35, "#242528", "metal");
    const count = 32;
    for (let i = 0; i < count; i++) {
      const a = (i * 2 * Math.PI) / count,
        next = ((i + 1) * 2 * Math.PI) / count;
      b.rod(
        offset + 0.314 * Math.sin(a),
        grade + 0.006,
        z + 0.314 * Math.cos(a),
        offset + 0.314 * Math.sin(next),
        grade + 0.006,
        z + 0.314 * Math.cos(next),
        0.008,
        "#736659",
        "metal",
      );
    }
    for (let row = -4; row <= 4; row++) {
      for (let col = -4; col <= 4; col++) {
        const p = row * 0.06,
          q = col * 0.06;
        if (p * p + q * q > 0.075) continue;
        b.box(offset + p, grade + 0.009, z + q, 0.047, 0.005, 0.014, "#524e47", "metal", (row + col) % 2 ? 0.73 : -0.73);
      }
    }
    for (const side of [-1, 1]) b.box(offset + 0.245 * side, grade + 0.013, z, 0.041, 0.01, 0.086, "#14161a", "metal");
  }
}

// Wind traps along the edges, with a few loose leaves carried into the lane.
// Placement runs after construction so it cannot change plot or window seeds.
export function leafDrifts(b: Builder, edge: number, grade = 0) {
  for (let i = 0; i < 26; i++) {
    const z = -42 + b.rand() * 70,
      side = b.rand() < 0.5 ? 1 : -1;
    const count = 4 + b.rand() * 19;
    for (let j = 0; j < count; j++) {
      const x = side * (edge - 0.07 - Math.pow(b.rand(), 4) * (j === 0 ? edge : 0.54));
      const size = 0.022 + 0.042 * b.rand();
      const shade = ["#73512b", "#b88e4d", "#8e753a", "#716b35", "#453429"][Math.floor(5 * b.rand())];
      b.box(x, grade + 0.006, z + b.rand() * 1.6, size, 0.004, size * 1.8, shade, "wood", b.rand() * Math.PI, 0.08, 0.075);
    }
  }
}
