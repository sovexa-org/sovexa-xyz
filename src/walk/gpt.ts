/** Diffuse light transport for the street's probes (probes.ts): a path
 * tracer in WebGPU compute shaders, run at load.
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
 * The physics, term for term: the emitters and falloffs of three's lights,
 * albedos clamped to 0.84 (bvh.ts), three bounces, the sky looked up
 * nearest-texel in an equirect turned and scaled as the page turns it. Each
 * bounce picks one light in proportion to its unshadowed contribution and
 * traces a single shadow ray for it (weighted reservoir sampling). Ray s of
 * a probe follows a low-discrepancy sequence (van der Corput in height,
 * golden-ratio steps in azimuth, a random offset per probe), and its random
 * numbers are a hash of the probe and s, so a probe's nth ray is the same
 * path however the work is batched. This is the WebGL tracer it replaced,
 * moved to compute shaders: on the same scene and sample count the two
 * agree to float rounding (QUALITY.md, "Runtime GI").
 *
 * How it runs, on a WebGPU device of its own:
 * - At load the static scene is flattened into one world-space triangle soup
 *   (lightscene.ts) and a binned-SAH BVH is built over it in a worker
 *   (bvh.ts). Triangles, nodes, lights and the sky go to storage buffers.
 * - Trace: one invocation per (probe, ray) writes the path's radiance and
 *   whether it counts. Gather: one invocation per (probe, lobe) adds the
 *   batch's rays into running sums of w·L and w; each sum has one owner, so
 *   no atomics. Resolve: mean radiance per lobe, packed to half floats in
 *   the layout of the probe atlas.
 * - WebGL cannot read WebGPU memory, so the resolved atlas is copied back
 *   (one readback in flight, at most every READBACK_MS and at the end) and
 *   uploaded into a half-float DataTexture the materials sample.
 *
 * Bounded work, so a slow or strict GPU cannot hang on it: every loop has a
 * cap from a uniform (rays per path, boxes per path, lights; a leaf holds at
 * most eight triangles), a dispatch traces at most TILE paths, a frame
 * submits at most one batch, and at most MAX_QUEUED batches wait on the
 * queue. The batch grows or shrinks to the tier's milliseconds, timed with
 * timestamp queries where the device has them and by completion otherwise.
 * If anything fails (no adapter, a shader or pipeline error, a lost device)
 * the tracer frees everything; before the first light the page keeps its
 * flat fill, after it the light traced so far. A browser without WebGPU
 * gets the flat fill. */
import { DataTexture, HalfFloatType, LinearFilter, RGBAFormat, type Object3D, type Texture, type WebGLRenderer, type WebGLRenderTarget } from "three";
import { ATLAS_HEIGHT, ATLAS_WIDTH, GRID } from "./probes";
import { packScene, type PackedScene } from "./bvh";
import { collect, gatherLights } from "./lightscene";
import { BufferUsage, MAP_READ, STAGE_COMPUTE, type WAdapter, type WBindGroup, type WBindGroupLayout, type WBuffer, type WComputePipeline, type WDevice, type WDeviceLostInfo, type WGpu, type WQuerySet } from "./webgpu";

export interface TracerOptions {
  /** Objects (and their subtrees) the light ignores: rain, steam, the reflector. */
  skip: Object3D[];
  /** Equirectangular sky radiance (a half-float render target's texture,
   * sky.ts), turned as the page turns its background, and scaled. The
   * tracer reads it back once and disposes it. */
  sky: { texture: Texture; turn: number; scale: number };
}

/** What one frame may spend, from the quality tier. */
export interface TracerBudget {
  /** Paths traced per frame to start with (rounded down to a step of the ladder). */
  paths: number;
  /** GPU milliseconds per frame to aim for. */
  ms: number;
  /** Rays per probe at which the light counts as converged. */
  samples: number;
}

const BOUNCES = 3;
/** Slices of the probe grid per band: bands of 11 slices, or all 121 at once. */
const BAND = 11;
const BANDS = GRID.nz / BAND;
if (!Number.isInteger(BANDS) || BANDS > 12) throw new Error("gpt: the grid's slices must divide into at most 12 bands");
const NX = GRID.nx;
const NY = GRID.ys.length;
const SLICE = NX * NY;
const TEXELS = ATLAS_WIDTH * ATLAS_HEIGHT;
/** The steps a batch can take: z slices traced and rays per probe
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
const ladderPaths = (i: number) => SLICE * LADDER[i].slices * LADDER[i].rays;
const MAX_PATHS = Math.max(...LADDER.map((_, i) => ladderPaths(i)));
/** Rays a path may trace: one per bounce and a shadow ray for each. */
const RAY_CAP = 2 * (BOUNCES + 1);
/** Boxes a path may visit over all its rays. On the street a path visits
 * about 480 on average and at most about 2,500 in 150k paths; a path that
 * reaches the cap is dropped from the mean. With leaves of at most eight
 * triangles this bounds any invocation's work to about nine average paths. */
const STEP_CAP = 4096;
/** Paths per dispatch: a few milliseconds on a weak integrated GPU, so no
 * single dispatch holds the GPU for long (Windows resets a GPU stuck on one
 * job for 2 s). A batch is several dispatches. */
const TILE = 4096;
const WORKGROUP = 64;
const MAX_TILES = Math.ceil(MAX_PATHS / TILE);
/** Uniform slots (dynamic offsets): one per trace dispatch of a batch (the
 * gather reuses the first), and one for the resolve. */
const SLOT = 256;
const RESOLVE_SLOT = MAX_TILES;
const SLOTS = MAX_TILES + 1;
/** Batches allowed on the queue at once. */
const MAX_QUEUED = 2;
/** Least time between two readbacks of the atlas. */
const READBACK_MS = 250;

const WGSL = /* wgsl */ `
const PI = 3.14159265358979;
const NX = ${NX}u;
const NY = ${NY}u;
const BAND = ${BAND}u;
const BOUNCES = ${BOUNCES};
const ATLAS_W = ${ATLAS_WIDTH}u;
const TEXELS = ${TEXELS}u;

struct Scene {
  // x0, z0, step of the probe grid.
  grid: vec4f,
  // cos and sin of the sky's turn, its scale.
  sky: vec4f,
  // Probe heights, four to a vector.
  ys: array<vec4f, ${Math.ceil(NY / 4)}>,
  // Lights, rays per path, boxes per path: loop bounds as uniforms.
  caps: vec4u,
  // Sky width and height in texels.
  skySize: vec4u,
}

struct Batch {
  // Rays per probe each band had before this batch, four to a vector.
  bands: array<vec4u, 3>,
  probeStart: u32,
  probes: u32,
  rays: u32,
  // First path of this dispatch.
  tile: u32,
}

@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<uniform> batch: Batch;
// Four vectors per triangle: (v0, albedo r) (e1, albedo g) (e2, albedo b) (emission, 0).
@group(0) @binding(2) var<storage, read> tris: array<vec4f>;
// Two vectors per node: (min, escape) (max, leaf); see bvh.ts.
@group(0) @binding(3) var<storage, read> nodes: array<vec4f>;
// Four vectors per light: (position, kind) (colour × intensity, cutoff)
// (direction, decay) (cos cone, cos penumbra, area, reach along z).
@group(0) @binding(4) var<storage, read> lights: array<vec4f>;
// Half-float RGBA sky texels, bottom row first.
@group(0) @binding(5) var<storage, read> skyTexels: array<vec2u>;
// One per path of the batch: radiance, and 1 if the path counts.
@group(0) @binding(6) var<storage, read_write> paths: array<vec4f>;
// Per atlas texel (probe lobe): sums of w·L and w.
@group(0) @binding(7) var<storage, read_write> acc: array<vec4f>;
// The resolved atlas, half-float RGBA.
@group(0) @binding(8) var<storage, read_write> atlas: array<vec2u>;

fn hash(v: u32) -> u32 {
  let state = v * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

fn rnd(s: ptr<function, u32>) -> f32 {
  *s = hash(*s);
  return f32(*s >> 8u) * (1.0 / 16777216.0);
}

fn radicalInverse(i: u32) -> f32 {
  return f32(reverseBits(i)) * 2.3283064365386963e-10;
}

// Ray s of a probe: uniform over the sphere, a low-discrepancy sequence
// (van der Corput in height, golden-ratio steps in azimuth) shifted by a
// random offset per probe, so any run of rays is evenly spread.
fn probeDir(probe: u32, s: u32) -> vec3f {
  let h = hash(probe ^ 0x68bc21ebu);
  let oy = f32(h >> 8u) * (1.0 / 16777216.0);
  let oa = f32(hash(h) >> 8u) * (1.0 / 16777216.0);
  let y = 1.0 - 2.0 * fract(radicalInverse(s) + oy);
  let az = 2.0 * PI * fract(f32(s) * 0.61803398875 + oa);
  let r = sqrt(max(0.0, 1.0 - y * y));
  return vec3f(cos(az) * r, y, sin(az) * r);
}

fn bandSamples(b: u32) -> u32 {
  return batch.bands[b / 4u][b % 4u];
}

fn probeY(iy: u32) -> f32 {
  return scene.ys[iy / 4u][iy % 4u];
}

fn boxEntry(lo: vec3f, hi: vec3f, o: vec3f, inv: vec3f, tmax: f32) -> f32 {
  let t0 = (lo - o) * inv;
  let t1 = (hi - o) * inv;
  let tn = min(t0, t1);
  let tf = max(t0, t1);
  let a = max(max(tn.x, tn.y), max(tn.z, 0.0));
  let b = min(min(tf.x, tf.y), min(tf.z, tmax));
  return select(1e30, a, a <= b);
}

var<private> hitTri: i32;
var<private> hitT: f32;
// Set when the walk ran out of node visits before it finished.
var<private> cut: bool;

// Nearest hit before tmax (or any hit, for shadow rays). The BVH is
// threaded (bvh.ts): a hit box steps to the next node, a missed box or a
// finished leaf jumps to its escape, -1 past the end. No stack. Every box
// visited spends one of the path's steps, and a leaf holds at most eight
// triangles, so the walk is bounded whatever the data.
fn traverse(o: vec3f, d: vec3f, tmax: f32, anyHit: bool, steps: ptr<function, i32>) -> bool {
  let safe = select(d, vec3f(1e-12), abs(d) < vec3f(1e-12));
  let inv = 1.0 / safe;
  let stepCap = i32(scene.caps.z);
  hitTri = -1;
  hitT = tmax;
  var node = 0;
  for (; node >= 0 && *steps < stepCap; *steps += 1) {
    let lo = nodes[node * 2];
    let hi = nodes[node * 2 + 1];
    if (boxEntry(lo.xyz, hi.xyz, o, inv, hitT) > 1e29) {
      node = i32(lo.w);
      continue;
    }
    if (hi.w < 0.0) {
      // A leaf: double-sided Moller-Trumbore, keeping the nearest hit.
      let code = i32(-hi.w) - 1;
      let first = code >> 3u;
      let count = (code & 7) + 1;
      for (var k = 0; k < count; k++) {
        let t = first + k;
        let v0 = tris[t * 4].xyz;
        let e1 = tris[t * 4 + 1].xyz;
        let e2 = tris[t * 4 + 2].xyz;
        let p = cross(d, e2);
        let det = dot(e1, p);
        if (abs(det) < 1e-14) {
          continue;
        }
        let id = 1.0 / det;
        let s = o - v0;
        let u = dot(s, p) * id;
        if (u < 0.0 || u > 1.0) {
          continue;
        }
        let q = cross(s, e1);
        let v = dot(d, q) * id;
        if (v < 0.0 || u + v > 1.0) {
          continue;
        }
        let tt = dot(e2, q) * id;
        if (tt > 0.0 && tt < hitT) {
          hitT = tt;
          hitTri = t;
          if (anyHit) {
            return true;
          }
        }
      }
      node = i32(lo.w);
    } else {
      node += 1;
    }
  }
  cut = node >= 0;
  return hitTri >= 0;
}

fn sky(d: vec3f) -> vec3f {
  let x = d.x * scene.sky.x - d.z * scene.sky.y;
  let z = d.x * scene.sky.y + d.z * scene.sky.x;
  let u = atan2(z, x) / (2.0 * PI) + 0.5;
  let v = asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5;
  let w = i32(scene.skySize.x);
  let h = i32(scene.skySize.y);
  let col = clamp(i32(floor(u * f32(w))), 0, w - 1);
  let row = clamp(i32(floor(v * f32(h))), 0, h - 1);
  let t = skyTexels[row * w + col];
  return vec3f(unpack2x16float(t.x), unpack2x16float(t.y).x) * scene.sky.z;
}

struct Pick {
  irradiance: vec3f,
  toLight: vec3f,
  reach: f32,
  ok: bool,
}

// Direct irradiance at a surface point from the fixtures in reach of the
// probe's slice: one light, picked by its unshadowed contribution and
// weighted by the total over the pick. ok is false if none is in reach;
// else the irradiance if unshadowed, and the shadow ray to test.
fn pickLight(p: vec3f, n: vec3f, probeZ: f32, rng: ptr<function, u32>) -> Pick {
  var total = 0.0;
  var pickW = 0.0;
  var pickD = 0.0;
  var pickC = vec3f(0.0);
  var pickL = vec3f(0.0);
  let count = i32(scene.caps.x);
  for (var i = 0; i < count; i++) {
    let a = lights[i * 4];
    let d = lights[i * 4 + 3];
    if (abs(a.z - probeZ) >= d.w) {
      continue;
    }
    var toL = a.xyz - p;
    let dist = length(toL);
    if (dist < 1e-3) {
      continue;
    }
    let c = lights[i * 4 + 1];
    if (c.w > 0.0 && dist >= c.w) {
      continue;
    }
    toL = toL / dist;
    let cosS = dot(n, toL);
    if (cosS <= 0.0) {
      continue;
    }
    let e = lights[i * 4 + 2];
    var k: f32;
    if (a.w > 1.5) {
      let cosL = -dot(toL, e.xyz);
      if (cosL <= 0.0) {
        continue;
      }
      k = d.z * cosL * cosS / max(dist * dist, d.z);
    } else {
      var range = 1.0;
      if (c.w > 0.0) {
        var r = dist / c.w;
        r = max(0.0, 1.0 - r * r * r * r);
        range = r * r;
      }
      k = cosS / max(pow(dist, e.w), 0.01) * range;
      if (a.w > 0.5) {
        let cone = -dot(toL, e.xyz);
        let t = clamp((cone - d.x) / max(d.y - d.x, 1e-6), 0.0, 1.0);
        k *= t * t * (3.0 - 2.0 * t);
      }
    }
    if (k < 1e-4) {
      continue;
    }
    let contrib = c.rgb * k;
    let w = dot(contrib, vec3f(0.2126, 0.7152, 0.0722));
    if (w <= 0.0) {
      continue;
    }
    total += w;
    if (rnd(rng) * total < w) {
      pickW = w;
      pickC = contrib;
      pickL = toL;
      pickD = dist;
    }
  }
  var pick: Pick;
  pick.irradiance = select(vec3f(0.0), pickC * (total / pickW), pickW > 0.0);
  pick.toLight = pickL;
  pick.reach = pickD - 0.03;
  pick.ok = pickW > 0.0;
  return pick;
}

// Radiance arriving at o from direction d, and 1 if it counts: 0 where the
// ray starts inside geometry (it meets a back face within 0.3 m), or where
// the path ran out of steps.
//
// The path's rays and the shadow ray of each bounce take turns in ONE loop,
// so traverse() has a single call site. Rays: the path's, then (where a
// light is in reach) its shadow ray, then the next bounce. The random
// numbers are drawn in the same order as a loop that traced each shadow ray
// at once would.
fn tracePath(o: vec3f, d: vec3f, probeZ: f32, rng: ptr<function, u32>) -> vec4f {
  var sum = vec3f(0.0);
  var weight = vec3f(1.0);
  var pos = o;
  var dir = d;
  // The pending shadow ray: its direction, length and unshadowed radiance.
  var shadowDir = vec3f(0.0);
  var shadowL = vec3f(0.0);
  var shadowT = 0.0;
  var shadow = false;
  var more = true;
  var bounce = 0;
  var steps = 0;
  let rayCap = i32(scene.caps.y);
  for (var ray = 0; ray < rayCap; ray++) {
    let found = traverse(pos, select(dir, shadowDir, shadow), select(1e30, shadowT, shadow), shadow, &steps);
    if (cut) {
      return vec4f(0.0);
    }
    if (shadow) {
      if (!found) {
        sum += shadowL;
      }
      shadow = false;
      if (!more) {
        break;
      }
      continue;
    }
    if (!found) {
      sum += weight * sky(dir);
      break;
    }
    let t = hitTri;
    let dist = hitT;
    let v0 = tris[t * 4];
    let e1 = tris[t * 4 + 1];
    let e2 = tris[t * 4 + 2];
    let emit = tris[t * 4 + 3].rgb;
    var n = normalize(cross(e1.xyz, e2.xyz));
    if (dot(n, dir) > 0.0) {
      if (bounce == 0 && dist < 0.3) {
        return vec4f(0.0);
      }
      n = -n;
    }
    pos += dir * dist + n * 0.002;
    sum += weight * emit;
    weight *= vec3f(v0.w, e1.w, e2.w);
    if (weight.r + weight.g + weight.b < 0.003) {
      break;
    }
    let pick = pickLight(pos, n, probeZ, rng);
    shadow = pick.ok;
    shadowDir = pick.toLight;
    shadowT = pick.reach;
    shadowL = weight * pick.irradiance / PI;
    more = bounce < BOUNCES;
    if (!shadow && !more) {
      break;
    }
    bounce += 1;
    if (more) {
      // Cosine-weighted next direction.
      let y = rnd(rng) * 2.0 - 1.0;
      let phi = rnd(rng) * 2.0 * PI;
      let r = sqrt(max(0.0, 1.0 - y * y));
      let next = n + vec3f(cos(phi) * r, y, sin(phi) * r);
      let len = length(next);
      dir = select(n, next / len, len > 1e-6);
    }
  }
  return vec4f(sum, 1.0);
}

// One invocation per (probe, ray) of the batch, from the dispatch's tile on.
@compute @workgroup_size(${WORKGROUP})
fn trace(@builtin(global_invocation_id) id: vec3u) {
  let j = batch.tile + id.x;
  if (j >= batch.probes * batch.rays) {
    return;
  }
  let local = j / batch.rays;
  let slot = j - local * batch.rays;
  let probe = batch.probeStart + local;
  let iz = probe / (NX * NY);
  let iy = (probe - iz * NX * NY) / NX;
  let ix = probe - (iz * NY + iy) * NX;
  let s = bandSamples(iz / BAND) + slot;
  let o = vec3f(scene.grid.x + f32(ix) * scene.grid.z, probeY(iy), scene.grid.y + f32(iz) * scene.grid.z);
  var rng = hash((probe * 0x9E3779B9u) ^ hash(s + 0x85EBCA6Bu));
  let L = tracePath(o, probeDir(probe, s), o.z, &rng);
  paths[j] = vec4f(min(L.rgb, vec3f(60000.0)), L.a);
}

// One invocation per (probe, lobe) of the batch: add its rays into the sums.
@compute @workgroup_size(${WORKGROUP})
fn gather(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x;
  if (k >= batch.probes * 6u) {
    return;
  }
  let local = k / 6u;
  let lobe = k - local * 6u;
  let probe = batch.probeStart + local;
  let iz = probe / (NX * NY);
  let iy = (probe - iz * NX * NY) / NX;
  let ix = probe - (iz * NY + iy) * NX;
  let before = bandSamples(iz / BAND);
  let axis = lobe / 2u;
  let negative = (lobe & 1u) == 1u;
  var sum = vec4f(0.0);
  for (var r = 0u; r < batch.rays; r++) {
    let L = paths[local * batch.rays + r];
    let d = probeDir(probe, before + r);
    let c = d[axis];
    let w = select(max(c, 0.0), max(-c, 0.0), negative) * L.a;
    sum += w * vec4f(L.rgb, 1.0);
  }
  let texel = (iz * NY + iy) * ATLAS_W + lobe * NX + ix;
  acc[texel] += sum;
}

// Mean radiance per lobe, as half floats; a probe no valid ray left (buried
// in a wall) reads as near black.
@compute @workgroup_size(${WORKGROUP})
fn resolve(@builtin(global_invocation_id) id: vec3u) {
  let t = id.x;
  if (t >= TEXELS) {
    return;
  }
  let iz = t / ATLAS_W / NY;
  let n = f32(bandSamples(iz / BAND));
  let a = acc[t];
  var v = vec3f(0.01);
  if (n > 0.0 && a.w / n > 0.5 / 256.0) {
    v = a.rgb / a.w;
  }
  v = min(v, vec3f(60000.0));
  atlas[t] = vec2u(pack2x16float(v.rg), pack2x16float(vec2f(v.b, 1.0)));
}
`;

interface Opened {
  adapter: WAdapter;
  device: WDevice;
  timestamps: boolean;
  bindLayout: WBindGroupLayout;
  /** trace, gather, resolve */
  pipelines: WComputePipeline[];
}

/** An adapter, a device of the tracer's own, and its pipelines, which need
 * nothing of the scene. Rejects with what went wrong (then the device, if
 * there was one, is destroyed). */
async function open(): Promise<Opened> {
  const gpu = (navigator as Navigator & { gpu?: WGpu }).gpu;
  if (!gpu) throw new Error("this browser has no WebGPU");
  const adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) throw new Error("no WebGPU adapter");
  const timestamps = adapter.features.has("timestamp-query");
  const device = await adapter.requestDevice({
    label: "walk light",
    requiredFeatures: timestamps ? ["timestamp-query"] : [],
    requiredLimits: { maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize, maxBufferSize: adapter.limits.maxBufferSize },
  });
  try {
    // Compile errors come from the module, the rest from the scope.
    device.pushErrorScope("validation");
    const module = device.createShaderModule({ label: "walk light", code: WGSL });
    const compiled = await module.getCompilationInfo();
    const errors = compiled.messages.filter((m) => m.type === "error");
    if (errors.length) {
      await device.popErrorScope();
      throw new Error(`the shader did not compile: ${errors.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join("; ")}`);
    }
    const storage = (binding: number, type: "storage" | "read-only-storage") => ({ binding, visibility: STAGE_COMPUTE, buffer: { type } });
    const bindLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: STAGE_COMPUTE, buffer: { type: "uniform" } },
        { binding: 1, visibility: STAGE_COMPUTE, buffer: { type: "uniform", hasDynamicOffset: true } },
        storage(2, "read-only-storage"),
        storage(3, "read-only-storage"),
        storage(4, "read-only-storage"),
        storage(5, "read-only-storage"),
        storage(6, "storage"),
        storage(7, "storage"),
        storage(8, "storage"),
      ],
    });
    const layout = device.createPipelineLayout({ bindGroupLayouts: [bindLayout] });
    const pipeline = (entryPoint: string) => device.createComputePipelineAsync({ label: entryPoint, layout, compute: { module, entryPoint } });
    const built = await Promise.allSettled([pipeline("trace"), pipeline("gather"), pipeline("resolve")]);
    const problem = await device.popErrorScope();
    const rejected = built.find((b) => b.status === "rejected");
    if (problem || rejected) throw new Error(`the pipelines did not build: ${problem?.message ?? String(rejected?.reason)}`);
    const pipelines = built.map((b) => (b as PromiseFulfilledResult<WComputePipeline>).value);
    return { adapter, device, timestamps, bindLayout, pipelines };
  } catch (error) {
    device.destroy();
    throw error;
  }
}

const lostReason = (info: WDeviceLostInfo) => `the device was lost (${info.reason}${info.message ? `: ${info.message}` : ""})`;

/** A device opened ahead of the tracer (PathTracer.prepare), not yet taken. */
let early: Promise<Opened> | null = null;

interface Gpu {
  trace: WComputePipeline;
  gather: WComputePipeline;
  resolve: WComputePipeline;
  group: WBindGroup;
  buffers: WBuffer[];
  batch: WBuffer;
  out: WBuffer;
  staging: WBuffer;
  /** Timestamp queries, where the device has them: a pair per queued batch. */
  timer: { set: WQuerySet; resolve: WBuffer; read: WBuffer[]; free: boolean[] } | null;
}

export class PathTracer {
  /** Whether this browser has WebGPU at all. Whether it has an adapter is
   * known only later: without one, `firstLight` resolves false. */
  static available(): boolean {
    return typeof navigator !== "undefined" && "gpu" in navigator && !!(navigator as Navigator & { gpu?: WGpu }).gpu;
  }

  /** Open the device and build the pipelines now, ahead of the tracer, for
   * the first tracer made to take. They need nothing of the scene, so the
   * page starts them while its assets download: building them later queues
   * behind the scene's own shader compile (minutes on a software GPU). */
  static prepare(): void {
    if (early || !PathTracer.available()) return;
    early = open();
    // A failure is reported by the tracer that takes it.
    early.catch(() => {});
  }

  /** The atlas probes.ts samples; valid once `firstLight` resolves true. */
  readonly atlas: DataTexture;
  /** Resolves true once every probe has its first ray and the atlas holds
   * them, or false if the tracer could not run (no WebGPU adapter, a shader
   * or pipeline error, a lost device): then it has freed everything and
   * stopped, and the page keeps its flat fill. */
  readonly firstLight: Promise<boolean>;
  /** WebGL has finished copying the sky. A failed read still releases the
   * shader queue while start() reports the error and restores flat lighting. */
  readonly skyRead: Promise<void>;
  /** Whether the tracer is done: every probe has the budget's sample count
   * (or it stopped). Then it has freed all but the atlas. */
  converged = false;

  private readonly renderer: WebGLRenderer;
  private readonly data = new Uint16Array(TEXELS * 4);
  private readonly sky: Texture;
  /** Rays per probe submitted, per band. */
  private readonly samples = new Uint32Array(BANDS);
  private device: WDevice | null = null;
  private gpu: Gpu | null = null;
  private worker: Worker | null = null;
  private workerUsed = false;
  private released = false;
  private lit = false;
  private resolveFirst: (ok: boolean) => void = () => {};
  // Pacing and the batch ladder.
  private queued = 0;
  private level = 0;
  private cool = 0;
  private paths = -1;
  /** GPU time of the last finished batch, ms. */
  private ms = Number.NaN;
  private lastDone = 0;
  // Readback.
  private reading = false;
  private dirty = false;
  private lastRead = -Infinity;
  private fresh: { lit: boolean; final: boolean } | null = null;
  private finalRequested = false;
  // For the log.
  private started = 0;
  private firstMs = 0;
  private readonly batchMs: number[] = [];

  constructor(renderer: WebGLRenderer, root: Object3D, options: TracerOptions) {
    this.renderer = renderer;
    // The scene is read now, synchronously: the light and detail budgets
    // change what is visible right after.
    const t0 = performance.now();
    const scene = collect(root, new Set(options.skip));
    const lights = gatherLights(root);
    const collectMs = performance.now() - t0;
    this.sky = options.sky.texture;
    const atlas = (this.atlas = new DataTexture(this.data, ATLAS_WIDTH, ATLAS_HEIGHT, RGBAFormat, HalfFloatType));
    atlas.minFilter = atlas.magFilter = LinearFilter;
    atlas.generateMipmaps = false;
    atlas.name = "probe atlas";
    this.firstLight = new Promise((resolve) => (this.resolveFirst = resolve));
    const texels = this.readSky();
    this.skyRead = texels.then(() => undefined, () => undefined);
    this.start(scene, lights, collectMs, options.sky, texels).catch((error: unknown) => this.fail(error instanceof Error ? error.message : String(error)));
  }

  /** Set the device up: adapter, pipelines, then the scene's buffers once
   * the BVH and the sky's texels are in. */
  private async start(
    scene: ReturnType<typeof collect>,
    lights: Float32Array,
    collectMs: number,
    sky: TracerOptions["sky"],
    texels: ReturnType<PathTracer["readSky"]>,
  ): Promise<void> {
    const packed = this.pack(scene);
    // The worker may reject while the device is being set up.
    packed.catch(() => {});
    const opened = early ?? open();
    early = null;
    const { adapter, device, timestamps, bindLayout, pipelines } = await opened;
    if (this.released) {
      device.destroy();
      return;
    }
    // From here release() destroys it, and with it everything made on it.
    this.device = device;
    void device.lost.then((info) => this.fail(lostReason(info)));
    device.addEventListener("uncapturederror", (event) => this.fail((event as Event & { error?: { message?: string } }).error?.message ?? "a GPU error"));

    // The scene.
    const [scenePacked, skyTexels] = await Promise.all([packed, texels]);
    if (this.released) return;
    const limit = device.limits.maxStorageBufferBindingSize;
    if (Math.max(scenePacked.triData.byteLength, scenePacked.nodeData.byteLength) > limit) {
      throw new Error(`the scene needs ${(scenePacked.triData.byteLength / 2 ** 20).toFixed(0)} MB storage buffers; the device allows ${(limit / 2 ** 20).toFixed(0)} MB`);
    }
    device.pushErrorScope("out-of-memory");
    device.pushErrorScope("validation");
    const buffers: WBuffer[] = [];
    const buffer = (size: number, usage: number, label: string) => {
      const b = device.createBuffer({ label, size: Math.max(16, Math.ceil(size / 16) * 16), usage });
      buffers.push(b);
      return b;
    };
    const upload = (data: Float32Array | Uint32Array, usage: number, label: string) => {
      const b = buffer(data.byteLength, usage | BufferUsage.COPY_DST, label);
      if (data.byteLength) device.queue.writeBuffer(b, 0, data);
      return b;
    };
    const STORAGE = BufferUsage.STORAGE;
    const sceneData = new ArrayBuffer(160);
    const sceneF = new Float32Array(sceneData), sceneU = new Uint32Array(sceneData);
    sceneF.set([GRID.x0, GRID.z0, GRID.step, 0, Math.cos(sky.turn), Math.sin(sky.turn), sky.scale, 0]);
    sceneF.set(GRID.ys, 8);
    sceneU.set([lights.length / 16, RAY_CAP, STEP_CAP, 0, skyTexels.width, skyTexels.height, 0, 0], 32);
    const sceneBuf = upload(sceneU, BufferUsage.UNIFORM, "scene");
    const batch = buffer(SLOTS * SLOT, BufferUsage.UNIFORM | BufferUsage.COPY_DST, "batch");
    const tris = upload(scenePacked.triData, STORAGE, "triangles");
    const nodes = upload(scenePacked.nodeData, STORAGE, "nodes");
    const lightBuf = upload(lights, STORAGE, "lights");
    const skyBuf = upload(skyTexels.texels, STORAGE, "sky");
    const pathBuf = buffer(MAX_PATHS * 16, STORAGE, "paths");
    const acc = buffer(TEXELS * 16, STORAGE, "sums");
    const out = buffer(TEXELS * 8, STORAGE | BufferUsage.COPY_SRC, "atlas");
    const staging = buffer(TEXELS * 8, MAP_READ | BufferUsage.COPY_DST, "atlas readback");
    const bound = [sceneBuf, batch, tris, nodes, lightBuf, skyBuf, pathBuf, acc, out];
    const group = device.createBindGroup({
      layout: bindLayout,
      entries: bound.map((b, binding) => ({ binding, resource: binding === 1 ? { buffer: b, size: 64 } : { buffer: b } })),
    });
    let timer: Gpu["timer"] = null;
    if (timestamps) {
      timer = {
        set: device.createQuerySet({ type: "timestamp", count: 2 * MAX_QUEUED }),
        resolve: buffer(SLOT * MAX_QUEUED, BufferUsage.QUERY_RESOLVE | BufferUsage.COPY_SRC, "timestamps"),
        read: Array.from({ length: MAX_QUEUED }, () => buffer(16, MAP_READ | BufferUsage.COPY_DST, "timestamp readback")),
        free: Array.from({ length: MAX_QUEUED }, () => true),
      };
    }
    const invalid = await device.popErrorScope();
    const memory = await device.popErrorScope();
    if (this.released) return;
    if (invalid || memory) throw new Error(`the buffers could not be made: ${(invalid ?? memory)!.message}`);
    this.gpu = { trace: pipelines[0], gather: pipelines[1], resolve: pipelines[2], group, buffers, batch, out, staging, timer };
    const info = adapter.info;
    console.info(
      `walk: light: ${scenePacked.triangles} triangles, ${lights.length / 16} lights, ${scenePacked.nodes} BVH nodes; ` +
        `scene ${collectMs.toFixed(0)} ms, BVH ${scenePacked.ms.toFixed(0)} ms (${this.workerUsed ? "worker" : "main thread"}); ` +
        `WebGPU on ${[info?.vendor, info?.architecture].filter(Boolean).join(" ") || "an unnamed adapter"}${info?.isFallbackAdapter ? " (software)" : ""}, ` +
        `${timestamps ? "timestamp queries" : "no timestamp queries"}`,
    );
  }

  /** The BVH, built in a worker where possible. */
  private pack(scene: ReturnType<typeof collect>): Promise<PackedScene> {
    const here = () => packScene(scene.positions, scene.albedo, scene.emit);
    return new Promise((resolve, reject) => {
      const local = () => {
        try {
          resolve(here());
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      };
      let worker: Worker;
      try {
        worker = new Worker(new URL("./bvh.worker.ts", import.meta.url), { type: "module" });
      } catch {
        queueMicrotask(local);
        return;
      }
      this.worker = worker;
      this.workerUsed = true;
      worker.onmessage = (event: MessageEvent<PackedScene>) => {
        worker.terminate();
        this.worker = null;
        resolve(event.data);
      };
      worker.onerror = (event) => {
        console.warn("walk: light: BVH worker failed, building here", event.message);
        worker.terminate();
        this.worker = null;
        this.workerUsed = false;
        if (!this.released) local();
      };
      // Copied, not transferred: the arrays stay here for the fallback.
      worker.postMessage(scene);
    });
  }

  /** The sky's texels, read back from WebGL once (half floats, two to a word). */
  private async readSky(): Promise<{ texels: Uint32Array; width: number; height: number }> {
    const target = (this.sky as Texture & { renderTarget?: WebGLRenderTarget | null }).renderTarget;
    if (!target || target.texture.type !== HalfFloatType) throw new Error("the sky is not a half-float render target");
    const { width, height } = target;
    const half = new Uint16Array(width * height * 4);
    await this.renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height, half);
    // The sky shader writes opaque alpha (binary16 1.0). Check the transfer
    // after its fence instead of blocking on getError() around the GPU work.
    if (half[3] !== 0x3c00 || half[half.length - 1] !== 0x3c00) {
      throw new Error("the sky readback did not return opaque RGBA16F pixels");
    }
    this.sky.dispose();
    return { texels: new Uint32Array(half.buffer), width, height };
  }

  /** Give up after a failed GPU operation, naming the lost device if that
   * was the cause (its report can arrive just after the failure's). */
  private failed(problem: string): void {
    const device = this.device;
    if (!device || this.released) return;
    const wait = new Promise<string>((resolve) => setTimeout(() => resolve(problem), 200));
    void Promise.race([device.lost.then(lostReason), wait]).then((reason) => this.fail(reason));
  }

  /** Give up: free everything. Before the first light the page keeps its
   * flat fill; after it, the light traced so far. */
  private fail(problem: string): void {
    if (this.released) return;
    console.warn(`walk: light tracer stopped: ${problem}`);
    this.converged = true;
    this.release();
    this.resolveFirst(false);
  }

  /** Queue one frame's share of work, and upload a finished readback. Never
   * waits on the GPU: every result arrives through a promise and is picked
   * up by a later call. */
  step(budget: TracerBudget): void {
    if (this.converged) return;
    if (this.fresh) {
      // Upload here, outside the frame's own timed GPU work.
      const { lit, final } = this.fresh;
      this.fresh = null;
      this.atlas.needsUpdate = true;
      this.renderer.initTexture(this.atlas);
      if (lit && !this.lit) {
        this.lit = true;
        this.firstMs = performance.now() - this.started;
        this.resolveFirst(true);
      }
      if (final) {
        this.finish();
        return;
      }
    }
    const gpu = this.gpu;
    if (!gpu || this.released) return;
    const least = this.samplesPerProbe;
    if (least >= budget.samples || this.finalRequested) {
      // Done: one last readback once the queue has drained.
      if (this.queued === 0 && !this.reading && !this.finalRequested) {
        this.finalRequested = true;
        this.readback(gpu, true);
      }
      return;
    }
    if (this.queued < MAX_QUEUED && (!gpu.timer || gpu.timer.free.includes(true))) this.submit(gpu, budget);
    // The first full sweep at once (the page waits for it), then at most
    // every READBACK_MS.
    const due = !this.lit || performance.now() - this.lastRead >= READBACK_MS;
    if (this.dirty && due && !this.reading && this.samplesPerProbe >= 1) this.readback(gpu, false);
  }

  /** One batch: a step of the ladder, as many paths as the tier's budget
   * (and the measured GPU time) allows, in dispatches of at most TILE paths. */
  private submit(gpu: Gpu, budget: TracerBudget): void {
    if (this.paths !== budget.paths) {
      // A new tier: start from its own step.
      this.paths = budget.paths;
      this.level = 0;
      while (this.level + 1 < LADDER.length && ladderPaths(this.level + 1) <= budget.paths) this.level++;
    }
    // Climb or descend the ladder to the tier's budget; a step's effect
    // shows a batch or two later.
    if (this.cool > 0) this.cool--;
    else if (Number.isFinite(this.ms)) {
      if (this.ms > budget.ms * 1.4 && this.level > 0) {
        this.level--;
        this.cool = MAX_QUEUED + 2;
      } else if (this.ms < budget.ms * 0.5 && this.level + 1 < LADDER.length) {
        this.level++;
        this.cool = MAX_QUEUED + 2;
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
    const probes = SLICE * slices;
    const total = probes * rays;
    const tiles = Math.ceil(total / TILE);
    const slots = new Uint32Array(tiles * (SLOT / 4));
    for (let t = 0; t < tiles; t++) {
      const o = t * (SLOT / 4);
      slots.set(this.samples, o);
      slots.set([start * SLICE, probes, rays, t * TILE], o + 12);
    }
    const { timer } = gpu;
    const device = this.device!;
    device.queue.writeBuffer(gpu.batch, 0, slots);
    const encoder = device.createCommandEncoder();
    const slot = timer ? timer.free.indexOf(true) : -1;
    const pass = encoder.beginComputePass(timer ? { timestampWrites: { querySet: timer.set, beginningOfPassWriteIndex: slot * 2, endOfPassWriteIndex: slot * 2 + 1 } } : undefined);
    pass.setPipeline(gpu.trace);
    for (let t = 0; t < tiles; t++) {
      pass.setBindGroup(0, gpu.group, [t * SLOT]);
      pass.dispatchWorkgroups(Math.ceil(Math.min(TILE, total - t * TILE) / WORKGROUP));
    }
    pass.setPipeline(gpu.gather);
    pass.setBindGroup(0, gpu.group, [0]);
    pass.dispatchWorkgroups(Math.ceil((probes * 6) / WORKGROUP));
    pass.end();
    if (timer) {
      timer.free[slot] = false;
      encoder.resolveQuerySet(timer.set, slot * 2, 2, timer.resolve, slot * SLOT);
      encoder.copyBufferToBuffer(timer.resolve, slot * SLOT, timer.read[slot], 0, 16);
    }
    device.queue.submit([encoder.finish()]);
    if (!this.started) this.started = performance.now();
    for (let b = start / BAND; b < Math.min(BANDS, (start + slices) / BAND); b++) this.samples[b] += rays;
    this.dirty = true;
    this.queued++;
    const submitted = performance.now();
    device.queue.onSubmittedWorkDone().then(
      () => {
        if (this.released) return;
        this.queued--;
        const done = performance.now();
        // Completion time, less any wait behind the batch before it.
        const wall = done - Math.max(submitted, this.lastDone);
        this.lastDone = done;
        if (!timer) {
          this.ms = wall;
          this.batchMs.push(wall);
          return;
        }
        const read = timer.read[slot];
        read.mapAsync(MAP_READ).then(
          () => {
            if (this.released) return;
            const t = new BigUint64Array(read.getMappedRange(0, 16));
            const ns = t[1] > t[0] ? Number(t[1] - t[0]) : 0;
            read.unmap();
            timer.free[slot] = true;
            this.ms = ns / 1e6;
            this.batchMs.push(this.ms);
          },
          (error: unknown) => this.failed(`a timestamp readback failed: ${String(error)}`),
        );
      },
      (error: unknown) => this.failed(`the queue failed: ${String(error)}`),
    );
  }

  /** Resolve the sums into the half-float atlas and copy it back. One at a
   * time; the result is uploaded by the next step(). */
  private readback(gpu: Gpu, final: boolean): void {
    const device = this.device!;
    const slot = new Uint32Array(SLOT / 4);
    slot.set(this.samples);
    device.queue.writeBuffer(gpu.batch, RESOLVE_SLOT * SLOT, slot);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(gpu.resolve);
    pass.setBindGroup(0, gpu.group, [RESOLVE_SLOT * SLOT]);
    pass.dispatchWorkgroups(Math.ceil(TEXELS / WORKGROUP));
    pass.end();
    encoder.copyBufferToBuffer(gpu.out, 0, gpu.staging, 0, TEXELS * 8);
    device.queue.submit([encoder.finish()]);
    const lit = this.samplesPerProbe >= 1;
    this.reading = true;
    this.dirty = false;
    this.lastRead = performance.now();
    gpu.staging.mapAsync(MAP_READ).then(
      () => {
        if (this.released) return;
        this.data.set(new Uint16Array(gpu.staging.getMappedRange()));
        gpu.staging.unmap();
        this.reading = false;
        this.fresh = { lit, final };
      },
      (error: unknown) => this.failed(`the atlas readback failed: ${String(error)}`),
    );
  }

  /** Rays per probe so far (the least of any band), submitted. */
  get samplesPerProbe(): number {
    let least = this.samples[0];
    for (let b = 1; b < BANDS; b++) least = Math.min(least, this.samples[b]);
    return least;
  }

  private finish(): void {
    this.converged = true;
    const sorted = [...this.batchMs].sort((a, b) => a - b);
    const median = sorted.length ? sorted[sorted.length >> 1] : Number.NaN;
    console.info(
      `walk: light converged: ${this.samplesPerProbe} rays per probe in ${((performance.now() - this.started) / 1000).toFixed(1)} s ` +
        `(first light at ${(this.firstMs / 1000).toFixed(1)} s; ${sorted.length} batches, median ${median.toFixed(1)} ms, ` +
        `longest ${(sorted[sorted.length - 1] ?? Number.NaN).toFixed(1)} ms ${this.gpu?.timer ? "on the GPU" : "to completion"})`,
    );
    this.release();
  }

  /** Free everything but the atlas. */
  private release(): void {
    if (this.released) return;
    this.released = true;
    this.worker?.terminate();
    this.worker = null;
    this.sky.dispose();
    const gpu = this.gpu;
    this.gpu = null;
    if (gpu) {
      for (const b of gpu.buffers) b.destroy();
      gpu.timer?.set.destroy();
    }
    this.device?.destroy();
    this.device = null;
  }

  dispose(): void {
    this.converged = true;
    this.release();
    this.atlas.dispose();
  }
}
