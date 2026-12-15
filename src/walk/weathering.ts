/** Procedural ageing for the street, after the way real Tokyo backstreets wear:
 * rain streaks run down from every ledge and sill, grime collects at the foot
 * of each wall, salts bloom white under ledges and along joints, iron fixings
 * bleed rust, algae creeps up the damp foot and down the shaded bands, soot
 * gathers under the eaves and around the air-conditioner units, paint and
 * plaster chip, upper floors bleach in the sun, and the ground floor keeps the
 * torn remnants of old posters and stickers.
 *
 * At mid distance: large tide-marked water stains (1-4 m), dirty runs under
 * the real sills, balcony slabs, hoods and AC units of street.ts (a run-off
 * map drawn from balconies.ts's replay of its layout), rust bleeding from the
 * laps, screws and foot of corrugated iron, and rain lying on every upward
 * face: porous ones soak dark, sealed ones only gloss. Each material takes
 * each kind of wear to its own degree (PROFILES), so nothing is a uniform haze.
 *
 * Everything keys off world position, so it needs no extra UVs and tiles of
 * one texture never repeat their dirt. One noise texture (four channels, four
 * samples), one blurred read of the wall's own colour map for its joints, and
 * a little arithmetic per fragment. */
import { CanvasTexture, ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, type MeshStandardMaterial } from "three";
import { upperFloorSurvey } from "./balconies";
import { STREET } from "./layout";

/** A seamless fractal value-noise field, normalised to zero mean and unit
 * deviation so thresholds in the shader mean the same coverage everywhere. */
function fractal(n: number, rng: () => number, octaves: number, falloff: number): Float32Array {
  const sum = new Float32Array(n * n);
  for (let o = 0; o < octaves; o++) {
    const k = 4 << o, step = n / k;
    const field = Float32Array.from({ length: k * k }, () => rng() - 0.5);
    const w = Math.pow(falloff, o);
    for (let y = 0; y < n; y++) {
      const y0 = Math.floor(y / step), y1 = (y0 + 1) % k, v = y / step - y0;
      const sv = v * v * (3 - 2 * v);
      for (let x = 0; x < n; x++) {
        const x0 = Math.floor(x / step), x1 = (x0 + 1) % k, u = x / step - x0;
        const su = u * u * (3 - 2 * u);
        const a = field[y0 * k + x0] + (field[y0 * k + x1] - field[y0 * k + x0]) * su;
        const b = field[y1 * k + x0] + (field[y1 * k + x1] - field[y1 * k + x0]) * su;
        sum[y * n + x] += w * (a + (b - a) * sv);
      }
    }
  }
  return normalise(sum);
}

function normalise(a: Float32Array): Float32Array {
  let mean = 0;
  for (const v of a) mean += v;
  mean /= a.length;
  let dev = 0;
  for (const v of a) dev += (v - mean) * (v - mean);
  dev = Math.sqrt(dev / a.length) || 1;
  return a.map((v) => (v - mean) / dev);
}

/** Pack a unit-deviation field into a byte around 0.5 (sd 0.16). */
const byte = (v: number) => Math.max(0, Math.min(255, Math.round(255 * (0.5 + 0.16 * v))));

/** R: value noise. G: a vertically smeared copy, for streaks.
 * B: an independent noise field, so one sample yields two uncorrelated
 * values. A: a third, finer and harsher field for torn and chipped edges. */
function noiseTexture(): DataTexture {
  const n = 256;
  let seed = 4242;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const r = fractal(n, rng, 6, 0.6);
  const b = fractal(n, rng, 6, 0.6);
  const a = fractal(n, rng, 6, 0.85);
  // Streaks: integrate down each column so marks run vertically. Two passes
  // round the wrap, so the top of the tile already carries the run from the
  // bottom and there is no seam.
  const g = new Float32Array(n * n);
  for (let x = 0; x < n; x++) {
    let run = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < n; y++) {
        run = run * 0.93 + r[y * n + x] * 0.07;
        if (pass) g[y * n + x] = run;
      }
    }
  }
  const gn = normalise(g);
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    data[i * 4] = byte(r[i]);
    data[i * 4 + 1] = byte(gn[i]);
    data[i * 4 + 2] = byte(b[i]);
    data[i * 4 + 3] = byte(a[i]);
  }
  const tex = new DataTexture(data, n, n);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

let shared: DataTexture | null = null;
export function grimeNoise(): DataTexture {
  return (shared ??= noiseTexture());
}

/* Run-off map: where water actually leaves the facade. street.ts's windows,
 * balcony slabs and AC units (replayed by balconies.ts upperFloorSurvey) each
 * shed a dirty run down the wall below them, drawn once into a small canvas
 * laid over both lane facades (u along z, v up the wall; the -x side in the
 * lower half, the +x side in the upper). R: dirt runs, G: rust bleed,
 * B: soot round the AC units. The shader breaks the runs into fibres. */
const RUN_Z0 = STREET.minZ;
const RUN_ZS = STREET.maxZ - STREET.minZ;
/** Wall height covered, metres; one row of padding keeps the halves apart. */
const RUN_H = 17;
const RUN_PX_M = 22;
let runShared: CanvasTexture | null = null;
function runoffMap(): CanvasTexture {
  if (runShared) return runShared;
  const W = Math.round(RUN_ZS * RUN_PX_M), H = Math.round(RUN_H * RUN_PX_M);
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H * 2 + 2;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.globalCompositeOperation = "lighter";
  // Deterministic jitter from the source position, no shared random stream.
  const jit = (a: number, b: number) => {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  for (const site of upperFloorSurvey()) {
    const s = site.lot.side;
    // Lot frame x -> world z (street.ts turns each lot group by -side * 90 degrees).
    const toZ = (x: number) => site.zc + s * x;
    const row = s < 0 ? H : H * 2 + 2; // canvas row of y = 0 for this side
    const px = (z: number) => ((z - RUN_Z0) / RUN_ZS) * W;
    const py = (y: number) => row - y * RUN_PX_M;
    /** A run from (z, y) downward: width w0 widening to w1 over len metres. */
    const run = (ch: "r" | "g" | "b", z: number, y: number, w0: number, w1: number, len: number, a: number) => {
      const col = ch === "r" ? "255,0,0" : ch === "g" ? "0,255,0" : "0,0,255";
      const g = ctx.createLinearGradient(0, py(y), 0, py(Math.max(0, y - len)));
      g.addColorStop(0, `rgba(${col},${a})`);
      g.addColorStop(0.25, `rgba(${col},${a * 0.7})`);
      g.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = g;
      const x0 = px(z), y0 = py(y), y1 = py(Math.max(0, y - len));
      const hw0 = (w0 / 2) * (W / RUN_ZS), hw1 = (w1 / 2) * (W / RUN_ZS);
      ctx.beginPath();
      ctx.moveTo(x0 - hw0, y0);
      ctx.lineTo(x0 + hw0, y0);
      ctx.lineTo(x0 + hw1, y1);
      ctx.lineTo(x0 - hw1, y1);
      ctx.closePath();
      ctx.fill();
    };
    for (const w of site.windows) {
      const z = toZ(w.x), j = jit(z, w.y);
      if (!w.balc) {
        // The sill sheds at its ends, hardest where its lip has no drip groove,
        // and a fainter apron under its whole width.
        const sy = w.y - w.h / 2 - 0.07, half = w.w / 2 + 0.17;
        const len = 1.1 + 1.3 * j;
        run("r", z - half, sy, 0.07, 0.22, len, 0.55 + 0.3 * jit(j, 1));
        run("r", z + half, sy, 0.07, 0.22, len * (0.7 + 0.5 * jit(j, 2)), 0.55 + 0.3 * jit(j, 3));
        run("r", z, sy, w.w + 0.3, w.w + 0.5, 0.5 + 0.9 * jit(j, 4), 0.22);
        // A hood drips onto the surround at its ends.
        if (w.hood) {
          const hy = w.y + w.h / 2 + 0.18;
          run("r", z - w.w / 2 - 0.2, hy, 0.05, 0.12, 0.9, 0.35);
          run("r", z + w.w / 2 + 0.2, hy, 0.05, 0.12, 0.9, 0.35);
        }
        // Grille fixings bleed rust below the sill.
        if (w.grille) for (const e of [-1, 1]) run("g", z + e * (w.w / 2 - 0.05), sy, 0.03, 0.08, 0.6 + 0.6 * jit(j, 5 + e), 0.45);
      }
      if (w.ac) {
        const az = toZ(w.ac.x), ay = w.ac.y;
        // Soot and grease round the unit, heaviest above it where warm air rises.
        run("b", az, ay + 0.85, 0.75, 0.95, 1.0, 0.55);
        // Condensate from the drain at one corner, and rust from the bracket bolts.
        const corner = jit(az, 7) < 0.5 ? -0.2 : 0.2;
        run("r", az + corner * s, ay - 0.02, 0.04, 0.16, 1.6 + 1.2 * jit(az, 8), 0.75);
        if (!w.balc) for (const e of [-0.24, 0.24]) run("g", az + e, ay - 0.05, 0.03, 0.09, 0.9 + 0.7 * jit(az, 9 + e), 0.6);
      }
    }
    // Balcony slabs: water leaves at the slab ends where they meet the wall.
    for (const b of site.balconies) {
      for (const e of [-1, 1]) {
        const z = toZ(e * (b.w / 2 - 0.04)), j = jit(z, b.y0);
        run("r", z, b.y0, 0.1, 0.3, 1.5 + 1.2 * j, 0.6);
        run("g", z + 0.12 * e * s, b.y0, 0.03, 0.08, 0.8 + 0.6 * j, 0.35);
      }
    }
    // The parapet coping sheds down the whole top of the facade.
    const top = site.lot.floors * 3 + 0.5;
    for (let x = -site.L / 2 + 0.3; x < site.L / 2 - 0.2; x += 0.45 + 0.5 * jit(x, top)) {
      const z = toZ(x), j = jit(z, top);
      run("r", z, top, 0.05 + 0.08 * j, 0.15 + 0.15 * j, 0.6 + 2.2 * jit(j, 11), 0.25 + 0.3 * jit(j, 12));
    }
  }
  const t = new CanvasTexture(c);
  t.colorSpace = NoColorSpace;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  return (runShared = t);
}

export type WallKind = "plaster" | "tiles" | "cedar" | "iron" | "concrete";

export interface Weather {
  /** Height of each floor line, where ledges shed water. */
  floor: number;
  /** 0..1, how heavily this surface is stained. */
  amount: number;
  /** What the wall is made of, which decides how it ages. Inferred from the
   * material (its colour map, metalness, colour and roughness) if omitted. */
  kind?: WallKind;
}

/** How each kind of wall takes each kind of ageing, 0..1 (rust may exceed 1),
 * and what shows through where its finish has chipped. Substrates are
 * multipliers on the wall's own brightness, so exposure stays coherent. */
interface Profile {
  salt: number;
  rust: number;
  corrode: number;
  growth: number;
  soot: number;
  wear: number;
  poster: number;
  fade: number;
  /** Large water stains (1-4 m) and the dirt runs under sills, slabs and AC units. */
  stain: number;
  runoff: number;
  /** Tint a stain multiplies in: brown tide marks on render, rust on iron. */
  stainTint: [number, number, number];
  /** Rain on the tops of sills and ledges (Lagarde): porous faces darken to
   * this albedo multiplier, sealed ones barely darken; both gloss to wetRough. */
  wetDark: number;
  wetRough: number;
  dark: [number, number, number];
  light: [number, number, number];
  /** How much the joints and pores found in the colour map (grout, plank
   * gaps) shut out the indirect light, 0..1. */
  cavityAO: number;
  /** Corrugated sheet: the ridge profile fitted to the normal map occludes
   * the troughs, sheets differ in age, and wet paint glints along the ridges
   * while rust stays dull. 0 or 1. */
  ridge: number;
}

const PROFILES: Record<WallKind, Profile> = {
  // Painted render: chips to grey cement or to white putty, takes posters.
  plaster: { salt: 0.45, rust: 0.8, corrode: 0, growth: 0.8, soot: 0.85, wear: 1, poster: 1, fade: 0.8, stain: 1, runoff: 1, stainTint: [0.66, 0.6, 0.5], wetDark: 0.6, wetRough: 0.24, dark: [0.62, 0.6, 0.56], light: [1.32, 1.3, 1.22], cavityAO: 0.35, ridge: 0 },
  // Glazed tiles: salts weep out of the grout; a lost tile shows the mortar bed.
  tiles: { salt: 0.5, rust: 0.7, corrode: 0, growth: 0.6, soot: 0.7, wear: 0.35, poster: 0, fade: 0.3, stain: 0.3, runoff: 0.6, stainTint: [0.8, 0.78, 0.74], wetDark: 0.88, wetRough: 0.1, dark: [0.7, 0.7, 0.68], light: [1.25, 1.2, 1.1], cavityAO: 0.4, ridge: 0 },
  // Cedar: silvers in the sun, rots dark at the foot, splinters pale.
  cedar: { salt: 0, rust: 0.55, corrode: 0, growth: 0.9, soot: 0.6, wear: 0.3, poster: 0, fade: 1, stain: 0.7, runoff: 0.6, stainTint: [0.62, 0.55, 0.5], wetDark: 0.62, wetRough: 0.3, dark: [0.45, 0.36, 0.3], light: [1.35, 1.15, 0.95], cavityAO: 0.45, ridge: 0 },
  // Corrugated iron: paint flakes to rust or to dull galvanising.
  iron: { salt: 0, rust: 1.3, corrode: 1, growth: 0.4, soot: 0.6, wear: 0.9, poster: 0, fade: 0.7, stain: 0.6, runoff: 0.45, stainTint: [0.86, 0.6, 0.42], wetDark: 0.9, wetRough: 0.14, dark: [0.95, 0.5, 0.26], light: [1.05, 1.05, 1.08], cavityAO: 0.3, ridge: 1 },
  // Bare concrete: salts, algae and soot all take hold; spalls are shallow.
  concrete: { salt: 1, rust: 0.9, corrode: 0, growth: 1, soot: 1, wear: 0.25, poster: 1, fade: 0.3, stain: 0.9, runoff: 1, stainTint: [0.68, 0.66, 0.62], wetDark: 0.58, wetRough: 0.22, dark: [0.72, 0.71, 0.68], light: [1.15, 1.14, 1.1], cavityAO: 0.35, ridge: 0 },
};

/** Best guess at what a wall is made of when the caller does not say. */
function inferKind(m: MeshStandardMaterial): WallKind {
  const src = String((m.map?.image as { src?: unknown } | null | undefined)?.src ?? "").toLowerCase();
  if (src.includes("tile")) return "tiles";
  if (src.includes("cedar") || src.includes("plank") || src.includes("wood")) return "cedar";
  if (src.includes("iron") || src.includes("metal")) return "iron";
  if (m.metalness >= 0.3) return "iron";
  const c = m.color;
  if (c.r > c.b * 1.6 && c.r > 0.08 && c.r < 0.6) return "cedar";
  // Facade render is set fully rough; the concrete plinths and walls a touch less.
  if (m.roughness < 0.95) return "concrete";
  return "plaster";
}

const f = (v: number) => v.toFixed(3);
const v3 = (v: [number, number, number]) => `vec3(${v.map(f).join(", ")})`;

function constants(p: Profile): string {
  return `
const float K_SALT = ${f(p.salt)};
const float K_RUST = ${f(p.rust)};
const float K_CORRODE = ${f(p.corrode)};
const float K_GROWTH = ${f(p.growth)};
const float K_SOOT = ${f(p.soot)};
const float K_WEAR = ${f(p.wear)};
const float K_POSTER = ${f(p.poster)};
const float K_FADE = ${f(p.fade)};
const float K_STAIN = ${f(p.stain)};
const float K_RUNOFF = ${f(p.runoff)};
const vec3 K_STAIN_TINT = ${v3(p.stainTint)};
const float K_WET_DARK = ${f(p.wetDark)};
const float K_WET_ROUGH = ${f(p.wetRough)};
const vec3 K_DARK = ${v3(p.dark)};
const vec3 K_LIGHT = ${v3(p.light)};
const float K_CAVITY_AO = ${f(p.cavityAO)};
const float K_RIDGE = ${f(p.ridge)};`;
}

const PARS = /* glsl */ `
uniform sampler2D grime;
uniform sampler2D runoff;
uniform float floorH;
uniform float amount;
varying vec3 vWorldPos;
float wetness = 0.0; // water held in the pores: darker, glossier
float wGloss = 0.0;  // slick organic film over the growth
float wMatte = 0.0;  // dry powdery deposits: soot, salts
float wPaper = 0.0;  // paper pasted over the wall
float wCover = 0.0;  // non-metal layers over the base material
float wFlat = 0.0;   // how far the base relief is buried
float wRough = 1.0;
float wTop = 0.0;    // rain lying on an upward face
float wRust = 0.0;   // bare rust: dull and rough even in the rain
float wAO = 1.0;     // indirect light reaching troughs, joints and pores
float wSpecAO = 1.0;
float wRidgeAA = 0.0; // corrugation too fine to resolve: its spread becomes roughness
float wHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float wBox(vec2 p, vec2 b) {
  vec2 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}`;

const AGEING = /* glsl */ `
{
  // Facades run along z (the lane) or x (the shop at the end).
  float h = vWorldPos.z + vWorldPos.x;
  float y = vWorldPos.y;
  float level = y / floorH;
  float storey = floor(level);
  float above = fract(level) * floorH; // metres above the floor line below
  float under = floorH - above;        // metres below the ledge above
  vec4 broad = texture2D(grime, vec2(h, y) * 0.045);
  vec4 mid = texture2D(grime, vec2(h, y) * 0.31);
  vec4 grain = texture2D(grime, vec2(h, y) * 1.37 + 0.37);
  // Vertically stretched: G holds the streaks, B tall shaded bands.
  vec4 tall = texture2D(grime, vec2(h * 0.55, y * 0.035));
  float blotch = broad.r, fine = mid.r, micro = grain.r, streak = tall.g;
  // Fine vertical fibres that break every run into strands.
  float fib = texture2D(grime, vec2(h * 2.1, y * 0.09) + 0.61).g;
  wRough = 0.9 + 0.2 * mid.b;
  float lum0 = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  // Faces that stand upright take posters; sill and ledge tops do not.
  float upright = 1.0;
  vec3 nW = vec3(0.0);
  #ifndef FLAT_SHADED
    nW = inverseTransformDirection(normalize(vNormal), viewMatrix);
    upright = 1.0 - smoothstep(0.5, 0.8, abs(nW.y));
  #endif
  // The street faces of the lane's two rows, where the run-off map applies.
  float frontal = step(${f(STREET.half - 0.15)}, abs(vWorldPos.x)) * smoothstep(0.6, 0.85, abs(nW.x));

  // Joints and pores: where the wall's own texture is darker than its
  // blurred surroundings (grout lines, plank gaps, pits in the render).
  float cavity = 0.0;
  #ifdef USE_MAP
    vec3 lw = vec3(0.2126, 0.7152, 0.0722);
    float lumHere = dot(sampledDiffuseColor.rgb, lw);
    float lumMean = dot(texture2D(map, vMapUv, 4.0).rgb, lw);
    cavity = smoothstep(0.08, 0.35, (lumMean - lumHere) / max(lumMean, 0.02));
  #endif
  wAO = 1.0 - K_CAVITY_AO * cavity;
  wSpecAO = 1.0 - K_CAVITY_AO * 1.3 * cavity;

  // Sun-bleached: upper floors fade toward a chalky grey, in patches.
  float sun = smoothstep(floorH * 0.9, floorH * 2.6, y) * smoothstep(0.4, 0.65, blotch * 0.6 + broad.b * 0.4);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum0) * 1.1 + 0.02, sun * K_FADE * amount * 0.5);

  // Chipped paint and spalled plaster, clustered low and under the ledges,
  // with a shadowed broken lip round each.
  float chipField = 0.45 * fine + 0.35 * grain.a + 0.2 * mid.b
    + 0.12 * (1.0 - smoothstep(0.0, 1.6, y)) + 0.06 * (1.0 - smoothstep(0.0, 0.5, under));
  float chipT = 1.0 - 0.3 * K_WEAR * amount;
  float chip = smoothstep(chipT, chipT + 0.012, chipField) * step(0.01, K_WEAR);
  float lip = (smoothstep(chipT - 0.03, chipT, chipField) - chip) * step(0.01, K_WEAR);
  vec3 substrate = vec3(lum0) * mix(K_DARK, K_LIGHT, smoothstep(0.45, 0.55, broad.b));
  diffuseColor.rgb = mix(diffuseColor.rgb, substrate * (0.75 + 0.5 * micro), chip);
  diffuseColor.rgb *= 1.0 - lip * 0.3;
  wCover = max(wCover, chip);

  // Old posters and stickers at eye level on the ground floor: torn
  // remnants that held at the edges, scraped bare in the middle.
  if (K_POSTER > 0.0 && storey < 0.5) {
    float pw = 3.3;
    float pc = floor(h / pw);
    float p1 = wHash(vec2(pc, 71.0)), p2 = wHash(vec2(pc, 13.0)), p3 = wHash(vec2(pc, 29.0));
    float on = step(wHash(vec2(pc, 5.0)), 0.55);
    vec2 size = p3 < 0.35 ? vec2(0.05 + 0.04 * p2, 0.035 + 0.03 * p1) : vec2(0.15 + 0.14 * p2, 0.21 + 0.14 * p1);
    vec2 p = vec2(h, y) - vec2((pc + 0.25 + 0.5 * p2) * pw, 1.3 + 0.35 * p1);
    float edge = wBox(p, size) + (grain.a - 0.5) * 0.025 + (grain.b - 0.5) * 0.015;
    float sheet = (1.0 - smoothstep(-0.002, 0.002, edge)) * on;
    float rim = clamp(1.0 + edge / min(size.x, size.y), 0.0, 1.0);
    float held = smoothstep(0.6, 0.63, 0.5 * grain.a + 0.5 * grain.b + 0.35 * rim + 0.2 * p3);
    float paper = sheet * held * upright * K_POSTER * min(1.0, amount * 1.3);
    vec3 stock = mix(vec3(0.52, 0.49, 0.40), vec3(0.68, 0.67, 0.63), p2);
    // Faded print: a colour block across the top, ghosted lines of text below.
    vec3 ink = 0.5 + 0.5 * cos(6.2832 * (p1 + vec3(0.0, 0.33, 0.67)));
    float block = smoothstep(size.y * 0.25, size.y * 0.3, p.y);
    float lines = smoothstep(0.45, 0.55, fract(p.y * 16.0)) * step(abs(p.x), size.x * 0.75) * step(p.y, size.y * 0.2)
      * (1.0 - smoothstep(0.3, 0.6, fwidth(p.y * 16.0))); // gone before it can shimmer
    stock *= mix(vec3(1.0), ink, block * 0.55);
    stock *= 1.0 - lines * 0.25 * (1.0 - block);
    stock *= (0.78 + 0.3 * micro) * mix(1.0, 0.72, smoothstep(0.55, 0.8, tall.g)); // pulped, rain-run
    diffuseColor.rgb = mix(diffuseColor.rgb, stock, paper);
    // Glue residue where the sheet tore away holds dirt and white fibres.
    float glue = sheet * (1.0 - held) * upright;
    diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - glue * 0.18), vec3(0.6, 0.59, 0.55), glue * smoothstep(0.62, 0.75, grain.a) * 0.35);
    wPaper = paper;
    wCover = max(wCover, paper);
    wFlat = max(wFlat, paper * 0.85);
  }

  // Soot: exhaust and cooking smoke darken the top of every storey under
  // the eaves, and a halo round where each air-conditioner unit sits (most
  // heavily above it, where warm air rises). The wall behind the unit
  // stayed clean, so a removed one leaves its pale rectangle.
  float eaves = (1.0 - smoothstep(0.0, 0.8 + 0.5 * blotch, under)) * (0.45 + 0.3 * smoothstep(0.45, 0.75, streak));
  float bay = floor(h / 2.6);
  float ra = wHash(vec2(bay, storey + 41.0)), rb = wHash(vec2(bay + 9.0, storey * 1.7 + 3.0));
  // Upper-floor units on the lane facades are real and come from the run-off map.
  float acOn = step(ra, 0.35) * upright * (1.0 - frontal * step(0.5, storey));
  vec2 acP = vec2(h, y) - vec2((bay + 0.3 + 0.4 * rb) * 2.6, storey * floorH + (storey < 0.5 ? 0.36 : 1.4 + 0.45 * rb));
  float acD = wBox(acP, vec2(0.42, 0.3));
  float halo = (1.0 - smoothstep(0.0, acP.y > 0.0 ? 0.7 : 0.3, acD)) * step(0.0, acD) * acOn;
  float behind = (1.0 - smoothstep(-0.03, 0.0, acD)) * acOn;
  float soot = clamp(eaves + halo * (0.6 + 0.4 * fine), 0.0, 1.0)
    * smoothstep(0.3, 0.6, fine * 0.5 + blotch * 0.5 + 0.1) * K_SOOT * amount;
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.36, 0.35, 0.34), soot);
  diffuseColor.rgb *= 1.0 + behind * 0.08 * amount;
  // Condensate drips from the drain under one corner.
  float drip = (1.0 - smoothstep(0.012, 0.045, abs(acP.x - 0.3 + (fine - 0.5) * 0.05)))
    * step(acP.y, -0.3) * exp((acP.y + 0.3) / 0.9) * acOn;
  wMatte = max(wMatte, soot);
  wCover = max(wCover, soot * 0.5);

  // Rust bleed below metal fixings: bracket bolts and conduit clips under
  // each ledge, sign and grille mounts at sill height. A narrow run that
  // widens and fades as it goes.
  float cw = 0.85;
  float cell = floor(h / cw);
  float r1 = wHash(vec2(cell, storey + 0.5)), r2 = wHash(vec2(cell + 17.0, storey * 3.1 + 5.0));
  float dx = abs(h - (cell + 0.2 + 0.6 * r2) * cw + (fine - 0.5) * 0.05);
  float sill = 0.95 - above;
  float fromLedge = step(r1, 0.22);
  float fromSill = step(0.85, r1) * step(0.0, sill);
  float dy = fromLedge > 0.5 ? under : sill;
  float width = (0.01 + 0.025 * r2) * (1.0 + dy * 0.8);
  float bleed = (fromLedge + fromSill) * exp(-dy / (0.3 + 1.1 * r2))
    * (1.0 - smoothstep(width * 0.35, width, dx)) * (0.55 + 0.45 * smoothstep(0.4, 0.7, streak));
  // Iron sheet corrodes all over, worst low down and in the joints.
  float corrode = K_CORRODE * smoothstep(0.62, 0.85, blotch * 0.4 + fine * 0.4 + micro * 0.2
    + 0.15 * (1.0 - smoothstep(0.0, 1.2, y)) + 0.1 * cavity);
  float rust = clamp(bleed * K_RUST + corrode, 0.0, 1.0) * amount;
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.92, 0.55, 0.3), rust * 0.85);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.12, 0.04), rust * 0.25);
  wCover = max(wCover, rust);
  wRust = rust;

  // Rain runs from each floor line downward, fading as it goes; grime at
  // the foot; broad patchy discolouration.
  float runs = smoothstep(0.55, 0.8, streak) * (1.0 - above / floorH) * 0.9;
  float base = 1.0 - smoothstep(0.0, 0.9, y);
  float dirt = clamp(runs * 0.55 + base * 0.45 + (blotch - 0.5) * 0.5 + (fine - 0.5) * 0.25, 0.0, 1.0);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.58, 0.56, 0.52), dirt * amount);
  diffuseColor.rgb *= 0.92 + 0.16 * blotch;

  // ---- low-frequency weathering, what reads at 5-15 m -------------------
  // Large water stains, 1-4 m across and taller than wide, worse low down,
  // with a darker tide mark where each one dried.
  vec4 big = texture2D(grime, vec2(h * 0.085, y * 0.05) + vec2(0.31, 0.17));
  float sn = big.r * 0.75 + blotch * 0.25 + (streak - 0.5) * 0.3 + 0.06 * (1.0 - smoothstep(0.0, 2.5, y));
  float stainK = K_STAIN * amount * (1.0 - wPaper);
  float stainIn = smoothstep(0.6, 0.66, sn);
  float tideMark = smoothstep(0.585, 0.6, sn) * (1.0 - smoothstep(0.61, 0.64, sn));
  diffuseColor.rgb *= mix(vec3(1.0), K_STAIN_TINT * (0.9 + 0.2 * fine), stainIn * stainK * 0.6);
  diffuseColor.rgb *= 1.0 - tideMark * 0.16 * stainK;

  // Runs under every sill end, balcony slab end, hood and AC unit, rust under
  // grille and bracket fixings, and soot round the units, from the run-off map.
  float runDirt = 0.0;
  if (frontal > 0.0) {
    float side = vWorldPos.x < 0.0 ? ${f(RUN_H * RUN_PX_M + 2)} : 0.0;
    vec2 ruv = vec2((vWorldPos.z + (mid.g - 0.5) * 0.07 - ${f(RUN_Z0)}) / ${f(RUN_ZS)},
      (clamp(y, 0.0, ${f(RUN_H - 0.1)}) * ${f(RUN_PX_M)} + side) / ${f(RUN_H * RUN_PX_M * 2 + 2)});
    vec3 ro = texture2D(runoff, ruv).rgb * frontal;
    runDirt = clamp(ro.r * (0.3 + 1.4 * smoothstep(0.38, 0.72, fib)), 0.0, 1.0) * K_RUNOFF * amount * (1.0 - wPaper * 0.5);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.4, 0.38, 0.35), runDirt * 0.85);
    float runRust = clamp(ro.g * (0.4 + 1.2 * smoothstep(0.4, 0.7, fib)), 0.0, 1.0) * min(K_RUST, 1.0) * amount;
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.88, 0.5, 0.27), runRust * 0.7);
    float acSoot = ro.b * smoothstep(0.3, 0.6, fine * 0.6 + micro * 0.4) * K_SOOT * amount;
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.42, 0.41, 0.39), acSoot * 0.75);
    wMatte = max(wMatte, acSoot);
    wCover = max(wCover, max(runRust, acSoot * 0.5));
  }

  // Corrugated iron: the upper sheet laps over the lower one, so water leaves
  // at every horizontal lap and runs down the sheet below, carrying rust from
  // the cut edge and the screws; the vertical laps and the bottom edge rust too.
  if (K_CORRODE > 0.0) {
    float sheetW = 0.82, sheetH = 1.8;
    float ly = (y - 0.25) / sheetH;
    float below = (1.0 - fract(ly)) * sheetH; // metres below the lap above
    float lapLine = 1.0 - smoothstep(0.0, 0.02 + 0.02 * micro, below);
    float strand = smoothstep(0.5, 0.68, fib * 0.8 + fine * 0.2);
    float lapRun = exp(-below / (0.12 + 0.9 * strand)) * (0.1 + 0.9 * strand);
    float dv = (0.5 - abs(fract(h / sheetW) - 0.5)) * sheetW;
    float vLap = (1.0 - smoothstep(0.0, 0.02 + 0.04 * fine, dv)) * smoothstep(0.45, 0.6, fine);
    float bottom = 1.0 - smoothstep(0.04, 0.35 + 0.35 * fine, y);
    float lapRust = clamp(lapLine * 0.6 + lapRun * 0.9 + vLap * 0.4 + bottom * 0.8, 0.0, 1.0) * K_CORRODE * min(1.0, amount * 1.6);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.9, 0.52, 0.28), lapRust * 0.9);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22, 0.09, 0.03) * (0.7 + 0.6 * micro), lapRust * lapRun * 0.3);
    wCover = max(wCover, lapRust);
    wRust = max(wRust, lapRust * smoothstep(0.3, 0.7, lapRun + lapLine + bottom));
  }

  // Corrugation. The normal map's tangent-x slope fits 0.54 cos(psi) with
  // psi = 2 pi (15 u) + 1.09 (15 ridges a tile), so the height is -sin(psi).
  // Indirect light (the baked probes, the street capture) cannot see the
  // relief, so without this the sheet reads as a flat panel away from the
  // lamps: the troughs are shut in on both sides and see little sky or
  // street, the crests see it all. Sheets were replaced over the years, so
  // each one weathered to its own shade, and the paint is thinnest and most
  // chalked on the crests where the rain scours it.
  #ifdef USE_MAP
  if (K_RIDGE > 0.0) {
    float ru = vMapUv.x * 15.0;
    float crest = 0.5 - 0.5 * sin(6.2831853 * ru + 1.0915);
    wRidgeAA = smoothstep(0.2, 0.55, fwidth(ru));
    crest = mix(crest, 0.6, wRidgeAA);
    float trough = 1.0 - smoothstep(0.0, 0.75, crest);
    wAO *= 1.0 - 0.6 * trough;
    wSpecAO *= 1.0 - 0.75 * trough;
    // Dirt settles in the troughs; the crests are scoured a shade paler.
    diffuseColor.rgb *= mix(0.72, 1.06, crest);
    float sc = floor(h / 0.82), sr = floor((y - 0.25) / 1.8);
    float age = wHash(vec2(sc * 1.7 + 11.0, sr * 3.3 + 2.0));
    float tone = 0.62 + 0.62 * age;
    vec3 shift = age > 0.8 ? vec3(0.88, 0.95, 1.08) : age < 0.25 ? vec3(1.08, 0.98, 0.86) : vec3(1.0);
    diffuseColor.rgb *= tone * shift;
    // Darker toward the foot, where splash and soil cling.
    diffuseColor.rgb *= 0.72 + 0.28 * smoothstep(0.0, 2.2, y);
    // Chalked, dry-looking paint is paler and dull; the rain sheets down in
    // rivulets that stay glassy; so the glints break up instead of striping
    // the whole wall evenly.
    float chalk = smoothstep(0.35, 0.72, broad.g * 0.55 + mid.b * 0.3 + age * 0.3);
    float rivulet = smoothstep(0.5, 0.78, fib) * smoothstep(0.4, 0.75, streak);
    diffuseColor.rgb *= 1.0 + 0.18 * chalk;
    wRough = mix(0.62, 1.6, chalk) * (1.0 - 0.45 * rivulet);
    // Rust is its own colour, not a stain on the paint: a mid red-brown that
    // holds its brightness on the darkened sheet.
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.085, 0.035) * (0.65 + 0.7 * micro) * (0.8 + 0.4 * crest), wRust * 0.55);
  }
  #endif

  // Efflorescence: salts carried out by the water dry white under the
  // ledges, along a ragged rising-damp tide line, and in the joints of the
  // lower wall.
  float ledgeSalt = (1.0 - smoothstep(0.0, 0.35 + 0.4 * fine, under)) * smoothstep(0.45, 0.7, streak);
  float tide = exp(-pow((y - (0.5 + 0.4 * blotch)) / 0.2, 2.0));
  float lowJoints = cavity * (1.0 - smoothstep(0.3, 1.5, y));
  float salt = clamp(ledgeSalt * 0.6 + tide * 0.22 + lowJoints * 0.35 * cavity, 0.0, 1.0)
    * smoothstep(0.45, 0.7, fine * 0.5 + grain.b * 0.5 + cavity * 0.2) * K_SALT * amount * (1.0 - wPaper);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.77, 0.73) * (0.85 + 0.15 * micro), salt * 0.16);
  wMatte = max(wMatte, salt);

  // Biological growth: black algae crust at the very foot, green moss in
  // the lowest 30 cm and in the joints there, thin dark films down the
  // shaded vertical bands and along the rain runs.
  float foot = 1.0 - smoothstep(0.05, 0.22 + 0.16 * fine, y);
  float shade = smoothstep(0.6, 0.78, tall.b) * (1.0 - smoothstep(0.3, 2.2 * floorH, y));
  float growth = clamp(foot * 1.2 + cavity * foot * 0.5 + shade * 0.6 + runs * 0.2, 0.0, 1.0)
    * smoothstep(0.35, 0.62, 0.5 * fine + 0.4 * micro + 0.3 * foot) * K_GROWTH * amount * (1.0 - wPaper);
  vec3 algae = mix(vec3(0.020, 0.032, 0.012), vec3(0.055, 0.085, 0.025), smoothstep(0.4, 0.75, micro) * foot);
  algae = mix(algae, vec3(0.012, 0.013, 0.011), (1.0 - smoothstep(0.0, 0.1, y)) * 0.7);
  float body = growth * (0.35 + 0.5 * foot);
  diffuseColor.rgb = mix(diffuseColor.rgb, algae + diffuseColor.rgb * 0.2, body);
  wGloss = growth;
  wFlat = max(wFlat, growth * foot * 0.5);
  wCover = max(wCover, growth);

  // Wet: the splash zone at the foot of every wall soaks dark and glossy,
  // with a ragged top edge; fresh runs below the ledges and the condensate
  // drips are damp too, the growth holds water, and the sheltered soot
  // under the eaves stays dry. Water darkens a surface by filling its pores.
  float splash = 1.0 - smoothstep(0.18, 0.42, y + (fine - 0.5) * 0.35 + (blotch - 0.5) * 0.2);
  wetness = clamp(max(max(splash, max(runs * 0.55, runDirt * 0.5)), max(growth * 0.7, drip)), 0.0, 1.0) * (1.0 - soot * 0.6);
  diffuseColor.rgb *= mix(1.0, 0.62, wetness * (1.0 - wPaper * 0.5));

  // Rain lying on the tops of sills, ledges, slabs and plinths: porous faces
  // soak dark and a little more saturated, sealed ones (glaze, paint on
  // iron) barely darken; both gloss over with a film that fills their relief.
  wTop = smoothstep(0.55, 0.85, nW.y) * (0.75 + 0.25 * smoothstep(0.4, 0.6, mid.b)) * (1.0 - wPaper);
  float lumTop = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  diffuseColor.rgb = mix(diffuseColor.rgb, max(mix(vec3(lumTop), diffuseColor.rgb, 1.12), 0.0) * K_WET_DARK, wTop);
  wFlat = max(wFlat, wTop * 0.6);
}`;

const ROUGHNESS = /* glsl */ `
roughnessFactor = clamp(roughnessFactor * wRough, 0.05, 1.0);
roughnessFactor = mix(roughnessFactor, 0.88, wRust * K_RIDGE);
roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.55), wRidgeAA);
roughnessFactor = mix(roughnessFactor, 0.97, wMatte * 0.8);
roughnessFactor = mix(roughnessFactor, 0.6, wPaper);
roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.4), wetness);
roughnessFactor = mix(roughnessFactor, 0.32, wGloss * 0.6);
roughnessFactor = mix(roughnessFactor, K_WET_ROUGH, wTop);`;

/** Age a wall material: rain streaks, base grime, discolouration, salts,
 * rust, algae, soot, chipping, fading and poster remnants. */
export function weathered(material: MeshStandardMaterial, w: Weather): void {
  const noise = grimeNoise();
  const runs = runoffMap();
  let inferred: WallKind | null = null;
  const kind = () => w.kind ?? (inferred ??= inferKind(material));
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grime = { value: noise };
    shader.uniforms.runoff = { value: runs };
    shader.uniforms.floorH = { value: w.floor };
    shader.uniforms.amount = { value: Math.max(0, Math.min(1, w.amount)) };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWorldPos;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${PARS}\n${constants(PROFILES[kind()])}`)
      .replace("#include <map_fragment>", `#include <map_fragment>\n${AGEING}`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${ROUGHNESS}`)
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - clamp(wCover, 0.0, 1.0);")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, wFlat));")
      .replace("#include <aomap_fragment>", "#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= wAO;\nreflectedLight.indirectSpecular *= clamp(wSpecAO, 0.0, 1.0);");
  };
  material.customProgramCacheKey = () => `weathered-${kind()}-${w.floor}-${w.amount}`;
}

/** Rain: surfaces facing up hold a film of water (glossy, darker), and
 * every surface carries faint vertical runs where water has tracked down. */
export function wetFixture(mat: MeshStandardMaterial, top: number, darken: number, streak: number): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.fixtureNoise = { value: grimeNoise() };
    shader.uniforms.wetTop = { value: top };
    shader.uniforms.wetDarken = { value: darken };
    shader.uniforms.wetStreak = { value: streak };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFdN;\nvarying vec3 vFdP;")
      .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nvFdN = mat3(modelMatrix) * objectNormal;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFdP = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
      varying vec3 vFdN;
      varying vec3 vFdP;
      uniform sampler2D fixtureNoise;
      uniform float wetTop;
      uniform float wetDarken;
      uniform float wetStreak;`).replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
      {
        vec3 n = (gl_FrontFacing ? 1.0 : -1.0) * normalize(vFdN);
        float wetUp = smoothstep(0.35, 0.85, n.y);
        // Project onto the dominant face so runs stay vertical and tops collect water.
        vec2 uv = abs(n.y) > 0.7 ? vFdP.xz : vec2(abs(n.x) > abs(n.z) ? vFdP.z : vFdP.x, vFdP.y);
        vec4 wear = texture2D(fixtureNoise, uv * 1.8);
        vec4 runoff = texture2D(fixtureNoise, uv * vec2(1.2, 0.22));
        float splash = 1.0 - smoothstep(0.02, 0.44, vFdP.y + (wear.r - 0.5) * 0.18);
        float dirt = splash * (0.28 + 0.55 * runoff.b) + 0.35 * smoothstep(0.65, 0.92, wear.a);
        float water = mix(wetStreak * smoothstep(0.47, 0.82, runoff.g), 1.0, wetUp);
        float dry = roughnessFactor + 0.25 * dirt + 0.19 * (wear.a - 0.5);
        roughnessFactor = mix(clamp(dry, 0.12, 1.0), wetTop, water);
        diffuseColor.rgb *= mix(1.0, wetDarken, water) * (1.0 - 0.44 * dirt);
      }`,
    );
  };
  mat.customProgramCacheKey = () => "wet-fixture";
}
