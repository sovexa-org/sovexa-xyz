/** Diffuse light transport for the street's probes (probes.ts), on the GPU,
 * at runtime.
 *
 * Modelled on tokyo-platform's bake: rays leave every probe in an even
 * spread of directions, follow the real geometry, and bounce diffusely off
 * surfaces with their average albedo. This lane is lit at night by its own
 * fixtures, so at every bounce the tracer adds the direct light of the
 * nearby lamps, spotlights and area lights (with a shadow ray), plus
 * whatever emissive sign, lantern or window the ray strikes, plus the dusk
 * sky where it escapes. Each ray's radiance is gathered into six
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
 * The first sweep (one ray per probe) runs while the page compiles its
 * shaders, so the street appears lit; then each frame adds as many rays as
 * the quality tier's budget allows (measured on the GPU where the browser
 * can time it) until the tier's sample count is reached. The scene is
 * static, so then it stops and frees everything but the atlas.
 *
 * The physics mirror the offline tracer this replaced, term for term: the
 * same emitters and falloffs, albedos clamped to 0.84, three bounces, the
 * same sky lookup. One change of estimator, not of result: each bounce
 * picks one light in proportion to its unshadowed contribution and traces a
 * single shadow ray for it (weighted reservoir sampling), rather than a
 * shadow ray to every light. The expected value is identical; the cost per
 * path drops by the number of lights in reach. */
import {
  BufferGeometry,
  Color,
  DataTexture,
  Float32BufferAttribute,
  FloatType,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Matrix4,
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
const MAX_ALBEDO = 0.84;
/** Slices of the probe grid per band: bands of 11 slices, or all 121 at once. */
const BAND = 11;
const BANDS = GRID.nz / BAND;
if (!Number.isInteger(BANDS)) throw new Error("gi: the grid's slices must divide into bands");
const NX = GRID.nx;
const NY = GRID.ys.length;
const SLICE = NX * NY;
/** Rays per probe (or bands) per frame: paths = 252 × slices × rays. */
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
const ladderPaths = (i: number) => SLICE * LADDER[i].slices * LADDER[i].rays;
/** Data textures are this wide (a power of two, so texel addressing is a shift). */
const TEX_SHIFT = 11;
const TEX_WIDTH = 1 << TEX_SHIFT;
/** BVH: leaf size cap, SAH bins, and the depth (and traversal stack) limit. */
const MAX_LEAF = 8;
const BINS = 16;
const MAX_DEPTH = 40;

// ---- scene capture ----------------------------------------------------------

/** One average colour per texture, sampled through a 1x1 canvas. */
const averages = new Map<unknown, Color>();
function averageColor(t: Texture | null | undefined): Color {
  const white = new Color(1, 1, 1);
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
  const positions: number[] = [];
  const albedo: number[] = [];
  const emit: number[] = [];
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), ab = new Vector3(), ac = new Vector3();
  const world = new Matrix4();
  root.updateMatrixWorld(true);
  const walk = (o: Object3D) => {
    if (skip.has(o) || !o.visible) return;
    const mesh = o as Mesh;
    if (mesh.isMesh && !(mesh as unknown as { isInstancedMesh?: boolean }).isInstancedMesh) {
      const g = mesh.geometry as BufferGeometry;
      const pos = g.attributes.position;
      if (pos) {
        world.copy(mesh.matrixWorld);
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
            const i0 = index ? index.getX(k) : k, i1 = index ? index.getX(k + 1) : k + 1, i2 = index ? index.getX(k + 2) : k + 2;
            a.fromBufferAttribute(pos, i0).applyMatrix4(world);
            b.fromBufferAttribute(pos, i1).applyMatrix4(world);
            c.fromBufferAttribute(pos, i2).applyMatrix4(world);
            const area2 = ab.subVectors(b, a).cross(ac.subVectors(c, a)).lengthSq();
            if (area2 < (emissive ? 1e-9 : 4e-8)) continue;
            positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
            albedo.push(info.albedo.r, info.albedo.g, info.albedo.b);
            emit.push(info.emit.r, info.emit.g, info.emit.b);
          }
        }
      }
    }
    for (const child of o.children) walk(child);
  };
  walk(root);
  return { positions: new Float32Array(positions), albedo: new Float32Array(albedo), emit: new Float32Array(emit) };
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

// ---- BVH ----------------------------------------------------------------------

/** A binned-SAH BVH over the triangles, flattened for the shader: every
 * interior node is four texels, the bounds and reference of each child
 * ((min, ref) (max, count)); a child with count > 0 is a leaf of `count`
 * triangles from `ref`, otherwise `ref` is the child's node index. The
 * triangles come back in leaf order. */
function buildBVH(positions: Float32Array) {
  const n = positions.length / 9;
  const lo = new Float32Array(n * 3), hi = new Float32Array(n * 3), cen = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const a = positions[i * 9 + k], b = positions[i * 9 + 3 + k], c = positions[i * 9 + 6 + k];
      lo[i * 3 + k] = Math.min(a, b, c);
      hi[i * 3 + k] = Math.max(a, b, c);
      cen[i * 3 + k] = (a + b + c) / 3;
    }
  }
  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;

  // Build nodes: bounds, children (or a leaf's range).
  const cap = Math.max(1, 2 * n);
  const nLo = new Float32Array(cap * 3), nHi = new Float32Array(cap * 3);
  const nLeft = new Int32Array(cap), nRight = new Int32Array(cap), nStart = new Int32Array(cap), nCount = new Int32Array(cap);
  let nodes = 0;
  const binLo = new Float32Array(BINS * 3), binHi = new Float32Array(BINS * 3), binN = new Int32Array(BINS);
  const accArea = new Float64Array(BINS), accN = new Int32Array(BINS);
  const area = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    return dx < 0 ? 0 : dx * dy + dy * dz + dz * dx;
  };
  const makeNode = (start: number, end: number) => {
    const id = nodes++;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = start; i < end; i++) {
      const t = idx[i] * 3;
      if (lo[t] < x0) x0 = lo[t];
      if (lo[t + 1] < y0) y0 = lo[t + 1];
      if (lo[t + 2] < z0) z0 = lo[t + 2];
      if (hi[t] > x1) x1 = hi[t];
      if (hi[t + 1] > y1) y1 = hi[t + 1];
      if (hi[t + 2] > z1) z1 = hi[t + 2];
    }
    nLo[id * 3] = x0;
    nLo[id * 3 + 1] = y0;
    nLo[id * 3 + 2] = z0;
    nHi[id * 3] = x1;
    nHi[id * 3 + 1] = y1;
    nHi[id * 3 + 2] = z1;
    nStart[id] = start;
    nCount[id] = end - start;
    nLeft[id] = nRight[id] = -1;
    return id;
  };
  const work: number[] = [makeNode(0, n), 0];
  while (work.length) {
    const depth = work.pop()!, id = work.pop()!;
    const start = nStart[id], count = nCount[id], end = start + count;
    if (count <= 1 || depth >= MAX_DEPTH - 1) continue;
    // Split along the longest axis of the centroids' bounds.
    let c0x = Infinity, c0y = Infinity, c0z = Infinity, c1x = -Infinity, c1y = -Infinity, c1z = -Infinity;
    for (let i = start; i < end; i++) {
      const t = idx[i] * 3;
      const x = cen[t], y = cen[t + 1], z = cen[t + 2];
      if (x < c0x) c0x = x;
      if (y < c0y) c0y = y;
      if (z < c0z) c0z = z;
      if (x > c1x) c1x = x;
      if (y > c1y) c1y = y;
      if (z > c1z) c1z = z;
    }
    const ex = c1x - c0x, ey = c1y - c0y, ez = c1z - c0z;
    const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
    const cmin = axis === 0 ? c0x : axis === 1 ? c0y : c0z;
    const extent = axis === 0 ? ex : axis === 1 ? ey : ez;
    let mid = -1;
    if (extent > 1e-9) {
      binLo.fill(Infinity);
      binHi.fill(-Infinity);
      binN.fill(0);
      const scale = BINS / extent;
      for (let i = start; i < end; i++) {
        const t = idx[i] * 3;
        const bin = Math.min(BINS - 1, Math.floor((cen[t + axis] - cmin) * scale));
        binN[bin]++;
        for (let k = 0; k < 3; k++) {
          if (lo[t + k] < binLo[bin * 3 + k]) binLo[bin * 3 + k] = lo[t + k];
          if (hi[t + k] > binHi[bin * 3 + k]) binHi[bin * 3 + k] = hi[t + k];
        }
      }
      // Sweep from the left, then from the right, costing each plane.
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, cnt = 0;
      for (let b = 0; b < BINS - 1; b++) {
        x0 = Math.min(x0, binLo[b * 3]);
        y0 = Math.min(y0, binLo[b * 3 + 1]);
        z0 = Math.min(z0, binLo[b * 3 + 2]);
        x1 = Math.max(x1, binHi[b * 3]);
        y1 = Math.max(y1, binHi[b * 3 + 1]);
        z1 = Math.max(z1, binHi[b * 3 + 2]);
        cnt += binN[b];
        accArea[b] = cnt ? area(x0, y0, z0, x1, y1, z1) : 0;
        accN[b] = cnt;
      }
      x0 = y0 = z0 = Infinity;
      x1 = y1 = z1 = -Infinity;
      cnt = 0;
      let best = Infinity, bestPlane = -1;
      for (let b = BINS - 1; b > 0; b--) {
        x0 = Math.min(x0, binLo[b * 3]);
        y0 = Math.min(y0, binLo[b * 3 + 1]);
        z0 = Math.min(z0, binLo[b * 3 + 2]);
        x1 = Math.max(x1, binHi[b * 3]);
        y1 = Math.max(y1, binHi[b * 3 + 1]);
        z1 = Math.max(z1, binHi[b * 3 + 2]);
        cnt += binN[b];
        const left = accN[b - 1];
        if (!cnt || !left) continue;
        const cost = accArea[b - 1] * left + area(x0, y0, z0, x1, y1, z1) * cnt;
        if (cost < best) {
          best = cost;
          bestPlane = b;
        }
      }
      const parent = area(nLo[id * 3], nLo[id * 3 + 1], nLo[id * 3 + 2], nHi[id * 3], nHi[id * 3 + 1], nHi[id * 3 + 2]);
      // Traversal costs about one triangle test; a small node that would not
      // gain from a split stays a leaf.
      const leafCost = count;
      const splitCost = 1 + (parent > 0 ? best / parent : count);
      if (bestPlane > 0 && !(count <= MAX_LEAF && leafCost <= splitCost)) {
        let i = start, j = end - 1;
        while (i <= j) {
          const t = idx[i] * 3;
          const bin = Math.min(BINS - 1, Math.floor((cen[t + axis] - cmin) * scale));
          if (bin < bestPlane) i++;
          else {
            const tmp = idx[i];
            idx[i] = idx[j];
            idx[j] = tmp;
            j--;
          }
        }
        mid = i;
      }
    }
    if (mid <= start || mid >= end) {
      if (count <= MAX_LEAF) continue;
      // Degenerate (all centroids together): halve by position in the list.
      mid = (start + end) >> 1;
    }
    const left = makeNode(start, mid);
    const right = makeNode(mid, end);
    nLeft[id] = left;
    nRight[id] = right;
    work.push(right, depth + 1, left, depth + 1);
  }

  // Number the interior nodes depth first, so the left child tends to follow.
  const out = new Int32Array(nodes).fill(-1);
  let interior = 0;
  const order: number[] = [];
  const stack = [0];
  while (stack.length) {
    const id = stack.pop()!;
    if (nLeft[id] < 0) continue;
    out[id] = interior++;
    order.push(id);
    stack.push(nRight[id], nLeft[id]);
  }
  // A one-leaf scene still needs an interior root.
  const rootIsLeaf = nLeft[0] < 0;
  const nodeCount = rootIsLeaf ? 1 : interior;
  const nodeData = new Float32Array(Math.ceil((nodeCount * 4) / TEX_WIDTH) * TEX_WIDTH * 4);
  const writeChild = (o: number, child: number) => {
    nodeData.set([nLo[child * 3], nLo[child * 3 + 1], nLo[child * 3 + 2]], o);
    nodeData.set([nHi[child * 3], nHi[child * 3 + 1], nHi[child * 3 + 2]], o + 4);
    const leaf = nLeft[child] < 0;
    nodeData[o + 3] = leaf ? nStart[child] : out[child];
    nodeData[o + 7] = leaf ? nCount[child] : 0;
  };
  if (rootIsLeaf) {
    writeChild(0, 0);
    // An empty right child: a box no ray reaches.
    nodeData.set([1e30, 1e30, 1e30, 0, 1e30, 1e30, 1e30, 0], 8);
  } else {
    for (let k = 0; k < order.length; k++) {
      const id = order[k];
      writeChild(k * 16, nLeft[id]);
      writeChild(k * 16 + 8, nRight[id]);
    }
  }
  return { order: idx, nodeData, nodeCount };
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
  #define STACK ${MAX_DEPTH}
  #define BOUNCES ${BOUNCES}
  uniform sampler2D triTex;
  uniform sampler2D nodeTex;
  uniform sampler2D lightTex;
  uniform sampler2D skyTex;
  uniform int lightCount;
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

  // Double-sided Moller-Trumbore over a leaf; keeps the nearest hit.
  bool leaf(int first, int count, vec3 o, vec3 d, bool anyHit) {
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
    return false;
  }

  // Nearest hit before tmax (or any hit, for shadow rays).
  bool traverse(vec3 o, vec3 d, float tmax, bool anyHit) {
    vec3 safe = vec3(abs(d.x) < 1e-12 ? 1e-12 : d.x, abs(d.y) < 1e-12 ? 1e-12 : d.y, abs(d.z) < 1e-12 ? 1e-12 : d.z);
    vec3 inv = 1.0 / safe;
    hitTri = -1;
    hitT = tmax;
    int stack[STACK];
    int sp = 0;
    int node = 0;
    for (;;) {
      int b = node * 4;
      vec4 l0 = fetch(nodeTex, b), l1 = fetch(nodeTex, b + 1), r0 = fetch(nodeTex, b + 2), r1 = fetch(nodeTex, b + 3);
      float tl = boxEntry(l0.xyz, l1.xyz, o, inv, hitT);
      float tr = boxEntry(r0.xyz, r1.xyz, o, inv, hitT);
      bool goL = false, goR = false;
      if (tl < 1e29) {
        if (l1.w > 0.5) {
          if (leaf(int(l0.w), int(l1.w), o, d, anyHit)) return true;
        } else goL = true;
      }
      if (tr < 1e29) {
        if (r1.w > 0.5) {
          if (leaf(int(r0.w), int(r1.w), o, d, anyHit)) return true;
        } else goR = true;
      }
      if (goL && goR) {
        bool leftFirst = tl <= tr;
        stack[sp++] = leftFirst ? int(r0.w) : int(l0.w);
        node = leftFirst ? int(l0.w) : int(r0.w);
      } else if (goL) node = int(l0.w);
      else if (goR) node = int(r0.w);
      else {
        if (sp == 0) break;
        node = stack[--sp];
      }
    }
    return hitTri >= 0;
  }

  vec3 sky(vec3 d) {
    float x = d.x * skyParams.x - d.z * skyParams.y, z = d.x * skyParams.y + d.z * skyParams.x;
    float u = atan(z, x) / (2.0 * PI) + 0.5;
    float v = asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5;
    ivec2 size = textureSize(skyTex, 0);
    int col = min(size.x - 1, int(floor(u * float(size.x))));
    int row = min(size.y - 1, int(floor((skyParams.w > 0.5 ? 1.0 - v : v) * float(size.y))));
    return texelFetch(skyTex, ivec2(col, row), 0).rgb * skyParams.z;
  }

  // Direct irradiance at a surface point from the fixtures in reach of the
  // probe's slice: one light, picked by its unshadowed contribution, with a
  // shadow ray, weighted by the total over the pick.
  vec3 direct(vec3 p, vec3 n, float probeZ, inout uint rng) {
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
    if (pickW <= 0.0) return vec3(0.0);
    if (traverse(p, pickL, pickD - 0.03, true)) return vec3(0.0);
    return pickC * (total / pickW);
  }

  // Radiance arriving at o from direction d; valid is false where the ray
  // starts inside geometry (it meets a back face within 0.3 m).
  vec3 tracePath(vec3 o, vec3 d, float probeZ, inout uint rng, out bool valid) {
    vec3 sum = vec3(0.0), weight = vec3(1.0);
    valid = true;
    vec3 pos = o, dir = d;
    for (int bounce = 0; bounce <= BOUNCES; bounce++) {
      if (!traverse(pos, dir, 1e30, false)) {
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
      vec3 hit = pos + dir * dist + n * 0.002;
      sum += weight * emit;
      weight *= vec3(v0.w, e1.w, e2.w);
      if (weight.r + weight.g + weight.b < 0.003) break;
      sum += weight * direct(hit, n, probeZ, rng) / PI;
      if (bounce == BOUNCES) break;
      // Cosine-weighted next direction.
      float y = rnd(rng) * 2.0 - 1.0, phi = rnd(rng) * 2.0 * PI, r = sqrt(max(0.0, 1.0 - y * y));
      vec3 next = n + vec3(cos(phi) * r, y, sin(phi) * r);
      float len = length(next);
      dir = len > 1e-6 ? next / len : n;
      pos = hit;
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
  /** The atlas probes.ts samples; valid once `firstLight` resolves. */
  readonly atlas: WebGLRenderTarget;
  /** Resolves when every probe has its first ray (or never, if unsupported). */
  readonly firstLight: Promise<void>;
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
  private read = 0;
  private level = 0;
  private cool = 0;
  private started = 0;
  private paths = -1;
  private resolveFirst: () => void = () => {};

  constructor(renderer: WebGLRenderer, root: Object3D, options: TracerOptions) {
    this.renderer = renderer;
    const t0 = performance.now();
    const { positions, albedo, emit } = collect(root, new Set(options.skip));
    const lights = gatherLights(root);
    const t1 = performance.now();
    const { order, nodeData, nodeCount } = buildBVH(positions);
    const t2 = performance.now();
    const tris = order.length;
    const triData = new Float32Array(Math.max(1, Math.ceil((tris * 4) / TEX_WIDTH)) * TEX_WIDTH * 4);
    for (let k = 0; k < tris; k++) {
      const i = order[k], o = k * 16, p = i * 9;
      const ax = positions[p], ay = positions[p + 1], az = positions[p + 2];
      triData[o] = ax;
      triData[o + 1] = ay;
      triData[o + 2] = az;
      triData[o + 4] = positions[p + 3] - ax;
      triData[o + 5] = positions[p + 4] - ay;
      triData[o + 6] = positions[p + 5] - az;
      triData[o + 8] = positions[p + 6] - ax;
      triData[o + 9] = positions[p + 7] - ay;
      triData[o + 10] = positions[p + 8] - az;
      triData[o + 3] = Math.min(albedo[i * 3], MAX_ALBEDO);
      triData[o + 7] = Math.min(albedo[i * 3 + 1], MAX_ALBEDO);
      triData[o + 11] = Math.min(albedo[i * 3 + 2], MAX_ALBEDO);
      triData[o + 12] = emit[i * 3];
      triData[o + 13] = emit[i * 3 + 1];
      triData[o + 14] = emit[i * 3 + 2];
    }
    const lightData = new Float32Array(Math.max(1, Math.ceil(lights.length / 4 / TEX_WIDTH)) * TEX_WIDTH * 4);
    lightData.set(lights);
    this.textures = [dataTexture(triData), dataTexture(nodeData), dataTexture(lightData)];
    console.info(
      `walk: light: ${tris} triangles, ${lights.length / 16} lights, ${nodeCount} BVH nodes; ` +
        `scene ${(t1 - t0).toFixed(0)} ms, BVH ${(t2 - t1).toFixed(0)} ms, packing ${(performance.now() - t2).toFixed(0)} ms`,
    );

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

    // Compile in the background (in parallel where the browser can), with a
    // float target bound as the passes will have.
    const bound = renderer.getRenderTarget();
    renderer.setRenderTarget(this.acc[0]);
    const ready = Promise.all(this.scenes.map((s) => renderer.compileAsync(s, this.camera)));
    renderer.setRenderTarget(bound);
    void ready.then(() => (this.compiled = true)).catch((error: unknown) => console.warn("walk: light tracer failed to compile", error));
  }

  /** Whether this device can run the tracer (float render targets and a tall
   * enough texture for the atlas). */
  static supported(renderer: WebGLRenderer): boolean {
    const ext = renderer.extensions;
    return (ext.has("EXT_color_buffer_float") || ext.has("EXT_color_buffer_half_float")) && renderer.capabilities.maxTextureSize >= ATLAS_HEIGHT;
  }

  /** Trace one frame's share. `warming`: the page is still compiling and not
   * drawing, so the first full sweep may run at once. */
  step(budget: TracerBudget, warming: boolean): void {
    if (this.converged || !this.compiled) return;
    const minimum = this.samplesPerProbe;
    if (minimum >= budget.samples) {
      this.finish();
      return;
    }
    // Before the first sweep is done, every slice at once, one ray each.
    let level: number;
    if (minimum < 1 || warming) level = 3;
    else {
      if (this.paths !== budget.paths) {
        // A new tier: start from its own step.
        this.paths = budget.paths;
        this.level = 0;
        while (this.level + 1 < LADDER.length && ladderPaths(this.level + 1) <= budget.paths) this.level++;
      }
      // Where the GPU can be timed, climb or descend the ladder to the
      // tier's budget; a step's effect shows a few frames later.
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
      level = this.level;
    }
    const { slices, rays } = LADDER[level];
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
    this.trace.viewport.set(0, 0, SLICE, slices * rays);
    r.setRenderTarget(this.trace);
    r.render(this.scenes[0], this.camera);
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
    if (minimum < 1 && this.samplesPerProbe >= 1) this.resolveFirst();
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
    if (!this.converged) this.release();
    this.converged = true;
    this.atlas.dispose();
  }
}
