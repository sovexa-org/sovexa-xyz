/** The Sovexa gallery: a glazed display bay on the lane with three math
 * specimens on plinths, and the reception room behind it.
 *
 * The case's frame and base stay where street.ts puts them; this file fills
 * them. Inside, every wall, floor, ceiling and plinth is one merged mesh with
 * one shader that lights itself: three track spots pool on the specimens and
 * the wall behind each, with cone and distance falloff, the specimens and the
 * plinths shadow what is under them, and the rest of the bay falls off into a
 * warm dark lifted only by the cool street light coming through the glass.
 * The polished concrete floor reflects the room, traced analytically (the
 * room is boxes), smeared by the floor's unevenness and fading with distance.
 *
 * The back wall is a partition with an opening; through it the shader casts
 * the view ray into a deeper room that exists only there: a reception counter
 * under a downlight, a print on the far wall in its own wash, and the halo-lit
 * logo, all shifting in parallax as you walk past.
 *
 * The baked probes and the scene lights do not touch these surfaces, so the
 * light inside does not depend on the bake (the bake's probes sit inside the
 * case and would flood it evenly). Real lights: the three spots the case
 * always had, kept for the chrome's highlights, without shadows.
 *
 * The glass is two layers over the bay's front and sides: a film (added, as
 * light scattered by the water, so beads never darken what is behind) with rain
 * beads, runs and a band of condensation along the bottom (the room is warm)
 * that drops have cut through, plus a little vinyl lettering; and an additive
 * reflection of the street through the beads' normal map.
 *
 * Coordinates are the lot's (street.ts): x along the facade, y up, z out to
 * the lane, the case floor at `BASE`. Nothing here draws from the street's
 * seeded random stream. */
import {
  AdditiveBlending,
  BoxGeometry,
  type BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  type IUniform,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  PlaneGeometry,
  ShaderMaterial,
  SpotLight,
  SRGBColorSpace,
  UniformsLib,
  UniformsUtils,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SPECIMENS } from "./layout";
import { helix, sponge, trefoil } from "./specimens";
import { placard } from "./textures";

/** Case dimensions (street.ts builds the frame around these). */
export const BASE = 0.45;
const HH = 2.3;
const DD = 0.95;
const TOP = BASE + HH;
/** How far the room behind the partition reaches into the building. */
const DEEP = 3.4;
/** Plinths: half width, height. */
const PH = 0.19;
const PT = 0.72;
/** The opening in the partition, between the second and third plinths. */
const OPEN: [number, number] = [0.42, 1.78];
const OPEN_H = 2.05;

/** 1 on medium and high: floor reflections and soft shadows in the bay. */
export const galleryDetail: IUniform<number> = { value: 1 };

const f = (n: number) => n.toFixed(4);

const vertex = /* glsl */ `
  #include <fog_pars_vertex>
  attribute float kind;
  varying vec3 vPos;
  varying vec3 vN;
  varying float vKind;
  varying vec3 vEye;
  void main() {
    vPos = position;
    vN = normal;
    vKind = kind;
    vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const fragment = (W: number) => /* glsl */ `
  #include <fog_pars_fragment>
  uniform float detail;
  uniform sampler2D logo;
  varying vec3 vPos;
  varying vec3 vN;
  varying float vKind;
  varying vec3 vEye;

  #define HW ${f(W / 2)}
  #define BASE ${f(BASE)}
  #define TOP ${f(TOP)}
  #define DD ${f(DD)}
  #define DEEP ${f(DEEP)}
  #define PH ${f(PH)}
  #define PT ${f(PT)}
  #define PZ ${f(DD / 2)}
  #define SPACING ${f(W / 3)}

  // Materials.
  #define M_FLOOR 0.0
  #define M_CEIL 1.0
  #define M_WALL 2.0
  #define M_PLINTH 3.0
  #define M_COUNTER 4.0
  #define M_BACK 5.0
  #define M_CHROME 7.0
  #define M_OUT 9.0

  const vec3 WARM = vec3(1.0, 0.74, 0.5);
  const vec3 SOFT = vec3(1.0, 0.86, 0.7);
  const vec3 COOL = vec3(0.5, 0.62, 0.95);

  float h21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p), u = fract(p);
    u = u * u * (3.0 - 2.0 * u);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
  }

  bool inOpening(vec2 p) {
    return p.x > ${f(OPEN[0])} && p.x < ${f(OPEN[1])} && p.y < BASE + ${f(OPEN_H)};
  }

  vec3 plinthMin(int i) { return vec3(float(i - 1) * SPACING - PH, BASE, PZ - PH); }
  vec3 plinthMax(int i) { return vec3(float(i - 1) * SPACING + PH, BASE + PT, PZ + PH); }
  vec3 specimen(int i) { return vec3(float(i - 1) * SPACING, BASE + 1.05, PZ); }
  vec3 spotPos(int i) { return vec3(float(i - 1) * SPACING, TOP - 0.12, 0.66); }
  vec3 spotDir(int i) { return normalize(vec3(0.0, -1.33, -0.46)); }

  /** Slab test: entry distance along d, or -1. */
  float boxHit(vec3 o, vec3 d, vec3 bmin, vec3 bmax, out vec3 n) {
    vec3 inv = 1.0 / d;
    vec3 t0 = (bmin - o) * inv, t1 = (bmax - o) * inv;
    vec3 tmin = min(t0, t1), tmax = max(t0, t1);
    float tn = max(max(tmin.x, tmin.y), tmin.z);
    float tf = min(min(tmax.x, tmax.y), tmax.z);
    if (tf < max(tn, 0.0) || tn < 1e-4) return -1.0;
    n = tn == tmin.x ? vec3(-sign(d.x), 0.0, 0.0) : tn == tmin.y ? vec3(0.0, -sign(d.y), 0.0) : vec3(0.0, 0.0, -sign(d.z));
    return tn;
  }

  /** A cone light with an inverse-square falloff and a wide faint spill. */
  vec3 cone(vec3 p, vec3 n, vec3 pos, vec3 dir, float cosOut, float cosIn, float power, vec3 col, out vec3 l, out float dist) {
    vec3 L = pos - p;
    dist = length(L);
    l = L / dist;
    float ndl = max(dot(n, l), 0.0);
    float c = dot(-l, dir);
    float spot = smoothstep(cosOut, cosIn, c) + 0.05 * smoothstep(0.15, 0.9, c);
    return col * power * spot * ndl / (dist * dist + 0.04);
  }

  vec3 albedo(vec3 p, vec3 n, float mat) {
    float grain = vnoise(p.xz * 9.0 + p.y * 3.0) * 0.5 + vnoise(p.xy * 31.0 + p.z * 17.0) * 0.5;
    if (mat == M_FLOOR) return vec3(0.034, 0.033, 0.032) * (0.75 + 0.5 * vnoise(p.xz * 3.0) + 0.15 * grain);
    if (mat == M_CEIL) return vec3(0.025);
    if (mat == M_PLINTH) return vec3(0.62, 0.6, 0.56) * (0.96 + 0.06 * grain);
    if (mat == M_COUNTER) {
      if (n.y > 0.5) return vec3(0.42, 0.4, 0.37);
      // Dark oiled timber, vertical grain.
      return vec3(0.07, 0.045, 0.03) * (0.8 + 0.4 * vnoise(vec2(p.x * 60.0, p.y * 2.0)));
    }
    // Plaster: a warm mid grey.
    return vec3(0.3, 0.285, 0.265) * (0.93 + 0.1 * grain);
  }

  /** Light arriving at p (normal n): the radiance a white diffuser would show. */
  vec3 irradiance(vec3 p, vec3 n, float mat) {
    // The street through the glass: cool, from the front, less deep inside.
    float open = clamp((p.z + 1.2) / (DD + 1.2), 0.0, 1.0);
    vec3 e = COOL * (0.008 + 0.04 * max(n.z, 0.0) + 0.006 * max(-n.y, 0.0)) * (0.25 + 0.75 * open * open);
    // Warm bounce from the pools: a little everywhere in the bay.
    e += WARM * (0.022 + 0.02 * max(n.z, 0.0)) * open;
    vec3 l;
    float dist;
    if (p.z > 0.0) {
      for (int i = 0; i < 3; i++) {
        vec3 s = spotPos(i);
        vec3 c = cone(p, n, s, spotDir(i), 0.86, 0.965, 4.0, WARM, l, dist);
        if (dot(c, c) < 1e-8) continue;
        if (detail > 0.5) {
          // The specimen above shadows like a soft ball, the plinth like a box.
          vec3 toC = specimen(i) - p;
          float along = dot(toC, l);
          if (along > 0.0 && along < dist) {
            float miss = length(toC - l * along);
            c *= mix(0.25, 1.0, smoothstep(0.1, 0.26, miss));
          }
          vec3 bn;
          float tb = boxHit(p + n * 0.002, l, plinthMin(i), plinthMax(i), bn);
          if (tb > 0.0 && tb < dist) c *= 0.08;
        }
        e += c;
      }
    } else {
      // The room behind: a downlight over the counter, washes on the far wall.
      e += cone(p, n, vec3(1.1, TOP - 0.05, -1.72), vec3(0.0, -1.0, 0.0), 0.55, 0.9, 2.2, SOFT, l, dist);
      e += cone(p, n, vec3(1.1, TOP - 0.05, -2.75), normalize(vec3(0.0, -1.2, -0.65)), 0.7, 0.92, 1.4, SOFT, l, dist);
      e += cone(p, n, vec3(-1.7, TOP - 0.05, -2.75), normalize(vec3(0.0, -1.2, -0.65)), 0.8, 0.95, 2.6, WARM, l, dist);
      // Spill in through the opening.
      e += WARM * 0.03 * smoothstep(-2.0, 0.0, p.z) * max(n.z, 0.2);
    }
    // Corners and the feet of things gather shadow.
    float ao = 1.0;
    float dx = HW - abs(p.x), dy = min(p.y - BASE, TOP - p.y);
    ao *= mix(0.55, 1.0, smoothstep(0.0, 0.35, dx)) * mix(0.6, 1.0, smoothstep(0.0, 0.3, dy));
    if (p.z > 0.0) ao *= mix(0.5, 1.0, smoothstep(0.0, 0.3, p.z - 0.02 + (1.0 - abs(n.z)) * 0.3));
    else ao *= mix(0.6, 1.0, smoothstep(0.0, 0.3, p.z + DEEP));
    if (mat == M_FLOOR) {
      for (int i = 0; i < 3; i++) {
        vec3 a = plinthMin(i), b = plinthMax(i);
        vec2 q = max(max(a.xz - p.xz, p.xz - b.xz), 0.0);
        ao *= mix(0.35, 1.0, smoothstep(0.0, 0.18, length(q)));
      }
      vec2 q = max(max(vec2(0.25, -2.0) - p.xz, p.xz - vec2(1.85, -1.45)), 0.0);
      ao *= mix(0.4, 1.0, smoothstep(0.0, 0.2, length(q)));
    }
    return e * ao;
  }

  /** The far wall's print: a pale sheet with a fine line figure on it. */
  vec3 print(vec2 q, inout bool hit) {
    vec2 c = vec2(-1.7, BASE + 1.42);
    vec2 d = q - c;
    if (abs(d.x) > 0.42 || abs(d.y) > 0.32) return vec3(0);
    hit = true;
    if (abs(d.x) > 0.4 || abs(d.y) > 0.3) return vec3(0.02);
    if (abs(d.x) > 0.3 || abs(d.y) > 0.22) return vec3(0.7, 0.68, 0.64);
    float r = length(d * vec2(1.0, 1.15));
    float a = atan(d.y, d.x);
    float line = abs(fract(r * 22.0 + 0.6 * sin(a * 3.0)) - 0.5);
    return mix(vec3(0.08), vec3(0.7, 0.68, 0.64), smoothstep(0.08, 0.2, line) + smoothstep(0.17, 0.2, r));
  }

  /** Nearest surface along a ray in the room (bay and back room). */
  float trace(vec3 o, vec3 d, bool chrome, out vec3 n, out float mat) {
    vec3 inv = 1.0 / d;
    vec3 hi = vec3(HW, TOP, DD), lo = vec3(-HW, BASE, -DEEP);
    vec3 te = max((hi - o) * inv, (lo - o) * inv);
    float t = te.x;
    n = vec3(-sign(d.x), 0.0, 0.0);
    mat = M_WALL;
    if (te.y < t) { t = te.y; n = vec3(0.0, -sign(d.y), 0.0); mat = d.y > 0.0 ? M_CEIL : M_FLOOR; }
    if (te.z < t) { t = te.z; n = vec3(0.0, 0.0, -sign(d.z)); mat = d.z > 0.0 ? M_OUT : M_BACK; }
    // The partition, unless the ray goes through its opening.
    float tp = (0.02 - o.z) * inv.z;
    if (tp > 1e-4 && tp < t) {
      vec3 h = o + d * tp;
      if (!inOpening(h.xy)) { t = tp; n = vec3(0.0, 0.0, -sign(d.z)); mat = M_WALL; }
    }
    vec3 bn;
    for (int i = 0; i < 3; i++) {
      float tb = boxHit(o, d, plinthMin(i), plinthMax(i), bn);
      if (tb > 0.0 && tb < t) { t = tb; n = bn; mat = M_PLINTH; }
    }
    float tc = boxHit(o, d, vec3(0.25, BASE, -2.0), vec3(1.85, BASE + 0.95, -1.45), bn);
    if (tc > 0.0 && tc < t) { t = tc; n = bn; mat = M_COUNTER; }
    if (chrome) {
      for (int i = 0; i < 3; i++) {
        vec3 oc = o - specimen(i);
        float b = dot(oc, d);
        float c = dot(oc, oc) - 0.04;
        float disc = b * b - c;
        if (disc > 0.0) {
          float ts = -b - sqrt(disc);
          if (ts > 0.0 && ts < t) { t = ts; n = normalize(oc + d * ts); mat = M_CHROME; }
        }
      }
    }
    return t;
  }

  /** What a surface shows, without reflections. */
  vec3 shade(vec3 p, vec3 n, float mat, vec3 v) {
    if (mat == M_OUT) return vec3(0.012, 0.014, 0.02);
    if (mat == M_CHROME) {
      // The specimens in the floor: a bright rim and the pool's warm spark.
      float rim = pow(1.0 - abs(dot(n, v)), 2.0);
      return WARM * (0.25 + 0.9 * rim) + vec3(0.6) * pow(max(n.y, 0.0), 8.0);
    }
    vec3 col = albedo(p, n, mat) * irradiance(p, n, mat);
    if (mat == M_CEIL) {
      // Lenses of the deep room's downlights.
      vec2 q = p.xz;
      float lens = 0.0;
      lens += 1.0 - smoothstep(0.035, 0.045, length(q - vec2(1.1, -1.72)));
      lens += 1.0 - smoothstep(0.035, 0.045, length(q - vec2(1.1, -2.75)));
      lens += 1.0 - smoothstep(0.035, 0.045, length(q - vec2(-1.7, -2.75)));
      col += SOFT * 6.0 * lens;
    }
    if (mat == M_BACK) {
      bool framed = false;
      vec3 art = print(p.xy, framed);
      if (framed) col = art * irradiance(p, n, mat);
      // Halo-lit letters: a cool glow on the wall around them, the faces dark.
      vec2 uv = vec2((p.x - 1.1) / 1.4 + 0.5, (p.y - (BASE + 1.55)) / 0.35 + 0.5);
      if (uv.x > -0.2 && uv.x < 1.2 && uv.y > -0.6 && uv.y < 1.6) {
        float glow = textureLod(logo, uv, 4.5).r * 1.4 + textureLod(logo, uv, 2.5).r * 0.9;
        float face = (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) ? texture(logo, uv).r : 0.0;
        col = col * (1.0 - face * 0.8) + vec3(0.78, 0.86, 1.0) * (glow * 0.9 * (1.0 - face) + face * 0.05);
      }
    }
    if (mat == M_COUNTER && n.z > 0.5) {
      // A thin brass kick line and the counter's lit logo plate.
      if (abs(p.y - (BASE + 0.08)) < 0.012) col = WARM * 0.25;
    }
    return col;
  }

  /** Shade with the floor's reflection. */
  vec3 surface(vec3 p, vec3 n, float mat, vec3 v) {
    vec3 col = shade(p, n, mat, v);
    if (mat == M_FLOOR && detail > 0.5) {
      // Polished concrete: slightly uneven, so the mirror wobbles and smears.
      vec2 w = vec2(vnoise(p.xz * 4.0), vnoise(p.xz * 4.0 + 17.0)) - 0.5;
      vec3 nr = normalize(vec3(w.x * 0.05, 1.0, w.y * 0.05));
      vec3 r = reflect(v, nr);
      vec3 rn;
      float rm;
      float t = trace(p + nr * 0.002, r, true, rn, rm);
      vec3 seen = shade(p + nr * 0.002 + r * t, rn, rm, r);
      float cosT = clamp(-dot(v, nr), 0.0, 1.0);
      float fres = 0.04 + 0.96 * pow(1.0 - cosT, 5.0);
      col += seen * min(fres * 2.2 + 0.08, 0.8) * exp(-t * 0.7) * (0.6 + 0.4 * vnoise(p.xz * 13.0));
    }
    return col;
  }

  void main() {
    vec3 p = vPos;
    vec3 v = normalize(p - vEye);
    vec3 n = normalize(vN);
    vec3 col;
    if (vKind > 1.5 && vKind < 2.5) {
      if (inOpening(p.xy)) {
        vec3 hn;
        float hm;
        float t = trace(p - vec3(0.0, 0.0, 0.002), v, false, hn, hm);
        vec3 h = p - vec3(0.0, 0.0, 0.002) + v * t;
        col = surface(h, hn, hm, v);
      } else {
        col = surface(p, n, M_WALL, v);
        // The opening's reveal: a dark edge where the wall turns into it.
        float edge = min(min(abs(p.x - ${f(OPEN[0])}), abs(p.x - ${f(OPEN[1])})), p.y < BASE + ${f(OPEN_H)} ? 9.0 : abs(p.y - BASE - ${f(OPEN_H)}));
        if (p.x > ${f(OPEN[0] - 0.05)} && p.x < ${f(OPEN[1] + 0.05)} && p.y < BASE + ${f(OPEN_H + 0.05)}) col *= mix(0.15, 1.0, smoothstep(0.0, 0.05, edge));
      }
    } else {
      float mat = vKind < 0.5 ? M_FLOOR : vKind < 1.5 ? M_CEIL : M_PLINTH;
      col = surface(p, n, mat, v);
    }
    gl_FragColor = vec4(min(col, vec3(8.0)), 1.0);
    #include <fog_fragment>
  }
`;

/** The far wall's logotype, white on black, for the halo glow. */
function logoTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#fff";
  // The mark: a square cut by a diagonal, then the spaced capitals.
  ctx.lineWidth = 12;
  ctx.strokeRect(70, 68, 120, 120);
  ctx.beginPath();
  ctx.moveTo(70, 188);
  ctx.lineTo(190, 68);
  ctx.stroke();
  ctx.font = '300 132px "Helvetica Neue", "Arial", sans-serif';
  ctx.textBaseline = "middle";
  let x = 250;
  for (const ch of "SOVEXA") {
    ctx.fillText(ch, x, 132);
    x += ctx.measureText(ch).width + 34;
  }
  const t = new CanvasTexture(c);
  t.needsUpdate = true;
  return t;
}

/** The fascia's sign face: lit letters on a black acrylic face. */
function signTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 160;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#f2f4ff";
  ctx.strokeStyle = "#f2f4ff";
  ctx.lineWidth = 7;
  ctx.strokeRect(40, 42, 76, 76);
  ctx.beginPath();
  ctx.moveTo(40, 118);
  ctx.lineTo(116, 42);
  ctx.stroke();
  ctx.font = '400 92px "Helvetica Neue", "Arial", sans-serif';
  ctx.textBaseline = "middle";
  let x = 150;
  for (const ch of "SOVEXA") {
    ctx.fillText(ch, x, 84);
    x += ctx.measureText(ch).width + 22;
  }
  ctx.fillStyle = "#c9a26a";
  ctx.font = '500 40px "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", sans-serif';
  ctx.textAlign = "right";
  ctx.fillText("展示室", 984, 66);
  ctx.font = '500 26px ui-monospace, monospace';
  ctx.fillStyle = "#9aa3c0";
  ctx.fillText("SPECIMENS  ·  18–24", 984, 112);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Rain on the pane as a height field, 2048 x 768 over the bay's 6.6 x 2.3 m
 * (about 3 mm a texel): a great many tiny beads, a few larger drops, in
 * clumps where gusts threw them, and a few runs that slid down leaving a
 * dotted trail and a fat drop at the end. Returns the heights and a
 * tangent-space normal map of them, for the reflection layer. */
function beads(): { h: Float32Array; W: number; H: number; normal: CanvasTexture } {
  const W = 2048, H = 768;
  const h = new Float32Array(W * H);
  let s = 51713;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const drop = (x: number, y: number, r: number) => {
    const r2 = r * r;
    for (let py = Math.max(0, Math.floor(y - r)); py <= Math.min(H - 1, Math.ceil(y + r)); py++) {
      for (let px = Math.max(0, Math.floor(x - r)); px <= Math.min(W - 1, Math.ceil(x + r)); px++) {
        const d2 = ((px - x) ** 2 + (py - y) ** 2) / r2;
        if (d2 >= 1) continue;
        const i = py * W + px;
        h[i] = Math.max(h[i], Math.sqrt(1 - d2) * r * 0.6);
      }
    }
  };
  // Size: mostly a millimetre or two, rarely a centimetre (a steep power law).
  const size = () => 0.45 + 0.9 * rnd() + 4.5 * Math.pow(rnd(), 7);
  // Clumps: gaussian scatters of varying density and spread.
  for (let c = 0; c < 70; c++) {
    const cx = rnd() * W, cy = H * (0.05 + 0.9 * rnd());
    const spread = 20 + 110 * rnd();
    const n = Math.floor(40 + 380 * Math.pow(rnd(), 2));
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, d = spread * Math.sqrt(-2 * Math.log(1e-4 + rnd()));
      drop(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, size());
    }
  }
  // A thin even scatter between, denser toward the sill.
  for (let i = 0; i < 5000; i++) drop(rnd() * W, H * (1 - Math.pow(rnd(), 1.4)), 0.4 + 0.7 * rnd());
  // Runs.
  for (let i = 0; i < 16; i++) {
    let x = rnd() * W, y = rnd() * H * 0.55;
    const len = 80 + rnd() * 420;
    for (let t = 0; t < len && y < H - 3; t++) {
      y += 1;
      x += (rnd() - 0.5) * 0.5;
      if (rnd() < 0.5) drop(x, y, 0.55);
      if (rnd() < 0.03) drop(x + (rnd() - 0.5) * 2, y, 0.9 + rnd() * 0.9);
    }
    drop(x, y, 2.2 + rnd() * 1.6);
  }
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(W, H);
  const at = (x: number, y: number) => h[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let nx = -(at(x + 1, y) - at(x - 1, y)) * 1.2;
      let ny = (at(x, y + 1) - at(x, y - 1)) * 1.2;
      const l = Math.hypot(nx, ny, 1);
      nx /= l;
      ny /= l;
      img.data[i * 4] = (nx * 0.5 + 0.5) * 255;
      img.data[i * 4 + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i * 4 + 2] = (0.5 / l + 0.5) * 255;
      img.data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const normal = new CanvasTexture(c);
  normal.anisotropy = 8;
  normal.needsUpdate = true;
  return { h, W, H, normal };
}

/** The film over the glass, drawn additively: each bead only a thin rim of
 * scattered light (its body refracts, so shows what is behind), the
 * condensation along the foot that drops have cut clear lines through, and
 * a little white vinyl lettering. */
function filmTexture(wet: { h: Float32Array; W: number; H: number }): CanvasTexture {
  const { h, W, H } = wet;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(W, H);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (h[i] <= 0) continue;
      // Rim: where the surface is steep, mostly on the lower edge (the light
      // behind a bead gathers there).
      const gx = h[i + 1] - h[i - 1], gy = h[i + W] - h[i - W];
      const rim = Math.min(1, Math.hypot(gx, gy) * 0.9) * (0.55 + 0.45 * Math.max(0, Math.sign(gy)));
      img.data[i * 4] = 225;
      img.data[i * 4 + 1] = 232;
      img.data[i * 4 + 2] = 240;
      img.data[i * 4 + 3] = Math.min(255, (0.03 + 0.5 * rim) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  // Condensation: a soft band up from the sill, uneven along its top.
  let s = 9127;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let x = 0; x < W; x += 4) {
    const k = x / 2;
    const top = H * (0.74 + 0.05 * Math.sin(k * 0.011) + 0.03 * Math.sin(k * 0.037 + 1.3) + 0.02 * rnd());
    const g = ctx.createLinearGradient(0, top, 0, H);
    g.addColorStop(0, "rgba(214,206,196,0)");
    g.addColorStop(0.45, "rgba(214,206,196,0.24)");
    g.addColorStop(1, "rgba(214,206,196,0.46)");
    ctx.fillStyle = g;
    ctx.fillRect(x, top, 4, H - top);
  }
  // Drops that ran down through the fog left clear tracks.
  ctx.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 55; i++) {
    let x = rnd() * W;
    let y = H * (0.7 + 0.1 * rnd());
    const w = 1.0 + rnd() * 1.6;
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    while (y < H) {
      ctx.beginPath();
      ctx.arc(x, y, w, 0, Math.PI * 2);
      ctx.fill();
      y += 1.5;
      x += (rnd() - 0.5) * 0.7;
    }
  }
  ctx.globalCompositeOperation = "source-over";
  // Vinyl on the glass, right of centre, above the fog.
  ctx.fillStyle = "rgba(240,240,236,0.92)";
  ctx.font = '500 24px "Helvetica Neue", "Arial", sans-serif';
  ctx.fillText("S O V E X A   G A L L E R Y", 1490, 470);
  ctx.font = '400 17px ui-monospace, monospace';
  ctx.fillText("SPECIMENS OF COMPUTATION — OPEN 18:00–24:00", 1490, 500);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

const withKind = (g: BufferGeometry, kind: number): BufferGeometry => {
  g.setAttribute("kind", new Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(kind), 1));
  return g;
};

export interface GalleryOptions {
  /** Width of the glazed bay (the lot less its piers). */
  width: number;
  chrome: Material;
  darkMetal: Material;
  /** Turns the sign face's texture into the street's lit-sign material. */
  sign: (map: CanvasTexture, size: [number, number]) => Material;
}

export interface Gallery {
  /** Everything, in lot coordinates: add to the lot's group. */
  object: Group;
  /** Turns the specimens. */
  tick: (t: number, dt: number) => void;
}

export function gallery(o: GalleryOptions): Gallery {
  const W = o.width;
  const group = new Group();

  // ---- the lit room: one mesh, one draw -----------------------------------
  const parts: BufferGeometry[] = [];
  const floor = new PlaneGeometry(W, DD).rotateX(-Math.PI / 2).translate(0, BASE + 0.001, DD / 2);
  parts.push(withKind(floor, 0));
  const ceil = new PlaneGeometry(W, DD).rotateX(Math.PI / 2).translate(0, TOP - 0.001, DD / 2);
  parts.push(withKind(ceil, 1));
  parts.push(withKind(new PlaneGeometry(W, HH).translate(0, BASE + HH / 2, 0.02), 2));
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * (W / 3);
    parts.push(withKind(new BoxGeometry(PH * 2, PT, PH * 2).translate(x, BASE + PT / 2, DD / 2), 3));
  }
  const roomGeo = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
  for (const g of parts) g.dispose();
  const room = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment(W),
    fog: true,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      detail: galleryDetail,
      logo: { value: logoTexture() },
    },
  });
  // Roughly what the bay gives off, for the light bake.
  room.userData.emit = [0.09, 0.07, 0.05];
  group.add(new Mesh(roomGeo, room));

  // ---- steel: mullions, transom, the track and its spots, the fascia ------
  const steel: BufferGeometry[] = [];
  const bar = (w: number, h: number, d: number, x: number, y: number, z: number) => steel.push(new BoxGeometry(w, h, d).translate(x, y, z));
  for (const x of [-W / 6, W / 6]) bar(0.045, HH, 0.06, x, BASE + HH / 2, DD);
  bar(W, 0.05, 0.06, 0, TOP - 0.34, DD);
  for (const side of [-1, 1]) bar(0.05, 0.05, DD, side * W / 2, TOP - 0.34, DD / 2);
  bar(W - 0.2, 0.025, 0.04, 0, TOP - 0.03, 0.66);
  const lenses: BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * (W / 3);
    const tilt = Math.atan2(0.46, 1.33);
    const can = new CylinderGeometry(0.038, 0.032, 0.13, 16).rotateX(-tilt).translate(x, TOP - 0.12, 0.66);
    steel.push(can);
    steel.push(new BoxGeometry(0.012, 0.06, 0.012).translate(x, TOP - 0.05, 0.66));
    const lens = new CylinderGeometry(0.026, 0.026, 0.004, 16).rotateX(-tilt);
    lens.translate(x - 0, TOP - 0.12 - 0.066 * Math.cos(tilt), 0.66 - 0.066 * Math.sin(tilt));
    lenses.push(lens);
  }
  // The fascia band over the bay, standing on the case's top frame.
  bar(W + 0.1, 0.42, 0.06, 0, TOP + 0.33, DD - 0.01);
  group.add(new Mesh(mergeGeometries(steel.map((g) => (g.index ? g.toNonIndexed() : g))), o.darkMetal));
  for (const g of steel) g.dispose();
  group.add(new Mesh(mergeGeometries(lenses), new MeshBasicMaterial({ color: new Color(6, 5.2, 4.2) })));

  // The sign face.
  const signSize: [number, number] = [W * 0.56, 0.3];
  const sign = new Mesh(new PlaneGeometry(...signSize), o.sign(signTexture(), signSize));
  sign.position.set(0, TOP + 0.33, DD + 0.022);
  group.add(sign);

  // ---- the specimens -------------------------------------------------------
  const spinners: { mesh: Object3D; rate: Vector3 }[] = [];
  SPECIMENS.forEach((sp, i) => {
    const x = (i - 1) * (W / 3);
    let mesh: Object3D;
    if (sp.id === "trefoil") {
      mesh = new Mesh(trefoil(), o.chrome);
      mesh.scale.setScalar(0.27);
    } else if (sp.id === "sponge") {
      // Its own copy: one material drawn both instanced (the sponge) and not
      // (the other two) has its program re-resolved at every switch.
      mesh = sponge(o.chrome.clone(), 0.42);
    } else {
      mesh = new Mesh(helix(), o.chrome);
      mesh.scale.setScalar(0.17);
    }
    mesh.position.set(x, BASE + 1.05, DD / 2);
    group.add(mesh);
    const rate = sp.id === "helix" ? new Vector3(0.4, 0, 0) : sp.id === "trefoil" ? new Vector3(0.12, 0.3, 0) : new Vector3(0, 0.25, 0);
    spinners.push({ mesh, rate });
    // The placard on the plinth's face, catching the edge of the pool.
    const label = new Mesh(new PlaneGeometry(0.3, 0.15), new MeshBasicMaterial({ map: placard(`SPECIMEN 0${i + 1}`, sp.title, sp.note), color: new Color(0.75, 0.72, 0.68) }));
    label.position.set(x, BASE + 0.5, DD / 2 + PH + 0.002);
    group.add(label);
    // A real spot for the chrome's highlights (the room lights itself).
    const light = new SpotLight("#ffe2bf", 5, 3, 0.5, 0.6, 1.5);
    // Highlights only: the lower tiers drop it (budget.ts).
    light.userData.minor = true;
    light.position.set(x, TOP - 0.12, 0.66);
    light.target.position.set(x, BASE + 0.85, 0.2);
    group.add(light, light.target);
  });

  // ---- the glass -----------------------------------------------------------
  const panes: BufferGeometry[] = [new PlaneGeometry(W, HH).translate(0, BASE + HH / 2, DD)];
  for (const side of [-1, 1]) {
    const g = new PlaneGeometry(DD, HH);
    const uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * 0.14 + (side < 0 ? 0 : 0.86));
    g.rotateY(side * Math.PI / 2).translate(side * W / 2, BASE + HH / 2, DD / 2);
    panes.push(g);
  }
  const glassGeo = mergeGeometries(panes);
  for (const g of panes) g.dispose();
  const wet = beads();
  const film = new MeshBasicMaterial({ color: new Color(0.16, 0.15, 0.14), map: filmTexture(wet), transparent: true, blending: AdditiveBlending, depthWrite: false });
  const sheen = new MeshStandardMaterial({
    color: "#000000",
    normalMap: wet.normal,
    // Gentle: at full strength the beads bend the street's reflection onto
    // its dark parts and punch black holes in it.
    normalScale: new Vector2(0.3, 0.3),
    roughness: 0.14,
    metalness: 0,
    transparent: true,
    opacity: 0.55,
    blending: AdditiveBlending,
    depthWrite: false,
    envMapIntensity: 2.6,
  });
  // Steep bead normals at grazing angles can drive the near-mirror specular to
  // NaN, which the post chain's sanitize pass turns into black specks: keep
  // the additive layer finite and non-negative.
  sheen.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <dithering_fragment>",
      "#include <dithering_fragment>\n  vec3 sheenC = gl_FragColor.rgb;\n  if (!(sheenC.r == sheenC.r) || !(sheenC.g == sheenC.g) || !(sheenC.b == sheenC.b)) sheenC = vec3(0.0);\n  gl_FragColor = vec4(clamp(sheenC, 0.0, 16.0), gl_FragColor.a);",
    );
  };
  const filmMesh = new Mesh(glassGeo, film);
  filmMesh.renderOrder = 1;
  const sheenMesh = new Mesh(glassGeo, sheen);
  sheenMesh.renderOrder = 2;
  group.add(filmMesh, sheenMesh);

  return {
    object: group,
    tick: (_t, dt) => {
      for (const { mesh, rate } of spinners) {
        mesh.rotation.x += rate.x * dt;
        mesh.rotation.y += rate.y * dt;
      }
    },
  };
}
