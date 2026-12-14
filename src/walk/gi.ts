/** Diffuse light transport for the street's probes (probes.ts), on the GPU,
 * at runtime.
 *
 * Modelled on tokyo-platform's bake: rays leave every probe in an even
 * spread of directions, follow the real geometry, and bounce diffusely off
 * surfaces with their average albedo. This lane is lit at night by its own
 * fixtures, so at every bounce the tracer adds the direct light of the
 * nearby lamps, spotlights and area lights (with a shadow ray), plus
 * whatever emissive sign, lantern or window the ray strikes, plus the night
 * sky (sky.ts) where it escapes. Each ray's radiance is gathered into six
 * cosine-weighted lobes, one per axis direction (an ambient cube).
 *
 * How it runs:
 * - At load the static scene is flattened into one world-space triangle soup
 *   with a per-triangle albedo and emission, a binned-SAH BVH is built over
 *   it, and both go to the GPU as float textures, with the lights.
 * - Trace pass: a fragment shader, one fragment per (probe, ray). Rows of the
 *   target are z slices of the probe grid (times the rays per probe), so a
 *   frame traces a band of slices. Directions follow a low-discrepancy
 *   sequence per probe, so every new batch fills the gaps of the last.
 * - Gather pass: one fragment per (probe, lobe), in the layout of the probe
 *   atlas; it folds the band's rays into running means of w·L and w (float,
 *   ping-ponged).
 * - Resolve pass: mean radiance per lobe, w·L / w, into the half-float atlas
 *   the materials sample.
 *
 * Each frame adds as many rays as the quality tier's budget allows
 * (measured on the GPU where the browser can time it) until the tier's
 * sample count is reached; the first sweep (every probe one ray) usually
 * lands while the page still compiles its shaders, so the street appears
 * lit. The scene is static, so then it stops and frees everything but the
 * atlas.
 *
 * Bounded work, so a slow or strict GPU cannot hang on it: every loop has a
 * cap from a uniform (rays per path, boxes per path, lights; a leaf holds at
 * most eight triangles), a frame's trace is split into draws of at most
 * TILE_ROWS × 252 paths, and the programs are compiled in the background and
 * test-drawn before the first real draw; if they fail, the tracer stops and
 * the page keeps its flat fill.
 *
 * The physics mirror the offline tracer this replaced, term for term: the
 * same emitters and falloffs, albedos clamped to 0.84, three bounces, the
 * same sky lookup. One change of estimator, not of result: each bounce
 * picks one light in proportion to its unshadowed contribution and traces a
 * single shadow ray for it (weighted reservoir sampling), rather than a
 * shadow ray to every light. The expected value is identical; the cost per
 * path drops by the number of lights in reach. Checked against the old
 * bake on the same scene: total light within 0.2%, per-probe differences at
 * the noise floor of its 256 rays once this reaches 512. */
import {
  BufferGeometry,
  Color,
  DataTexture,
  Float32BufferAttribute,
  FloatType,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  Quaternion,
  RawShaderMaterial,
  RGBAFormat,
  Scene,
  Vector3,
  WebGLRenderTarget,
  type Material,
  type MeshStandardMaterial,
  type Object3D,
  type PointLight,
  type RectAreaLight,
  type SpotLight,
  type Texture,
  type WebGLRenderer,
} from "three";
import { ATLAS_HEIGHT, ATLAS_WIDTH, GRID } from "./probes";
import { packScene, TEX_SHIFT, TEX_WIDTH, type PackedScene } from "./bvh";
import { GpuTimer } from "./quality";

export interface TracerOptions {
  /** Objects (and their subtrees) the light ignores: rain, steam, the reflector. */
  skip: Object3D[];
  /** Equirectangular sky radiance, turned as the page turns its background,
   * and scaled. The tracer disposes the texture once it is done with it. */
  sky: { texture: Texture; turn: number; scale: number };
}

/** What one frame may spend, from the quality tier. */
export interface TracerBudget {
  /** Paths traced per frame to start with (rounded down to a step of the ladder). */
  paths: number;
  /** GPU milliseconds per frame to aim for, where the GPU can be timed. */
  ms: number;
  /** Rays per probe at which the light counts as converged. */
  samples: number;
}

const BOUNCES = 3;
/** Slices of the probe grid per band: bands of 11 slices, or all 121 at once. */
const BAND = 11;
const BANDS = GRID.nz / BAND;
if (!Number.isInteger(BANDS)) throw new Error("gi: the grid's slices must divide into bands");
const NX = GRID.nx;
const NY = GRID.ys.length;
const SLICE = NX * NY;
/** The steps a frame's work can take: z slices traced and rays per probe
 * (paths = 252 × slices × rays). */
const LADDER: readonly { slices: number; rays: number }[] = [
  { slices: BAND, rays: 1 },
  { slices: BAND, rays: 2 },
  { slices: BAND, rays: 4 },
  { slices: GRID.nz, rays: 1 },
  { slices: GRID.nz, rays: 2 },
  { slices: GRID.nz, rays: 4 },
  { slices: GRID.nz, rays: 8 },
];
const MAX_RAYS_ROWS = Math.max(...LADDER.map((l) => l.slices * l.rays));
/** Rays a path may trace: one per bounce and a shadow ray for each. */
const RAY_CAP = 2 * (BOUNCES + 1);
/** Boxes a path may visit over all its rays. On the street (337k triangles,
 * 311k nodes, depth 37) a path visits 476 on average, and the most of 150k
 * paths was 2,493; a path that reaches the cap is dropped from the mean
 * (none in that sample). With leaves of at most eight triangles this bounds
 * any fragment's work to about nine average paths. */
const STEP_CAP = 4096;
/** Trace target rows per draw: each draw traces at most TILE_ROWS × 252
 * paths, so no single draw holds the GPU for long (Windows resets a GPU
 * that is stuck on one job for 2 s, and Chrome then blocks WebGL). */
const TILE_ROWS = 4;
const ladderPaths = (i: number) => SLICE * LADDER[i].slices * LADDER[i].rays;

// ---- scene capture ----------------------------------------------------------

/** One average colour per texture, sampled through a 1x1 canvas. */
const averages = new Map<unknown, Color>();
function averageColor(t: Texture | null | undefined): Color {
  const white = new Color(1, 1, 1);
  // Maps generated on the GPU (surfaces.ts) carry their mean (linear RGB).
  const mean = t?.userData?.average as number[] | undefined;
  if (mean) return new Color(mean[0], mean[1], mean[2]);
  const image = t?.image as CanvasImageSource | undefined;
  if (!image || !(image instanceof HTMLImageElement || image instanceof HTMLCanvasElement || image instanceof ImageBitmap)) return white;
  const hit = averages.get(image);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, 1, 1);
  const d = ctx.getImageData(0, 0, 1, 1).data;
  const col = new Color().setRGB(d[0] / 255, d[1] / 255, d[2] / 255, "srgb");
  averages.set(image, col);
  return col;
}

function describe(material: Material): { albedo: Color; emit: Color } | null {
  const m = material as MeshStandardMaterial & { userData: { emit?: number[] } };
  if (m.userData?.emit) return { albedo: new Color(0, 0, 0), emit: new Color().fromArray(m.userData.emit) };
  if (m.transparent && m.opacity < 0.6) return null;
  const albedo = m.color ? m.color.clone() : new Color(0.5, 0.5, 0.5);
  albedo.multiply(averageColor(m.map));
  albedo.multiplyScalar(1 - 0.5 * (m.metalness ?? 0));
  const emit = new Color(0, 0, 0);
  if (m.emissive && m.emissiveIntensity > 0) emit.copy(m.emissive).multiplyScalar(m.emissiveIntensity).multiply(averageColor(m.emissiveMap));
  return { albedo, emit };
}

/** Flatten the scene into one world-space triangle soup with per-triangle
 * albedo and emission. Sub-centimetre triangles are dropped; instanced
 * meshes and the skipped subtrees are left out. */
function collect(root: Object3D, skip: Set<Object3D>) {
  // Growable typed arrays: nine floats per triangle, three each for albedo
  // and emission.
  let positions = new Float32Array(9 * 65536), albedo = new Float32Array(3 * 65536), emit = new Float32Array(3 * 65536);
  let count = 0;
  const grow = () => {
    const more = (a: Float32Array) => {
      const b = new Float32Array(a.length * 2);
      b.set(a);
      return b;
    };
    positions = more(positions);
    albedo = more(albedo);
    emit = more(emit);
  };
  let world = new Float64Array(0);
  root.updateMatrixWorld(true);
  const walk = (o: Object3D) => {
    if (skip.has(o) || !o.visible) return;
    const mesh = o as Mesh;
    if (mesh.isMesh && !(mesh as unknown as { isInstancedMesh?: boolean }).isInstancedMesh) {
      const g = mesh.geometry as BufferGeometry;
      const pos = g.attributes.position;
      if (pos) {
        // Every vertex to world space once.
        if (world.length < pos.count * 3) world = new Float64Array(pos.count * 3);
        const e = mesh.matrixWorld.elements;
        for (let v = 0; v < pos.count; v++) {
          const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
          const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
          world[v * 3] = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
          world[v * 3 + 1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
          world[v * 3 + 2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
        }
        const index = g.index;
        const n = index ? index.count : pos.count;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const groups = g.groups.length ? g.groups : [{ start: 0, count: n, materialIndex: 0 }];
        for (const group of groups) {
          const info = describe(mats[group.materialIndex ?? 0] ?? mats[0]);
          if (!info) continue;
          const emissive = info.emit.r + info.emit.g + info.emit.b > 0;
          const end = Math.min(n, group.start + group.count);
          for (let k = group.start; k + 2 < end; k += 3) {
            const i0 = (index ? index.getX(k) : k) * 3, i1 = (index ? index.getX(k + 1) : k + 1) * 3, i2 = (index ? index.getX(k + 2) : k + 2) * 3;
            const abx = world[i1] - world[i0], aby = world[i1 + 1] - world[i0 + 1], abz = world[i1 + 2] - world[i0 + 2];
            const acx = world[i2] - world[i0], acy = world[i2 + 1] - world[i0 + 1], acz = world[i2 + 2] - world[i0 + 2];
            const cx = aby * acz - abz * acy, cy = abz * acx - abx * acz, cz = abx * acy - aby * acx;
            if (cx * cx + cy * cy + cz * cz < (emissive ? 1e-9 : 4e-8)) continue;
            if (count * 9 >= positions.length) grow();
            const o9 = count * 9, o3 = count * 3;
            positions[o9] = world[i0];
            positions[o9 + 1] = world[i0 + 1];
            positions[o9 + 2] = world[i0 + 2];
            positions[o9 + 3] = world[i1];
            positions[o9 + 4] = world[i1 + 1];
            positions[o9 + 5] = world[i1 + 2];
            positions[o9 + 6] = world[i2];
            positions[o9 + 7] = world[i2 + 1];
            positions[o9 + 8] = world[i2 + 2];
            albedo[o3] = info.albedo.r;
            albedo[o3 + 1] = info.albedo.g;
            albedo[o3 + 2] = info.albedo.b;
            emit[o3] = info.emit.r;
            emit[o3 + 1] = info.emit.g;
            emit[o3 + 2] = info.emit.b;
            count++;
          }
        }
      }
    }
    for (const child of o.children) walk(child);
  };
  walk(root);
  return { positions: positions.slice(0, count * 9), albedo: albedo.slice(0, count * 3), emit: emit.slice(0, count * 3) };
}

/** Every visible point, spot and area light, four texels each:
 * (position, kind) (colour × intensity, cutoff) (direction, decay)
 * (cos cone, cos penumbra, area, reach along z). */
function gatherLights(root: Object3D): Float32Array {
  const out: number[] = [];
  const p = new Vector3(), t = new Vector3(), q = new Quaternion();
  root.traverse((o) => {
    if (!o.visible) return;
    const light = o as PointLight | SpotLight | RectAreaLight;
    if (!(light as PointLight).isLight) return;
    o.getWorldPosition(p);
    const r = light.color.r * light.intensity, g = light.color.g * light.intensity, b = light.color.b * light.intensity;
    // Fixtures further along the lane than this from a probe's slice are left
    // out of its rays (they reach neither it nor what its rays land on).
    const reach = (cutoff: number) => (cutoff > 0 ? cutoff : 14) + 4;
    if ((light as SpotLight).isSpotLight) {
      const s = light as SpotLight;
      s.target.updateMatrixWorld();
      s.target.getWorldPosition(t);
      t.sub(p).normalize();
      out.push(p.x, p.y, p.z, 1, r, g, b, s.distance, t.x, t.y, t.z, s.decay, Math.cos(s.angle), Math.cos(s.angle * (1 - s.penumbra)), 0, reach(s.distance));
    } else if ((light as PointLight).isPointLight) {
      const s = light as PointLight;
      out.push(p.x, p.y, p.z, 0, r, g, b, s.distance, 0, 0, 0, s.decay, 0, 0, 0, reach(s.distance));
    } else if ((light as RectAreaLight).isRectAreaLight) {
      const s = light as RectAreaLight;
      // Lights look down their -Z axis once aimed with lookAt.
      t.set(0, 0, -1).applyQuaternion(o.getWorldQuaternion(q));
      out.push(p.x, p.y, p.z, 2, r, g, b, 0, t.x, t.y, t.z, 2, 0, 0, s.width * s.height, reach(0));
    }
  });
  return new Float32Array(out);
}

// ---- shaders --------------------------------------------------------------------

const vertexShader = /* glsl */ `
  in vec3 position;
  void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const common = /* glsl */ `
  precision highp float;
  precision highp int;
  precision highp sampler2D;
  #define PI 3.14159265358979
  #define NX ${NX}
  #define NY ${NY}
  #define BAND ${BAND}
  out vec4 outColor;

  uint hash(uint v) {
    uint state = v * 747796405u + 2891336453u;
    uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
    return (word >> 22u) ^ word;
  }
  float rnd(inout uint s) {
    s = hash(s);
    return float(s >> 8u) * (1.0 / 16777216.0);
  }
  float radicalInverse(uint i) {
    i = (i << 16u) | (i >> 16u);
    i = ((i & 0x55555555u) << 1u) | ((i & 0xAAAAAAAAu) >> 1u);
    i = ((i & 0x33333333u) << 2u) | ((i & 0xCCCCCCCCu) >> 2u);
    i = ((i & 0x0F0F0F0Fu) << 4u) | ((i & 0xF0F0F0F0u) >> 4u);
    i = ((i & 0x00FF00FFu) << 8u) | ((i & 0xFF00FF00u) >> 8u);
    return float(i) * 2.3283064365386963e-10;
  }
  // Ray s of a probe: uniform over the sphere, a low-discrepancy sequence
  // (van der Corput in height, golden-ratio steps in azimuth) shifted by a
  // random offset per probe, so any run of rays is evenly spread.
  vec3 probeDir(int probe, uint s) {
    uint h = hash(uint(probe) ^ 0x68bc21ebu);
    float oy = float(h >> 8u) * (1.0 / 16777216.0);
    float oa = float(hash(h) >> 8u) * (1.0 / 16777216.0);
    float y = 1.0 - 2.0 * fract(radicalInverse(s) + oy);
    float az = 2.0 * PI * fract(float(s) * 0.61803398875 + oa);
    float r = sqrt(max(0.0, 1.0 - y * y));
    return vec3(cos(az) * r, y, sin(az) * r);
  }
`;

const traceShader = /* glsl */ `
  ${common}
  #define TEX_SHIFT ${TEX_SHIFT}
  #define TEX_MASK ${TEX_WIDTH - 1}
  #define BOUNCES ${BOUNCES}
  uniform sampler2D triTex;
  uniform sampler2D nodeTex;
  uniform sampler2D lightTex;
  uniform sampler2D skyTex;
  uniform int lightCount;
  /** Loop bounds, as uniforms so that no compiler unrolls them: rays per
   * path, and boxes visited per path over all its rays. */
  uniform int rayCap;
  uniform int stepCap;
  /** cos and sin of the sky's turn, its scale, and whether its rows are flipped. */
  uniform vec4 skyParams;
  uniform float probeYs[NY];
  uniform vec3 gridOrigin;
  uniform float gridStep;
  uniform int bandStart;
  uniform int raysPerProbe;
  uniform float bandSamples[${BANDS}];

  vec4 fetch(sampler2D t, int i) { return texelFetch(t, ivec2(i & TEX_MASK, i >> TEX_SHIFT), 0); }

  float boxEntry(vec3 lo, vec3 hi, vec3 o, vec3 inv, float tmax) {
    vec3 t0 = (lo - o) * inv, t1 = (hi - o) * inv;
    vec3 tn = min(t0, t1), tf = max(t0, t1);
    float a = max(max(tn.x, tn.y), max(tn.z, 0.0));
    float b = min(min(tf.x, tf.y), min(tf.z, tmax));
    return a <= b ? a : 1e30;
  }

  int hitTri;
  float hitT;
  // Set when the walk ran out of node visits before it finished.
  bool cut;

  // Nearest hit before tmax (or any hit, for shadow rays). The BVH is
  // threaded (bvh.ts): a hit box steps to the next node, a missed box or a
  // finished leaf jumps to its escape, -1 past the end. No stack. Every box
  // visited spends one of the path's stepCap steps, and a leaf holds at most
  // eight triangles, so the walk is bounded whatever the data.
  bool traverse(vec3 o, vec3 d, float tmax, bool anyHit, inout int steps) {
    vec3 safe = vec3(abs(d.x) < 1e-12 ? 1e-12 : d.x, abs(d.y) < 1e-12 ? 1e-12 : d.y, abs(d.z) < 1e-12 ? 1e-12 : d.z);
    vec3 inv = 1.0 / safe;
    hitTri = -1;
    hitT = tmax;
    int node = 0;
    for (; node >= 0 && steps < stepCap; steps++) {
      vec4 lo = fetch(nodeTex, node * 2), hi = fetch(nodeTex, node * 2 + 1);
      if (boxEntry(lo.xyz, hi.xyz, o, inv, hitT) > 1e29) {
        node = int(lo.w);
        continue;
      }
      if (hi.w < 0.0) {
        // A leaf: double-sided Moller-Trumbore, keeping the nearest hit.
        int code = int(-hi.w) - 1;
        int first = code >> 3, count = (code & 7) + 1;
        for (int k = 0; k < count; k++) {
          int t = first + k;
          vec3 v0 = fetch(triTex, t * 4).xyz, e1 = fetch(triTex, t * 4 + 1).xyz, e2 = fetch(triTex, t * 4 + 2).xyz;
          vec3 p = cross(d, e2);
          float det = dot(e1, p);
          if (abs(det) < 1e-14) continue;
          float id = 1.0 / det;
          vec3 s = o - v0;
          float u = dot(s, p) * id;
          if (u < 0.0 || u > 1.0) continue;
          vec3 q = cross(s, e1);
          float v = dot(d, q) * id;
          if (v < 0.0 || u + v > 1.0) continue;
          float tt = dot(e2, q) * id;
          if (tt > 0.0 && tt < hitT) {
            hitT = tt;
            hitTri = t;
            if (anyHit) return true;
          }
        }
        node = int(lo.w);
      } else node++;
    }
    cut = node >= 0;
    return hitTri >= 0;
  }

  vec3 sky(vec3 d) {
    float x = d.x * skyParams.x - d.z * skyParams.y, z = d.x * skyParams.y + d.z * skyParams.x;
    float u = atan(z, x) / (2.0 * PI) + 0.5;
    float v = asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5;
    ivec2 size = textureSize(skyTex, 0);
    int col = min(size.x - 1, int(floor(u * float(size.x))));
    // A flipped texture was uploaded upside down: the same data row, counted from the top.
    int row = skyParams.w > 0.5 ? size.y - 1 - min(size.y - 1, int(floor((1.0 - v) * float(size.y)))) : min(size.y - 1, int(floor(v * float(size.y))));
    return texelFetch(skyTex, ivec2(col, row), 0).rgb * skyParams.z;
  }

  // Direct irradiance at a surface point from the fixtures in reach of the
  // probe's slice: one light, picked by its unshadowed contribution and
  // weighted by the total over the pick. Returns false if none is in reach;
  // else the irradiance if unshadowed, and the shadow ray to test.
  bool pickLight(vec3 p, vec3 n, float probeZ, inout uint rng, out vec3 irradiance, out vec3 toLight, out float reach) {
    float total = 0.0, pickW = 0.0, pickD = 0.0;
    vec3 pickC = vec3(0.0), pickL = vec3(0.0);
    for (int i = 0; i < lightCount; i++) {
      vec4 a = fetch(lightTex, i * 4);
      vec4 d = fetch(lightTex, i * 4 + 3);
      if (abs(a.z - probeZ) >= d.w) continue;
      vec3 toL = a.xyz - p;
      float dist = length(toL);
      if (dist < 1e-3) continue;
      vec4 c = fetch(lightTex, i * 4 + 1);
      if (c.w > 0.0 && dist >= c.w) continue;
      toL /= dist;
      float cosS = dot(n, toL);
      if (cosS <= 0.0) continue;
      vec4 e = fetch(lightTex, i * 4 + 2);
      float k;
      if (a.w > 1.5) {
        float cosL = -dot(toL, e.xyz);
        if (cosL <= 0.0) continue;
        k = d.z * cosL * cosS / max(dist * dist, d.z);
      } else {
        float range = 1.0;
        if (c.w > 0.0) {
          float r = dist / c.w;
          r = max(0.0, 1.0 - r * r * r * r);
          range = r * r;
        }
        k = cosS / max(pow(dist, e.w), 0.01) * range;
        if (a.w > 0.5) {
          float cone = -dot(toL, e.xyz);
          float t = clamp((cone - d.x) / max(d.y - d.x, 1e-6), 0.0, 1.0);
          k *= t * t * (3.0 - 2.0 * t);
        }
      }
      if (k < 1e-4) continue;
      vec3 contrib = c.rgb * k;
      float w = dot(contrib, vec3(0.2126, 0.7152, 0.0722));
      if (w <= 0.0) continue;
      total += w;
      if (rnd(rng) * total < w) {
        pickW = w;
        pickC = contrib;
        pickL = toL;
        pickD = dist;
      }
    }
    irradiance = pickW > 0.0 ? pickC * (total / pickW) : vec3(0.0);
    toLight = pickL;
    reach = pickD - 0.03;
    return pickW > 0.0;
  }

  // Radiance arriving at o from direction d; valid is false where the ray
  // starts inside geometry (it meets a back face within 0.3 m), or where the
  // path ran out of steps.
  //
  // The path's rays and the shadow ray of each bounce take turns in ONE loop,
  // so traverse() has a single call site: Direct3D's compiler inlines every
  // call, and a call per bounce and per shadow ray made the program eight
  // traversals long. Rays: the path's, then (where a light is in reach) its
  // shadow ray, then the next bounce. The random numbers are drawn in the
  // same order as a loop that traced each shadow ray at once would.
  vec3 tracePath(vec3 o, vec3 d, float probeZ, inout uint rng, out bool valid) {
    vec3 sum = vec3(0.0), weight = vec3(1.0);
    valid = true;
    vec3 pos = o, dir = d;
    // The pending shadow ray: its direction, length and unshadowed radiance.
    vec3 shadowDir = vec3(0.0), shadowL = vec3(0.0);
    float shadowT = 0.0;
    bool shadow = false, more = true;
    int bounce = 0, steps = 0;
    for (int ray = 0; ray < rayCap; ray++) {
      bool found = traverse(pos, shadow ? shadowDir : dir, shadow ? shadowT : 1e30, shadow, steps);
      if (cut) {
        valid = false;
        return vec3(0.0);
      }
      if (shadow) {
        if (!found) sum += shadowL;
        shadow = false;
        if (!more) break;
        continue;
      }
      if (!found) {
        sum += weight * sky(dir);
        break;
      }
      int t = hitTri;
      float dist = hitT;
      vec4 v0 = fetch(triTex, t * 4), e1 = fetch(triTex, t * 4 + 1), e2 = fetch(triTex, t * 4 + 2);
      vec3 emit = fetch(triTex, t * 4 + 3).rgb;
      vec3 n = normalize(cross(e1.xyz, e2.xyz));
      if (dot(n, dir) > 0.0) {
        if (bounce == 0 && dist < 0.3) {
          valid = false;
          return vec3(0.0);
        }
        n = -n;
      }
      pos += dir * dist + n * 0.002;
      sum += weight * emit;
      weight *= vec3(v0.w, e1.w, e2.w);
      if (weight.r + weight.g + weight.b < 0.003) break;
      vec3 irradiance;
      shadow = pickLight(pos, n, probeZ, rng, irradiance, shadowDir, shadowT);
      shadowL = weight * irradiance / PI;
      more = bounce < BOUNCES;
      if (!shadow && !more) break;
      bounce++;
      if (more) {
        // Cosine-weighted next direction.
        float y = rnd(rng) * 2.0 - 1.0, phi = rnd(rng) * 2.0 * PI, r = sqrt(max(0.0, 1.0 - y * y));
        vec3 next = n + vec3(cos(phi) * r, y, sin(phi) * r);
        float len = length(next);
        dir = len > 1e-6 ? next / len : n;
      }
    }
    return sum;
  }

  void main() {
    ivec2 f = ivec2(gl_FragCoord.xy);
    int ix = f.x % NX, iy = f.x / NX;
    int iz = bandStart + f.y / raysPerProbe;
    int slot = f.y - (f.y / raysPerProbe) * raysPerProbe;
    int probe = (iz * NY + iy) * NX + ix;
    uint s = uint(bandSamples[iz / BAND]) + uint(slot);
    vec3 o = vec3(gridOrigin.x + float(ix) * gridStep, probeYs[iy], gridOrigin.z + float(iz) * gridStep);
    uint rng = hash(uint(probe) * 0x9E3779B9u ^ hash(s + 0x85EBCA6Bu));
    bool valid;
    vec3 L = tracePath(o, probeDir(probe, s), o.z, rng, valid);
    outColor = vec4(min(L, vec3(60000.0)), valid ? 1.0 : 0.0);
  }
`;

/** Fold a band's rays into running means of w·L (rgb) and w (a) per lobe. */
const gatherShader = /* glsl */ `
  ${common}
  uniform sampler2D accTex;
  uniform sampler2D traceTex;
  uniform int bandStart;
  uniform int bandSlices;
  uniform int raysPerProbe;
  uniform float bandSamples[${BANDS}];
  void main() {
    ivec2 f = ivec2(gl_FragCoord.xy);
    vec4 acc = texelFetch(accTex, f, 0);
    int iz = f.y / NY, iy = f.y - iz * NY;
    if (iz < bandStart || iz >= bandStart + bandSlices) {
      outColor = acc;
      return;
    }
    int lobe = f.x / NX, ix = f.x - lobe * NX;
    int axis = lobe / 2;
    bool negative = lobe - axis * 2 == 1;
    int probe = (iz * NY + iy) * NX + ix;
    float before = bandSamples[iz / BAND];
    vec4 sum = vec4(0.0);
    for (int k = 0; k < raysPerProbe; k++) {
      vec4 L = texelFetch(traceTex, ivec2(ix + iy * NX, (iz - bandStart) * raysPerProbe + k), 0);
      vec3 d = probeDir(probe, uint(before) + uint(k));
      float c = axis == 0 ? d.x : axis == 1 ? d.y : d.z;
      float w = (negative ? max(-c, 0.0) : max(c, 0.0)) * L.a;
      sum += w * vec4(L.rgb, 1.0);
    }
    float after = before + float(raysPerProbe);
    outColor = acc * (before / after) + sum / after;
  }
`;

/** Mean radiance per lobe; a probe no valid ray left (buried in a wall)
 * reads as near black. */
const resolveShader = /* glsl */ `
  ${common}
  uniform sampler2D accTex;
  void main() {
    vec4 a = texelFetch(accTex, ivec2(gl_FragCoord.xy), 0);
    vec3 v = a.a > 0.5 / 256.0 ? a.rgb / a.a : vec3(0.01);
    outColor = vec4(min(v, vec3(60000.0)), 1.0);
  }
`;

// ---- the tracer -----------------------------------------------------------------

function dataTexture(data: Float32Array): DataTexture {
  const t = new DataTexture(data, TEX_WIDTH, data.length / 4 / TEX_WIDTH, RGBAFormat, FloatType);
  t.minFilter = t.magFilter = NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

function target(width: number, height: number, type: typeof FloatType | typeof HalfFloatType, filter: typeof NearestFilter | typeof LinearFilter) {
  return new WebGLRenderTarget(width, height, { type, format: RGBAFormat, minFilter: filter, magFilter: filter, depthBuffer: false, generateMipmaps: false });
}

export class ProbeTracer {
  /** The atlas probes.ts samples; valid once `firstLight` resolves true. */
  readonly atlas: WebGLRenderTarget;
  /** Resolves true when every probe has its first ray, or false if the
   * tracer's programs failed (then it has freed everything and stopped, and
   * the page keeps its flat fill). */
  readonly firstLight: Promise<boolean>;
  /** Whether every probe has reached the budget's sample count (then the
   * tracer has freed all but the atlas). */
  converged = false;

  private readonly renderer: WebGLRenderer;
  private readonly trace: WebGLRenderTarget;
  private readonly acc: WebGLRenderTarget[];
  private readonly textures: DataTexture[];
  private readonly materials: RawShaderMaterial[];
  private readonly scenes: Scene[];
  private readonly camera = new OrthographicCamera();
  private readonly geometry = new BufferGeometry();
  private readonly timer: GpuTimer;
  private readonly sky: Texture;
  private readonly samples = new Float32Array(BANDS);
  private readonly traceMaterial: RawShaderMaterial;
  private readonly gatherMaterial: RawShaderMaterial;
  private readonly resolveMaterial: RawShaderMaterial;
  private compiled = false;
  private packed = false;
  private disposed = false;
  private read = 0;
  private level = 0;
  private cool = 0;
  private started = 0;
  private paths = -1;
  private resolveFirst: (ok: boolean) => void = () => {};

  constructor(renderer: WebGLRenderer, root: Object3D, options: TracerOptions) {
    this.renderer = renderer;
    const t0 = performance.now();
    const scene = collect(root, new Set(options.skip));
    const lights = gatherLights(root);
    const lightData = new Float32Array(Math.max(1, Math.ceil(lights.length / 4 / TEX_WIDTH)) * TEX_WIDTH * 4);
    lightData.set(lights);
    const collectMs = performance.now() - t0;
    // The geometry arrives from the BVH build (a worker where possible).
    this.textures = [dataTexture(new Float32Array(TEX_WIDTH * 4)), dataTexture(new Float32Array(TEX_WIDTH * 4)), dataTexture(lightData)];
    const use = (packed: PackedScene) => {
      if (this.disposed || this.converged) return;
      this.textures[0].dispose();
      this.textures[1].dispose();
      this.textures[0] = dataTexture(packed.triData);
      this.textures[1] = dataTexture(packed.nodeData);
      this.traceMaterial.uniforms.triTex.value = this.textures[0];
      this.traceMaterial.uniforms.nodeTex.value = this.textures[1];
      this.packed = true;
      console.info(
        `walk: light: ${packed.triangles} triangles, ${lights.length / 16} lights, ${packed.nodes} BVH nodes; ` +
          `scene ${collectMs.toFixed(0)} ms, BVH ${packed.ms.toFixed(0)} ms (${worker ? "worker" : "main thread"})`,
      );
    };
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL("./bvh.worker.ts", import.meta.url), { type: "module" });
    } catch {
      worker = null;
    }
    if (worker) {
      const w = worker;
      w.onmessage = (event: MessageEvent<PackedScene>) => {
        use(event.data);
        w.terminate();
      };
      w.onerror = (event) => {
        console.warn("walk: light: BVH worker failed, building here", event.message);
        w.terminate();
        worker = null;
        use(packScene(scene.positions, scene.albedo, scene.emit));
      };
      // Copied, not transferred: the arrays stay here for the fallback.
      w.postMessage(scene);
    } else queueMicrotask(() => use(packScene(scene.positions, scene.albedo, scene.emit)));

    // Running means in float where it can be rendered to, else half float
    // (a mean, unlike a sum, keeps its precision there).
    const float = renderer.extensions.has("EXT_color_buffer_float");
    const accType = float ? FloatType : HalfFloatType;
    this.trace = target(SLICE, MAX_RAYS_ROWS, HalfFloatType, NearestFilter);
    this.acc = [target(ATLAS_WIDTH, ATLAS_HEIGHT, accType, NearestFilter), target(ATLAS_WIDTH, ATLAS_HEIGHT, accType, NearestFilter)];
    this.atlas = target(ATLAS_WIDTH, ATLAS_HEIGHT, HalfFloatType, LinearFilter);
    this.atlas.texture.name = "probe atlas";

    const sky = (this.sky = options.sky.texture);
    const skyParams = { value: [Math.cos(options.sky.turn), Math.sin(options.sky.turn), options.sky.scale, sky.flipY ? 1 : 0] };
    const bandSamples = { value: this.samples };
    const bandStart = { value: 0 };
    const raysPerProbe = { value: 1 };
    const make = (fragmentShader: string, uniforms: Record<string, { value: unknown }>) =>
      new RawShaderMaterial({ glslVersion: GLSL3, vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    this.traceMaterial = make(traceShader, {
      triTex: { value: this.textures[0] },
      nodeTex: { value: this.textures[1] },
      lightTex: { value: this.textures[2] },
      skyTex: { value: sky },
      lightCount: { value: lights.length / 16 },
      rayCap: { value: RAY_CAP },
      stepCap: { value: STEP_CAP },
      skyParams,
      probeYs: { value: new Float32Array(GRID.ys) },
      gridOrigin: { value: new Vector3(GRID.x0, 0, GRID.z0) },
      gridStep: { value: GRID.step },
      bandStart,
      raysPerProbe,
      bandSamples,
    });
    this.gatherMaterial = make(gatherShader, {
      accTex: { value: null },
      traceTex: { value: this.trace.texture },
      bandStart,
      bandSlices: { value: 1 },
      raysPerProbe,
      bandSamples,
    });
    this.resolveMaterial = make(resolveShader, { accTex: { value: null } });
    this.materials = [this.traceMaterial, this.gatherMaterial, this.resolveMaterial];

    this.geometry.setAttribute("position", new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.scenes = this.materials.map((m) => {
      const scene = new Scene();
      const mesh = new Mesh(this.geometry, m);
      mesh.frustumCulled = false;
      scene.add(mesh);
      return scene;
    });
    this.timer = new GpuTimer(renderer);
    this.firstLight = new Promise((resolve) => (this.resolveFirst = resolve));

    // Compile in the background (in parallel where the browser can, with
    // KHR_parallel_shader_compile), with a float target bound as the passes
    // will have; then check the programs before any real draw uses them.
    const bound = renderer.getRenderTarget();
    renderer.setRenderTarget(this.acc[0]);
    const ready = Promise.all(this.scenes.map((s) => renderer.compileAsync(s, this.camera)));
    renderer.setRenderTarget(bound);
    void ready
      .then(() => {
        if (this.disposed) return;
        const problem = this.check();
        if (problem) this.fail(problem);
        else this.compiled = true;
      })
      .catch((error: unknown) => this.fail(String(error)));
  }

  /** Whether the compiled programs can draw: each must have linked, and a
   * trivial draw of each into its real target (the trace with its loops
   * capped at zero) must raise no error. ANGLE on Direct3D compiles a
   * program again at its first draw when the target's format differs from
   * the one it guessed at link time, and that compile can fail on its own
   * ("Error compiling dynamic pixel executable"); this draw makes it happen
   * here, on a 1x1 viewport, rather than in a full trace. Returns what went
   * wrong, or null. */
  private check(): string | null {
    const r = this.renderer;
    const gl = r.getContext();
    for (const m of this.materials) {
      const program = (r.properties.get(m) as { currentProgram?: { program?: WebGLProgram } }).currentProgram?.program;
      if (!program || !gl.getProgramParameter(program, gl.LINK_STATUS)) {
        const log = program ? (gl.getProgramInfoLog(program) ?? "").trim() : "";
        return `the ${m === this.traceMaterial ? "trace" : "gather or resolve"} program did not link${log ? `: ${log}` : ""}`;
      }
    }
    while (gl.getError() !== gl.NO_ERROR && !gl.isContextLost());
    const tu = this.traceMaterial.uniforms;
    tu.rayCap.value = tu.stepCap.value = 0;
    this.gatherMaterial.uniforms.bandSlices.value = 0;
    this.gatherMaterial.uniforms.accTex.value = this.acc[0].texture;
    this.resolveMaterial.uniforms.accTex.value = this.acc[0].texture;
    const bound = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel();
    const autoClear = r.autoClear;
    r.autoClear = false;
    const targets = [this.trace, this.acc[1], this.atlas];
    for (let i = 0; i < 3; i++) {
      targets[i].viewport.set(0, 0, 1, 1);
      r.setRenderTarget(targets[i]);
      r.render(this.scenes[i], this.camera);
    }
    for (const t of targets) t.viewport.set(0, 0, t.width, t.height);
    r.setRenderTarget(bound, face, mip);
    r.autoClear = autoClear;
    tu.rayCap.value = RAY_CAP;
    tu.stepCap.value = STEP_CAP;
    const error = gl.getError();
    if (gl.isContextLost()) return "the context was lost";
    return error === gl.NO_ERROR ? null : `a test draw raised GL error 0x${error.toString(16)}`;
  }

  /** Give up: free everything and keep the flat fill. */
  private fail(problem: string): void {
    if (this.converged) return;
    console.warn(`walk: light tracer disabled: ${problem}`);
    this.converged = true;
    this.release();
    this.resolveFirst(false);
  }

  /** Whether this device can run the tracer (float render targets and a tall
   * enough texture for the atlas). */
  static supported(renderer: WebGLRenderer): boolean {
    const ext = renderer.extensions;
    return (ext.has("EXT_color_buffer_float") || ext.has("EXT_color_buffer_half_float")) && renderer.capabilities.maxTextureSize >= ATLAS_HEIGHT;
  }

  /** Trace one frame's share: a step of the ladder, as tall a stack of
   * trace target rows as the tier's budget (and the GPU timer, where there is
   * one) allows, drawn TILE_ROWS rows at a time. */
  step(budget: TracerBudget): void {
    if (this.converged || !this.compiled || !this.packed) return;
    const minimum = this.samplesPerProbe;
    if (minimum >= budget.samples) {
      this.finish();
      return;
    }
    if (this.paths !== budget.paths) {
      // A new tier: start from its own step.
      this.paths = budget.paths;
      this.level = 0;
      while (this.level + 1 < LADDER.length && ladderPaths(this.level + 1) <= budget.paths) this.level++;
    }
    // Where the GPU can be timed, climb or descend the ladder to the tier's
    // budget; a step's effect shows a few frames later.
    const ms = this.timer.ms;
    if (this.cool > 0) this.cool--;
    else if (Number.isFinite(ms)) {
      if (ms > budget.ms * 1.4 && this.level > 0) {
        this.level--;
        this.cool = 8;
      } else if (ms < budget.ms * 0.5 && this.level + 1 < LADDER.length) {
        this.level++;
        this.cool = 8;
      }
    }
    const { slices, rays } = LADDER[this.level];
    let start = 0;
    if (slices < GRID.nz) {
      // The band furthest behind.
      let band = 0;
      for (let b = 1; b < BANDS; b++) if (this.samples[b] < this.samples[band]) band = b;
      start = band * BAND;
    }
    if (!this.started) this.started = performance.now();

    const r = this.renderer;
    const bound = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel();
    const autoClear = r.autoClear;
    r.autoClear = false;
    this.timer.begin();
    const tu = this.traceMaterial.uniforms;
    tu.bandStart.value = start;
    tu.raysPerProbe.value = rays;
    // The trace in tiles of rows: a viewport (and scissor) per draw, so
    // gl_FragCoord still addresses the whole target.
    const rows = slices * rays;
    this.trace.scissorTest = true;
    for (let y = 0; y < rows; y += TILE_ROWS) {
      const h = Math.min(TILE_ROWS, rows - y);
      this.trace.viewport.set(0, y, SLICE, h);
      this.trace.scissor.set(0, y, SLICE, h);
      r.setRenderTarget(this.trace);
      r.render(this.scenes[0], this.camera);
    }
    this.trace.scissorTest = false;
    const gu = this.gatherMaterial.uniforms;
    gu.bandSlices.value = slices;
    gu.accTex.value = this.acc[this.read].texture;
    r.setRenderTarget(this.acc[1 - this.read]);
    r.render(this.scenes[1], this.camera);
    this.read = 1 - this.read;
    this.resolveMaterial.uniforms.accTex.value = this.acc[this.read].texture;
    r.setRenderTarget(this.atlas);
    r.render(this.scenes[2], this.camera);
    this.timer.end();
    r.setRenderTarget(bound, face, mip);
    r.autoClear = autoClear;

    for (let b = start / BAND; b < Math.min(BANDS, (start + slices) / BAND); b++) this.samples[b] += rays;
    if (minimum < 1 && this.samplesPerProbe >= 1) this.resolveFirst(true);
  }

  /** Rays per probe so far (the least of any slice). */
  get samplesPerProbe(): number {
    let least = this.samples[0];
    for (let b = 1; b < BANDS; b++) least = Math.min(least, this.samples[b]);
    return least;
  }

  private finish(): void {
    this.converged = true;
    console.info(`walk: light converged: ${this.samplesPerProbe} rays per probe in ${((performance.now() - this.started) / 1000).toFixed(1)} s`);
    this.release();
  }

  /** Free everything but the atlas. */
  private release(): void {
    this.trace.dispose();
    for (const t of this.acc) t.dispose();
    for (const t of this.textures) t.dispose();
    for (const m of this.materials) m.dispose();
    this.geometry.dispose();
    this.timer.dispose();
    this.sky.dispose();
  }

  dispose(): void {
    this.disposed = true;
    if (!this.converged) this.release();
    this.converged = true;
    this.atlas.dispose();
  }
}
