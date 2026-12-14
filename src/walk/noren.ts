/** Noren (暖簾): the split cloth curtains hung in the doorways of the four
 * eateries on the lane, and a shared vertex-shader wind for anything that hangs.
 *
 * Each noren is a short rod on two brackets in front of the sliding doors and
 * three or four panels of heavy cotton, resist-dyed: white characters left in
 * indigo, white on red, indigo on unbleached cloth. They are rain-damp, so they
 * hang nearly straight and move slowly: every panel pivots about the rod in a
 * gusty breeze that travels down the lane, on its own phase, with a smaller
 * ripple running down the cloth and a flutter across it that both grow toward
 * the hem. A panel can billow out into the street freely but only a few
 * centimetres back toward the door behind it.
 *
 * Backlight: the shop is lit behind the cloth, so the material carries an
 * emissive map of the light that would come through it, warm and bright through
 * the undyed (white) parts and the weave, dim and tinted through the dye, nearly
 * nothing through the doubled sleeve at the top. The hem has wicked up rain:
 * darker, a little glossier, a tide line, and slightly more translucent.
 *
 * The cloth of all four shops is one merged mesh (one draw call; per-panel
 * phase and cloth coordinates in a vertex attribute) and the rods and brackets
 * another. No lights, no colliders: the cloth hangs from just under the canopy (2.56 m) to about
 * about 1.9 m, 16 cm out from the door plane, so the player can walk past and under.
 *
 * `swayMaterial` patches any MeshStandardMaterial so the object wearing it
 * pivots gently about a point above its origin in the same wind (paper
 * lanterns and other hanging things). The shared wind clock is advanced by
 * `noren().tick` or by `tickWind`. */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  BoxGeometry,
  DoubleSide,
  Group,
  type IUniform,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LOTS, STREET, type LotKind } from "./layout";

// ---- the shared wind -----------------------------------------------------

/** Wind clock in seconds, shared by the noren and every `swayMaterial`. */
export const wind: IUniform<number> = { value: 0 };

/** Advance the shared wind clock. `noren().tick` does this too. */
export function tickWind(t: number): void {
  wind.value = t;
}

/** Gust strength 0..1 at a world point: a slow, mostly calm breeze with
 * occasional puffs that travel down the lane toward -z. */
const WIND_GLSL = /* glsl */ `
float windGust(float t, vec3 p) {
  float x = t * 0.31 + p.z * 0.045 + p.x * 0.012;
  float n = 0.5 * sin(x) + 0.3 * sin(x * 2.13 + 1.7) + 0.2 * sin(x * 4.37 + 0.6);
  float g = smoothstep(-0.25, 0.85, n);
  return g * g * (0.75 + 0.25 * sin(t * 1.9 + p.z * 0.3));
}
`;

/** CPU twin of `windGust`, for objects swung from script (lanterns). */
export function gustAt(t: number, x: number, z: number): number {
  const u = t * 0.31 + z * 0.045 + x * 0.012;
  const n = 0.5 * Math.sin(u) + 0.3 * Math.sin(u * 2.13 + 1.7) + 0.2 * Math.sin(u * 4.37 + 0.6);
  const k = Math.min(1, Math.max(0, (n + 0.25) / 1.1));
  const g = k * k * (3 - 2 * k);
  return g * g * (0.75 + 0.25 * Math.sin(t * 1.9 + z * 0.3));
}

// ---- the shops -----------------------------------------------------------

type Rng = () => number;

function mulberry(seed: number): Rng {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Design {
  /** Characters across the whole noren; one per panel when counts match. */
  text: string;
  panels: number;
  /** Panel width and length (m). */
  pw: number;
  len: number;
  /** Centre along the shopfront, lot-local x (see street.ts). */
  lx: number;
  cloth: string;
  ink: string;
  /** Light inside the shop (street.ts doorLight colours). */
  warm: string;
  /** How much light the dyed ground lets through (0..1). */
  clothTrans: number;
  inkTrans: number;
  rod: string;
  /** Extras printed on the cloth. */
  crest?: boolean;
  stripe?: string;
}

const MINCHO = '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", "Noto Serif CJK JP", "IPAMincho", serif';
const KANA = '"Hiragino Maru Gothic ProN", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic", sans-serif';

const DESIGNS: Partial<Record<LotKind, Design>> = {
  // Indigo, a white 酒処 across three panels and a small ring crest.
  izakaya: {
    text: "酒処", panels: 3, pw: 0.52, len: 0.68, lx: -0.4,
    cloth: "#1a2747", ink: "#efeadc", warm: "#ffb874", clothTrans: 0.3, inkTrans: 0.95, rod: "#2e2118", crest: true,
  },
  // Red, white kana, one to a panel.
  ramen: {
    text: "らーめん", panels: 4, pw: 0.44, len: 0.68, lx: -0.35,
    cloth: "#9a1a13", ink: "#f3eee2", warm: "#ffb874", clothTrans: 0.42, inkTrans: 0.95, rod: "#2b2420",
  },
  // Unbleached cotton with indigo 珈琲: the whole cloth glows, the ink stays dark.
  kissa: {
    text: "珈琲", panels: 3, pw: 0.46, len: 0.58, lx: -0.3,
    cloth: "#e4ddcb", ink: "#1b2a4c", warm: "#ffd59a", clothTrans: 0.8, inkTrans: 0.18, rod: "#7d6a45",
  },
  // Near-black indigo, 炭火焼鳥 one to a panel, a bengara stripe near the hem.
  yakitori: {
    text: "炭火焼鳥", panels: 4, pw: 0.45, len: 0.68, lx: 0.3,
    cloth: "#151a2b", ink: "#f1ece0", warm: "#ffb874", clothTrans: 0.22, inkTrans: 0.95, rod: "#2a1e16", stripe: "#9c3222",
  },
};

/** Rod height and the cloth's offset from the door plane (lot-local z). */
const ROD_Y = 2.56;
const CLOTH_Z = 0.16;
const GAP = 0.02;
/** Depth of the sewn sleeve the rod runs through, metres. */
const SLEEVE = 0.055;

interface Placed {
  design: Design;
  side: -1 | 1;
  zc: number;
}

function placements(): Placed[] {
  const out: Placed[] = [];
  for (const lot of LOTS) {
    const design = DESIGNS[lot.kind];
    if (!design) continue;
    out.push({ design, side: lot.side, zc: (lot.from + lot.to) / 2 });
  }
  return out;
}

/** World position of a lot-local point (street.ts: group at (s*half, 0, zc),
 * rotated -s*pi/2 about y). */
const world = (p: Placed, lx: number, y: number, lz: number): [number, number, number] =>
  [p.side * (STREET.half - lz), y, p.zc + p.side * lx];

// ---- the printed cloth ----------------------------------------------------

const ROW_W = 1024;
const ROW_H = 384;

/** Draw one noren into a row of the atlas, either as dyed cloth (albedo) or as
 * the light that comes through it (emissive). Same seed, same marks. */
function paintRow(ctx: CanvasRenderingContext2D, row: number, d: Design, seed: number, light: boolean): void {
  const rng = mulberry(seed);
  const y0 = row * ROW_H;
  const total = d.panels * d.pw + (d.panels - 1) * GAP;
  const px = (m: number) => (m / total) * ROW_W;
  const py = (m: number) => y0 + (m / d.len) * ROW_H;
  const warm = new Color(d.warm);
  const through = (c: string, k: number) =>
    "#" + warm.clone().multiply(new Color(c).lerp(new Color("#ffffff"), 0.35)).multiplyScalar(k).getHexString();
  const clothCol = light ? through(d.cloth, d.clothTrans) : d.cloth;
  const inkCol = light ? through(d.ink, d.inkTrans) : d.ink;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, y0, ROW_W, ROW_H);
  ctx.clip();
  ctx.fillStyle = clothCol;
  ctx.fillRect(0, y0, ROW_W, ROW_H);

  // Uneven dye: big soft blotches, a little sun-bleaching toward the top.
  for (let i = 0; i < 26; i++) {
    const x = rng() * ROW_W, y = y0 + rng() * ROW_H, r = 40 + rng() * 140;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const a = 0.05 + rng() * 0.07;
    const tone = rng() < 0.5 ? "0,0,0" : "255,255,255";
    g.addColorStop(0, `rgba(${tone},${light ? a * 0.6 : a})`);
    g.addColorStop(1, `rgba(${tone},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  if (!light) {
    const fade = ctx.createLinearGradient(0, y0, 0, y0 + ROW_H);
    fade.addColorStop(0, "rgba(255,255,255,0.08)");
    fade.addColorStop(0.5, "rgba(255,255,255,0)");
    ctx.fillStyle = fade;
    ctx.fillRect(0, y0, ROW_W, ROW_H);
  }

  // Printed marks: characters, crest, stripe. The resist edge bleeds a little.
  ctx.fillStyle = inkCol;
  ctx.strokeStyle = inkCol;
  ctx.filter = "blur(1.2px)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const chars = [...d.text];
  const onePer = chars.length === d.panels;
  const kana = /[぀-ヿ]/.test(d.text);
  // The atlas row is not the noren's own aspect: draw glyphs in vertical
  // pixels and stretch them across so they land square on the cloth.
  const vpm = ROW_H / d.len;
  const kx = ROW_W / total / vpm;
  const size = Math.min(ROW_H * 0.52, (onePer ? d.pw : total / chars.length) * vpm * 0.8);
  ctx.font = `${kana ? 800 : 700} ${size}px ${kana ? KANA : MINCHO}`;
  const cy = py(SLEEVE + (d.len - SLEEVE) * (d.stripe ? 0.44 : 0.5));
  chars.forEach((ch, i) => {
    const cx = onePer ? px(i * (d.pw + GAP) + d.pw / 2) : ((i + 0.5) / chars.length) * ROW_W;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(kx, 1);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  });
  if (d.crest) {
    // A ring with a bar: a plain made-up house mark, upper left.
    const r = 0.055 * vpm, cx = px(0.11), ccy = py(SLEEVE + 0.1);
    ctx.lineWidth = r * 0.32;
    ctx.beginPath();
    ctx.ellipse(cx, ccy, r * kx, r, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillRect(cx - r * kx * 0.75, ccy - r * 0.14, r * kx * 1.5, r * 0.28);
  }
  if (d.stripe) {
    ctx.fillStyle = light ? through(d.stripe, d.clothTrans * 1.2) : d.stripe;
    ctx.fillRect(0, py(d.len - 0.085), ROW_W, py(0.03) - y0);
  }
  ctx.filter = "none";

  // Dye speckle over the reserved areas, and the weave: threads catch light
  // in the albedo, and the gaps between them pass light in the emissive.
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = light ? "rgba(0,0,0,0.25)" : `rgba(${rng() < 0.5 ? "0,0,0" : "255,255,255"},0.12)`;
    ctx.fillRect(rng() * ROW_W, y0 + rng() * ROW_H, 1 + rng() * 2, 1 + rng() * 2);
  }
  ctx.fillStyle = light ? "rgba(255,230,190,0.05)" : "rgba(255,255,255,0.045)";
  for (let x = 0; x < ROW_W; x += 3) ctx.fillRect(x, y0, 1, ROW_H);
  ctx.fillStyle = light ? "rgba(0,0,0,0.12)" : "rgba(0,0,0,0.05)";
  for (let y = 0; y < ROW_H; y += 3) ctx.fillRect(0, y0 + y, ROW_W, 1);

  // Sleeve: doubled cloth with a stitch line below it; little light gets through.
  ctx.fillStyle = light ? "rgba(0,0,0,0.75)" : "rgba(0,0,0,0.22)";
  ctx.fillRect(0, y0, ROW_W, py(SLEEVE) - y0);
  ctx.fillStyle = light ? "rgba(0,0,0,0.5)" : "rgba(0,0,0,0.3)";
  ctx.fillRect(0, py(SLEEVE) - 1, ROW_W, 2);
  // Hem: a turned edge, also doubled.
  ctx.fillStyle = light ? "rgba(0,0,0,0.45)" : "rgba(0,0,0,0.12)";
  ctx.fillRect(0, py(d.len - 0.018), ROW_W, ROW_H);
  ctx.restore();
}

function atlas(placed: Placed[], seed: number, light: boolean): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = ROW_W;
  canvas.height = ROW_H * placed.length;
  const ctx = canvas.getContext("2d")!;
  placed.forEach((p, i) => paintRow(ctx, i, p.design, seed * 131 + i * 17, light));
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ---- geometry --------------------------------------------------------------

const SEG_X = 4;
const SEG_Y = 12;

function clothGeometry(placed: Placed[], rng: Rng): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], cloth: number[] = [], idx: number[] = [];
  const rows = placed.length;
  placed.forEach((p, row) => {
    const d = p.design;
    const total = d.panels * d.pw + (d.panels - 1) * GAP;
    const v0 = 1 - row / rows, vh = 1 / rows;
    for (let i = 0; i < d.panels; i++) {
      const phase = rng() * Math.PI * 2;
      const a0 = -total / 2 + i * (d.pw + GAP);
      // Alternate panels sit a few millimetres apart so they never z-fight
      // when they swing across each other.
      const lz = CLOTH_Z + (i % 2) * 0.007;
      const base = pos.length / 3;
      for (let yi = 0; yi <= SEG_Y; yi++) {
        const s = (yi / SEG_Y) * d.len;
        for (let xi = 0; xi <= SEG_X; xi++) {
          const a = a0 + (xi / SEG_X) * d.pw;
          pos.push(...world(p, d.lx + a, ROD_Y + 0.005 - s, lz));
          nor.push(-p.side, 0, 0);
          uv.push((a + total / 2) / total, v0 - (s / d.len) * vh);
          cloth.push(phase, s, a - (a0 + d.pw / 2), d.len);
        }
      }
      for (let yi = 0; yi < SEG_Y; yi++) {
        for (let xi = 0; xi < SEG_X; xi++) {
          const p00 = base + yi * (SEG_X + 1) + xi, p10 = p00 + 1;
          const p01 = p00 + SEG_X + 1, p11 = p01 + 1;
          // Counter-clockwise seen from the street: +a runs along T = up x N,
          // which is screen-right for someone facing the shop, on both sides.
          idx.push(p00, p01, p11, p00, p11, p10);
        }
      }
    }
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute("cloth", new BufferAttribute(new Float32Array(cloth), 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

function rodGeometry(placed: Placed[]): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const paint = (g: BufferGeometry, c: string) => {
    const col = new Color(c);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([col.r, col.g, col.b], i * 3);
    g.setAttribute("color", new BufferAttribute(arr, 3));
    parts.push(g);
  };
  for (const p of placed) {
    const d = p.design;
    const total = d.panels * d.pw + (d.panels - 1) * GAP;
    const rod = new CylinderGeometry(0.014, 0.014, total + 0.14, 10);
    rod.rotateX(Math.PI / 2);
    rod.translate(...world(p, d.lx, ROD_Y, CLOTH_Z + 0.004));
    paint(rod, d.rod);
    for (const e of [-1, 1]) {
      // A bracket from the door frame out to the rod, and its upturned hook.
      const arm = new BoxGeometry(0.1, 0.022, 0.018);
      arm.translate(...world(p, d.lx + e * (total / 2 + 0.045), ROD_Y - 0.018, 0.12));
      paint(arm, "#1b1b1d");
      const hook = new BoxGeometry(0.012, 0.05, 0.018);
      hook.translate(...world(p, d.lx + e * (total / 2 + 0.045), ROD_Y + 0.004, CLOTH_Z + 0.024));
      paint(hook, "#1b1b1d");
    }
  }
  const merged = mergeGeometries(parts, false)!;
  merged.computeBoundingSphere();
  return merged;
}

// ---- the cloth shader -------------------------------------------------------

const CLOTH_VERT_COMMON = /* glsl */ `
uniform float norenTime;
attribute vec4 cloth;
varying vec2 vCloth;
${WIND_GLSL}
`;

/** Runs after <beginnormal_vertex>: works out the displacement and bends the
 * normal to match, as a height field over the hanging plane. */
const CLOTH_VERT_NORMAL = /* glsl */ `
#include <beginnormal_vertex>
vec3 norenOffset = vec3(0.0);
{
  float ph = cloth.x, s = cloth.y, a = cloth.z, len = cloth.w;
  float h = s / len;
  vec3 N = normalize(objectNormal);
  vec3 up = vec3(0.0, 1.0, 0.0);
  vec3 T = normalize(cross(up, N));
  float t = norenTime;
  float g = windGust(t, position);
  // Swing out of the plane: a damp, heavy pendulum (~1.4 s) pushed by gusts.
  float w0 = 4.3 + 0.5 * fract(ph * 7.13);
  float swing = 0.025 + 0.09 * g + (0.018 + 0.03 * g) * sin(w0 * t + ph);
  // Swing in the plane, with the wind down the lane (-z).
  float lateral = (0.05 + 0.03 * fract(ph * 3.7)) * g + (0.014 + 0.02 * g) * sin(0.83 * w0 * t + 1.7 * ph);
  // A ripple running down the cloth and a flutter across it, both pinned at the rod.
  float amp = 0.01 + 0.026 * g;
  float arg = 7.0 * s - 3.4 * t + 2.2 * a + ph;
  float rip = amp * h * h * sin(arg);
  float ripS = amp * (2.0 * h / len * sin(arg) + h * h * 7.0 * cos(arg));
  float ripA = amp * h * h * 2.2 * cos(arg);
  float fa = 11.0 * a + 2.6 * t + 3.0 * ph;
  float fAmp = 0.007 * (0.3 + g);
  float flut = fAmp * h * sin(fa);
  float flutS = fAmp / len * sin(fa);
  float flutA = fAmp * h * 11.0 * cos(fa);
  float d = s * swing + rip + flut;
  float dS = swing + ripS + flutS;
  float dA = ripA + flutA;
  // The door is just behind: going back, the cloth stops softly a few cm in.
  float k = 0.04 * h + 0.002;
  float sat = d >= 0.0 ? 1.0 : exp(d / k);
  d = d >= 0.0 ? d : -k * (1.0 - sat);
  dS *= sat;
  dA *= sat;
  norenOffset = N * d + vec3(0.0, 0.0, -1.0) * lateral * s + up * 0.5 * s * swing * swing;
  objectNormal = normalize(N + up * dS - T * dA);
  vCloth = vec2(h, a);
}
`;

const CLOTH_VERT_POS = /* glsl */ `
#include <begin_vertex>
transformed += norenOffset;
`;

const CLOTH_FRAG_COMMON = /* glsl */ `
varying vec2 vCloth;
float norenWet = 0.0;
`;

const CLOTH_FRAG_MAP = /* glsl */ `
#include <map_fragment>
{
  // Rain wicked up from the hem to an uneven front, a tide line above it.
  float front = 0.68 + 0.07 * sin(vCloth.y * 23.0 + 1.3) + 0.04 * sin(vCloth.y * 61.0 + 0.4);
  norenWet = smoothstep(front, front + 0.2, vCloth.x);
  float tide = exp(-pow((vCloth.x - front - 0.02) * 45.0, 2.0));
  diffuseColor.rgb *= mix(0.9, 0.52, norenWet) * (1.0 - 0.12 * tide);
}
`;

const CLOTH_FRAG_ROUGH = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.58, norenWet);
`;

const CLOTH_FRAG_EMIT = /* glsl */ `
#include <emissivemap_fragment>
// Wet cotton passes more light; seen from inside the shop there is no backlight.
totalEmissiveRadiance *= (1.0 + 0.5 * norenWet) * (gl_FrontFacing ? 1.0 : 0.15);
`;

function clothMaterial(map: CanvasTexture, light: CanvasTexture): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    map,
    emissiveMap: light,
    emissive: new Color("#ffffff"),
    emissiveIntensity: 0.55,
    roughness: 0.93,
    metalness: 0,
    side: DoubleSide,
    envMapIntensity: 0.35,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.norenTime = wind;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${CLOTH_VERT_COMMON}`)
      .replace("#include <beginnormal_vertex>", CLOTH_VERT_NORMAL)
      .replace("#include <begin_vertex>", CLOTH_VERT_POS);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${CLOTH_FRAG_COMMON}`)
      .replace("#include <map_fragment>", CLOTH_FRAG_MAP)
      .replace("#include <roughnessmap_fragment>", CLOTH_FRAG_ROUGH)
      .replace("#include <emissivemap_fragment>", CLOTH_FRAG_EMIT);
  };
  m.customProgramCacheKey = () => "noren-cloth";
  return m;
}

/** The noren of the izakaya, ramen shop, kissa and yakitori, in world space.
 * Two draw calls. Call `tick(t)` every frame with the elapsed time in seconds. */
export function noren(seed = 5): { group: Group; tick(t: number): void } {
  const placed = placements();
  const rng = mulberry(seed);
  const group = new Group();
  group.name = "noren";

  const cloth = new Mesh(clothGeometry(placed, rng), clothMaterial(atlas(placed, seed, false), atlas(placed, seed, true)));
  cloth.name = "noren-cloth";
  // The shadow passes would not see the vertex sway; the cloth only receives.
  cloth.castShadow = false;
  cloth.receiveShadow = true;
  group.add(cloth);

  const rods = new Mesh(rodGeometry(placed), new MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.05 }));
  rods.name = "noren-rods";
  rods.castShadow = true;
  rods.receiveShadow = true;
  group.add(rods);

  return { group, tick: tickWind };
}

// ---- sway for hanging things -------------------------------------------------

export interface SwayOptions {
  /** Height of the pivot above the object's origin, in world metres (the
   * point it hangs from). Parts of one hanging thing that are separate meshes
   * must name the same world pivot: their phase comes from its x and z. */
  hang?: number;
  /** Peak swing in radians (default 0.05). */
  amplitude?: number;
  /** Natural swing rate in rad/s (default 2.2; a pendulum of length l
   * swings at about sqrt(9.8 / l)). */
  frequency?: number;
  /** Extra phase seed (default 0). */
  seed?: number;
}

const SWAY_VERT_COMMON = /* glsl */ `
uniform float swayTime;
uniform float swayHang;
uniform float swayAmp;
uniform float swayFreq;
uniform float swaySeed;
${WIND_GLSL}
`;

/** After <beginnormal_vertex>: rotate about the pivot in world space, then
 * bring the result back into object space so the rest of the chain is unchanged. */
const SWAY_VERT_NORMAL = /* glsl */ `
#include <beginnormal_vertex>
mat4 swayM = modelMatrix;
#ifdef USE_INSTANCING
  swayM = swayM * instanceMatrix;
#endif
#ifdef USE_BATCHING
  swayM = swayM * batchingMatrix;
#endif
mat4 swayInv = inverse(swayM);
vec3 swayPivot = (swayM * vec4(0.0, 0.0, 0.0, 1.0)).xyz + vec3(0.0, swayHang, 0.0);
mat3 swayR;
{
  float t = swayTime;
  float g = windGust(t, swayPivot);
  float ph = fract(sin(dot(floor(swayPivot.xz * 20.0) + 0.5, vec2(12.9898, 78.233)) + swaySeed) * 43758.5453) * 6.2831853;
  float w = swayFreq;
  // Pushed down the lane (bottom toward -z) by gusts, swinging about that.
  float rx = swayAmp * (0.7 * g + (0.3 + 0.6 * g) * sin(w * t + ph) + 0.15 * sin(1.73 * w * t + 2.1 * ph));
  float rz = swayAmp * (0.25 + 0.45 * g) * sin(0.91 * w * t + 1.3 * ph + 1.0);
  float cx = cos(rx), sx = sin(rx), cz = cos(rz), sz = sin(rz);
  mat3 Rx = mat3(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx);
  mat3 Rz = mat3(cz, sz, 0.0, -sz, cz, 0.0, 0.0, 0.0, 1.0);
  swayR = Rx * Rz;
  mat3 M3 = mat3(swayM);
  objectNormal = normalize(transpose(M3) * (swayR * (transpose(mat3(swayInv)) * objectNormal)));
}
`;

const SWAY_VERT_POS = /* glsl */ `
#include <begin_vertex>
{
  vec3 wp = (swayM * vec4(transformed, 1.0)).xyz;
  transformed = (swayInv * vec4(swayPivot + swayR * (wp - swayPivot), 1.0)).xyz;
}
`;

/** Make a MeshStandardMaterial (or Physical) sway gently about a pivot above
 * the origin of each object that wears it, in the lane's shared gusty wind.
 * Chains onto any existing onBeforeCompile (e.g. signs.ts `lightBox`). Returns
 * the same material. Driven by `tickWind` / `noren().tick`. Not for merged
 * geometry: the pivot is per object (or per instance). */
export function swayMaterial<M extends MeshStandardMaterial>(material: M, opts: SwayOptions = {}): M {
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey;
  const hang = opts.hang ?? 0;
  const amp = opts.amplitude ?? 0.05;
  const freq = opts.frequency ?? 2.2;
  const seed = opts.seed ?? 0;
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    shader.uniforms.swayTime = wind;
    shader.uniforms.swayHang = { value: hang };
    shader.uniforms.swayAmp = { value: amp };
    shader.uniforms.swayFreq = { value: freq };
    shader.uniforms.swaySeed = { value: seed };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${SWAY_VERT_COMMON}`)
      .replace("#include <beginnormal_vertex>", SWAY_VERT_NORMAL)
      .replace("#include <begin_vertex>", SWAY_VERT_POS);
  };
  material.customProgramCacheKey = () => `${prevKey.call(material)}|sway`;
  material.needsUpdate = true;
  return material;
}
