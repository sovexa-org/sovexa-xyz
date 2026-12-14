/** The lane's hard-surface props, built in code at load instead of shipped as
 * scanned glTF: an outdoor air-conditioner condenser (plain and rusted), roller
 * shutters for doors and windows (one with graffiti), a ribbed galvanised bin,
 * a pavement utility cabinet, a plastic bottle crate, a tied rubbish bag, two
 * wooden planter boxes and a terracotta pot.
 *
 * Each model keeps the footprint, scale, pivot and facing of the scan it
 * replaces (street.ts sits every clone on the floor at its bounding-box
 * centre), so the placements did not change. Each is one merged mesh with one
 * material, so a placed prop costs a single draw.
 *
 * Geometry: real bevels where the silhouette shows them (extruded and rounded
 * boxes), a lathe for the round things, a profile swept into the shutter
 * slats, extruded shapes with real holes for the crate's lattice (no alpha),
 * a spiral tube for the fan guard, and a noise-displaced sphere for the bag.
 *
 * Materials: MeshStandardMaterial with the ageing computed in the shader from
 * object-space noise offset per placement, so no two clones wear alike and no
 * texture is fetched: painted steel that chips to bare metal and rusts and
 * streaks, scuffed plastic, weathered wood with mould, terracotta with salt
 * bloom and a damp foot, creased bag film (a physical material: a near-mirror
 * skin on the creases and a highlight smeared round the stretched film), and
 * soil. Albedo, roughness,
 * metalness and how much each part ages ride on vertex attributes. The only
 * images are two small canvases drawn at load: the graffiti and the cabinet's
 * stickers. */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  type ColorRepresentation,
  CylinderGeometry,
  Euler,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Matrix3,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Path,
  PlaneGeometry,
  Quaternion,
  Shape,
  SRGBColorSpace,
  type Texture,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";

export const PROP_IDS = [
  "exterior_aircon_unit",
  "rollershutter_door",
  "rollershutter_window_01",
  "metal_trash_can",
  "utility_box_01",
  "plastic_crate_01",
  "trashbag",
  "planter_box_01",
  "planter_box_02",
  "planter_pot_clay",
] as const;
export type PropId = (typeof PROP_IDS)[number];

// ---- small utilities ---------------------------------------------------------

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

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Smooth 3D value noise in [0, 1]. */
function noise3(x: number, y: number, z: number): number {
  const h = (i: number, j: number, k: number) => {
    const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const u = x - i, v = y - j, w = z - k;
  const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v), sw = w * w * (3 - 2 * w);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(h(i, j, k), h(i + 1, j, k), su), l(h(i, j + 1, k), h(i + 1, j + 1, k), su), sv),
    l(l(h(i, j, k + 1), h(i + 1, j, k + 1), su), l(h(i, j + 1, k + 1), h(i + 1, j + 1, k + 1), su), sv),
    sw,
  );
}

/** A transform: translation, XYZ Euler rotation, scale. */
function T(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): Matrix4 {
  return new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(sx, sy, sz));
}

/** A box with its edges and corners bevelled by r: 24 vertices, 44
 * triangles. Each vertex carries its face's normal, so a bevel's shading
 * blends from one face to the next like a rounded edge. */
function bevelBox(w: number, h: number, d: number, r: number): BufferGeometry {
  const e = [w / 2, h / 2, d / 2];
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  for (let c = 0; c < 8; c++) {
    const s = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1];
    for (let k = 0; k < 3; k++) {
      for (let j = 0; j < 3; j++) {
        pos.push(s[j] * (j === k ? e[j] : e[j] - r));
        nrm.push(j === k ? s[j] : 0);
      }
    }
  }
  const v = (corner: number, axis: number) => corner * 3 + axis;
  const tri = (a: number, b: number, c: number) => {
    // Convex and centred: a face points away from the origin.
    const P = (i: number, j: number) => pos[i * 3 + j];
    const ux = P(b, 0) - P(a, 0), uy = P(b, 1) - P(a, 1), uz = P(b, 2) - P(a, 2);
    const wx = P(c, 0) - P(a, 0), wy = P(c, 1) - P(a, 1), wz = P(c, 2) - P(a, 2);
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const out = nx * (P(a, 0) + P(b, 0) + P(c, 0)) + ny * (P(a, 1) + P(b, 1) + P(c, 1)) + nz * (P(a, 2) + P(b, 2) + P(c, 2));
    if (out >= 0) idx.push(a, b, c);
    else idx.push(a, c, b);
  };
  const quad = (a: number, b: number, c: number, d: number) => {
    tri(a, b, c);
    tri(a, c, d);
  };
  for (let k = 0; k < 3; k++) {
    const j1 = (k + 1) % 3, j2 = (k + 2) % 3;
    for (const sk of [0, 1]) {
      const corner = (b1: number, b2: number) => (sk << k) | (b1 << j1) | (b2 << j2);
      quad(v(corner(0, 0), k), v(corner(1, 0), k), v(corner(1, 1), k), v(corner(0, 1), k));
      // The bevel along the edge between this face and face j1.
      for (const s1 of [0, 1]) {
        const a = (sk << k) | (s1 << j1), b = a | (1 << j2);
        quad(v(a, k), v(b, k), v(b, j1), v(a, j1));
      }
    }
  }
  for (let c = 0; c < 8; c++) tri(v(c, 0), v(c, 1), v(c, 2));
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

/** A tube through points. */
const tube = (pts: Vector3[], r: number, seg = 16, radial = 6) =>
  new TubeGeometry(new CatmullRomCurve3(pts, false, "catmullrom", 0.4), seg, r, radial, false);

/** A rounded rectangle outline centred on (cx, cy). */
function roundRect(target: Shape | Path, cx: number, cy: number, w: number, h: number, r: number): void {
  const x0 = cx - w / 2, y0 = cy - h / 2, x1 = cx + w / 2, y1 = cy + h / 2;
  target.moveTo(x0 + r, y0);
  target.lineTo(x1 - r, y0);
  target.quadraticCurveTo(x1, y0, x1, y0 + r);
  target.lineTo(x1, y1 - r);
  target.quadraticCurveTo(x1, y1, x1 - r, y1);
  target.lineTo(x0 + r, y1);
  target.quadraticCurveTo(x0, y1, x0, y1 - r);
  target.lineTo(x0, y0 + r);
  target.quadraticCurveTo(x0, y0, x0 + r, y0);
}

/** Per-vertex surface: roughness, metalness, wear (how strongly the kind's
 * ageing applies: chips and rust, scuffs, grain), soil flag. */
type Surf = [number, number, number, number];

interface AddOptions {
  /** Texture coordinates: none (-1, the default), the geometry's own, or a
   * function of the untransformed vertex. */
  uv?: "none" | "keep" | ((p: Vector3, n: Vector3) => [number, number]);
  /** Brightness multiplier per untransformed vertex (baked occlusion). */
  shade?: (p: Vector3, n: Vector3) => number;
  /** Reverse the faces (for the inside of a shell). */
  flip?: boolean;
}

interface Chunk {
  pos: Float32Array;
  nrm: Float32Array;
  uv: Float32Array;
  col: Float32Array;
  srf: Float32Array;
  idx: Uint32Array;
}

/** Collects transformed geometry with colour and surface attributes into one mesh. */
class Part {
  private readonly chunks: Chunk[] = [];
  private vertices = 0;
  private readonly p = new Vector3();
  private readonly n = new Vector3();

  add(geo: BufferGeometry, m: Matrix4 | null, color: ColorRepresentation, surf: Surf, o: AddOptions = {}): this {
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const P = geo.attributes.position.array, N = geo.attributes.normal.array, U = geo.attributes.uv?.array;
    const count = geo.attributes.position.count;
    const c = new Color(color);
    const e = (m ?? new Matrix4()).elements;
    const k = new Matrix3().getNormalMatrix(m ?? new Matrix4()).elements;
    const sign = o.flip ? -1 : 1;
    const ch: Chunk = {
      pos: new Float32Array(count * 3),
      nrm: new Float32Array(count * 3),
      uv: new Float32Array(count * 2).fill(-1),
      col: new Float32Array(count * 3),
      srf: new Float32Array(count * 4),
      idx: new Uint32Array(geo.index ? geo.index.count : count),
    };
    const { p, n } = this;
    const uvFn = typeof o.uv === "function" ? o.uv : null;
    for (let i = 0; i < count; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
      if (uvFn || o.shade) {
        p.set(x, y, z);
        n.set(nx, ny, nz);
      }
      if (uvFn) [ch.uv[i * 2], ch.uv[i * 2 + 1]] = uvFn(p, n);
      else if (o.uv === "keep" && U) {
        ch.uv[i * 2] = U[i * 2];
        ch.uv[i * 2 + 1] = U[i * 2 + 1];
      }
      const s = o.shade ? o.shade(p, n) : 1;
      ch.pos[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
      ch.pos[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      ch.pos[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      const tx = k[0] * nx + k[3] * ny + k[6] * nz, ty = k[1] * nx + k[4] * ny + k[7] * nz, tz = k[2] * nx + k[5] * ny + k[8] * nz;
      const l = sign / (Math.hypot(tx, ty, tz) || 1);
      ch.nrm[i * 3] = tx * l;
      ch.nrm[i * 3 + 1] = ty * l;
      ch.nrm[i * 3 + 2] = tz * l;
      ch.col[i * 3] = c.r * s;
      ch.col[i * 3 + 1] = c.g * s;
      ch.col[i * 3 + 2] = c.b * s;
      ch.srf.set(surf, i * 4);
    }
    const base = this.vertices;
    const I = geo.index?.array;
    for (let t = 0; t < ch.idx.length; t += 3) {
      const a = I ? I[t] : t, b = I ? I[t + 1] : t + 1, d = I ? I[t + 2] : t + 2;
      ch.idx[t] = base + a;
      ch.idx[t + 1] = base + (o.flip ? d : b);
      ch.idx[t + 2] = base + (o.flip ? b : d);
    }
    this.vertices += count;
    this.chunks.push(ch);
    return this;
  }

  geometry(): BufferGeometry {
    const join = (key: keyof Chunk, size: number) => {
      const out = key === "idx" ? new Uint32Array(this.chunks.reduce((s, c) => s + c.idx.length, 0)) : new Float32Array(this.vertices * size);
      let at = 0;
      for (const c of this.chunks) {
        out.set(c[key], at);
        at += c[key].length;
      }
      return out;
    };
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(join("pos", 3), 3));
    g.setAttribute("normal", new BufferAttribute(join("nrm", 3), 3));
    g.setAttribute("uv", new BufferAttribute(join("uv", 2), 2));
    g.setAttribute("color", new BufferAttribute(join("col", 3), 3));
    g.setAttribute("surf", new BufferAttribute(join("srf", 4), 4));
    g.setIndex(new BufferAttribute(join("idx", 1), 1));
    return g;
  }
}

/** A parametric grid surface over (u, v) in [0, 1]^2 with smooth normals. */
function grid(nu: number, nv: number, f: (u: number, v: number) => Vector3, closedU = false): BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const cols = closedU ? nu : nu + 1;
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i < cols; i++) {
      const p = f(i / nu, j / nv);
      pos.push(p.x, p.y, p.z);
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const i1 = closedU ? (i + 1) % nu : i + 1;
      const a = j * cols + i, b = j * cols + i1, c = (j + 1) * cols + i, d = (j + 1) * cols + i1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---- materials -------------------------------------------------------------

type Kind = "paint" | "plastic" | "wood" | "clay" | "film";

interface MaterialOptions {
  /** 0 clean to 1 badly rusted (paint). */
  rust?: number;
  /** Object-space height band where grime gathers: full below [0], none above [1]. */
  low?: [number, number];
  /** How much rain darkens upward faces (0 sealed, 1 porous). */
  porous?: number;
  /** Stickers or graffiti (sRGB with alpha), sampled where uv >= 0. */
  decal?: Texture;
}

const VERTEX_PARS = /* glsl */ `
attribute vec4 surf;
varying vec4 vSurf;
varying vec3 vLocal;
varying vec3 vSeed;
varying vec3 vWN;
varying vec2 vPUv;
#ifdef PROP_FILM
varying vec3 vFilmTan;
#endif
`;

const VERTEX_MAIN = /* glsl */ `
vSurf = surf;
vLocal = position;
vPUv = uv;
// A per-placement offset into the noise, so clones age differently.
vSeed = fract(modelMatrix[3].xyz * vec3(0.1373, 0.2713, 0.1931) + vec3(0.11, 0.37, 0.73)) * 37.0;
vWN = normalize(mat3(modelMatrix) * objectNormal);
#ifdef PROP_FILM
// Round the bag's upright axis, in view space: the way the film is stretched
// over what's inside (fragment side makes it a tangent).
vFilmTan = mat3(modelViewMatrix) * vec3(-position.z, 0.0, position.x);
#endif
`;

const FRAGMENT_PARS = /* glsl */ `
varying vec4 vSurf;
varying vec3 vLocal;
varying vec3 vSeed;
varying vec3 vWN;
varying vec2 vPUv;
uniform float uRust;
uniform vec2 uLow;
uniform float uPorous;
#ifdef PROP_DECAL
uniform sampler2D uDecal;
#endif
float pRough, pMetal, pHeight;
#ifdef PROP_FILM
varying vec3 vFilmTan;
float pCoatRough = 0.1, pAniso = 0.0;
#endif

float pHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float pNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(pHash(i), pHash(i + vec3(1, 0, 0)), f.x), mix(pHash(i + vec3(0, 1, 0)), pHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(pHash(i + vec3(0, 0, 1)), pHash(i + vec3(1, 0, 1)), f.x), mix(pHash(i + vec3(0, 1, 1)), pHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
// Noise faded to its mean once its cells shrink below a pixel (fw: the
// footprint of one pixel in the noise's own units), so far props don't shimmer.
float pNoiseF(vec3 x, float fw) {
  return mix(pNoise(x), 0.5, smoothstep(0.35, 0.9, fw));
}
float pFbm(vec3 p, float fw) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * pNoiseF(p, fw);
    p = p * 2.03 + 7.31;
    fw *= 2.03;
    a *= 0.5;
  }
  return s / 0.9375;
}
float pRidge(vec3 p, float fw) {
  float r = 1.0 - abs(2.0 * pNoise(p) - 1.0);
  return mix(r * r, 0.45, smoothstep(0.35, 0.9, fw));
}
// Bump from a height in metres (three's derivative bump, own name).
vec3 pBump(vec3 surfPos, vec3 surfNorm, vec2 dHdxy, float faceDir) {
  vec3 sx = dFdx(surfPos), sy = dFdy(surfPos);
  vec3 r1 = cross(sy, surfNorm), r2 = cross(surfNorm, sx);
  float det = dot(sx, r1) * faceDir;
  vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
  return normalize(abs(det) * surfNorm - grad);
}
`;

/** Runs after the vertex colour is applied: ages the albedo and sets the
 * roughness, metalness and bump height for the kind. */
const FRAGMENT_SURFACE = /* glsl */ `
{
  float px = length(fwidth(vLocal));
  vec3 p = vLocal + vSeed;
  pRough = vSurf.x;
  pMetal = vSurf.y;
  pHeight = 0.0;
  float wear = vSurf.z;
  float low = 1.0 - smoothstep(uLow.x, uLow.y, vLocal.y);
  #ifdef PROP_DECAL
  {
    float inside = step(0.0, vPUv.x);
    vec4 d = texture2D(uDecal, clamp(vPUv, 0.0, 1.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, d.rgb, d.a * inside);
    pRough = mix(pRough, 0.35, d.a * inside * 0.5);
  }
  #endif
  #ifdef PROP_PAINT
  {
    float n1 = pFbm(p * 6.0, px * 6.0);
    float n2 = pFbm(p * 38.0 + 3.1, px * 38.0);
    float n3 = pNoiseF(p * 90.0, px * 90.0);
    diffuseColor.rgb *= 0.9 + 0.2 * n1;
    float on = step(0.001, wear);
    // Chips: the paint flakes off where the fine field peaks, more on worn parts.
    float cf = n2 * 0.7 + n1 * 0.3 + 0.1 * low;
    float tc = 0.78 - 0.14 * wear - 0.12 * uRust;
    float chip = smoothstep(tc, tc + 0.015, cf) * on;
    float lip = smoothstep(tc - 0.06, tc, cf) * on * (1.0 - chip);
    // Rust: inside the bigger chips and in blooms low down.
    float rf = n1 * 0.6 + n2 * 0.4 + 0.32 * low * uRust;
    float rust = smoothstep(0.8 - 0.3 * uRust, 0.88 - 0.3 * uRust, rf) * wear;
    rust = max(rust, chip * smoothstep(0.55, 0.8, n1 + uRust * 0.5));
    // Rust and dirt run down the faces in streaks.
    float st = pNoiseF(vec3(p.x * 48.0, p.y * 2.2, p.z * 48.0), px * 48.0) * pNoise(vec3(p.x * 9.0, p.y * 0.8, p.z * 9.0));
    float streak = smoothstep(0.22, 0.55, st) * wear * (0.3 + 0.7 * uRust);
    vec3 rustC = mix(vec3(0.13, 0.05, 0.022), vec3(0.42, 0.17, 0.06), n3 * 0.5 + n2 * 0.5);
    vec3 steel = vec3(0.34, 0.33, 0.32) * (0.8 + 0.4 * n3);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.6, 0.47, 0.36), streak * 0.65);
    diffuseColor.rgb *= 1.0 - lip * 0.3;
    diffuseColor.rgb = mix(diffuseColor.rgb, steel, chip);
    diffuseColor.rgb = mix(diffuseColor.rgb, rustC, rust);
    diffuseColor.rgb *= 1.0 - 0.4 * low * wear;
    pRough = mix(vSurf.x * (0.85 + 0.3 * n2), 0.42, chip);
    pRough = mix(pRough, 0.92, rust);
    pMetal = mix(vSurf.y, 0.85, chip * (1.0 - rust)) * (1.0 - rust);
    pHeight = (-0.0003 * chip + 0.0005 * rust * n3 + 0.00015 * n1) * on;
  }
  #endif
  #ifdef PROP_PLASTIC
  {
    float n1 = pFbm(p * 8.0, px * 8.0);
    float sc = pNoiseF(vec3(p.x * 5.0, p.y * 110.0, p.z * 5.0), px * 110.0);
    float scuff = smoothstep(0.62, 0.85, sc) * smoothstep(0.4, 0.7, n1) * wear;
    diffuseColor.rgb *= 0.88 + 0.24 * n1;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.6 + 0.02, scuff * 0.55);
    diffuseColor.rgb *= 1.0 - 0.45 * low * wear;
    pRough = mix(vSurf.x * (0.85 + 0.3 * n1), 0.85, scuff);
    pHeight = 0.0003 * n1 - 0.00015 * scuff;
  }
  #endif
  #ifdef PROP_WOOD
  if (vSurf.w < 0.5) {
    // uv: x along the grain, y across it, in metres; offset per board.
    vec2 g = vPUv;
    float warp = pFbm(vec3(g.x * 2.5, g.y * 9.0, vSeed.y), px * 9.0);
    float rings = fract(g.y * 26.0 + warp * 2.5 + pNoise(vec3(g.x * 0.7, 0.0, vSeed.z)) * 2.0);
    float line = smoothstep(0.0, 0.18, rings) * smoothstep(1.0, 0.55, rings);
    line = mix(line, 0.6, smoothstep(0.3, 0.8, px * 26.0));
    float fib = pNoiseF(vec3(g.x * 5.0, g.y * 380.0, vSeed.x), px * 380.0);
    float n1 = pFbm(p * 9.0, px * 9.0);
    diffuseColor.rgb *= (0.8 + 0.25 * line) * (0.88 + 0.24 * fib) * (0.8 + 0.4 * pNoise(vec3(g.x * 1.5, g.y * 22.0, vSeed.x)));
    // Silvered by the weather, black mould in blotches, a dark damp foot.
    float grey = smoothstep(0.35, 0.75, n1) * 0.5 * wear;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.33))) * 1.15, grey);
    float mould = smoothstep(0.6, 0.78, pFbm(p * 14.0 + 5.0, px * 14.0) + 0.15 * low) * wear;
    diffuseColor.rgb *= 1.0 - 0.6 * mould;
    diffuseColor.rgb *= 1.0 - 0.45 * low * wear;
    pRough = vSurf.x * (0.9 + 0.2 * fib);
    pMetal = 0.0;
    pHeight = 0.0008 * line + 0.0003 * fib + 0.0004 * mould;
  }
  #endif
  #ifdef PROP_CLAY
  if (vSurf.w < 0.5) {
    float n1 = pFbm(p * 12.0, px * 12.0);
    float n2 = pNoiseF(p * 170.0, px * 170.0);
    diffuseColor.rgb *= (0.84 + 0.32 * n1) * (0.9 + 0.2 * n2);
    // Salt bloom: patchy white, heaviest near the foot and under the rim.
    float zone = low;
    float bloom = smoothstep(0.5, 0.8, pFbm(p * 7.0 + 9.0, px * 7.0) + 0.3 * zone) * wear;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52, 0.48, 0.43), bloom * 0.42);
    // A damp band at the foot, with green-black algae in it.
    float damp = (1.0 - smoothstep(0.0, 0.035 + 0.04 * n1, vLocal.y)) * wear;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.42, 0.45, 0.36), damp);
    // Throwing rings from the wheel, and dirt run down from the rim.
    float ring = sin(vLocal.y * 420.0 + n1 * 4.0);
    diffuseColor.rgb *= 1.0 + 0.04 * ring;
    float run = smoothstep(0.45, 0.75, pNoiseF(vec3(p.x * 40.0, p.y * 3.0, p.z * 40.0), px * 40.0)) * smoothstep(0.08, 0.2, vLocal.y) * wear;
    diffuseColor.rgb *= 1.0 - 0.3 * run;
    pRough = vSurf.x * (0.92 + 0.12 * n2);
    pHeight = 0.0004 * n2 + 0.0004 * n1 + 0.00015 * ring;
  }
  #endif
  #if defined( PROP_WOOD ) || defined( PROP_CLAY )
  if (vSurf.w >= 0.5) {
    // Soil: crumbs and the odd pale grit.
    float crumb = pNoiseF(p * 160.0, px * 160.0);
    float clod = pFbm(p * 30.0, px * 30.0);
    diffuseColor.rgb *= 0.55 + 0.6 * crumb * clod + 0.3 * step(0.93, crumb);
    pRough = 0.95;
    pMetal = 0.0;
    pHeight = 0.0015 * crumb + 0.002 * clod;
  }
  #endif
  #ifdef PROP_FILM
  {
    // Creases: ridged noise at three scales, sharp folds and fine crinkle.
    float r1 = pRidge(p * 7.0, px * 7.0);
    float r2 = pRidge(p * 19.0 + 4.0, px * 19.0);
    float r3 = pRidge(p * 53.0 + 9.0, px * 53.0);
    pHeight = 0.004 * r1 + 0.0028 * r2 + 0.0016 * r3;
    float n1 = pNoise(p * 5.0);
    diffuseColor.rgb *= 0.85 + 0.3 * n1;
    // Stretched film is glossier than the slack, scuffed folds. Its skin is
    // a separate, near-mirror layer (the clearcoat, on the creased normal),
    // so every crinkle facing a lamp throws a sharp glint, and the drawn
    // polyethylene's grain smears the broad highlight round the bag
    // (anisotropy, strongest where the film is pulled smooth).
    float slack = smoothstep(0.35, 0.8, r2);
    pRough = vSurf.x * (0.75 + 0.5 * r2);
    pCoatRough = mix(0.06, 0.2, slack * 0.7 + 0.3 * pNoiseF(p * 31.0, px * 31.0));
    pAniso = 0.6 * (1.0 - slack);
    pMetal = 0.0;
  }
  #endif
  // Rain: upward faces hold a film of water; porous ones darken.
  float up = smoothstep(0.35, 0.85, (gl_FrontFacing ? 1.0 : -1.0) * normalize(vWN).y);
  pRough = mix(pRough, min(pRough, 0.12), up * 0.85);
  diffuseColor.rgb *= mix(1.0, 1.0 - 0.38 * uPorous, up);
  #ifdef PROP_FILM
  pCoatRough = mix(pCoatRough, 0.05, up * 0.85);
  #endif
}
`;

/** Bag film only (a physical material): the skin's roughness, and the
 * anisotropy frame from the bag's own axis rather than the uv (it has none). */
const FILM_LAYERS = /* glsl */ `
#ifdef PROP_FILM
{
  // Widened by how fast the creased normal turns across the pixel, so the
  // fine crinkle glints fade to a sheen at a distance instead of sparkling.
  vec3 dn = max(abs(dFdx(normal)), abs(dFdy(normal)));
  material.clearcoatRoughness = min(max(pCoatRough, 0.045) + max(max(dn.x, dn.y), dn.z), 1.0);
  vec3 t = vFilmTan - normal * dot(normal, vFilmTan);
  float tl = dot(t, t);
  // At the poles of the axis there is no "round": no smear.
  float a = tl > 1e-10 ? pAniso : 0.0;
  t = tl > 1e-10 ? t * inversesqrt(tl) : normalize(cross(normal, abs(normal.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  material.anisotropy = a;
  material.alphaT = mix(pow2(material.roughness), 1.0, pow2(a));
  material.anisotropyT = t;
  material.anisotropyB = cross(normal, t);
}
#endif
`;

const POROUS: Record<Kind, number> = { paint: 0.15, plastic: 0.05, wood: 1, clay: 1, film: 0 };

function propMaterial(kind: Kind, color: Color, o: MaterialOptions): MeshStandardMaterial {
  // The bag film needs the physical model's clearcoat and anisotropy (both
  // set per fragment in FILM_LAYERS); everything else is plain standard.
  const m =
    kind === "film"
      ? new MeshPhysicalMaterial({ color, vertexColors: true, roughness: 1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1, anisotropy: 0.5, specularIntensity: 1 })
      : new MeshStandardMaterial({ color, vertexColors: true, roughness: 1, metalness: 0 });
  m.defines = { [`PROP_${kind.toUpperCase()}`]: "" };
  if (o.decal) m.defines.PROP_DECAL = "";
  const uniforms = {
    uRust: { value: o.rust ?? 0 },
    uLow: { value: new Vector2(...(o.low ?? [0, 0.1])) },
    uPorous: { value: o.porous ?? POROUS[kind] },
    uDecal: { value: o.decal ?? null },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX_PARS}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAGMENT_PARS}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${FRAGMENT_SURFACE}`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp(pRough, 0.04, 1.0);")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = pMetal;")
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\nnormal = pBump(-vViewPosition, normal, vec2(dFdx(pHeight), dFdy(pHeight)), faceDirection);",
      )
      // The skin follows the creases too (three gives it the unbumped normal).
      .replace("#include <clearcoat_normal_fragment_maps>", "#include <clearcoat_normal_fragment_maps>\n#ifdef PROP_FILM\nclearcoatNormal = normal;\n#endif")
      .replace("#include <lights_physical_fragment>", `#include <lights_physical_fragment>\n${FILM_LAYERS}`);
  };
  m.customProgramCacheKey = () => `propgen-${kind}${o.decal ? "-decal" : ""}`;
  return m;
}

/** One mesh from a part. The vertex colours are divided by their area-weighted
 * mean, which becomes the material colour, so anything that reads the
 * material's albedo (the light bake) sees the right average. */
function finish(part: Part, kind: Kind, name: string, o: MaterialOptions = {}): Mesh {
  const geo = part.geometry();
  const P = geo.attributes.position.array as Float32Array;
  const C = geo.attributes.color.array as Float32Array;
  const I = geo.index!.array;
  const sum = [0, 0, 0];
  let area = 0;
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let t = 0; t < I.length; t += 3) {
    const i0 = I[t], i1 = I[t + 1], i2 = I[t + 2];
    a.fromArray(P, i0 * 3);
    b.fromArray(P, i1 * 3).sub(a);
    c.fromArray(P, i2 * 3).sub(a);
    const s = b.cross(c).length();
    area += s;
    for (let k = 0; k < 3; k++) sum[k] += s * (C[i0 * 3 + k] + C[i1 * 3 + k] + C[i2 * 3 + k]) / 3;
  }
  const mean = new Color(sum[0] / area, sum[1] / area, sum[2] / area);
  for (let i = 0; i < C.length; i += 3) {
    C[i] /= mean.r;
    C[i + 1] /= mean.g;
    C[i + 2] /= mean.b;
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  const mat = propMaterial(kind, mean, o);
  mat.name = `propgen_${name}`;
  const mesh = new Mesh(geo, mat);
  mesh.name = name;
  return mesh;
}

/** The same geometry with its own material: another colour (multiplied in)
 * and options. */
function variant(base: Mesh, kind: Kind, name: string, tint: ColorRepresentation, o: MaterialOptions): Mesh {
  const mat = propMaterial(kind, (base.material as MeshStandardMaterial).color.clone().multiply(new Color(tint)), o);
  mat.name = `propgen_${name}`;
  const mesh = new Mesh(base.geometry, mat);
  mesh.name = name;
  return mesh;
}

// ---- air-conditioner condenser ---------------------------------------------

/** An outdoor condenser: a bevelled sheet-metal case with the fan opening
 * through it, a three-blade fan, a domed spiral wire guard, a raised service
 * panel, a coil guard down the open side, the valve cover with its insulated
 * refrigerant lines, channel feet and a drain hose. Front +z, the scan's
 * bounds (x -0.39..0.41, y -0.32..0.61, z -0.22..0.16). */
function aircon(): Mesh {
  const part = new Part();
  const cream = "#b1afa6";
  const paint: Surf = [0.48, 0, 0.6, 0];
  const W = 0.76, H = 0.52, D = 0.24, cy = 0.34, bev = 0.008;
  const fan = { x: -0.12, y: cy, r: 0.2 };
  // Case: a rounded rectangle extruded front to back, with the fan's round
  // tunnel through it (its wall is the shroud).
  const outline = new Shape();
  roundRect(outline, 0, cy, W - 2 * bev, H - 2 * bev, 0.018);
  const hole = new Path();
  hole.absarc(fan.x, fan.y, fan.r + bev, 0, Math.PI * 2, true);
  outline.holes.push(hole);
  const caseGeo = new ExtrudeGeometry(outline, { depth: D, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 14 });
  part.add(caseGeo, T(0, 0, -0.13 + bev), cream, paint, {
    // The shroud darkens toward the back.
    shade: (p) => (Math.hypot(p.x - fan.x, p.y - fan.y) < fan.r + 0.004 ? 0.25 + 0.75 * smooth(0, D, p.z) : 1),
  });
  // Coil behind the fan, motor and hub.
  part.add(new CircleGeometry(fan.r + 0.002, 40), T(fan.x, fan.y, -0.1), "#0f100f", [0.7, 0.2, 0, 0]);
  part.add(new CylinderGeometry(0.055, 0.06, 0.07, 20), T(fan.x, fan.y, -0.06, Math.PI / 2), "#262728", [0.5, 0.3, 0, 0]);
  part.add(new CylinderGeometry(0.035, 0.042, 0.035, 20), T(fan.x, fan.y, 0.0, Math.PI / 2), "#2d2f31", [0.45, 0, 0, 0]);
  // Three swept, pitched blades (both faces).
  for (let k = 0; k < 3; k++) {
    const a0 = (k / 3) * Math.PI * 2 + 0.4;
    const blade = grid(6, 5, (u, v) => {
      const r = 0.035 + u * 0.15;
      const span = 0.55 + 0.35 * u;
      const a = a0 + (v - 0.5) * span + u * 0.35;
      const z = 0.005 + (v - 0.5) * 0.045 * (1 - 0.4 * u);
      return new Vector3(fan.x + Math.cos(a) * r, fan.y + Math.sin(a) * r, z);
    });
    part.add(blade.clone(), null, "#4b4e51", [0.45, 0, 0, 0]);
    part.add(blade, null, "#4b4e51", [0.45, 0, 0, 0], { flip: true });
  }
  // Domed spiral guard, four spokes and a rim ring.
  const front = 0.126;
  const dome = (r: number) => front + 0.006 + 0.022 * (1 - (r / 0.21) ** 2);
  const spiral: Vector3[] = [];
  const turns = 7, per = 36;
  for (let i = 0; i <= turns * per; i++) {
    const t = i / (turns * per);
    const r = 0.035 + t * 0.17;
    const a = (i / per) * Math.PI * 2;
    spiral.push(new Vector3(fan.x + Math.cos(a) * r, fan.y + Math.sin(a) * r, dome(r)));
  }
  const wire = "#c4c3bd";
  const wireSurf: Surf = [0.45, 0.2, 0.35, 0];
  part.add(new TubeGeometry(new CatmullRomCurve3(spiral), turns * per, 0.0022, 3, false), null, wire, wireSurf);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const pts = [0.03, 0.1, 0.16, 0.214].map((r) => new Vector3(fan.x + Math.cos(a) * r, fan.y + Math.sin(a) * r, dome(r) + 0.0035));
    part.add(tube(pts, 0.0025, 8, 4), null, wire, wireSurf);
  }
  part.add(new CylinderGeometry(0.03, 0.03, 0.006, 16), T(fan.x, fan.y, dome(0) + 0.004, Math.PI / 2), "#d0cdc4", [0.4, 0, 0.2, 0]);
  // Raised service panel on the right of the front, with its screws.
  const panel = new Shape();
  roundRect(panel, 0, 0, 0.19, 0.4, 0.02);
  part.add(new ExtrudeGeometry(panel, { depth: 0.002, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.003, bevelSegments: 1, curveSegments: 6 }), T(0.235, cy, front), cream, paint);
  for (const [sx, sy] of [[0.16, cy + 0.18], [0.31, cy + 0.18], [0.16, cy - 0.18], [0.31, cy - 0.18], [-0.35, 0.57], [-0.35, 0.11]]) {
    part.add(new CylinderGeometry(0.006, 0.006, 0.004, 8), T(sx, sy, front + 0.005, Math.PI / 2), "#8e8b84", [0.4, 0.7, 0.9, 0]);
  }
  // Coil guard bars down the open left side, the dark coil behind them.
  part.add(new PlaneGeometry(0.2, 0.4), T(-W / 2 - 0.0005, cy, -0.01, 0, -Math.PI / 2), "#3a3122", [0.6, 0.5, 0, 0]);
  for (let k = 0; k < 6; k++) {
    const y = 0.16 + k * 0.074;
    part.add(new CylinderGeometry(0.0025, 0.0025, 0.22, 4), T(-0.3905, y, -0.01, Math.PI / 2), wire, wireSurf);
  }
  // Valve cover on the right side and the two insulated lines to the wall.
  part.add(bevelBox(0.026, 0.2, 0.16, 0.006), T(0.3925, 0.29, 0.01), cream, paint);
  const tape = "#c9c1ab";
  part.add(tube([new Vector3(0.392, 0.33, -0.05), new Vector3(0.394, 0.33, -0.14), new Vector3(0.37, 0.4, -0.198), new Vector3(0.31, 0.52, -0.205), new Vector3(0.27, 0.597, -0.205)], 0.011, 20, 7), null, tape, [0.75, 0, 0.6, 0]);
  part.add(tube([new Vector3(0.392, 0.25, -0.05), new Vector3(0.394, 0.25, -0.15), new Vector3(0.36, 0.33, -0.2), new Vector3(0.32, 0.46, -0.205), new Vector3(0.3, 0.58, -0.205)], 0.008, 20, 6), null, tape, [0.75, 0, 0.6, 0]);
  for (const y of [0.33, 0.25]) part.add(new CylinderGeometry(0.008, 0.008, 0.02, 6), T(0.4, y, -0.035, Math.PI / 2), "#b0703f", [0.35, 1, 0.4, 0]);
  // Channel feet and the drain hose.
  for (const x of [-0.27, 0.27]) {
    part.add(bevelBox(0.04, 0.008, 0.3, 0.002), T(x, 0.076, -0.005), "#8a8882", [0.5, 0.3, 0.5, 0]);
    part.add(bevelBox(0.008, 0.07, 0.3, 0.002), T(x - 0.016, 0.042, -0.005), "#8a8882", [0.5, 0.3, 0.5, 0]);
    part.add(bevelBox(0.04, 0.008, 0.3, 0.002), T(x, 0.004, -0.005), "#8a8882", [0.5, 0.3, 0.5, 0]);
  }
  part.add(tube([new Vector3(0.04, 0.085, 0.03), new Vector3(0.045, 0.04, 0.04), new Vector3(0.055, -0.05, 0.04), new Vector3(0.045, -0.2, 0.025), new Vector3(0.035, -0.32, 0.015)], 0.008, 24, 6), null, "#8c8d88", [0.6, 0, 0.3, 0]);
  return finish(part, "paint", "exterior_aircon_unit", { rust: 0.12, low: [0.05, 0.25] });
}

// ---- roller shutters ---------------------------------------------------------

/** One slat's height and the curtain's depth across it: a rounded bead with
 * a sharp interlock groove at each joint. */
const SLAT = 0.056;
const SLAT_PROFILE: [number, number][] = [
  [0, 0.013], [0.06, 0.02], [0.2, 0.028], [0.5, 0.032], [0.8, 0.028], [0.94, 0.02], [1, 0.013],
];

/** A roller shutter: the slat curtain swept from its profile, the coil box
 * (an extruded rounded section), the U guide rails and the bottom bar with
 * its lock. Width w, height h, box height boxH; the box reaches z 0.3. */
function shutter(w: number, h: number, boxH: number, name: string): Mesh {
  const part = new Part();
  const paint = "#bdbdb7";
  const surf: Surf = [0.45, 0.1, 0.22, 0];
  const top = h - boxH + 0.02, bottom = 0.06;
  const xl = -w / 2 + 0.02, xr = w / 2 - 0.02;
  // Curtain: rows down the profile, a seam at each joint for the crisp groove.
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  const slats = Math.ceil((top - bottom) / SLAT);
  for (let s = 0; s < slats; s++) {
    const y0 = bottom + s * SLAT;
    const first = pos.length / 3;
    SLAT_PROFILE.forEach(([t, z], k) => {
      const y = Math.min(y0 + t * SLAT, top);
      const [ta, za] = SLAT_PROFILE[Math.max(0, k - 1)], [tb, zb] = SLAT_PROFILE[Math.min(SLAT_PROFILE.length - 1, k + 1)];
      const dz = (zb - za) / ((tb - ta) * SLAT);
      const n = new Vector3(0, -dz, 1).normalize();
      for (const x of [xl, xr]) {
        pos.push(x, y, z);
        nrm.push(n.x, n.y, n.z);
      }
    });
    for (let k = 0; k < SLAT_PROFILE.length - 1; k++) {
      const a = first + k * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const curtain = new BufferGeometry();
  curtain.setAttribute("position", new Float32BufferAttribute(pos, 3));
  curtain.setAttribute("normal", new Float32BufferAttribute(nrm, 3));
  curtain.setIndex(idx);
  part.add(curtain, null, paint, surf, { uv: (p) => [(p.x + w / 2) / w, p.y / h] });
  // Coil box: a rounded section in (z, y), extruded across the width.
  // The section is inset by the bevel, which grows it back to the bounds.
  const sec = new Shape();
  const yb = h - boxH, b = 0.003;
  sec.moveTo(b, h - b);
  sec.lineTo(0.26, h - b);
  sec.quadraticCurveTo(0.3 - b, h - b, 0.3 - b, h - 0.04);
  sec.lineTo(0.3 - b, yb + 0.05);
  sec.quadraticCurveTo(0.3 - b, yb + b, 0.25, yb + b);
  sec.lineTo(b, yb + b);
  sec.lineTo(b, h - b);
  const box = new ExtrudeGeometry(sec, { depth: w - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 1, curveSegments: 8 });
  part.add(box, T(w / 2 - b, 0, 0, 0, -Math.PI / 2), paint, [0.45, 0.1, 0.5, 0], {
    // Grime under the box's belly.
    shade: (p) => (p.y < yb + 0.03 ? 0.75 : 1),
  });
  // Guide rails: U channels opening inward.
  for (const side of [-1, 1]) {
    const u = new Shape();
    const pts: [number, number][] = [[0, 0], [0.04, 0], [0.04, -0.008], [0.006, -0.008], [0.006, -0.042], [0.04, -0.042], [0.04, -0.05], [0, -0.05]];
    pts.forEach(([x, z], i) => (i ? u.lineTo(side < 0 ? x : -x, z) : u.moveTo(side < 0 ? x : -x, z)));
    const rail = new ExtrudeGeometry(u, { depth: yb + 0.01, bevelEnabled: false });
    // Shape (x, y) to world (x, z = -y), extrusion to +y.
    part.add(rail, T(side * w / 2, 0, 0, -Math.PI / 2), "#8f9191", [0.5, 0.6, 0.75, 0]);
  }
  // Bottom bar, its grips and the lock.
  part.add(bevelBox(w - 0.04, 0.055, 0.045, 0.008), T(0, 0.0275, 0.024), "#b9bab5", [0.45, 0.3, 0.8, 0]);
  for (const x of [-0.18, 0.18]) part.add(bevelBox(0.07, 0.022, 0.02, 0.006), T(x * Math.min(1, w / 1.08), 0.03, 0.055), "#6d6e6c", [0.4, 0.7, 0.8, 0]);
  part.add(new CylinderGeometry(0.012, 0.012, 0.012, 12), T(0, 0.03, 0.052, Math.PI / 2), "#a49a7e", [0.3, 0.9, 0.6, 0]);
  return finish(part, "paint", name, { rust: 0.12, low: [0.0, 0.45] });
}

/** Spray paint on a transparent canvas: an invented word as a bubble-letter
 * piece, marker tags and older buffed-out scrawls. Random letters, no words.
 * The canvas is 1:2, close to the door's 1.08 x 2.4 m, so letters keep shape. */
function graffitiTexture(): CanvasTexture {
  const w = 512, h = 1024;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const rng = mulberry(4242);
  const pick = <T,>(list: T[]) => list[Math.floor(rng() * list.length)];
  const letters = "ABCDEFGHKMNORSTVWXYZ";
  const word = (n: number) => Array.from({ length: n }, () => pick([...letters])).join("");
  // Height on the door (m) to canvas y.
  const at = (m: number) => h * (1 - m / 2.4);
  g.lineJoin = g.lineCap = "round";
  // Old, half-buffed scrawls underneath.
  g.globalAlpha = 0.35;
  for (let t = 0; t < 7; t++) {
    g.save();
    g.translate(20 + rng() * 400, at(0.7 + rng() * 1.3));
    g.rotate((rng() - 0.6) * 0.3);
    g.font = `italic bold ${26 + rng() * 22}px serif`;
    g.fillStyle = pick(["#2a2a2a", "#4a4f6a", "#6a3030"]);
    g.fillText(word(3 + Math.floor(rng() * 3)), 0, 0);
    g.restore();
  }
  g.globalAlpha = 1;
  // The piece: fat letters, black outline, white keyline, gradient fill, shine.
  const piece = word(4);
  const [c1, c2] = pick([["#f05a9a", "#f6b73c"], ["#53c6e8", "#9be36a"], ["#f2d03b", "#ef6b2c"], ["#b07cf0", "#5ad1d0"]]);
  const y0 = at(1.32);
  const glyphs = [...piece].map((ch, k) => ({ ch, x: 40 + k * 112 + (rng() - 0.5) * 10, y: y0 + (rng() - 0.5) * 24, r: (rng() - 0.5) * 0.25 }));
  const each = (fn: (ch: string) => void) => {
    for (const q of glyphs) {
      g.save();
      g.translate(q.x, q.y);
      g.rotate(q.r);
      g.scale(1.05, 1.5);
      fn(q.ch);
      g.restore();
    }
  };
  g.font = "900 128px 'Arial Black', Impact, sans-serif";
  each((ch) => {
    g.lineWidth = 30;
    g.strokeStyle = "#111";
    g.strokeText(ch, 0, 0);
  });
  each((ch) => {
    g.lineWidth = 14;
    g.strokeStyle = "#f3f0e8";
    g.strokeText(ch, 0, 0);
  });
  const grad = g.createLinearGradient(0, y0 - 150, 0, y0 + 20);
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  g.fillStyle = grad;
  each((ch) => g.fillText(ch, 0, 0));
  // Drips from the fill.
  g.fillStyle = c2;
  for (let i = 0; i < 12; i++) g.fillRect(50 + rng() * 420, y0 + 10, 3 + rng() * 2, 20 + rng() * 70);
  // Marker tags and a few cross-outs.
  for (let t = 0; t < 9; t++) {
    g.save();
    g.translate(10 + rng() * 380, at(0.5 + rng() * 1.5));
    g.rotate((rng() - 0.65) * 0.35);
    g.font = `italic ${rng() < 0.5 ? "bold " : ""}${30 + rng() * 34}px cursive, serif`;
    g.fillStyle = pick(["#141414", "#141414", "#1c1c1c", "#c8322d", "#2c4fb8"]);
    const tag = word(2 + Math.floor(rng() * 4));
    g.fillText(tag, 0, 0);
    if (rng() < 0.4) {
      g.strokeStyle = g.fillStyle;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(0, 8);
      g.lineTo(g.measureText(tag).width + 10, 0);
      g.stroke();
    }
    g.restore();
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---- galvanised bin --------------------------------------------------------

/** A ribbed galvanised bin: vertical flutes between rolled beads, a domed lid
 * with a strap handle, and side handles on riveted brackets. The scan's
 * bounds (x -0.31..0.31 with the handles, y 0..0.906, z -0.28..0.28). */
function trashCan(): Mesh {
  const part = new Part();
  const zinc = "#7d7f7a";
  const surf: Surf = [0.5, 0.7, 0.2, 0];
  const R = 0.265;
  const rows = [0, 0.012, 0.026, 0.04, 0.056, 0.08, 0.1, 0.78, 0.8, 0.815, 0.83, 0.845, 0.86];
  const radius = (y: number, a: number) => {
    const bead = (c: number, w: number, hgt: number) => hgt * Math.exp(-(((y - c) / w) ** 2));
    const flute = 0.0065 * Math.cos(a * 28) * smooth(0.08, 0.1, y) * (1 - smooth(0.78, 0.8, y));
    return R + bead(0.026, 0.011, 0.01) + bead(0.83, 0.012, 0.01) + bead(0.86, 0.004, 0.008) + flute;
  };
  const body = grid(112, rows.length - 1, (u, v) => {
    const a = u * Math.PI * 2;
    const y = rows[Math.round(v * (rows.length - 1))];
    const r = radius(y, a);
    return new Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
  }, true);
  part.add(body, null, zinc, surf, { shade: (p) => (0.6 + 0.4 * smooth(0, 0.25, p.y)) * (0.82 + 0.18 * Math.cos(Math.atan2(p.z, p.x) * 28)) });
  part.add(new CircleGeometry(R + 0.005, 28), T(0, 0.002, 0, Math.PI / 2), "#5d5f5d", [0.6, 0.6, 0.6, 0]);
  // Lid.
  const lid = [[0.0, 0.895], [0.09, 0.892], [0.18, 0.885], [0.245, 0.876], [0.27, 0.872], [0.276, 0.866], [0.276, 0.852], [0.27, 0.849]].map(([r, y]) => new Vector2(r, y));
  part.add(new LatheGeometry(lid, 56), null, zinc, surf);
  part.add(tube([new Vector3(-0.07, 0.892, 0), new Vector3(-0.055, 0.9, 0), new Vector3(0, 0.9, 0), new Vector3(0.055, 0.9, 0), new Vector3(0.07, 0.892, 0)], 0.006, 12, 6), null, zinc, surf);
  for (const x of [-0.07, 0.07]) part.add(bevelBox(0.024, 0.006, 0.02, 0.002), T(x, 0.893, 0), zinc, surf);
  // Side handles.
  for (const s of [-1, 1]) {
    part.add(bevelBox(0.012, 0.05, 0.13, 0.004), T(s * 0.268, 0.655, 0), zinc, surf);
    part.add(tube([new Vector3(s * 0.27, 0.665, -0.065), new Vector3(s * 0.3, 0.652, -0.055), new Vector3(s * 0.3, 0.65, 0), new Vector3(s * 0.3, 0.652, 0.055), new Vector3(s * 0.27, 0.665, 0.065)], 0.006, 12, 6), null, zinc, surf);
  }
  return finish(part, "paint", "metal_trash_can", { rust: 0.3, low: [0.0, 0.45] });
}

// ---- utility cabinet -------------------------------------------------------

/** Sticker atlas for the cabinet: a high-voltage warning, an asset plate, a
 * hazard stripe, a torn flyer and an inspection tag. All invented. */
function stickerTexture(): CanvasTexture {
  const S = 512;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const h = S / 2;
  // Warning triangle (top-left quadrant).
  g.fillStyle = "#f2c230";
  g.strokeStyle = "#111";
  g.lineWidth = 12;
  g.beginPath();
  g.moveTo(h / 2, 18);
  g.lineTo(h - 18, h - 30);
  g.lineTo(18, h - 30);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = "#111";
  g.beginPath();
  g.moveTo(h / 2 + 10, 70);
  g.lineTo(h / 2 - 22, 150);
  g.lineTo(h / 2 + 2, 150);
  g.lineTo(h / 2 - 12, 205);
  g.lineTo(h / 2 + 26, 128);
  g.lineTo(h / 2 + 4, 128);
  g.closePath();
  g.fill();
  // Asset plate (top-right, upper half): white with a border and lines.
  g.fillStyle = "#e9e6dc";
  g.fillRect(h + 8, 8, h - 16, h / 2 - 16);
  g.strokeStyle = "#2a4a8a";
  g.lineWidth = 4;
  g.strokeRect(h + 14, 14, h - 28, h / 2 - 28);
  g.fillStyle = "#1c1c1c";
  g.font = "bold 34px sans-serif";
  g.fillText("高圧", h + 26, 56);
  g.font = "26px monospace";
  g.fillText("No. 4-1278", h + 26, 98);
  // Hazard stripe (top-right, lower half).
  g.save();
  g.beginPath();
  g.rect(h, h / 2, h, h / 2);
  g.clip();
  g.fillStyle = "#e8b11e";
  g.fillRect(h, h / 2, h, h / 2);
  g.fillStyle = "#151515";
  for (let x = -h; x < 2 * h; x += 44) {
    g.beginPath();
    g.moveTo(h + x, h);
    g.lineTo(h + x + 22, h);
    g.lineTo(h + x + 22 + h / 2, h / 2);
    g.lineTo(h + x + h / 2, h / 2);
    g.closePath();
    g.fill();
  }
  g.restore();
  // Torn flyer (bottom-left): off-white paper with ragged edges and text lines.
  const rng = mulberry(77);
  g.fillStyle = "#d9d3c2";
  g.beginPath();
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const a = t * Math.PI * 2;
    const r = 95 + rng() * 28;
    const px = h / 2 + Math.cos(a) * r * 1.0, py = h + h / 2 + Math.sin(a) * r * 1.15;
    if (i) g.lineTo(px, py);
    else g.moveTo(px, py);
  }
  g.fill();
  g.fillStyle = "rgba(30,30,30,0.75)";
  for (let i = 0; i < 7; i++) g.fillRect(h / 2 - 70, h + 70 + i * 22, 90 + rng() * 50, 7);
  // Inspection tag (bottom-right): small white sticker with a red band.
  g.fillStyle = "#f1f0ea";
  g.fillRect(h + 40, h + 40, h - 80, h - 80);
  g.fillStyle = "#c22a22";
  g.fillRect(h + 40, h + 40, h - 80, 44);
  g.fillStyle = "#222";
  g.font = "22px monospace";
  for (let i = 0; i < 4; i++) g.fillText(["点検 2026.05", "済", "--/--", "#0331"][i], h + 56, h + 120 + i * 30);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** A pavement utility cabinet: bevelled body, overhanging cap, plinth with
 * vents, a raised door with hinges, handle and lock, a louvred vent, and
 * stickers. Front +z; the scan's bounds (x ±0.26, y 0..1.12, z -0.21..0.22). */
function utilityBox(decal: Texture | undefined): Mesh {
  const part = new Part();
  const blue = "#6c7a87";
  const paint: Surf = [0.5, 0, 0.5, 0];
  part.add(bevelBox(0.5, 1.0, 0.4, 0.008), T(0, 0.56, -0.005), blue, paint, { shade: (p) => 0.8 + 0.2 * smooth(-0.5, 0.2, p.y) });
  part.add(bevelBox(0.52, 0.045, 0.43, 0.01), T(0, 1.0975, 0.005, 0.02), blue, paint);
  part.add(bevelBox(0.47, 0.06, 0.37, 0.004), T(0, 0.03, -0.005), "#3b3d3e", [0.7, 0, 0.6, 0]);
  for (let k = 0; k < 4; k++) part.add(new PlaneGeometry(0.06, 0.02), T(-0.135 + k * 0.09, 0.03, 0.1805), "#0e0f10", [0.9, 0, 0, 0]);
  // Door, hinges, handle, lock.
  part.add(bevelBox(0.44, 0.9, 0.012, 0.004), T(0, 0.56, 0.199), blue, paint);
  for (const y of [0.24, 0.88]) part.add(new CylinderGeometry(0.008, 0.008, 0.07, 10), T(-0.226, y, 0.203), "#4b5866", [0.45, 0.4, 0.9, 0]);
  part.add(bevelBox(0.032, 0.11, 0.006, 0.003), T(0.17, 0.62, 0.207), "#2c2f33", [0.4, 0.5, 0.6, 0]);
  part.add(bevelBox(0.018, 0.075, 0.012, 0.004), T(0.17, 0.6, 0.212), "#3a3d40", [0.35, 0.8, 0.6, 0]);
  part.add(new CylinderGeometry(0.008, 0.008, 0.008, 12), T(0.17, 0.66, 0.217, Math.PI / 2), "#b9a77a", [0.3, 1, 0.4, 0]);
  // Louvred vent near the foot of the door.
  part.add(new PlaneGeometry(0.28, 0.13), T(0, 0.26, 0.2055), "#121314", [0.9, 0, 0, 0]);
  for (let k = 0; k < 5; k++) part.add(bevelBox(0.28, 0.022, 0.006, 0.002), T(0, 0.205 + k * 0.026, 0.209, -0.7), blue, paint);
  // Stickers: quads just proud of the surface, uv into the atlas.
  const sticker = (u0: number, v0: number, u1: number, v1: number, w: number, hh: number, m: Matrix4) => {
    const q = new PlaneGeometry(w, hh);
    const uv = q.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
    part.add(q, m, "#ffffff", [0.5, 0, 0.35, 0], { uv: "keep" });
  };
  sticker(0, 0.5, 0.5, 1, 0.13, 0.13, T(0, 0.87, 0.2058));
  sticker(0.5, 0.75, 1, 1, 0.16, 0.08, T(0, 0.74, 0.2058));
  sticker(0.5, 0.5, 1, 0.75, 0.5, 0.05, T(0, 1.04, 0.1958));
  sticker(0, 0, 0.5, 0.5, 0.2, 0.22, T(0.2508, 0.6, 0.02, 0, Math.PI / 2, 0.06));
  sticker(0.5, 0, 1, 0.5, 0.06, 0.06, T(0.12, 0.42, 0.2058));
  return finish(part, "paint", "utility_box_01", { rust: 0.15, low: [0.05, 0.35], decal });
}

// ---- plastic crate ---------------------------------------------------------

/** Clip a convex polygon to a rectangle (Sutherland-Hodgman). */
function clipRect(poly: [number, number][], x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const edges: [(p: [number, number]) => boolean, (a: [number, number], b: [number, number]) => [number, number]][] = [
    [(p) => p[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= y0, (a, b) => [a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1]), y0]],
    [(p) => p[1] <= y1, (a, b) => [a[0] + ((b[0] - a[0]) * (y1 - a[1])) / (b[1] - a[1]), y1]],
  ];
  let out = poly;
  for (const [inside, cut] of edges) {
    const src = out;
    out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i], b = src[(i + 1) % src.length];
      if (inside(b)) {
        if (!inside(a)) out.push(cut(a, b));
        out.push(b);
      } else if (inside(a)) out.push(cut(a, b));
    }
    if (!out.length) break;
  }
  return out;
}

const polyArea = (p: [number, number][]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

/** A crate wall in its own plane (x along, y up), extruded by its thickness:
 * a diamond lattice cut through the lower part and a hand slot at the top. */
function crateWall(L: number, H: number, t: number): ExtrudeGeometry {
  const s = new Shape();
  s.moveTo(0, 0);
  s.lineTo(L, 0);
  s.lineTo(L, H);
  s.lineTo(0, H);
  s.lineTo(0, 0);
  const slot = new Path();
  roundRect(slot, L / 2, H - 0.048, Math.min(0.12, L * 0.38), 0.03, 0.014);
  s.holes.push(slot);
  const zx0 = 0.018, zx1 = L - 0.018, zy0 = 0.034, zy1 = H - 0.088;
  const c = 0.046, half = c / 2 - 0.0085 / Math.SQRT2;
  const cx = (zx0 + zx1) / 2;
  for (let j = -1; j * (c / 2) < zy1 - zy0 + c; j++) {
    const y = zy0 + j * (c / 2);
    for (let i = -6; i <= 6; i++) {
      const x = cx + i * c + (j % 2 ? c / 2 : 0);
      const d: [number, number][] = [[x, y - half], [x + half, y], [x, y + half], [x - half, y]];
      const p = clipRect(d, zx0, zy0, zx1, zy1);
      if (p.length < 3 || polyArea(p) < 3e-5) continue;
      const h = new Path();
      // Holes wind opposite to the outline.
      [...p].reverse().forEach(([px, py], k) => (k ? h.lineTo(px, py) : h.moveTo(px, py)));
      h.closePath();
      s.holes.push(h);
    }
  }
  return new ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 6 });
}

/** A stacking bottle crate: lattice walls with real holes, rounded corner
 * posts, a lipped rim, a gridded floor on runners. The scan's bounds
 * (x ±0.149, y 0..0.264, z ±0.204). */
function crate(): Mesh {
  const part = new Part();
  const red = "#5a1013";
  const surf: Surf = [0.52, 0, 0.65, 0];
  const X = 0.143, Z = 0.198, H = 0.264, t = 0.007;
  // Long walls (along z) and short walls (along x); opposite walls share a shape.
  const long = crateWall(2 * Z, H, t), short = crateWall(2 * X, H, t);
  for (const s of [-1, 1]) {
    // Each wall's outer face lies on the crate's outline; its thickness goes inward.
    part.add(long, T(s * X, 0, -s * Z, 0, -s * Math.PI / 2), red, surf);
    part.add(short, T(-s * X, 0, s * (Z - t), 0, s > 0 ? 0 : Math.PI), red, surf);
  }
  // Corner posts, rim, a rib under the hand band.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) part.add(bevelBox(0.024, H, 0.024, 0.005), T(sx * (X - 0.006), H / 2, sz * (Z - 0.006)), red, surf);
  const rimY = H - 0.009;
  for (const s of [-1, 1]) {
    part.add(bevelBox(0.014, 0.018, 2 * Z + 0.012, 0.004), T(s * (0.149 - 0.007), rimY, 0), red, surf);
    part.add(bevelBox(2 * X + 0.012, 0.018, 0.014, 0.004), T(0, rimY, s * (0.204 - 0.007)), red, surf);
    for (const y of [H - 0.082, 0.03, 0.105]) {
      part.add(bevelBox(0.006, 0.007, 2 * Z - 0.02, 0.002), T(s * (X + 0.002), y, 0), red, surf);
      part.add(bevelBox(2 * X - 0.02, 0.007, 0.006, 0.002), T(0, y, s * (Z + 0.002)), red, surf);
    }
  }
  // Floor: a grid of square holes, on two runners.
  const floor = new Shape();
  roundRect(floor, 0, 0, 2 * X - 0.004, 2 * Z - 0.004, 0.006);
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 8; j++) {
      const h = new Path();
      roundRect(h, -X + 0.03 + i * ((2 * X - 0.06) / 5), -Z + 0.03 + j * ((2 * Z - 0.06) / 7), 0.03, 0.03, 0.004);
      floor.holes.push(h);
    }
  }
  part.add(new ExtrudeGeometry(floor, { depth: 0.006, bevelEnabled: false, curveSegments: 2 }), T(0, 0.016, 0, -Math.PI / 2), red, surf);
  for (const sx of [-1, 1]) part.add(bevelBox(0.02, 0.012, 2 * Z - 0.03, 0.003), T(sx * (X - 0.03), 0.006, 0), red, surf);
  return finish(part, "plastic", "plastic_crate_01", { low: [0.0, 0.08] });
}

// ---- rubbish bag -----------------------------------------------------------

/** A full bag tied at the neck: a sphere slumped onto the ground, lumpy with
 * what's inside and creased, gathered and twisted into a neck, with a knot
 * and its two ears. The scan's bounds (x -0.26..0.27, y 0..0.574, z -0.24..0.22). */
function trashBag(): Mesh {
  const part = new Part();
  const black = "#121314";
  const surf: Surf = [0.3, 0, 0, 0];
  const ridge = (x: number, y: number, z: number) => 1 - Math.abs(2 * noise3(x, y, z) - 1);
  // A seamless sphere grid, smooth-shaded: the creases come from the ridged
  // displacement (and the shader's finer ones), not from facets. Its top
  // pole is where the film gathers into the neck.
  const ball = (nu: number, nv: number, f: (v: Vector3) => Vector3) =>
    grid(nu, nv, (u, w) => {
      const th = u * Math.PI * 2, ph = w * Math.PI;
      return f(new Vector3(Math.sin(ph) * Math.cos(th), -Math.cos(ph), Math.sin(ph) * Math.sin(th)));
    }, true);
  const s = ball(56, 36, (v) => {
    const h = v.y; // -1 bottom .. 1 top
    let a = Math.atan2(v.z, v.x);
    // Lumps of what's inside, folds and crinkles of the film.
    const lump = noise3(v.x * 2.1 + 3, v.y * 2.1, v.z * 2.1) - 0.5;
    const fold = ridge(v.x * 4 + 11, v.y * 3.2, v.z * 4) ** 2;
    const crinkle = ridge(v.x * 9 + 5, v.y * 9, v.z * 9) ** 2;
    // Gathered toward the neck in pleats, twisted where it was tied.
    const neck = smooth(0.15, 0.92, h);
    const pleat = Math.cos(a * 7 + 3 * noise3(v.x * 2, v.y * 3, v.z * 2)) * 0.5 + 0.5;
    a += 1.6 * smooth(0.55, 1, h);
    const profile = h < -0.3 ? Math.sqrt(Math.max(0, 1 - ((h + 0.3) / 0.7) ** 2)) ** 0.5 : 1 - 0.92 * Math.pow(Math.min(1, (h + 0.3) / 1.25), 2.6);
    let r = 0.245 * profile;
    r *= 1 + 0.22 * lump + 0.12 * fold + 0.05 * crinkle - 0.08 + 0.3 * neck * (pleat - 0.5) * (1 - neck);
    // Slump: the lower half settles into a wide, flat-bottomed base.
    const y = h >= 0 ? 0.215 + 0.29 * h + 0.02 * lump - 0.01 * fold : 0.215 * (1 + h) ** 0.8 * (1 + 0.12 * lump);
    return new Vector3(Math.cos(a) * r + 0.004, Math.max(0, y), Math.sin(a) * r * 0.93 - 0.01);
  });
  part.add(s, null, black, surf);
  // The knot: a crumpled lump, and the two tied ends standing up from it.
  const blob = (sx: number, sy: number, sz: number, m: Matrix4, taper: number, seed: number) => {
    const g = ball(12, 9, (v) => {
      const k = 1 - taper * smooth(-1, 1, v.x);
      const d = 1 + 0.35 * (noise3(v.x * 3 + seed, v.y * 3, v.z * 3) - 0.5);
      return new Vector3(v.x * sx * d, v.y * sy * k * d, v.z * sz * k * d);
    });
    part.add(g, m, black, surf);
  };
  blob(0.034, 0.03, 0.032, T(0.004, 0.5, -0.01, 0.3, 0.4, 0), 0, 1);
  blob(0.036, 0.02, 0.008, T(0.026, 0.54, -0.004, 0.2, 0.5, 0.6), 0.7, 2);
  blob(0.032, 0.018, 0.008, T(-0.022, 0.536, -0.016, -0.3, -0.6, Math.PI - 0.5), 0.7, 3);
  return finish(part, "film", "trashbag");
}

// ---- planters --------------------------------------------------------------

interface PlanterSpec {
  w: number;
  d: number;
  h: number;
  rows: number;
  /** Corner posts standing full height outside the boards. */
  posts: boolean;
  soil: number;
  seed: number;
}

/** A planter knocked together from boards: rows of bevelled planks, each a
 * little off true and its own shade, corner posts, feet and a soil fill. */
function planterBox(o: PlanterSpec, name: string): Mesh {
  const part = new Part();
  const rng = mulberry(o.seed);
  const t = 0.018, gap = 0.006, foot = 0.018;
  const ph = (o.h - foot - gap * (o.rows - 1)) / o.rows;
  const wood = () => new Color().setHSL(0.085 + rng() * 0.025, 0.25 + rng() * 0.12, 0.2 + rng() * 0.1, SRGBColorSpace);
  const board = (len: number, height: number, m: Matrix4) => {
    const off = rng() * 10;
    part.add(bevelBox(len, height, t, 0.003), m, wood(), [0.85, 0, 0.8, 0], { uv: (p) => [p.x + off, p.y + p.z + off] });
  };
  const inset = o.posts ? 0.03 : 0;
  for (let r = 0; r < o.rows; r++) {
    const y = foot + ph / 2 + r * (ph + gap);
    for (const s of [-1, 1]) {
      const wob = () => (rng() - 0.5) * 0.012;
      board(o.w - 2 * inset, ph, T(0, y + wob() * 0.3, s * (o.d / 2 - t / 2), wob(), 0, wob() * 0.4));
      board(o.d - 2 * t - (o.posts ? 0.02 : 0), ph, T(s * (o.w / 2 - inset - t / 2), y + wob() * 0.3, 0, wob(), Math.PI / 2, wob() * 0.4));
    }
  }
  // Corner posts and feet.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pw = o.posts ? 0.045 : 0.032;
      const px = sx * (o.w / 2 - pw / 2 - (o.posts ? 0 : t)), pz = sz * (o.d / 2 - pw / 2 - (o.posts ? 0 : t));
      const hp = o.posts ? o.h : o.h - 0.01;
      const off = rng() * 10;
      part.add(bevelBox(pw, hp, pw, 0.004), T(px, hp / 2, pz), wood(), [0.85, 0, 0.8, 0], { uv: (p) => [p.y + off, p.x + p.z + off] });
      part.add(bevelBox(0.05, foot, 0.05, 0.003), T(sx * (o.w / 2 - 0.05), foot / 2, sz * (o.d / 2 - 0.05)), "#2a221b", [0.9, 0, 0.9, 0], { uv: (p) => [p.x, p.y] });
    }
  }
  // Soil, mounded a little, with lumps.
  const sw = o.w - 2 * t - 0.01, sd = o.d - 2 * t - 0.01;
  const soil = grid(20, 8, (u, v) => {
    const x = (u - 0.5) * sw, z = (v - 0.5) * sd;
    const edge = Math.min(u, 1 - u, v, 1 - v);
    const y = o.soil + 0.012 * smooth(0, 0.3, edge) + 0.01 * (noise3(x * 9, z * 9, o.seed) - 0.5);
    return new Vector3(x, y, z);
  });
  part.add(soil, null, "#2d2219", [0.95, 0, 0, 1]);
  return finish(part, "wood", name, { low: [0.0, 0.12] });
}

/** A terracotta pot: a lathe with a rolled rim, its inner wall and the soil. */
function clayPot(): Mesh {
  const part = new Part();
  const outer: [number, number][] = [
    [0.0, 0.0], [0.086, 0.0], [0.092, 0.003], [0.095, 0.012], [0.105, 0.08], [0.114, 0.15], [0.118, 0.188],
    [0.122, 0.191], [0.129, 0.194], [0.1325, 0.201], [0.133, 0.211], [0.131, 0.218], [0.125, 0.2215], [0.116, 0.2215], [0.111, 0.217],
    [0.109, 0.2], [0.104, 0.17], [0.1, 0.16],
  ];
  part.add(new LatheGeometry(outer.map(([r, y]) => new Vector2(r, y)), 44), null, "#9a5a40", [0.88, 0, 1, 0], {
    shade: (p) => (Math.hypot(p.x, p.z) < 0.112 && p.y < 0.215 ? 0.55 : 1),
  });
  const soil = grid(16, 6, (u, v) => {
    const a = u * Math.PI * 2, r = v * 0.104;
    const y = 0.178 + 0.006 * (1 - v) + 0.006 * (noise3(Math.cos(a) * r * 30, Math.sin(a) * r * 30, 3) - 0.5);
    return new Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
  }, true);
  part.add(soil, null, "#2b2019", [0.95, 0, 0, 1], { flip: true });
  return finish(part, "clay", "planter_pot_clay", { low: [0.0, 0.07] });
}

// ---- the set ---------------------------------------------------------------

/** Builds every prop once. Each model is a Group; kits hold their variants
 * as named children (as the scans did), and street.ts clones them. */
export function propModels(): Record<PropId, Group> {
  const group = (...meshes: Mesh[]) => {
    const g = new Group();
    g.add(...meshes);
    return g;
  };
  const canvas = typeof document !== "undefined";
  const graffiti = canvas ? graffitiTexture() : undefined;
  const stickers = canvas ? stickerTexture() : undefined;
  const door = shutter(1.08, 2.4, 0.3, "rollershutter_door");
  const doorTagged = variant(door, "paint", "rollershutter_door_graffiti", "#ffffff", { rust: 0.12, low: [0.0, 0.45], decal: graffiti });
  // Kits are laid side by side like the scans, so each variant has its own place.
  doorTagged.position.x = 2;
  const ac = aircon();
  const acRust = variant(ac, "paint", "exterior_aircon_unit_rusted", "#f2e6cf", { rust: 0.85, low: [0.05, 0.3] });
  ac.position.x = -0.5;
  acRust.position.x = 0.5;
  const models = {
    exterior_aircon_unit: group(ac, acRust),
    rollershutter_door: group(door, doorTagged),
    rollershutter_window_01: group(shutter(2.1, 1.851, 0.26, "rollershutter_window_01")),
    metal_trash_can: group(trashCan()),
    utility_box_01: group(utilityBox(stickers)),
    plastic_crate_01: group(crate()),
    trashbag: group(trashBag()),
    planter_box_01: group(planterBox({ w: 0.913, d: 0.414, h: 0.425, rows: 3, posts: false, soil: 0.375, seed: 11 }, "planter_box_01")),
    planter_box_02: group(planterBox({ w: 1.252, d: 0.467, h: 0.453, rows: 2, posts: true, soil: 0.36, seed: 23 }, "planter_box_02")),
    planter_pot_clay: group(clayPot()),
  };
  return models;
}
