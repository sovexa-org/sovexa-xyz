/** The street's PBR surface sets, generated on the GPU at load instead of
 * shipped as photo scans. Each set is a physical model written as a
 * fragment shader that returns height (mm), albedo and roughness for a point
 * of one seamless tile:
 *
 * - asphalt: stone aggregate proud of an aged bitumen mastic, sand, worn and
 *   binder-rich patches, a hot-poured tar seam and a fine crack network;
 * - cedar planks: boards cut from logs whose growth rings meet the face in
 *   arcs and flames, knots that the rings swell round, V-jointed boards,
 *   raised latewood and grey UV silvering;
 * - facade tiles: a stack-bonded grid of glazed tiles with rounded edges and
 *   lippage, recessed grout, kiln variation, breaking glaze and chipped edges;
 * - corrugated iron: a sinusoidal sheet, paint with rain streaks, rust bloom
 *   and the runs below it;
 * - plaster: tilted trowel passes with lips, sand and air voids, hairline
 *   shrinkage cracks and water stains.
 *
 * Height is rendered to a float target and the normals are its slopes
 * (Scharr differences in millimetres), so relief and normal never disagree.
 * The results are copied into ordinary mipmapped textures, so the Surface sets
 * behave exactly like the loaded images they replace (tiled() clones share
 * them). Tile sizes, plank and tile counts and the corrugation's period and
 * phase match the scans' layouts, which street.ts and weathering.ts rely on. */
import {
  DataTexture,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NearestFilter,
  NoColorSpace,
  OrthographicCamera,
  PlaneGeometry,
  RawShaderMaterial,
  RepeatWrapping,
  RGBAFormat,
  RGFormat,
  SRGBColorSpace,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
  type PixelFormat,
  type Texture,
  type WebGLRenderer,
} from "three";
import type { Surface, SurfaceId } from "./assets";

interface Spec {
  /** Texels per side, as the scans had. */
  size: number;
  /** The tile's extent in metres, as street.ts repeats it. */
  metres: [number, number];
  material: number;
}

const SPECS: Record<SurfaceId, Spec> = {
  asphalt_02: { size: 2048, metres: [3.2, 3.2], material: 0 },
  japanese_cedar_planks: { size: 1024, metres: [0.9, 1.8], material: 1 },
  rectangular_facade_tiles: { size: 1024, metres: [1.6, 1.6], material: 2 },
  corrugated_iron: { size: 1024, metres: [1.5, 1.5], material: 3 },
  grey_plaster_02: { size: 1024, metres: [3, 3], material: 4 },
};

const blank = (size: number, format: PixelFormat, color: boolean): DataTexture => {
  const t = new DataTexture(null, size, size, format, UnsignedByteType);
  // Storage only: the content is rendered on the GPU by generateSurfaces().
  t.source.dataReady = false;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  if (color) t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
};

/** An empty surface set, ready to be filled by generateSurfaces(). */
export function surfaceSet(id: SurfaceId): Surface {
  const { size } = SPECS[id];
  const map = blank(size, RGBAFormat, true);
  map.name = id;
  return { map, normalMap: blank(size, RGBAFormat, false), roughnessMap: blank(size, RGFormat, false) };
}

const VERTEX = /* glsl */ `
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const NOISE = /* glsl */ `
precision highp float;
precision highp int;
in vec2 vUv;
uniform vec2 uSize; // the tile's extent in metres

uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
// Lattice hashes wrap with the period, so every field tiles seamlessly.
vec3 hash3(ivec2 c, ivec2 p, int seed) {
  c = (c + p * 64) % p;
  return vec3(pcg3d(uvec3(uvec2(c), uint(seed)))) * (1.0 / 4294967295.0);
}
vec2 grad(ivec2 c, ivec2 p, int seed) {
  float a = 6.2831853 * hash3(c, p, seed).x;
  return vec2(cos(a), sin(a));
}
// Periodic gradient noise, about -1..1.
float gnoise(vec2 x, ivec2 p, int seed) {
  vec2 i = floor(x);
  vec2 f = x - i;
  ivec2 c = ivec2(i);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(grad(c, p, seed), f);
  float b = dot(grad(c + ivec2(1, 0), p, seed), f - vec2(1.0, 0.0));
  float d = dot(grad(c + ivec2(0, 1), p, seed), f - vec2(0.0, 1.0));
  float e = dot(grad(c + ivec2(1, 1), p, seed), f - vec2(1.0, 1.0));
  return 1.4 * mix(mix(a, b, u.x), mix(d, e, u.x), u.y);
}
// Fractal sum over the tile: F cells across it at the first octave.
float fbm(vec2 uv, ivec2 F, int octaves, int seed) {
  float sum = 0.0, amp = 0.5, norm = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= octaves) break;
    sum += amp * gnoise(uv * vec2(F), F, seed + 7 * i);
    norm += amp;
    F *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}
// Periodic cellular noise: x = F1, y = F2 (cell units), zw = offset from the
// nearest feature point, id = three randoms of its cell.
vec4 worley(vec2 x, ivec2 p, int seed, out vec3 id) {
  vec2 i = floor(x);
  vec2 f = x - i;
  ivec2 c = ivec2(i);
  float f1 = 8.0, f2 = 8.0;
  vec2 o1 = vec2(0.0);
  ivec2 best = c;
  for (int j = -1; j <= 1; j++) {
    for (int k = -1; k <= 1; k++) {
      ivec2 n = ivec2(k, j);
      vec2 r = vec2(n) + hash3(c + n, p, seed).xy - f;
      float d = dot(r, r);
      if (d < f1) { f2 = f1; f1 = d; o1 = r; best = c + n; }
      else if (d < f2) f2 = d;
    }
  }
  id = hash3(best, p, seed + 101);
  return vec4(sqrt(f1), sqrt(f2), -o1);
}
// Distance across the tile seam: wrapped difference of two coordinates.
float wrapd(float a, float b) { return abs(fract(a - b + 0.5) - 0.5); }
`;

const MATERIALS = /* glsl */ `
// ---- asphalt (3.2 m): dense surface course, aged and patched ------------
void asphalt(vec2 uv, out float h, out vec3 alb, out float r) {
  // Pooling: at the 0.5-2 m scale the surface course is uneven. The low,
  // binder-rich zones (bitumen bled up under traffic and sun) are smooth and
  // dark, their stones coated, and water films over them as a mirror; the
  // higher, ravelled zones show the aggregate. Stretched along the road.
  float pf = fbm(uv, ivec2(3, 2), 4, 1) + 0.25 * fbm(uv, ivec2(12, 8), 3, 7);
  float pool = smoothstep(-0.08, 0.3, pf);                      // 1 = binder-rich, low, smooth
  float mott = fbm(uv, ivec2(24), 4, 2);                          // 13 cm mottling of the mastic
  float fine = gnoise(uv * 1024.0, ivec2(1024), 3);               // 3 mm grit
  float grit = gnoise(uv * 2048.0, ivec2(2048), 6);
  // Where the aggregate is exposed: patches 20-50 cm across, outside the pools.
  float expo = smoothstep(0.35, 0.65, fbm(uv, ivec2(9), 4, 8) * 0.5 + 0.5 + 0.15 * mott) * (1.0 - pool);
  float coat = 1.0 - expo;                                        // binder film over the stones
  // Coarse aggregate: ~10 mm crushed stone. A chip is its Voronoi cell shrunk
  // by a random binder gap, so its faces are flat and its corners sharp.
  vec3 id;
  vec4 w = worley(uv * 290.0, ivec2(290), 4, id);
  float inner = (w.y - w.x) - mix(0.08, 0.42, id.y);
  float hasStone = step(id.x, mix(0.25, 0.85, expo) * (1.0 - 0.75 * pool));
  float stone = hasStone * smoothstep(0.0, 0.06, inner);
  float rs = 1.0 - clamp(inner / 0.35, 0.0, 1.0);
  float dome = sqrt(max(0.0, 1.0 - rs * rs));
  // Fine aggregate: ~4 mm sand and chips in the mastic, mostly drowned in the pools.
  vec3 id2;
  vec4 w2 = worley(uv * 760.0, ivec2(760), 5, id2);
  float inner2 = (w2.y - w2.x) - mix(0.15, 0.5, id2.y);
  float rs2 = 1.0 - clamp(inner2 / 0.3, 0.0, 1.0);
  float sand = step(id2.x, mix(0.55, 0.15, pool)) * smoothstep(0.0, 0.08, inner2) * (1.0 - stone);
  float sdome = sqrt(max(0.0, 1.0 - rs2 * rs2));

  // Height (mm): exposed stones stand proud; coated ones are buried in the
  // mastic and show as shallow bumps; the pools sit a little lower and flatter.
  float relief = mix(0.25, 1.0, expo) * (1.0 - 0.7 * pool);
  h = stone * (0.7 + 2.6 * dome) * mix(0.6, 1.2, fract(id.z * 7.31)) * relief;
  h += sand * 1.0 * sdome * relief + (0.32 * fine + 0.14 * grit) * mix(1.0, 0.25, pool);
  h += 0.6 * mott * (1.0 - 0.6 * pool) - 1.5 * pool;

  // Lithology: mostly grey greywacke, some pale quartz/limestone, some basalt.
  float lith = id.z;
  vec3 sc = lith < 0.18 ? vec3(0.06, 0.06, 0.062)
          : lith < 0.68 ? vec3(0.2, 0.2, 0.202) * (0.75 + 0.5 * id.y)
          : vec3(0.56, 0.54, 0.5) * (0.8 + 0.4 * id.y);
  // Binder film coats the stones' flanks, and all of a coated stone.
  sc = mix(sc, vec3(0.06, 0.06, 0.062) + 0.25 * sc, coat * (1.0 - 0.5 * smoothstep(0.3, 0.9, dome)));
  sc *= mix(0.55, 1.0, smoothstep(0.15, 0.75, dome));
  vec3 binder = vec3(0.096, 0.096, 0.097) * (0.85 + 0.25 * (mott * 0.5 + 0.5) + 0.1 * fine + 0.15 * grit);
  binder = mix(binder, vec3(0.13, 0.127, 0.122) * (0.9 + 0.2 * grit), 0.6 * expo); // grey fines where ravelled
  binder = mix(binder, vec3(0.056, 0.056, 0.058) * (0.92 + 0.1 * mott), pool);     // bled bitumen
  vec3 sandc = vec3(0.17, 0.165, 0.155) * (0.4 + 1.3 * id2.z * id2.z);
  alb = mix(binder, sandc, sand * mix(0.85, 0.4, pool));
  alb = mix(alb, sc, stone);

  // A sealed longitudinal crack: hot-poured tar, meandering.
  float sx = 0.55 + 0.03 * fbm(vec2(0.37, uv.y), ivec2(1, 4), 4, 9);
  float du = wrapd(uv.x, sx) * uSize.x;
  float sw = 0.012 + 0.005 * fbm(vec2(0.71, uv.y), ivec2(1, 16), 3, 10);
  float tar = 1.0 - smoothstep(sw * 0.82, sw, du);
  float overband = (1.0 - smoothstep(sw, sw + 0.012, du)) * smoothstep(0.1, 0.5, fbm(uv, ivec2(40), 3, 11)) * (1.0 - tar);
  tar = max(tar, overband * 0.7);
  alb = mix(alb, vec3(0.022, 0.021, 0.021) * (1.0 + 0.3 * fine), tar);
  h = mix(h, 0.3 + 0.1 * fine, tar);

  // Fine open cracks: fragments of a fatigue network, jagged at the grain scale.
  vec2 cw = vec2(fbm(uv, ivec2(6), 4, 12), fbm(uv, ivec2(6), 4, 13));
  cw += 0.12 * vec2(fbm(uv, ivec2(48), 3, 14), fbm(uv, ivec2(48), 3, 15));
  vec3 cid;
  vec4 cv = worley(uv * 5.0 + 0.45 * cw, ivec2(5), 16, cid);
  float ew = (cv.y - cv.x) * uSize.x / 5.0; // metres to the cell edge
  float cmask = smoothstep(0.1, 0.4, fbm(uv, ivec2(4), 3, 17));
  float crack = (1.0 - smoothstep(0.0008, 0.0026, ew)) * cmask;
  float lip = (1.0 - smoothstep(0.0026, 0.008, ew)) * cmask;
  // One long open crack (where the scan had its own), jagged at every scale:
  // wide where chips have broken out of its edges, with a dark ravelled margin.
  float cx = 0.12 + 0.035 * fbm(vec2(0.13, uv.y), ivec2(1, 3), 3, 18) + 0.007 * fbm(vec2(0.29, uv.y), ivec2(1, 30), 3, 19)
    + 0.005 * fbm(vec2(0.83, uv.y), ivec2(1, 80), 2, 22) + 0.0015 * gnoise(vec2(0.5, uv.y * 400.0), ivec2(1, 400), 20);
  float cdist = wrapd(uv.x, cx) * uSize.x;
  float cwid = 0.007 + 0.011 * (fbm(vec2(0.61, uv.y), ivec2(1, 12), 3, 21) * 0.5 + 0.5);
  float lost = hasStone * step(fract(id.z * 17.3), 0.7) + step(0.75, fine * 0.5 + 0.5);
  float main = 1.0 - smoothstep(cwid * 0.55, cwid, cdist - 0.01 * min(lost, 1.0) * (1.0 - smoothstep(0.008, 0.024, cdist)));
  float ravel = (1.0 - smoothstep(cwid, cwid * 4.5, cdist)) * smoothstep(-0.4, 0.3, fine + mott);
  crack = max(crack, main) * (1.0 - tar);
  lip = max(lip, ravel) * (1.0 - tar);
  alb = mix(alb, alb * 0.5, lip * 0.8);
  alb = mix(alb, vec3(0.01) + 0.025 * smoothstep(0.3, 0.8, grit), crack);
  h -= 2.5 * crack + 0.3 * lip;

  // Roughness: glassy bled binder in the pools, gritty ravelled patches,
  // polished stone tops, glassy tar, and open cracks.
  float rb = mix(0.82 + 0.06 * mott + 0.05 * fine, 0.45 + 0.05 * mott + 0.02 * fine, pool);
  r = mix(rb, mix(0.72, 0.55, expo) + 0.1 * (id.y - 0.5), stone * smoothstep(0.2, 0.8, dome) * (1.0 - 0.6 * pool));
  r = mix(r, 0.9 + 0.05 * fine, sand * 0.7 * (1.0 - pool));
  r = mix(r, 0.38 + 0.06 * fine, tar);
  r = mix(r, 0.95, crack);
}

// ---- cedar planks (0.9 x 1.8 m): 14 vertical V-jointed boards -----------
void cedar(vec2 uv, out float h, out vec3 alb, out float r) {
  float nb = 14.0;
  float bx = uv.x * nb;
  float b = floor(bx);
  float xb = bx - b;
  float bw = uSize.x / nb;
  ivec2 bi = ivec2(int(b), 0);
  vec3 h1 = hash3(bi, ivec2(14, 1), 31);
  vec3 h2 = hash3(bi, ivec2(14, 1), 32);
  vec3 h3 = hash3(bi, ivec2(14, 1), 33);
  float xm = (xb - 0.5) * bw;
  // Growth rings: each board is a slice of a log whose pith runs along it a
  // few cm under the face. The pith wanders, so the cylinders of the rings
  // cut the face in arcs and flames; far off-centre (quarter-sawn) they run
  // as straight lines.
  float px = (h1.x - 0.5) * 1.6 * bw;
  float depth = mix(0.012, 0.08, h1.y * h1.y)
    + 0.01 * sin(6.2831853 * (uv.y + h1.z)) + 0.005 * sin(6.2831853 * (2.0 * uv.y + h2.x));
  float wob = 0.0012 * fbm(uv + h1.xy, ivec2(28, 12), 4, 34) + 0.0003 * fbm(uv + h2.xy, ivec2(112, 24), 3, 35);
  float rr = length(vec2(xm - px, depth)) + wob;
  // A knot: a branch through the face; the rings swell round it.
  float hasKnot = step(h2.z, 0.32);
  vec2 kd = vec2(xm - (h2.y - 0.5) * 0.5 * bw, wrapd(uv.y, h3.x) * uSize.y);
  kd.y *= sign(fract(uv.y - h3.x + 0.5) - 0.5);
  float kr = mix(0.0045, 0.011, fract(h2.z * 13.7));
  float kdist = length(kd * vec2(1.0, 0.75));
  rr += hasKnot * 0.01 * exp(-pow(kdist / (kr * 2.6), 2.0));
  float sp = mix(0.0022, 0.0048, h1.z);
  float t = fract(rr / sp);
  // Earlywood grades into a thin, dense dark latewood band at each ring's outer edge.
  float late = smoothstep(0.7, 0.9, t) * (1.0 - smoothstep(0.94, 1.0, t)) * (0.6 + 0.4 * fbm(uv + h2.xz, ivec2(14, 40), 2, 30));
  float fib = fbm(uv + h3.xy, ivec2(260, 5), 3, 36);
  float knot = hasKnot * (1.0 - smoothstep(kr * 0.85, kr, kdist));
  float krings = 0.5 + 0.5 * sin(kdist / 0.0011 * 6.2831853);

  float tone = mix(0.68, 1.22, h3.y) * (0.94 + 0.12 * fbm(uv + h3.zx, ivec2(2, 3), 3, 37));
  vec3 early = vec3(0.56, 0.165, 0.004);
  vec3 latec = vec3(0.34, 0.095, 0.003);
  alb = mix(early, latec, late) * tone * (1.0 + 0.09 * fib);
  alb = mix(alb, vec3(0.56, 0.28, 0.025), step(0.84, h3.z) * 0.45); // a sapwood board
  // Knot: dark, resinous, its own tight rings, a dark ring where it meets the board.
  float kring = hasKnot * exp(-pow((kdist - kr) / (0.25 * kr), 2.0));
  alb = mix(alb, vec3(0.1, 0.03, 0.008) * (0.75 + 0.5 * krings), knot);
  alb *= 1.0 - 0.45 * kring;
  // UV silvering: lignin breaks down to a grey skin, in patches, and the soft
  // earlywood goes first.
  float sil = smoothstep(0.55, 0.9, fbm(uv + h3.yz, ivec2(10, 3), 4, 38) * 0.5 + 0.5 + (h3.x - 0.5) * 0.4) * 0.35;
  alb = mix(alb, vec3(0.2, 0.19, 0.18) * (1.0 - 0.35 * late) * (0.9 + 0.2 * fib), sil * (1.0 - 0.4 * late));
  // V-joints between the boards, and a butt joint in some boards.
  float e = min(xb, 1.0 - xb) * bw;
  float joint = 1.0 - smoothstep(0.0008, 0.0035, e);
  float butt = step(h3.z, 0.3) * (1.0 - smoothstep(0.0004, 0.0016, wrapd(uv.y, h2.x) * uSize.y));
  float gap = max(joint, butt);
  alb *= mix(1.0, 0.22, gap);

  float pores = gnoise(uv * vec2(300.0, 600.0), ivec2(300, 600), 39);
  h = 0.12 * (1.0 - pow(2.0 * xb - 1.0, 2.0))       // crowned board
    + 0.06 * late * (0.5 + sil) + 0.025 * fib + 0.15 * pores // raised latewood, open fibre
    + 0.08 * knot - 0.55 * joint - 0.4 * butt;
  r = 0.66 - 0.07 * late + 0.08 * sil + 0.03 * fib;
  r = mix(r, 0.55, knot);
  r = mix(r, 0.82, gap);
}

// ---- facade tiles (1.6 m): 40 x 13 stack-bonded glazed tiles ------------
void tiles(vec2 uv, out float h, out vec3 alb, out float r) {
  vec2 n = vec2(40.0, 13.0);
  vec2 cell = uv * n;
  vec2 ci = floor(cell);
  vec2 f = cell - ci;
  ivec2 ic = ivec2(ci);
  vec3 t1 = hash3(ic, ivec2(40, 13), 41);
  vec3 t2 = hash3(ic, ivec2(40, 13), 42);
  vec2 mm = uSize * 1000.0 / n;          // tile pitch in mm (40 x 123)
  vec2 e2 = min(f, 1.0 - f) * mm;
  float e = min(e2.x, e2.y) - 2.3;       // mm inside the tile face; negative in the grout
  float face = smoothstep(-0.15, 0.15, e);
  float sandn = gnoise(uv * 900.0, ivec2(900), 43);
  // Rounded edge (1.4 mm radius) up to a slightly wavy, tilted glaze face.
  float er = clamp(e, 0.0, 1.4);
  float ht = 1.2 + sqrt(max(0.0, 1.4 * 1.4 - (1.4 - er) * (1.4 - er)));
  ht += (t1.x - 0.5) * 0.5 + dot(f - 0.5, (t1.yz - 0.5) * vec2(0.5, 1.4));
  ht += 0.03 * fbm(uv, ivec2(160, 52), 3, 44);
  float hg = 0.35 + 0.12 * sandn;
  h = mix(hg, ht, face);
  // Kiln variation between tiles, breaking glaze paler on the edges, pinholes.
  vec3 glaze = vec3(0.1, 0.095, 0.081) * (0.88 + 0.24 * t1.x);
  glaze *= mix(vec3(1.05, 1.0, 0.9), vec3(0.95, 0.98, 1.06), t1.y);
  glaze *= 1.0 + 0.08 * fbm(uv, ivec2(80, 26), 3, 45);
  glaze *= 1.0 + 0.25 * (1.0 - smoothstep(0.0, 1.6, e));
  vec3 pid;
  vec4 pw = worley(uv * 640.0, ivec2(640), 46, pid);
  float pin = step(pid.x, 0.06) * (1.0 - smoothstep(0.15, 0.3, pw.x)) * face;
  glaze *= 1.0 - 0.5 * pin;
  vec3 grout = vec3(0.074, 0.071, 0.065) * (0.85 + 0.2 * sandn);
  alb = mix(grout, glaze, face);
  r = mix(0.97, 0.8 + 0.1 * (t1.z - 0.5) + 0.02 * sandn, face);
  // Chipped corners: the glaze breaks away to the pale biscuit beneath.
  float hasChip = step(t2.x, 0.1);
  vec2 corner = vec2(step(0.5, t2.y), step(0.5, t2.z));
  float chipR = 2.5 + 6.0 * fract(t2.x * 31.0);
  float cd = length((f - corner) * mm) + 1.2 * gnoise(cell * 7.0, ivec2(n) * 7, 47);
  float chip = hasChip * (1.0 - smoothstep(chipR - 0.4, chipR, cd)) * face;
  alb = mix(alb, vec3(0.3, 0.26, 0.21) * (0.85 + 0.2 * sandn), chip);
  h = mix(h, 1.1 + 0.25 * sandn, chip);
  r = mix(r, 0.93, chip);
}

// ---- corrugated iron (1.5 m): 15 ridges, painted, rusting ---------------
float bloomAt(vec2 uv, float crest) {
  return fbm(uv, ivec2(6), 4, 55) * 0.5 + 0.5 + 0.18 * (1.0 - crest) + 0.12 * fbm(uv, ivec2(40), 2, 57);
}
void iron(vec2 uv, out float h, out vec3 alb, out float r) {
  // weathering.ts fits its ridge occlusion to this profile: psi = 2 pi 15 u + 1.0915, height -sin(psi).
  float psi = 6.2831853 * 15.0 * uv.x + 1.0915;
  float crest = 0.5 - 0.5 * sin(psi);
  h = -10.3 * sin(psi);                                   // 76 mm pitch, ~21 mm deep
  h += 0.8 * fbm(uv, ivec2(3), 3, 51) + 0.25 * fbm(uv, ivec2(12, 6), 3, 52); // oil-canning, dents
  float peel = gnoise(uv * 500.0, ivec2(500), 53);
  h += 0.2 * peel + 0.3 * fbm(uv, ivec2(40, 40), 3, 59);
  // Rain sheets down the flutes in long streaks.
  float streak = fbm(uv, ivec2(90, 2), 4, 54);
  // Rust bloom: clusters of blisters where the paint has failed, worst in the troughs.
  float field = bloomAt(uv, crest);
  vec3 rid;
  vec4 rw = worley(uv * 120.0, ivec2(120), 56, rid);
  float blister = step(rid.x, smoothstep(0.68, 0.98, field)) * (1.0 - smoothstep(0.2, 0.45, rw.x));
  float patchr = smoothstep(0.84, 0.92, field);
  float rust = max(blister, patchr);
  // Runs: rust carried down the sheet from the blooms above it.
  float run = 0.0;
  for (int k = 1; k <= 6; k++) {
    float dv = float(k) * 0.014;
    run = max(run, smoothstep(0.76, 0.9, bloomAt(uv + vec2(0.0, dv), crest)) * exp(-0.35 * float(k)));
  }
  run *= smoothstep(0.2, 0.7, fbm(uv, ivec2(120, 3), 3, 58) * 0.5 + 0.5) * (1.0 - rust);
  float spangle = fbm(uv, ivec2(150), 2, 60);
  vec3 paint = vec3(0.425, 0.475, 0.455) * (0.95 + 0.12 * streak + 0.1 * fbm(uv, ivec2(4), 3, 50) + 0.03 * spangle + 0.02 * peel);
  vec3 rustc = mix(vec3(0.15, 0.055, 0.018), vec3(0.33, 0.125, 0.035), rid.y) * (0.8 + 0.3 * peel);
  alb = mix(paint, paint * vec3(0.85, 0.66, 0.5), run * 0.6);
  alb = mix(alb, rustc, rust);
  h += 0.18 * blister * (1.0 - rw.x * 2.0) + 0.05 * patchr * peel + 0.04 * streak;
  r = 0.68 + 0.03 * streak + 0.015 * peel;
  r = mix(r, 0.76, run);
  r = mix(r, 0.92, rust);
}

// ---- plaster (3 m): trowelled cement render, cracked and stained --------
void plaster(vec2 uv, out float h, out vec3 alb, out float r) {
  // Trowel passes: overlapping strokes ~25 cm across, each a slightly tilted
  // flat; their edges leave low lips, their middles fine swirl striations.
  vec2 wq = uv + 0.012 * vec2(fbm(uv, ivec2(8), 3, 61), fbm(uv, ivec2(8), 3, 62));
  vec3 tid;
  vec4 tw = worley(wq * 12.0, ivec2(12), 63, tid);
  vec2 dir = vec2(cos(6.2831853 * tid.x), sin(6.2831853 * tid.x));
  float lip = 1.0 - smoothstep(0.0, 0.07, tw.y - tw.x);
  float tilt = dot(tw.zw, dir);
  float swirl = sin(length(tw.zw + dir * 0.9) * 90.0 + 4.0 * fbm(uv, ivec2(30), 2, 64));
  // The trowel's trailing edge leaves an arc-shaped ridge across each pass.
  float arc = exp(-pow((length(tw.zw - dir * 0.9) - 0.9) / 0.035, 2.0)) * (1.0 - smoothstep(0.35, 0.85, length(tw.zw)));
  float sand = gnoise(uv * 1100.0, ivec2(1100), 65);
  float grit = fbm(uv, ivec2(140), 3, 66);
  vec3 pid;
  vec4 pw = worley(uv * 260.0, ivec2(260), 67, pid);
  float pit = step(pid.x, 0.06) * (1.0 - smoothstep(0.1, 0.2, pw.x / mix(0.5, 1.6, pid.y)));
  // Hairline shrinkage cracks, in fragments.
  vec2 cq = uv * 4.0 + 0.3 * vec2(fbm(uv, ivec2(5), 4, 68), fbm(uv, ivec2(5), 4, 69));
  vec3 cid;
  vec4 cv = worley(cq, ivec2(4), 70, cid);
  float ew = (cv.y - cv.x) * uSize.x / 4.0;
  float crack = (1.0 - smoothstep(0.0003, 0.0016, ew)) * smoothstep(0.4, 0.7, fbm(uv, ivec2(6), 3, 71));

  h = 1.2 * tilt + 0.15 * lip + 0.3 * arc + 0.1 * swirl * (1.0 - lip) + 0.3 * sand + 0.55 * grit - 1.2 * pit - 0.8 * crack;

  // Water stains and damp patches, mottling, and runs down the wall.
  float mottle = fbm(uv, ivec2(12), 5, 73);
  vec2 sw = vec2(fbm(uv, ivec2(10), 4, 75), fbm(uv, ivec2(10), 4, 76));
  float blot = fbm(uv + 0.04 * sw, ivec2(7), 6, 72) * 0.5 + 0.5;
  // Damp, soiled patches where the cement skin has weathered off: darker,
  // open-textured, with crisp granular edges and a tide line.
  float edge = blot + 0.05 * fbm(uv, ivec2(90), 3, 77) + 0.025 * sand;
  float stain = 0.55 * smoothstep(0.53, 0.545, edge) + 0.45 * smoothstep(0.47, 0.6, blot);
  // Small soiled spots, 1-4 cm.
  vec3 spid;
  vec4 spw = worley(uv * 110.0 + 0.4 * sw, ivec2(110), 78, spid);
  float spot = (spw.x + 0.25 * fbm(uv, ivec2(300), 2, 79)) / mix(0.4, 1.1, spid.y);
  stain = max(stain, step(spid.x, 0.1) * (1.0 - smoothstep(0.15, 0.45, spot)) * 0.55);
  float tide = exp(-pow((edge - 0.527) / 0.006, 2.0)) * (0.6 + 0.4 * mottle);
  h += stain * (0.25 * grit - 0.15); // and sit a little lower
  // Uneven cure: the skin's tone wanders softly.
  float tone = 0.5 * (0.5 - blot) + 0.35 * mottle;
  float runs = smoothstep(0.55, 0.85, fbm(uv, ivec2(30, 2), 4, 74) * 0.5 + 0.5);
  alb = vec3(0.29, 0.282, 0.266) * exp2(1.4 * tone) * (1.0 + 0.06 * sand + 0.1 * grit + 0.06 * arc);
  alb *= 1.0 - 0.03 * (1.0 - lip) * tid.y; // burnished trowel flats darken
  alb = mix(alb, alb * vec3(0.56, 0.55, 0.53) * (1.0 + 0.25 * grit + 0.12 * sand), stain);
  alb *= 1.0 - 0.18 * tide;
  alb *= 1.0 - 0.14 * runs;
  alb *= 1.0 - 0.45 * pit - 0.55 * crack;
  r = 0.86 + 0.2 * tone - 0.16 * stain - 0.02 * (1.0 - lip) * tid.y + 0.04 * sand - 0.05 * runs + 0.05 * grit;
  r = mix(r, 0.97, max(pit, crack));
}

layout(location = 0) out vec4 outSurface; // linear albedo, roughness
layout(location = 1) out vec4 outHeight;  // height in mm, split into a half float and its remainder
void main() {
  float h;
  vec3 alb;
  float r;
  vec2 uv = vUv;
  #if MATERIAL == 0
    asphalt(uv, h, alb, r);
  #elif MATERIAL == 1
    cedar(uv, h, alb, r);
  #elif MATERIAL == 2
    tiles(uv, h, alb, r);
  #elif MATERIAL == 3
    iron(uv, h, alb, r);
  #else
    plaster(uv, h, alb, r);
  #endif
  outSurface = vec4(clamp(alb, 0.0, 1.0), clamp(r, 0.03, 1.0));
  float hi = unpackHalf2x16(packHalf2x16(vec2(h, 0.0))).x;
  outHeight = vec4(hi, h - hi, 0.0, 1.0);
}`;

const NORMAL = /* glsl */ `
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 fragColor;
uniform highp sampler2D uHeight;
uniform vec2 uTexel; // mm per texel
float H(ivec2 c, ivec2 n) { vec2 h = texelFetch(uHeight, (c + n) % n, 0).rg; return h.x + h.y; }
void main() {
  ivec2 n = textureSize(uHeight, 0);
  ivec2 c = ivec2(gl_FragCoord.xy);
  // Scharr differences (3, 10, 3): slopes in mm per mm.
  float l = 3.0 * H(c + ivec2(-1, -1), n) + 10.0 * H(c + ivec2(-1, 0), n) + 3.0 * H(c + ivec2(-1, 1), n);
  float rr = 3.0 * H(c + ivec2(1, -1), n) + 10.0 * H(c + ivec2(1, 0), n) + 3.0 * H(c + ivec2(1, 1), n);
  float b = 3.0 * H(c + ivec2(-1, -1), n) + 10.0 * H(c + ivec2(0, -1), n) + 3.0 * H(c + ivec2(1, -1), n);
  float t = 3.0 * H(c + ivec2(-1, 1), n) + 10.0 * H(c + ivec2(0, 1), n) + 3.0 * H(c + ivec2(1, 1), n);
  vec2 slope = vec2(rr - l, t - b) / (32.0 * uTexel);
  vec3 nrm = normalize(vec3(-slope, 1.0));
  fragColor = vec4(nrm * 0.5 + 0.5, 1.0);
}`;

// Unpacks the half-float surface target into the 8-bit maps.
const UNPACK = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform highp sampler2D uSurface;
uniform int uRough;
void main() {
  vec4 s = texelFetch(uSurface, ivec2(gl_FragCoord.xy), 0);
  fragColor = uRough == 1 ? vec4(s.a, s.a, 0.0, 1.0) : vec4(s.rgb, 1.0);
}`;

const MEAN = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uMap;
void main() { fragColor = vec4(textureLod(uMap, vec2(0.5), 16.0).rgb, 1.0); }`;

const bytesPerTexel = (t: Texture) => (t.format === RGFormat ? 2 : 4);

/** Render every surface set's maps on the GPU. Returns the time taken and
 * the GPU memory the sets occupy (with mipmaps). Each map's mean colour
 * (linear RGB, 0..1) is left in map.userData.average for anything that needs
 * a flat albedo; tiled() clones copy it. */
export async function generateSurfaces(renderer: WebGLRenderer, surfaces: Record<SurfaceId, Surface>, signal: AbortSignal): Promise<{ ms: number; bytes: number }> {
  const start = performance.now();
  const ids = (Object.keys(surfaces) as SurfaceId[]).filter((id) => !surfaces[id].map.userData.generated);
  if (!ids.length) return { ms: 0, bytes: 0 };
  const quad = new Mesh(new PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const camera = new OrthographicCamera();
  const targets = new Map<string, WebGLRenderTarget>();
  const target = (size: number, kind: "fields" | "color" | "data" | "rough") => {
    const key = `${kind}${size}`;
    let rt = targets.get(key);
    if (!rt) {
      rt = new WebGLRenderTarget(size, size, {
        depthBuffer: false,
        generateMipmaps: false,
        minFilter: NearestFilter,
        magFilter: NearestFilter,
        // fields: [0] albedo + roughness, [1] height, both half float.
        count: kind === "fields" ? 2 : 1,
        format: kind === "rough" ? RGFormat : RGBAFormat,
        type: kind === "fields" ? HalfFloatType : UnsignedByteType,
        colorSpace: kind === "color" ? SRGBColorSpace : NoColorSpace,
      });
      targets.set(key, rt);
    }
    return rt;
  };
  const draw = (material: RawShaderMaterial, rt: WebGLRenderTarget) => {
    quad.material = material;
    renderer.setRenderTarget(rt);
    renderer.render(quad, camera);
  };
  const pass = (fragmentShader: string, uniforms: Record<string, { value: unknown }>) =>
    new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader, uniforms });
  const normalPass = pass(NORMAL, { uHeight: { value: null }, uTexel: { value: new Vector2() } });
  const unpackPass = pass(UNPACK, { uSurface: { value: null }, uRough: { value: 0 } });
  const meanPass = pass(MEAN, { uMap: { value: null } });
  // Pack one mean per column. Scissoring keeps each automatic clear local.
  const means = new WebGLRenderTarget(ids.length, 1, { depthBuffer: false });
  means.scissorTest = true;
  const fields = ids.map((id) => {
    const spec = SPECS[id];
    const material = pass(NOISE + MATERIALS, { uSize: { value: new Vector2(...spec.metres) } });
    material.defines = { MATERIAL: spec.material };
    return material;
  });
  const materials = [...fields, normalPass, unpackPass, meanPass];
  const generate = (id: SurfaceId, index: number) => {
    const spec = SPECS[id];
    const set = surfaces[id];
    const size = spec.size;
    for (const t of [set.map, set.normalMap, set.roughnessMap]) renderer.initTexture(t);
    const rt = target(size, "fields");
    draw(fields[index], rt);
    unpackPass.uniforms.uSurface.value = rt.textures[0];
    unpackPass.uniforms.uRough.value = 0;
    draw(unpackPass, target(size, "color"));
    renderer.copyTextureToTexture(target(size, "color").texture, set.map);
    unpackPass.uniforms.uRough.value = 1;
    draw(unpackPass, target(size, "rough"));
    renderer.copyTextureToTexture(target(size, "rough").texture, set.roughnessMap);
    normalPass.uniforms.uHeight.value = rt.textures[1];
    (normalPass.uniforms.uTexel.value as Vector2).set((spec.metres[0] * 1000) / size, (spec.metres[1] * 1000) / size);
    draw(normalPass, target(size, "data"));
    renderer.copyTextureToTexture(target(size, "data").texture, set.normalMap);
    // Mean albedo from the top mip.
    meanPass.uniforms.uMap.value = set.map;
    means.scissor.set(index, 0, 1, 1);
    draw(meanPass, means);
  };
  try {
    // Submit every shader before the first draw would wait for a link.
    const first = renderer.info.programs?.length ?? 0;
    await renderer.compileAsync(new Mesh(quad.geometry, materials), camera);
    signal.throwIfAborted();
    // First-use uniform queries between draws can serialize the GPU queue.
    for (const program of renderer.info.programs?.slice(first) ?? []) program.getUniforms();
    const previous = renderer.getRenderTarget();
    try {
      ids.forEach(generate);
    } finally {
      renderer.setRenderTarget(previous);
    }
    const pixels = new Uint8Array(ids.length * 4);
    await renderer.readRenderTargetPixelsAsync(means, 0, 0, ids.length, 1, pixels);
    signal.throwIfAborted();
    let bytes = 0;
    for (const [i, id] of ids.entries()) {
      const set = surfaces[id];
      const pixel = pixels.subarray(i * 4, i * 4 + 4);
      if (pixel[3] !== 255) throw new Error(`Missing mean albedo for ${id}`);
      set.map.userData.average = [pixel[0] / 255, pixel[1] / 255, pixel[2] / 255];
      set.map.userData.generated = true;
      const size = SPECS[id].size;
      for (const t of [set.map, set.normalMap, set.roughnessMap]) bytes += Math.round((size * size * bytesPerTexel(t) * 4) / 3);
    }
    return { ms: performance.now() - start, bytes };
  } finally {
    means.dispose();
    for (const rt of targets.values()) rt.dispose();
    for (const material of materials) material.dispose();
    quad.geometry.dispose();
  }
}
