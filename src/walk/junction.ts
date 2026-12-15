/** The cross streets just past both ends of the lane, as seen from inside it.
 *
 * Far end (z < STREET.minZ): a seven-metre two-lane road with kerbed
 * pavements, white centre and edge lines, a 横断歩道 zebra across the lane
 * mouth with stop lines and ◇ "crossing ahead" diamonds, white guard pipes,
 * a car signal and pedestrian signals cycling on a 40 s plan, a double
 * カーブミラー, LED street lamps, and a row of five-to-nine storey buildings
 * opposite (a bright drugstore front, a closed shutter, a lit stairwell, an
 * izakaya) with a taller back row behind.
 *
 * Near end (z > STREET.maxZ): a 5.5 m street with no pavement, white edge
 * lines and a green-painted 路側帯, a convenience store (あおぞらマート, an
 * original name) right opposite the lane mouth, an apartment entrance, a lit
 * stairwell, shutters, a vending machine, an izakaya, lamps, a double mirror
 * and a 止まれ / stop line where the lane meets it.
 *
 * Traffic: sedans, taxis, kei vans and scooters on both streets (stopping at
 * the far signal), and pedestrians under umbrellas along the pavements and
 * over the zebra when their signal is green.
 *
 * No three.js lights. Lamps, shopfronts, the signal and car headlights are
 * "fake lights": up to JL_MAX point/spot lights in a uniform array, evaluated
 * in an onBeforeCompile patch (Lambert + GGX) on the road, the buildings, the
 * props, the cars and the people, so headlight pools sweep the wet road and
 * lamps leave long highlights on it. On top of that, additive quads lay the
 * light cones and the stretched reflections of every light on the road, and
 * additive points give each lamp its glow.
 *
 * Draw calls: ground, paint, buildings, props, mirror glass, lit fronts,
 * signal lenses, glow points, road light FX, cars, scooters, car lamps,
 * people, umbrellas (14), plus the 止まれ marking at the near mouth (2). */
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  Points,
  PointsMaterial,
  Quaternion,
  RGBAFormat,
  SRGBColorSpace,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { STREET } from "./layout";
import { stopMarking } from "./roadpaint";
import { frontAfterBack } from "./umbrellas";

export interface Junctions {
  /** World-space group; add it at the origin. */
  group: Group;
  /** Advance signals, traffic and pedestrians. `t` elapsed seconds, `dt` frame step,
   * `eye` the camera (for culling fake lights out of reach). */
  tick(t: number, dt: number, eye?: Vector3): void;
  /** Quality knob: at most `count` fake lights per fragment (nearest the eye
   * first), and none farther than `range` metres from it. A uniform loop
   * count, so no recompile. */
  setLightBudget(count: number, range: number): void;
  /** The moving parts (traffic, people, their light FX): hide these for reflection captures. */
  transient: Object3D[];
}

/* ------------------------------------------------------------------ plan */

/** Far cross street: lane-side pavement, road, far pavement, building line. */
const FAR = {
  mouth: STREET.minZ, // -46: where the lane's road and facades end
  walkA: -47.5, // lane-side pavement edge (kerb)
  centre: -51,
  walkB: -54.5, // far kerb
  front: -56.5, // building line opposite
  kerbH: 0.12,
  x: 58,
};
/** Near cross street: road from the lane mouth to the building line. */
const NEAR = { mouth: STREET.maxZ, front: 19.6, x: 48 };
/** Zebra across the far road, centred on the lane. */
const ZEBRA = { x0: -2.2, x1: 2.2 };
const STOP_FAR = { east: 4.6, west: -4.6 };
const FLOOR = 3;
const GROUND_FLOOR = 3.3;

/** Signal plan, 40 s: cross street green 20 s, amber 3, all red 2, lane/pedestrian
 * green 12 (flashing for the last 4), lane amber 2, all red 1. */
const CYCLE = 40;
type Lamp = "g" | "y" | "r";
interface Signals {
  cross: Lamp;
  lane: Lamp;
  walk: "g" | "r" | "off";
  c: number;
}
/** The signal state at time `t`, written into `out` (called every frame). */
function signals(t: number, out: Signals): Signals {
  const c = ((t % CYCLE) + CYCLE) % CYCLE;
  out.cross = c < 20 ? "g" : c < 23 ? "y" : "r";
  out.lane = c >= 25 && c < 37 ? "g" : c >= 37 && c < 39 ? "y" : "r";
  out.walk = c >= 25 && c < 33 ? "g" : c >= 33 && c < 37 ? (Math.floor(c * 2) % 2 ? "g" : "off") : "r";
  out.c = c;
  return out;
}

/* ------------------------------------------------------------------ utils */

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
const range = (r: Rng, a: number, b: number) => a + (b - a) * r();
const pick = <T>(r: Rng, list: T[]): T => list[Math.floor(r() * list.length) % list.length];
const rgb = (hex: string, k = 1): number[] => {
  const c = new Color(hex);
  return [c.r * k, c.g * k, c.b * k];
};

type Attr = Record<string, ArrayLike<number>>;

/** Collects non-indexed triangles with any per-vertex attributes, baked to world space. */
class Builder {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly uv: number[] = [];
  readonly attrs: Record<string, { size: number; data: number[] }> = {};
  constructor(spec: Record<string, number>) {
    for (const [k, size] of Object.entries(spec)) this.attrs[k] = { size, data: [] };
  }
  get count(): number {
    return this.pos.length / 3;
  }
  vertex(p: Vector3, n: Vector3, u: number, v: number, a: Attr): void {
    this.pos.push(p.x, p.y, p.z);
    this.nrm.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    for (const [k, at] of Object.entries(this.attrs)) {
      const val = a[k];
      for (let i = 0; i < at.size; i++) at.data.push(val ? (val[i] ?? 0) : 0);
    }
  }
  /** Corners bottom-left, bottom-right, top-right, top-left (counter-clockwise seen from the front). */
  quad(c: Vector3[], uv: [number, number, number, number], a: Attr | Attr[]): void {
    const n = new Vector3().subVectors(c[1], c[0]).cross(new Vector3().subVectors(c[3], c[0])).normalize();
    const uvs = [
      [uv[0], uv[1]],
      [uv[2], uv[1]],
      [uv[2], uv[3]],
      [uv[0], uv[3]],
    ];
    const at = (i: number) => (Array.isArray(a) ? a[i] : a);
    for (const i of [0, 1, 2, 0, 2, 3]) this.vertex(c[i], n, uvs[i][0], uvs[i][1], at(i));
  }
  /** Merge a three geometry under a matrix. `a` may vary by face (6 vertices per box side). */
  mesh(g: BufferGeometry, m: Matrix4, a: Attr | ((p: Vector3, n: Vector3, tri: number) => Attr)): void {
    const src = g.index ? g.toNonIndexed() : g;
    const pa = src.attributes.position;
    const na = src.attributes.normal;
    const ua = src.attributes.uv;
    const nm = new Matrix3().getNormalMatrix(m);
    const p = new Vector3();
    const n = new Vector3();
    for (let i = 0; i < pa.count; i++) {
      p.fromBufferAttribute(pa, i).applyMatrix4(m);
      n.fromBufferAttribute(na, i).applyMatrix3(nm).normalize();
      const attr = typeof a === "function" ? a(p, n, Math.floor(i / 3)) : a;
      this.vertex(p, n, ua ? ua.getX(i) : 0, ua ? ua.getY(i) : 0, attr);
    }
  }
  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("uv", new Float32BufferAttribute(this.uv, 2));
    for (const [k, at] of Object.entries(this.attrs)) g.setAttribute(k, new Float32BufferAttribute(at.data, at.size));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

const UNIT_BOX = new BoxGeometry(1, 1, 1).toNonIndexed();
const M = new Matrix4();
const Q = new Quaternion();
const UP = new Vector3(0, 1, 0);
const S = new Vector3();
const P = new Vector3();

function box(b: Builder, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, a: Attr, ry = 0): void {
  Q.setFromAxisAngle(UP, ry);
  b.mesh(UNIT_BOX, M.compose(P.set(cx, cy, cz), Q, S.set(sx, sy, sz)), a);
}
const rodCache = new Map<number, BufferGeometry>();
/** A cylinder between two points. */
function rod(b: Builder, p0: Vector3, p1: Vector3, r: number, a: Attr, seg = 8): void {
  let g = rodCache.get(seg);
  if (!g) {
    g = new CylinderGeometry(1, 1, 1, seg, 1, true).toNonIndexed();
    rodCache.set(seg, g);
  }
  const d = new Vector3().subVectors(p1, p0);
  const len = d.length();
  Q.setFromUnitVectors(UP, d.clone().normalize());
  b.mesh(g, M.compose(P.copy(p0).addScaledVector(d, 0.5), Q, S.set(r, len, r)), a);
}
/** A flat rectangle on the ground (normal +y). */
function flat(b: Builder, x0: number, z0: number, x1: number, z1: number, y: number, a: Attr | Attr[]): void {
  b.quad([new Vector3(x0, y, z1), new Vector3(x1, y, z1), new Vector3(x1, y, z0), new Vector3(x0, y, z0)], [0, 0, 1, 1], a);
}
/** A vertical rectangle facing `n` (horizontal unit vector), bottom-centre at `c`. */
function wall(b: Builder, c: Vector3, n: Vector3, w: number, h: number, uv: [number, number, number, number], a: Attr | Attr[]): void {
  const r = new Vector3().crossVectors(UP, n).multiplyScalar(w / 2);
  const bl = c.clone().sub(r);
  const br = c.clone().add(r);
  b.quad([bl, br, br.clone().setY(c.y + h), bl.clone().setY(c.y + h)], uv, a);
}

/** A canvas texture, or a grey placeholder outside the browser (tests). */
function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): Texture {
  if (typeof document === "undefined") {
    const t = new DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, RGBAFormat);
    t.needsUpdate = true;
    return t;
  }
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  draw(ctx);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/* --------------------------------------------------------------- shaders */

const NOISE_GLSL = /* glsl */ `
  float jHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float jNoise(vec2 p) {
    vec2 c = floor(p);
    vec2 f = p - c;
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(jHash(c), jHash(c + vec2(1.0, 0.0)), u.x), mix(jHash(c + vec2(0.0, 1.0)), jHash(c + vec2(1.0, 1.0)), u.x), u.y);
  }
  float jFbm(vec2 p) {
    return 0.55 * jNoise(p) + 0.3 * jNoise(p * 2.3 + 7.1) + 0.15 * jNoise(p * 5.1 + 3.7);
  }
  /** Standing water: big shallow puddles where the fbm crests. */
  float jPuddle(vec2 xz) {
    float n = jFbm(xz * 0.3 + 17.0) + 0.12 * jNoise(xz * 2.7);
    return smoothstep(0.6, 0.67, n);
  }`;

/** Fake lights: a uniform array shared by every lit material of one junctions() call. */
const JL_MAX = 24;
/** The shaders loop over the first `jlCount` slots only; the CPU packs the
 * lights that are on (and within reach of the eye) into those slots. */
interface FakeLights {
  jlPos: { value: Vector4[] };
  jlCol: { value: Vector4[] };
  jlDir: { value: Vector4[] };
  jlCount: { value: number };
  jTime: { value: number };
}
function fakeLights(): FakeLights {
  const fill = () => Array.from({ length: JL_MAX }, () => new Vector4());
  const dir = fill();
  for (const d of dir) d.w = -2;
  return { jlPos: { value: fill() }, jlCol: { value: fill() }, jlDir: { value: dir }, jlCount: { value: 0 }, jTime: { value: 0 } };
}

type LitExtra = "ground" | "facade" | "none";

/** Patch a standard material: fake lights, and optionally wet ground or lit windows. */
function fakeLit(
  material: MeshStandardMaterial,
  lights: FakeLights,
  extra: LitExtra,
  pre?: (shader: WebGLProgramParametersWithUniforms) => void,
  key = "",
): MeshStandardMaterial {
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    pre?.(shader);
    Object.assign(shader.uniforms, lights);
    const attrs =
      extra === "ground" ? "attribute vec2 aGround; varying vec2 vGround;"
      : extra === "facade" ? "attribute vec4 aFac; attribute vec3 aFac2; varying vec4 vFac; varying vec3 vFac2;"
      : "";
    const copy =
      extra === "ground" ? "vGround = aGround;"
      : extra === "facade" ? "vFac = aFac; vFac2 = aFac2;"
      : "";
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vJWorld;\nvarying vec3 vJNormal;\n${attrs}`)
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        {
          vec4 jW = vec4(transformed, 1.0);
          vec3 jN = objectNormal;
          #ifdef USE_INSTANCING
            jW = instanceMatrix * jW;
            jN = mat3(instanceMatrix) * jN;
          #endif
          vJWorld = (modelMatrix * jW).xyz;
          vJNormal = normalize(mat3(modelMatrix) * jN);
          ${copy}
        }`,
      );
    const fragDecl =
      extra === "ground" ? "varying vec2 vGround;" : extra === "facade" ? "varying vec4 vFac; varying vec3 vFac2;" : "";
    let frag = shader.fragmentShader.replace(
      "#include <common>",
      `#include <common>
      #define JL_MAX ${JL_MAX}
      uniform vec4 jlPos[JL_MAX];
      uniform vec4 jlCol[JL_MAX];
      uniform vec4 jlDir[JL_MAX];
      uniform int jlCount;
      uniform float jTime;
      varying vec3 vJWorld;
      varying vec3 vJNormal;
      ${fragDecl}
      ${NOISE_GLSL}`,
    );
    if (extra === "ground") {
      frag = frag
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          // vGround.x: how wet (1 road, ~0.5 pavement); vGround.y: 0 asphalt, 1 paving slabs.
          float jWater = jPuddle(vJWorld.xz) * vGround.x;
          float jGrain = 0.75 + 0.5 * jNoise(vJWorld.xz * 37.0) * jNoise(vJWorld.xz * 11.0 + 3.0);
          float jStain = 0.8 + 0.4 * jFbm(vJWorld.xz * 0.9 + 5.0);
          diffuseColor.rgb *= jGrain * jStain;
          if (vGround.y > 0.5) {
            vec2 cell = fract(vJWorld.xz / vec2(0.6, 0.3) + vec2(0.5 * step(0.5, fract(vJWorld.z / 0.6)), 0.0));
            float joint = 1.0 - smoothstep(0.0, 0.04, min(min(cell.x, 1.0 - cell.x) * 0.6, min(cell.y, 1.0 - cell.y) * 0.3) * 10.0);
            diffuseColor.rgb *= 1.0 - 0.45 * joint;
            diffuseColor.rgb *= 0.85 + 0.3 * jHash(floor(vJWorld.xz / vec2(0.6, 0.3)));
          }
          diffuseColor.rgb *= 1.0 - 0.45 * jWater;`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, roughnessFactor * 1.6, (1.0 - vGround.x));
          roughnessFactor = mix(roughnessFactor, 0.04, jWater);`,
        );
    }
    if (extra === "facade") {
      frag = frag
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          // vFac: u, v metres across the face from its bottom-left; seed; windows on (1) or not.
          // vFac2: face width, top of the last floor, share of lit windows.
          vec3 jWinLight = vec3(0.0);
          float jWin = 0.0;
          if (vFac.w > 0.5) {
            float fy = (vFac.y - ${GROUND_FLOOR.toFixed(2)}) / ${FLOOR.toFixed(1)};
            float bays = max(1.0, floor(vFac2.x / 1.9));
            float bw = vFac2.x / bays;
            float fx = vFac.x / bw;
            vec2 cell = vec2(floor(fx), floor(fy));
            vec2 f = vec2(fract(fx), fract(fy));
            float inWin = step(0.0, fy) * step(vFac.y, vFac2.y)
              * smoothstep(0.12, 0.14, f.x) * (1.0 - smoothstep(0.86, 0.88, f.x))
              * smoothstep(0.22, 0.24, f.y) * (1.0 - smoothstep(0.84, 0.86, f.y));
            // Interpolation can perturb a constant by a few ulps. Quantize
            // before hashing so occupancy stays uniform across a window.
            float building = floor(vFac.z * 16.0 + 0.5);
            float h = jHash(cell + building * 17.0);
            float lit = step(h, vFac2.z);
            float h2 = jHash(cell + building * 5.0 + 9.0);
            vec3 tone = h2 < 0.75 ? vec3(1.0, 0.57, 0.24) : h2 < 0.9 ? vec3(0.82, 0.9, 1.0) : vec3(0.45, 0.55, 1.0);
            // Curtains and room depth: brighter at the top, a dark sill line.
            float shade = (0.55 + 0.45 * smoothstep(0.25, 0.8, f.y)) * (0.6 + 0.8 * jHash(cell + 3.0));
            // Sliding sash and a shallow curtain fold behind the glass.
            shade *= mix(0.14, 1.0, smoothstep(0.009, 0.022, abs(f.x - 0.5)));
            shade *= 0.92 + 0.08 * sin(f.x * 43.0 + 12.0 * h);
            float tv = h2 >= 0.9 ? 0.75 + 0.25 * sin(jTime * 7.0 + h * 40.0) * sin(jTime * 2.3 + h * 13.0) : 1.0;
            jWin = inWin;
            jWinLight = inWin * lit * tone * shade * tv * 1.1;
            // Slab lines between floors.
            float slab = step(0.0, fy) * (1.0 - smoothstep(0.0, 0.05, f.y));
            diffuseColor.rgb *= 1.0 - 0.4 * slab;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.014, 0.02), inWin);
          }`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, 0.08, jWin);`,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          totalEmissiveRadiance += jWinLight;`,
        );
    }
    frag = frag.replace(
      "#include <opaque_fragment>",
      `{
        vec3 jN = normalize(vJNormal) * faceDirection;
        vec3 jV = normalize(cameraPosition - vJWorld);
        float jA = max(roughnessFactor, 0.14);
        jA *= jA;
        vec3 jF0 = mix(vec3(0.04), diffuseColor.rgb, metalnessFactor);
        vec3 jAcc = vec3(0.0);
        for (int i = 0; i < JL_MAX; i++) {
          if (i >= jlCount) break;
          vec4 lp = jlPos[i];
          if (lp.w <= 0.0) continue;
          vec3 lv = lp.xyz - vJWorld;
          float d2 = dot(lv, lv);
          if (d2 > 1600.0) continue;
          vec3 L = lv * inversesqrt(d2);
          float att = lp.w / (d2 + 0.6);
          vec4 ld = jlDir[i];
          if (ld.w > -1.5) att *= smoothstep(ld.w, ld.w + 0.12, dot(-L, ld.xyz));
          float nl = max(dot(jN, L), 0.0);
          if (nl <= 0.0 || att <= 0.0) continue;
          vec3 H = normalize(L + jV);
          float nh = max(dot(jN, H), 0.0);
          float dd = nh * nh * (jA * jA - 1.0) + 1.0;
          float D = jA * jA / (3.14159 * dd * dd);
          vec3 F = jF0 + (1.0 - jF0) * pow(1.0 - max(dot(jV, H), 0.0), 5.0);
          jAcc += jlCol[i].rgb * att * nl * (diffuseColor.rgb * (1.0 - metalnessFactor) / 3.14159 + F * min(D, 400.0) * 0.25);
        }
        outgoingLight += jAcc;
      }
      #include <opaque_fragment>`,
    );
    shader.fragmentShader = frag;
  };
  material.customProgramCacheKey = () => `junction-lit-${extra}${key}`;
  return material;
}

/** Additive materials: fog should fade them out, not paint them the fog colour. */
const FOG_FADE = /* glsl */ `
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float jFog = 1.0 - exp(- fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float jFog = smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    gl_FragColor.rgb *= 1.0 - 0.7 * jFog;
  #endif`;

/** Worn white thermoplastic for merged markings; aLocal = (local x, local y, half w, half h).
 * Its patch relies on fakeLit() for the noise functions. */
function markingMaterial(lights: FakeLights): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    color: "#e9e7df",
    roughness: 0.32,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const patch = (shader: WebGLProgramParametersWithUniforms) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aLocal;\nvarying vec4 vLocal;\nvarying vec2 vPXZ;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvLocal = aLocal;\nvPXZ = (modelMatrix * vec4(transformed, 1.0)).xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec4 vLocal;\nvarying vec2 vPXZ;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float foot = length(fwidth(vPXZ));
        vec2 ed = vLocal.zw - abs(vLocal.xy);
        float chip = jFbm(vPXZ * 9.0);
        float bite = 0.004 + 0.03 * smoothstep(0.55, 0.85, chip) + 0.006 * jNoise(vPXZ * 70.0);
        float keep = smoothstep(-0.5 * foot, 0.5 * foot + 0.001, min(ed.x, ed.y) - bite);
        keep *= 1.0 - smoothstep(0.8, 0.84, jFbm(vPXZ * 4.3 + 21.0));
        diffuseColor.a *= keep;
        float grime = smoothstep(0.3, 0.95, jFbm(vPXZ * vec2(0.9, 3.0) + 40.0));
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.6, 0.58, 0.53), grime * 0.7);
        float pWater = jPuddle(vPXZ);
        diffuseColor.rgb *= 1.0 - 0.35 * pWater;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.55, grime * 0.5), 0.05, pWater);",
      );
  };
  return fakeLit(m, lights, "none", patch, "-marking");
}

/* ---------------------------------------------------------------- atlas */

/** Lit shopfront atlas: pixel rects [x, y, w, h] in a 2048 x 1024 canvas. */
const AW = 2048;
const AH = 1024;
const R = {
  kFascia: [0, 0, 1024, 160],
  kFront: [0, 160, 1024, 352],
  shutter: [1024, 0, 512, 512],
  stair: [1536, 0, 256, 512],
  izakaya: [1792, 0, 256, 512],
  dFront: [0, 528, 768, 256],
  dFascia: [0, 800, 768, 128],
  vending: [768, 528, 192, 320],
  lobby: [960, 528, 256, 320],
  tate0: [1232, 528, 96, 384],
  tate1: [1336, 528, 96, 384],
  tate2: [1440, 528, 96, 384],
  tate3: [1544, 528, 96, 384],
  lens: [1664, 528, 128, 128],
  pedRed: [1800, 528, 112, 128],
  pedGreen: [1920, 528, 112, 128],
  white: [1664, 680, 64, 64],
  foliage: [1744, 688, 288, 288],
} as const;
type Cell = keyof typeof R;
function cellUV(c: Cell): [number, number, number, number] {
  const [x, y, w, h] = R[c];
  // Canvas y runs down; textures flip, so v = 1 - y / AH.
  return [(x + 1) / AW, 1 - (y + h - 1) / AH, (x + w - 1) / AW, 1 - (y + 1) / AH];
}

const JP = '"Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", "IPAGothic", sans-serif';

function drawAtlas(ctx: CanvasRenderingContext2D, rand: Rng): void {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, AW, AH);
  const inCell = (c: Cell, draw: (w: number, h: number) => void) => {
    const [x, y, w, h] = R[c];
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x, y);
    draw(w, h);
    ctx.restore();
  };
  const text = (s: string, x: number, y: number, size: number, color: string, weight = 700, font = JP) => {
    ctx.fillStyle = color;
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(s, x, y);
  };
  const shelves = (x0: number, y0: number, w: number, h: number, rows: number) => {
    for (let r = 0; r < rows; r++) {
      const y = y0 + (r * h) / rows;
      ctx.fillStyle = "#b9c0c8";
      ctx.fillRect(x0, y + h / rows - 4, w, 4);
      for (let x = x0; x < x0 + w - 6; ) {
        const pw = 6 + rand() * 12;
        ctx.fillStyle = `hsl(${Math.floor(rand() * 360)}, ${30 + rand() * 50}%, ${45 + rand() * 30}%)`;
        ctx.fillRect(x, y + 4 + rand() * 6, pw - 2, h / rows - 12);
        x += pw;
      }
    }
  };

  // Convenience store fascia: a white light box, a deep blue band, an original name.
  inCell("kFascia", (w, h) => {
    ctx.fillStyle = "#f6f8fb";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#1a3f9a";
    ctx.fillRect(0, h * 0.68, w, h * 0.32);
    ctx.fillStyle = "#5fb7e8";
    ctx.fillRect(0, h * 0.64, w, h * 0.04);
    text("あおぞらマート", w * 0.42, h * 0.34, 74, "#16337f", 800);
    text("AOZORA MART", w * 0.42, h * 0.84, 34, "#f4f7ff", 700, "Helvetica, Arial, sans-serif");
    ctx.fillStyle = "#1a3f9a";
    ctx.beginPath();
    ctx.arc(w * 0.86, h * 0.34, 38, 0, Math.PI * 2);
    ctx.fill();
    text("24", w * 0.86, h * 0.34, 40, "#ffffff", 800, "Helvetica, Arial, sans-serif");
  });
  // Its glass front: bright shelves, coolers, a magazine rack under the window.
  inCell("kFront", (w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(1, "#d8e0ea");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let x = 30; x < w; x += 120) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(x, 10, 80, 8);
    }
    shelves(20, 70, w * 0.62, h * 0.5, 4);
    // Drink coolers along the back right.
    for (let d = 0; d < 4; d++) {
      const x0 = w * 0.66 + d * 82;
      ctx.fillStyle = "#e8f2ff";
      ctx.fillRect(x0, 40, 76, h * 0.62);
      shelves(x0 + 4, 48, 68, h * 0.58, 6);
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fillRect(x0 + 6, 40, 8, h * 0.62);
    }
    // Magazine rack and the kick plate.
    for (let x = 0; x < w; x += 9) {
      ctx.fillStyle = `hsl(${Math.floor(rand() * 360)}, 55%, ${40 + rand() * 30}%)`;
      ctx.fillRect(x, h * 0.74, 8, h * 0.12);
    }
    ctx.fillStyle = "#2a2d33";
    ctx.fillRect(0, h * 0.88, w, h * 0.12);
    // Mullions, the sliding door, posters on the glass.
    ctx.fillStyle = "#3b3f46";
    for (const x of [0, 200, 400, 560, 720, 880, w - 8]) ctx.fillRect(x, 0, 8, h);
    ctx.fillRect(400, 0, 168, 10);
    text("自動ドア", 480, 150, 18, "#2b5bc0", 700);
    ctx.fillStyle = "#f2d13b";
    ctx.fillRect(60, 120, 90, 120);
    text("新商品", 105, 160, 22, "#c42020", 800);
    ctx.fillStyle = "#e9f1ff";
    ctx.fillRect(240, 110, 70, 100);
    text("おでん", 275, 150, 18, "#a02525", 800);
  });
  // Closed shutter: horizontal slats, the bottom bar, a faded notice.
  inCell("shutter", (w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#8b9096");
    g.addColorStop(1, "#5c6166");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 9) {
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(0, y, w, 2);
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fillRect(0, y + 3, w, 1);
    }
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = `rgba(60,40,20,${0.05 + rand() * 0.1})`;
      ctx.fillRect(rand() * w, h * (0.5 + rand() * 0.5), 2 + rand() * 6, 20 + rand() * 60);
    }
    ctx.fillStyle = "#33363a";
    ctx.fillRect(0, h - 22, w, 22);
    ctx.fillStyle = "#e9e4d6";
    ctx.fillRect(w * 0.62, h * 0.42, 120, 60);
    text("シャッター前", w * 0.62 + 60, h * 0.42 + 20, 15, "#b02020");
    text("駐車禁止", w * 0.62 + 60, h * 0.42 + 42, 17, "#b02020");
  });
  // Stairwell glass blocks, lit by a fluorescent tube, a flight of stairs behind.
  inCell("stair", (w, h) => {
    ctx.fillStyle = "#cfe3df";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(60,80,80,0.5)";
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(w, h * 0.25);
    ctx.lineTo(w, h * 0.4);
    ctx.lineTo(0, h);
    ctx.fill();
    for (let y = 0; y < h; y += 32) {
      for (let x = 0; x < w; x += 32) {
        const g = ctx.createRadialGradient(x + 16, y + 16, 2, x + 16, y + 16, 20);
        g.addColorStop(0, "rgba(255,255,255,0.35)");
        g.addColorStop(1, "rgba(120,150,150,0.25)");
        ctx.fillStyle = g;
        ctx.fillRect(x, y, 32, 32);
        ctx.fillStyle = "#6f7f7d";
        ctx.fillRect(x, y, 32, 3);
        ctx.fillRect(x, y, 3, 32);
      }
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(w * 0.2, 12, w * 0.6, 8);
  });
  // Izakaya: warm amber behind a wooden lattice, a noren, a red lantern.
  inCell("izakaya", (w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#ffcf8a");
    g.addColorStop(1, "#c8783a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#2a1a10";
    ctx.fillRect(0, 0, w, 70);
    text("酒処 ともしび", w / 2, 36, 30, "#f3e3c2");
    for (let x = 6; x < w; x += 16) {
      ctx.fillStyle = "rgba(50,28,14,0.85)";
      ctx.fillRect(x, 170, 6, h - 170);
    }
    ctx.fillStyle = "#1d2a4a";
    ctx.fillRect(w * 0.18, 70, w * 0.64, 120);
    ctx.fillStyle = "#0f1730";
    for (const x of [0.39, 0.6]) ctx.fillRect(w * x, 70, 3, 120);
    text("酒", w / 2, 128, 56, "#f1ead8");
    ctx.fillStyle = "#e0301e";
    ctx.beginPath();
    ctx.ellipse(w * 0.09, 160, 20, 30, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#3b1a10";
    ctx.fillRect(0, h - 26, w, 26);
  });
  // Drugstore: brighter, warmer white, POP cards on the shelves.
  inCell("dFront", (w, h) => {
    ctx.fillStyle = "#fff8ec";
    ctx.fillRect(0, 0, w, h);
    shelves(10, 30, w - 20, h * 0.7, 4);
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = rand() < 0.5 ? "#ffe14a" : "#ff5a3c";
      ctx.fillRect(rand() * w, 30 + rand() * h * 0.6, 26, 16);
    }
    ctx.fillStyle = "#3b3f46";
    for (const x of [0, 190, 380, 570, w - 8]) ctx.fillRect(x, 0, 8, h);
    ctx.fillStyle = "#303338";
    ctx.fillRect(0, h * 0.9, w, h * 0.1);
  });
  inCell("dFascia", (w, h) => {
    ctx.fillStyle = "#f8faf6";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#1f8a4c";
    ctx.fillRect(0, 0, w * 0.24, h);
    text("薬", w * 0.12, h / 2, 86, "#ffffff", 800);
    text("くすりの森川", w * 0.6, h * 0.42, 62, "#1f8a4c", 800);
    text("DRUG MORIKAWA", w * 0.6, h * 0.82, 22, "#3c4a40", 700, "Helvetica, Arial, sans-serif");
  });
  // A drinks machine.
  inCell("vending", (w, h) => {
    ctx.fillStyle = "#f0f2f4";
    ctx.fillRect(0, 0, w, h);
    for (let r = 0; r < 3; r++) {
      ctx.fillStyle = "#dfe7ee";
      ctx.fillRect(8, 20 + r * 62, w - 16, 56);
      for (let k = 0; k < 7; k++) {
        ctx.fillStyle = `hsl(${Math.floor(rand() * 360)}, 70%, 50%)`;
        ctx.fillRect(14 + k * 24, 26 + r * 62, 16, 40);
        ctx.fillStyle = "#38c060";
        ctx.fillRect(16 + k * 24, 70 + r * 62, 12, 3);
      }
    }
    ctx.fillStyle = "#1e2023";
    ctx.fillRect(16, h - 70, w - 32, 40);
    ctx.fillStyle = "#c62e2e";
    ctx.fillRect(0, 0, w, 14);
  });
  // Apartment lobby: glass doors, a warm downlight, the mailboxes.
  inCell("lobby", (w, h) => {
    const g = ctx.createRadialGradient(w / 2, 0, 10, w / 2, 0, h);
    g.addColorStop(0, "#fff1d6");
    g.addColorStop(1, "#6f5f4a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#8b8478";
    for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) ctx.fillRect(w * 0.55 + c * 20, 90 + r * 26, 17, 22);
    ctx.fillStyle = "#2f5a2f";
    ctx.beginPath();
    ctx.ellipse(w * 0.2, h * 0.7, 26, 50, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#3a3d42";
    for (const x of [0, w / 2 - 3, w - 6]) ctx.fillRect(x, 0, 6, h);
    ctx.fillRect(0, 0, w, 8);
  });
  // Vertical signs.
  const tate: [Cell, string, string, string][] = [
    ["tate0", "スナック蘭", "#f5f2ea", "#b01818"],
    ["tate1", "歯科医院", "#173c8c", "#ffffff"],
    ["tate2", "カラオケ", "#141414", "#ffd23a"],
    ["tate3", "麻雀荘", "#a51b1b", "#fff3d8"],
  ];
  for (const [c, s, bg, fg] of tate) {
    inCell(c, (w, h) => {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = fg;
      ctx.lineWidth = 4;
      ctx.strokeRect(6, 6, w - 12, h - 12);
      const chars = [...s];
      const step = (h - 30) / chars.length;
      chars.forEach((ch, i) => text(ch, w / 2, 15 + step * (i + 0.5), Math.min(64, step * 0.85), fg, 800));
    });
  }
  // Signal lens: an LED disc.
  inCell("lens", (w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.75, "#e8e8e8");
    g.addColorStop(0.92, "#555555");
    g.addColorStop(1, "#000000");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    for (let y = 8; y < h; y += 10) for (let x = 8; x < w; x += 10) ctx.fillRect(x, y, 2, 2);
  });
  // Pedestrian figures: standing (red lamp) and walking (green lamp).
  const figure = (c: Cell, walking: boolean) =>
    inCell(c, (w, h) => {
      ctx.fillStyle = "#050505";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#ffffff";
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(w / 2, 22, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(w / 2, 42);
      ctx.lineTo(w / 2, 78);
      ctx.stroke();
      ctx.lineWidth = 9;
      ctx.beginPath();
      if (walking) {
        ctx.moveTo(w / 2, 78);
        ctx.lineTo(w / 2 - 18, 112);
        ctx.moveTo(w / 2, 78);
        ctx.lineTo(w / 2 + 20, 110);
        ctx.moveTo(w / 2, 48);
        ctx.lineTo(w / 2 - 20, 70);
        ctx.moveTo(w / 2, 48);
        ctx.lineTo(w / 2 + 18, 68);
      } else {
        ctx.moveTo(w / 2 - 6, 78);
        ctx.lineTo(w / 2 - 7, 114);
        ctx.moveTo(w / 2 + 6, 78);
        ctx.lineTo(w / 2 + 7, 114);
        ctx.moveTo(w / 2 - 8, 46);
        ctx.lineTo(w / 2 - 12, 80);
        ctx.moveTo(w / 2 + 8, 46);
        ctx.lineTo(w / 2 + 12, 80);
      }
      ctx.stroke();
    });
  figure("pedRed", false);
  figure("pedGreen", true);
  inCell("white", (w, h) => {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
  });
  // Break up each crown into sprays with pinholes of sky between the leaves.
  inCell("foliage", (w, h) => {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < 52; i++) {
      const angle = rand() * Math.PI * 2;
      const radius = Math.sqrt(rand()) * 98;
      const x = w / 2 + radius * Math.cos(angle);
      const y = h / 2 + radius * Math.sin(angle);
      ctx.fillStyle = pick(rand, ["#243333", "#162124", "#1a292b", "#303b36"]);
      ctx.beginPath();
      for (let j = 0; j < 48; j++) {
        const lx = x + range(rand, -23, 23);
        const ly = y + range(rand, -23, 23);
        ctx.moveTo(lx, ly);
        ctx.ellipse(lx, ly, 7, 3, range(rand, -1.5, 1.5), 0, 2 * Math.PI);
      }
      ctx.fill();
    }
  });
}

/** Soft sprites: left half a round blob, right half a headlight cone (along u, across v). */
function fxTexture(): Texture {
  return canvasTexture(256, 128, (ctx) => {
    const img = ctx.createImageData(256, 128);
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 256; x++) {
        let a: number;
        if (x < 128) {
          const dx = (x - 63.5) / 64;
          const dy = (y - 63.5) / 64;
          const r2 = dx * dx + dy * dy;
          a = Math.max(0, Math.exp(-r2 * 4.5) - Math.exp(-4.5)) / (1 - Math.exp(-4.5));
        } else {
          const along = (x - 128) / 127;
          const across = (y - 63.5) / 64;
          const width = 0.18 + 0.82 * along;
          a = Math.exp(-((across / width) ** 2) * 3.5) * (1 - along) ** 1.6 * Math.min(1, along * 12);
        }
        const v = Math.round(255 * Math.min(1, a));
        const i = (y * 256 + x) * 4;
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
}

function glowTexture(): Texture {
  return canvasTexture(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.15, "rgba(255,255,255,0.55)");
    g.addColorStop(0.45, "rgba(255,255,255,0.12)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
}

/* -------------------------------------------------------------- buildings */

type FrontKind = "konbini" | "drug" | "shutter" | "stair" | "izakaya" | "vending" | "lobby" | "dark";
interface Front {
  x0: number;
  x1: number;
  kind: FrontKind;
}
interface Building {
  x0: number;
  x1: number;
  /** Depth from the building line, away from the street. */
  depth: number;
  floors: number;
  tint: string;
  balconies?: boolean;
  fronts?: Front[];
  tate?: Cell;
}
interface Row {
  /** z of the building line and the direction the fronts face (+1: +z). */
  z: number;
  face: 1 | -1;
  /** Share of lit windows. */
  lit: number;
  list: Building[];
}

const NEAR_ROW: Row = {
  z: NEAR.front,
  face: -1,
  lit: 0.4,
  list: [
    { x0: -48, x1: -31, depth: 10, floors: 3, tint: "#6c6a66", fronts: [{ x0: -40, x1: -35, kind: "shutter" }] },
    { x0: -31, x1: -26, depth: 9, floors: 5, tint: "#7d7466", fronts: [{ x0: -30, x1: -27.6, kind: "lobby" }] },
    { x0: -26, x1: -16.2, depth: 10, floors: 4, tint: "#8a8780", balconies: true, fronts: [{ x0: -24.5, x1: -19.5, kind: "shutter" }, { x0: -18.2, x1: -16.9, kind: "vending" }] },
    { x0: -14.2, x1: -9, depth: 12, floors: 6, tint: "#9a9284", balconies: true, fronts: [{ x0: -13.4, x1: -11.2, kind: "lobby" }, { x0: -10.6, x1: -9.5, kind: "stair" }] },
    { x0: -9, x1: -4.7, depth: 9, floors: 3, tint: "#5f6266", fronts: [{ x0: -8.5, x1: -5.1, kind: "shutter" }], tate: "tate0" },
    { x0: -4.7, x1: 3.6, depth: 11, floors: 2, tint: "#b3ada2", balconies: true, fronts: [{ x0: -4.4, x1: 3.3, kind: "konbini" }] },
    { x0: 3.6, x1: 7.4, depth: 10, floors: 5, tint: "#77726b", fronts: [{ x0: 3.85, x1: 5.0, kind: "stair" }, { x0: 5.2, x1: 7.2, kind: "izakaya" }], tate: "tate1" },
    { x0: 9.0, x1: 15, depth: 9, floors: 3, tint: "#666a6e", fronts: [{ x0: 9.4, x1: 12.1, kind: "shutter" }, { x0: 12.4, x1: 14.6, kind: "shutter" }] },
    { x0: 15, x1: 24, depth: 9, floors: 2, tint: "#4f4a45", fronts: [{ x0: 15.6, x1: 18.6, kind: "izakaya" }, { x0: 19.2, x1: 23, kind: "dark" }], tate: "tate2" },
    { x0: 24, x1: 34, depth: 12, floors: 6, tint: "#5c5d60", balconies: true },
    { x0: 34, x1: 48, depth: 10, floors: 4, tint: "#6d6a63" },
  ],
};
const NEAR_BACK: Row = {
  z: NEAR.front + 12.5,
  face: -1,
  lit: 0.3,
  list: [
    { x0: -48, x1: -30, depth: 12, floors: 8, tint: "#4a4b4f" },
    { x0: -30, x1: -15, depth: 10, floors: 6, tint: "#55524d" },
    { x0: -15, x1: -2, depth: 12, floors: 3, tint: "#4c4f55", balconies: true },
    { x0: -2, x1: 12, depth: 10, floors: 3, tint: "#5a5650" },
    { x0: 12, x1: 26, depth: 12, floors: 9, tint: "#4b4d50" },
    { x0: 26, x1: 48, depth: 10, floors: 6, tint: "#57544f" },
  ],
};
/** Corner buildings on the lane's own side of the near street, beyond the lane's lots (|x| > 12). */
const NEAR_CORNERS: Row = {
  z: NEAR.mouth,
  face: 1,
  lit: 0.35,
  list: [
    { x0: -48, x1: -30, depth: 10, floors: 4, tint: "#5e5c58" },
    { x0: -30, x1: -12, depth: 9, floors: 3, tint: "#6a675f", fronts: [{ x0: -20, x1: -16, kind: "shutter" }] },
    { x0: 12, x1: 26, depth: 9, floors: 4, tint: "#646468", balconies: true },
    { x0: 26, x1: 48, depth: 10, floors: 5, tint: "#5b5852" },
  ],
};
const FAR_ROW: Row = {
  z: FAR.front,
  face: 1,
  lit: 0.42,
  list: [
    { x0: -58, x1: -36, depth: 12, floors: 6, tint: "#5d5e62" },
    { x0: -36, x1: -22, depth: 12, floors: 8, tint: "#6d6c68", fronts: [{ x0: -34, x1: -26, kind: "dark" }] },
    { x0: -22, x1: -12, depth: 10, floors: 5, tint: "#8a857c", balconies: true, fronts: [{ x0: -20, x1: -14, kind: "shutter" }] },
    { x0: -12, x1: -5.2, depth: 10, floors: 4, tint: "#4e4944", fronts: [{ x0: -11, x1: -7.5, kind: "izakaya" }, { x0: -7.2, x1: -5.8, kind: "vending" }], tate: "tate3" },
    { x0: -5.2, x1: 5.2, depth: 13, floors: 2, tint: "#9b958a", balconies: true, fronts: [{ x0: -4.9, x1: 0.6, kind: "drug" }, { x0: 0.9, x1: 2.1, kind: "stair" }, { x0: 2.4, x1: 4.9, kind: "shutter" }] },
    { x0: 5.2, x1: 12, depth: 11, floors: 5, tint: "#6e6a64", fronts: [{ x0: 5.6, x1: 8.0, kind: "lobby" }, { x0: 8.4, x1: 11.5, kind: "shutter" }], tate: "tate2" },
    { x0: 12, x1: 24, depth: 14, floors: 9, tint: "#5a5d62", fronts: [{ x0: 13, x1: 22, kind: "dark" }] },
    { x0: 24, x1: 58, depth: 12, floors: 6, tint: "#625f5a", balconies: true },
  ],
};
const FAR_BACK: Row = {
  z: FAR.front - 14.5,
  face: 1,
  lit: 0.3,
  list: [
    { x0: -58, x1: -30, depth: 14, floors: 9, tint: "#47484c" },
    { x0: -30, x1: -10, depth: 12, floors: 12, tint: "#4f5156" },
    { x0: -10, x1: 8, depth: 14, floors: 3, tint: "#4a4a4d", balconies: true },
    { x0: 8, x1: 28, depth: 12, floors: 13, tint: "#505359" },
    { x0: 28, x1: 58, depth: 14, floors: 8, tint: "#4b4945" },
  ],
};
const FAR_CORNERS: Row = {
  z: FAR.mouth,
  face: -1,
  lit: 0.35,
  list: [
    { x0: -58, x1: -34, depth: 10, floors: 5, tint: "#5c5a56" },
    { x0: -34, x1: -12, depth: 10, floors: 4, tint: "#67645e", fronts: [{ x0: -20, x1: -15, kind: "shutter" }] },
    { x0: 12, x1: 30, depth: 10, floors: 6, tint: "#5f6064", balconies: true },
    { x0: 30, x1: 58, depth: 10, floors: 4, tint: "#5a5752" },
  ],
};

const FRONT_CELL: Record<FrontKind, Cell> = {
  konbini: "kFront",
  drug: "dFront",
  shutter: "shutter",
  stair: "stair",
  izakaya: "izakaya",
  vending: "vending",
  lobby: "lobby",
  dark: "shutter",
};
/** Brightness of each front (vertex colour on the emissive atlas). */
const FRONT_GAIN: Record<FrontKind, number> = {
  konbini: 1.15,
  drug: 1.25,
  shutter: 0.13,
  stair: 1.1,
  izakaya: 1.25,
  vending: 1.8,
  lobby: 1.0,
  dark: 0.05,
};

interface Lit {
  p: Vector3;
  color: Color;
  power: number;
  dir?: Vector3;
  cone?: number;
}
interface Glow {
  p: Vector3;
  color: number[];
  size: number;
}
interface Fx {
  x: number;
  z: number;
  /** Half extents along x and z. */
  hx: number;
  hz: number;
  color: number[];
  cone?: -1 | 1;
}

/* ---------------------------------------------------------------- vehicles */

type CarKind = "sedan" | "taxi" | "van" | "scooter";
const CAR_SCALE: Record<CarKind, Vector3> = {
  sedan: new Vector3(1, 1, 1),
  taxi: new Vector3(0.98, 1.03, 1),
  van: new Vector3(0.76, 1.18, 0.87),
  scooter: new Vector3(1, 1, 1),
};
const CAR_L = 4.5;
const CAR_W = 1.7;

/** A low-poly saloon, +x forward, on the ground; vertex colour 1 where the body is painted. */
function carGeometry(): BufferGeometry {
  const b = new Builder({ color: 3 });
  const body = { color: [1, 1, 1] };
  const glass = { color: [0.03, 0.035, 0.04] };
  const trim = { color: [0.05, 0.05, 0.05] };
  box(b, 0, 0.62, 0, CAR_L, 0.6, CAR_W, body);
  box(b, CAR_L / 2 - 0.05, 0.47, 0, 0.14, 0.28, CAR_W - 0.02, trim);
  box(b, -CAR_L / 2 + 0.05, 0.47, 0, 0.14, 0.28, CAR_W - 0.02, trim);
  // Cabin with raked screens: the top face is painted, the sides are glass.
  const cabin = new BoxGeometry(2.5, 0.52, 1.5).toNonIndexed();
  const pa = cabin.attributes.position;
  for (let i = 0; i < pa.count; i++) {
    if (pa.getY(i) > 0) pa.setX(i, pa.getX(i) > 0 ? pa.getX(i) - 0.55 : pa.getX(i) + 0.35);
  }
  cabin.computeVertexNormals();
  b.mesh(cabin, new Matrix4().makeTranslation(-0.25, 1.18, 0), (_p, n) => (n.y > 0.9 ? body : glass));
  const wheel = new CylinderGeometry(0.31, 0.31, 0.22, 12).rotateX(Math.PI / 2).toNonIndexed();
  for (const x of [1.4, -1.4]) for (const z of [0.76, -0.76]) b.mesh(wheel, new Matrix4().makeTranslation(x, 0.31, z), trim);
  return b.build();
}

/** A 原付 scooter with its rider in a rain cape, +x forward. */
function scooterGeometry(): BufferGeometry {
  const b = new Builder({ color: 3 });
  const body = { color: [1, 1, 1] };
  const dark = { color: [0.03, 0.03, 0.035] };
  const cape = { color: [0.05, 0.06, 0.08] };
  const helmet = { color: [0.55, 0.56, 0.58] };
  const wheel = new CylinderGeometry(0.24, 0.24, 0.1, 10).rotateX(Math.PI / 2).toNonIndexed();
  for (const x of [0.62, -0.6]) b.mesh(wheel, new Matrix4().makeTranslation(x, 0.24, 0), dark);
  box(b, -0.15, 0.5, 0, 1.0, 0.36, 0.38, body);
  box(b, 0.55, 0.75, 0, 0.18, 0.75, 0.4, body);
  box(b, -0.25, 0.76, 0, 0.6, 0.1, 0.3, dark);
  rod(b, new Vector3(0.6, 1.1, -0.3), new Vector3(0.6, 1.1, 0.3), 0.02, dark);
  const capsule = new CapsuleGeometry(0.5, 1, 3, 8).toNonIndexed();
  b.mesh(capsule, new Matrix4().compose(new Vector3(-0.15, 1.2, 0), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -0.2), new Vector3(0.42, 0.3, 0.5)), cape);
  b.mesh(capsule, new Matrix4().compose(new Vector3(-0.05, 1.68, 0), new Quaternion(), new Vector3(0.28, 0.14, 0.27)), helmet);
  return b.build();
}

/** Person parts share one unit capsule (height 2, radius 0.5). */
function umbrellaGeometry(): BufferGeometry {
  const pts: Vector2[] = [];
  for (let i = 0; i <= 8; i++) {
    const r = (i / 8) * 0.52;
    pts.push(new Vector2(r, 0.86 - 0.24 * (r / 0.52) ** 1.6));
  }
  const canopy = new LatheGeometry(pts, 8);
  const b = new Builder({});
  b.mesh(canopy, new Matrix4(), {});
  rod(b, new Vector3(0, 0, 0), new Vector3(0, 0.9, 0), 0.008, {}, 5);
  return b.build();
}

interface Lane {
  z: number;
  dir: 1 | -1;
  from: number;
  to: number;
  speed: [number, number];
  gap: [number, number];
  /** x of the stop line on the approach (far street only). */
  stop: number | null;
  timer: number;
  kinds: [CarKind, number][];
}
interface Car {
  active: boolean;
  lane: Lane;
  kind: CarKind;
  x: number;
  v: number;
  vmax: number;
  half: number;
  braking: boolean;
  color: Color;
}

interface Walker {
  active: boolean;
  path: Vector3[];
  seg: number;
  s: number;
  speed: number;
  phase: number;
  coat: Color;
  brolly: Color;
  height: number;
}

/* ------------------------------------------------------------------- main */

export function junctions(seed = 13): Junctions {
  const rand = mulberry(seed);
  const group = new Group();
  group.name = "junctions";
  const lights = fakeLights();
  // Every slot as set; pack() copies the live ones into the uniforms.
  const slots = fakeLights();
  const staticLights: Lit[] = [];
  const glows: Glow[] = [];
  const fx: Fx[] = [];

  const groundB = new Builder({ color: 3, aGround: 2 });
  const paintB = new Builder({ color: 3, aLocal: 4 });
  const facadeB = new Builder({ color: 3, aFac: 4, aFac2: 3 });
  const propB = new Builder({ color: 3 });
  const mirrorB = new Builder({});
  const frontB = new Builder({ color: 3 });
  const signalB = new Builder({ color: 3 });

  // ---- ground -------------------------------------------------------------
  const asphalt = rgb("#2b2c2f");
  const slabs = rgb("#5d5c59");
  const kerbStone = rgb("#77766f");
  const road = (x0: number, z0: number, x1: number, z1: number, y = 0) => flat(groundB, x0, z0, x1, z1, y, { color: asphalt, aGround: [1, 0] });
  const pavement = (x0: number, z0: number, x1: number, z1: number, y: number) => flat(groundB, x0, z0, x1, z1, y, { color: slabs, aGround: [0.55, 1] });
  /** A kerb face along x at z, facing `n` (+1: +z), from y 0 to h. */
  const kerbX = (x0: number, x1: number, z: number, n: 1 | -1, h: number) =>
    wall(groundB, new Vector3((x0 + x1) / 2, 0, z), new Vector3(0, 0, n), x1 - x0, h, [0, 0, 1, 1], { color: kerbStone, aGround: [0.6, 0] });
  const kerbZ = (z0: number, z1: number, x: number, n: 1 | -1, h: number) =>
    wall(groundB, new Vector3(x, 0, (z0 + z1) / 2), new Vector3(n, 0, 0), Math.abs(z1 - z0), h, [0, 0, 1, 1], { color: kerbStone, aGround: [0.6, 0] });

  // Far: apron at the mouth, pavements either side of it, the road, the far pavement.
  const fk = FAR.kerbH;
  road(-STREET.half, FAR.walkA, STREET.half, FAR.mouth);
  pavement(-FAR.x, FAR.walkA, -STREET.half, FAR.mouth, fk);
  pavement(STREET.half, FAR.walkA, FAR.x, FAR.mouth, fk);
  kerbX(-FAR.x, -STREET.half, FAR.walkA, -1, fk);
  kerbX(STREET.half, FAR.x, FAR.walkA, -1, fk);
  kerbZ(FAR.walkA, FAR.mouth, -STREET.half, 1, fk);
  kerbZ(FAR.walkA, FAR.mouth, STREET.half, -1, fk);
  road(-FAR.x, FAR.walkB, FAR.x, FAR.walkA);
  pavement(-FAR.x, FAR.front, FAR.x, FAR.walkB, fk);
  kerbX(-FAR.x, FAR.x, FAR.walkB, 1, fk);
  // Dark ground behind and between the rows (seen down alleys).
  flat(groundB, -FAR.x, FAR.front - 32, FAR.x, FAR.front, fk, { color: rgb("#1d1d1f"), aGround: [0.4, 0] });
  // Near: a pavement-less street, then dark ground under and behind the row.
  road(-NEAR.x, NEAR.mouth, NEAR.x, NEAR.front);
  flat(groundB, -NEAR.x, NEAR.front, NEAR.x, NEAR.front + 28, 0.02, { color: rgb("#1d1d1f"), aGround: [0.4, 0] });
  // A low step along the near building line.
  wall(groundB, new Vector3(0, 0, NEAR.front), new Vector3(0, 0, -1), NEAR.x * 2, 0.02, [0, 0, 1, 1], { color: kerbStone, aGround: [0.6, 0] });

  // ---- markings -------------------------------------------------------------
  const white = rgb("#ffffff");
  /** A painted rectangle: centre, size along its own x (w) and z (l), yaw. */
  const mark = (cx: number, cz: number, w: number, l: number, y = 0.003, ry = 0, color = white) => {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    const corner = (lx: number, lz: number) => new Vector3(cx + lx * c + lz * s, y, cz - lx * s + lz * c);
    const hw = w / 2;
    const hl = l / 2;
    const loc = (lx: number, lz: number) => ({ color, aLocal: [lx, lz, hw, hl] });
    paintB.quad([corner(-hw, hl), corner(hw, hl), corner(hw, -hl), corner(-hw, -hl)], [0, 0, 1, 1], [loc(-hw, hl), loc(hw, hl), loc(hw, -hl), loc(-hw, -hl)]);
  };
  /** A line along x from x0 to x1 at z. */
  const lineX = (x0: number, x1: number, z: number, w = 0.15) => mark((x0 + x1) / 2, z, x1 - x0, w);
  // Far: zebra (bars 0.45 m, gaps 0.45 m, long along the road), stop lines, centre and edge lines.
  const zebraZ0 = FAR.walkB + 0.35;
  const zebraZ1 = FAR.walkA - 0.35;
  const bars = Math.floor((zebraZ1 - zebraZ0 + 0.45) / 0.9);
  const zOff = (zebraZ1 - zebraZ0 - (bars * 0.9 - 0.45)) / 2;
  for (let i = 0; i < bars; i++) mark((ZEBRA.x0 + ZEBRA.x1) / 2, zebraZ0 + zOff + 0.225 + i * 0.9, ZEBRA.x1 - ZEBRA.x0, 0.45);
  // Traffic keeps left: westbound (-x) in the lane nearer the mouth, eastbound beyond the centre line.
  mark(STOP_FAR.east, (FAR.walkA + FAR.centre) / 2 - 0.05, 0.45, FAR.walkA - FAR.centre - 0.3);
  mark(STOP_FAR.west, (FAR.walkB + FAR.centre) / 2 + 0.05, 0.45, FAR.centre - FAR.walkB - 0.3);
  lineX(-FAR.x, STOP_FAR.west - 0.3, FAR.centre);
  lineX(STOP_FAR.east + 0.3, FAR.x, FAR.centre);
  for (const z of [FAR.walkA - 0.3, FAR.walkB + 0.3]) {
    lineX(-FAR.x, ZEBRA.x0 - 0.6, z);
    lineX(ZEBRA.x1 + 0.6, FAR.x, z);
  }
  // ◇ crossing-ahead diamonds, 16 m and 30 m before the zebra in each lane.
  const diamond = (cx: number, cz: number) => {
    const w = 1.5;
    const l = 4.2;
    const side = Math.hypot(w / 2, l / 2);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      // Each stroke runs from a tip along x (±l/2) to a tip along z (±w/2);
      // a mark's own x axis maps to (cos ry, -sin ry).
      const dx = (-sx * l) / 2;
      const dz = (sz * w) / 2;
      mark(cx + (sx * l) / 4, cz + (sz * w) / 4, side + 0.15, 0.15, 0.003, Math.atan2(-dz, dx));
    }
  };
  for (const d of [16, 30]) {
    diamond(STOP_FAR.east + d, (FAR.walkA + FAR.centre) / 2);
    diamond(STOP_FAR.west - d, (FAR.walkB + FAR.centre) / 2);
  }
  // Near: edge lines (broken at the lane mouth) and a green 路側帯 strip along the far side.
  lineX(-NEAR.x, -STREET.half - 0.4, NEAR.mouth + 0.4);
  lineX(STREET.half + 0.4, NEAR.x, NEAR.mouth + 0.4);
  lineX(-NEAR.x, NEAR.x, NEAR.front - 0.9);
  for (let x = -NEAR.x; x < NEAR.x; x += 6.2) mark(x + 3, NEAR.front - 0.45, 6.0, 0.7, 0.0028, 0, rgb("#2f7a4a", 0.75));

  // ---- buildings --------------------------------------------------------------
  const roofC = rgb("#1b1c1e");
  const buildRow = (row: Row) => {
    for (const bd of row.list) {
      const w = bd.x1 - bd.x0;
      const h = GROUND_FLOOR + bd.floors * FLOOR + 0.6;
      const zf = row.z;
      const zb = row.z - row.face * bd.depth;
      const cz = (zf + zb) / 2;
      const col = rgb(bd.tint, 0.55 + 0.25 * rand());
      const s = rand() * 50;
      const top = GROUND_FLOOR + bd.floors * FLOOR;
      const base = row.z < 0 ? fk : 0;
      const face = (c: Vector3, n: Vector3, fw: number, windows: number, lit: number) => {
        const r = new Vector3().crossVectors(UP, n).multiplyScalar(fw / 2);
        const bl = c.clone().sub(r);
        const br = c.clone().add(r);
        const tl = bl.clone().setY(base + h);
        const tr = br.clone().setY(base + h);
        const a = (u: number, v: number) => ({ color: col, aFac: [u, v, s, windows], aFac2: [fw, top, lit] });
        facadeB.quad([bl, br, tr, tl], [0, 0, 1, 1], [a(0, 0), a(fw, 0), a(fw, h), a(0, h)]);
      };
      const nf = new Vector3(0, 0, row.face);
      face(new Vector3((bd.x0 + bd.x1) / 2, base, zf), nf, w, 1, row.lit);
      face(new Vector3((bd.x0 + bd.x1) / 2, base, zb), nf.clone().negate(), w, 0, 0);
      face(new Vector3(bd.x0, base, cz), new Vector3(-1, 0, 0), bd.depth, 1, row.lit * 0.35);
      face(new Vector3(bd.x1, base, cz), new Vector3(1, 0, 0), bd.depth, 1, row.lit * 0.35);
      flat(facadeB, bd.x0, Math.min(zf, zb), bd.x1, Math.max(zf, zb), base + h, { color: roofC });
      // Parapet lip and rooftop clutter for the silhouette.
      box(facadeB, (bd.x0 + bd.x1) / 2, base + h + 0.45, zf - row.face * 0.1, w, 0.9, 0.2, { color: col });
      if (rand() < 0.6) {
        const tx = range(rand, bd.x0 + 1.5, bd.x1 - 1.5);
        const tz = cz + range(rand, -1, 1);
        box(facadeB, tx, base + h + 1.0, tz, 2.0, 2.0, 2.0, { color: rgb("#8c8f93", 0.4) });
        box(facadeB, tx, base + h + 2.4, tz, 1.6, 0.8, 1.6, { color: rgb("#9aa0a5", 0.4) });
      }
      if (rand() < 0.5) box(facadeB, range(rand, bd.x0 + 1, bd.x1 - 1), base + h + 0.4, cz + range(rand, -2, 2), 1.2, 0.8, 0.7, { color: rgb("#6e7073", 0.5) });
      if (bd.floors >= 5 && rand() < 0.5) {
        const px = range(rand, bd.x0 + 2, bd.x1 - 2);
        box(facadeB, px, base + h + 1.3, cz, Math.min(5, w * 0.4), 2.6, Math.min(5, bd.depth * 0.5), { color: col });
      }
      // Balconies: a slab and a frosted panel per floor.
      if (bd.balconies) {
        for (let f = 1; f <= bd.floors; f++) {
          const y = base + GROUND_FLOOR + (f - 1) * FLOOR;
          const zc = zf + row.face * 0.45;
          box(facadeB, (bd.x0 + bd.x1) / 2, y, zc, w - 0.3, 0.14, 0.9, { color: col });
          box(facadeB, (bd.x0 + bd.x1) / 2, y + 0.55, zf + row.face * 0.88, w - 0.3, 0.95, 0.05, { color: rgb("#a9adb0", 0.5) });
        }
      }
      // Ground-floor fronts and their light.
      const fz = zf + row.face * 0.03;
      for (const f of bd.fronts ?? []) {
        const fw = f.x1 - f.x0;
        const cx = (f.x0 + f.x1) / 2;
        const gain = FRONT_GAIN[f.kind] * (f.kind === "shutter" ? 0.7 + 0.6 * rand() : 1);
        const tint = f.kind === "dark" ? [gain * 0.6, gain * 0.7, gain] : [gain, gain, gain];
        const fh = f.kind === "vending" ? 1.83 : f.kind === "konbini" || f.kind === "drug" ? 2.6 : 2.5;
        if (f.kind === "stair") {
          // The stair core: lit glass blocks up every floor.
          for (let k = 0; k <= bd.floors; k++) {
            const y = base + (k === 0 ? 0.1 : GROUND_FLOOR + (k - 1) * FLOOR + 0.5);
            wall(frontB, new Vector3(cx, y, fz), nf, fw, k === 0 ? 2.6 : 2.0, cellUV("stair"), { color: [1.0, 1.05, 1.0].map((v) => v * (0.8 + 0.3 * rand())) });
          }
          staticLights.push({ p: new Vector3(cx, base + 2.2, zf + row.face * 0.6), color: new Color("#d8f0e8"), power: 3 });
          continue;
        }
        wall(frontB, new Vector3(cx, base + (f.kind === "vending" ? 0.05 : 0.08), fz + (f.kind === "vending" ? row.face * 0.7 : 0)), nf, fw, fh, cellUV(FRONT_CELL[f.kind]), { color: tint });
        if (f.kind === "vending") {
          box(propB, cx, base + 0.95, zf + row.face * 0.36, fw + 0.06, 1.9, 0.7, { color: rgb("#c9cdd1", 0.6) });
          staticLights.push({ p: new Vector3(cx, base + 1.2, zf + row.face * 1.4), color: new Color("#e8f0ff"), power: 2.2 });
          fx.push({ x: cx, z: zf + row.face * 1.8, hx: 1.2, hz: 1.0, color: [0.14, 0.15, 0.17] });
        }
        if (f.kind === "konbini" || f.kind === "drug") {
          const fasciaCell: Cell = f.kind === "konbini" ? "kFascia" : "dFascia";
          wall(frontB, new Vector3(cx, base + 2.75, fz + row.face * 0.05), nf, fw + 0.2, 0.95, cellUV(fasciaCell), { color: [2.4, 2.4, 2.4] });
          // Canopy edge over the doors and the light it throws on the road.
          box(propB, cx, base + 2.68, zf + row.face * 0.45, fw + 0.2, 0.08, 0.9, { color: rgb("#d8dbe0", 0.6) });
          const tone = f.kind === "konbini" ? new Color("#e6efff") : new Color("#fff2dc");
          for (const s2 of [-0.28, 0.28]) {
            staticLights.push({ p: new Vector3(cx + s2 * fw, base + 1.4, zf + row.face * 0.7), color: tone, power: f.kind === "konbini" ? 9 : 7 });
          }
          const k = f.kind === "konbini" ? 0.5 : 0.38;
          fx.push({ x: cx, z: zf + row.face * 2.5, hx: fw * 0.7, hz: 2.8, color: [tone.r * k, tone.g * k, tone.b * k] });
          // Reflection of the lit front, stretched toward the lane.
          for (const s2 of [-0.32, 0, 0.32]) {
            fx.push({ x: cx + s2 * fw, z: zf + row.face * 3.6, hx: 0.55, hz: 3.2, color: [tone.r * 0.32, tone.g * 0.32, tone.b * 0.34] });
          }
          for (const s2 of [-0.35, 0, 0.35]) glows.push({ p: new Vector3(cx + s2 * fw, base + 2.8, fz + row.face * 0.2), color: [tone.r * 0.25, tone.g * 0.25, tone.b * 0.28], size: 3.2 });
        }
        if (f.kind === "izakaya") {
          staticLights.push({ p: new Vector3(cx, base + 1.6, zf + row.face * 0.8), color: new Color("#ffb46a"), power: 3.2 });
          fx.push({ x: cx, z: zf + row.face * 2.2, hx: fw * 0.6, hz: 1.8, color: [0.22, 0.12, 0.05] });
          // A red paper lantern by the door.
          const lx = f.x0 + 0.25;
          wall(frontB, new Vector3(lx, base + 1.7, zf + row.face * 0.3), nf, 0.32, 0.5, cellUV("white"), { color: [2.2, 0.35, 0.12] });
          glows.push({ p: new Vector3(lx, base + 1.95, zf + row.face * 0.35), color: [0.9, 0.18, 0.05], size: 1.3 });
        }
        if (f.kind === "lobby") staticLights.push({ p: new Vector3(cx, base + 2.0, zf + row.face * 0.6), color: new Color("#ffe2b8"), power: 2.0 });
      }
      // A vertical sign flat on the facade, between the first and second floor windows.
      if (bd.tate) {
        const tx = bd.x1 - 0.7;
        wall(frontB, new Vector3(tx, base + GROUND_FLOOR + 0.2, zf + row.face * 0.12), nf, 0.62, 2.5, cellUV(bd.tate), { color: [1.6, 1.6, 1.6] });
        box(propB, tx, base + GROUND_FLOOR + 1.45, zf + row.face * 0.06, 0.7, 2.6, 0.1, { color: rgb("#202224") });
        glows.push({ p: new Vector3(tx, base + GROUND_FLOOR + 1.45, zf + row.face * 0.3), color: [0.18, 0.16, 0.14], size: 2.4 });
      }
    }
  };
  for (const row of [NEAR_ROW, NEAR_BACK, NEAR_CORNERS, FAR_ROW, FAR_BACK, FAR_CORNERS]) buildRow(row);

  // ---- street furniture ---------------------------------------------------------
  const pipeWhite = { color: rgb("#d9dbd8", 0.8) };
  const poleGrey = { color: rgb("#7a7d80", 0.7) };
  const dark = { color: rgb("#16171a") };
  const orange = { color: rgb("#e0591a") };
  /** White guard pipes along x at z, height above ground y, skipping gaps. */
  const guardPipe = (x0: number, x1: number, z: number, y: number) => {
    const n = Math.max(1, Math.round((x1 - x0) / 2));
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n;
      rod(propB, new Vector3(x, y, z), new Vector3(x, y + 0.82, z), 0.03, pipeWhite, 6);
    }
    for (const h of [0.45, 0.8]) rod(propB, new Vector3(x0, y + h, z), new Vector3(x1, y + h, z), 0.024, pipeWhite, 6);
  };
  guardPipe(-FAR.x + 2, ZEBRA.x0 - 0.8, FAR.walkB - 0.25, fk);
  guardPipe(ZEBRA.x1 + 0.8, FAR.x - 2, FAR.walkB - 0.25, fk);
  guardPipe(-FAR.x + 2, -STREET.half - 0.6, FAR.walkA + 0.25, fk);
  guardPipe(STREET.half + 0.6, FAR.x - 2, FAR.walkA + 0.25, fk);
  guardPipe(-31, -26.5, NEAR.front - 0.2, 0);
  guardPipe(9.2, 14.8, NEAR.front - 0.2, 0);

  /** A street lamp: pole, an arm reaching over the road, a flat LED head. */
  const lamp = (x: number, z: number, toward: 1 | -1, y0 = 0) => {
    const H = 6.6;
    const reach = 1.5;
    const head = new Vector3(x, y0 + H - 0.1, z + toward * reach);
    rod(propB, new Vector3(x, y0, z), new Vector3(x, y0 + H, z), 0.07, poleGrey);
    rod(propB, new Vector3(x, y0 + H - 0.2, z), new Vector3(x, y0 + H, z + toward * (reach + 0.15)), 0.04, poleGrey);
    box(propB, head.x, head.y + 0.06, head.z, 0.32, 0.1, 0.62, poleGrey);
    // The LED lens, facing down.
    frontB.quad([new Vector3(x - 0.13, head.y, head.z - 0.26), new Vector3(x + 0.13, head.y, head.z - 0.26), new Vector3(x + 0.13, head.y, head.z + 0.26), new Vector3(x - 0.13, head.y, head.z + 0.26)], cellUV("white"), { color: [5, 5, 4.7] });
    const c = new Color("#f2f1ea");
    staticLights.push({ p: head.clone().setY(head.y - 0.1), color: c, power: 22, dir: new Vector3(0, -1, 0), cone: 0.05 });
    glows.push({ p: head.clone().setY(head.y - 0.12), color: [0.9, 0.88, 0.82], size: 1.6 });
    glows.push({ p: head.clone().setY(head.y - 0.2), color: [0.12, 0.12, 0.11], size: 5.0 });
    fx.push({ x: head.x, z: head.z, hx: 3.0, hz: 3.0, color: [0.11, 0.105, 0.1] });
    const toLane = z > 0 ? -1 : 1;
    fx.push({ x: head.x, z: head.z + toLane * 5.2, hx: 0.28, hz: 5.0, color: [0.4, 0.39, 0.36] });
  };
  lamp(-7.2, NEAR.front - 0.35, -1);
  lamp(12.6, NEAR.front - 0.35, -1);
  lamp(-22, NEAR.mouth + 0.3, 1);
  lamp(-8.5, FAR.walkB - 0.6, 1, fk);
  lamp(9.5, FAR.walkB - 0.6, 1, fk);
  lamp(-24, FAR.walkA + 0.6, -1, fk);
  lamp(26, FAR.walkA + 0.6, -1, fk);

  // Zelkova trunks sit between the guard rail and footpath, or in the gap
  // between the near shops. Forks lean over the road above vehicle height.
  const trees = mulberry(seed + 37);
  const bark = { color: rgb("#392f2b") };
  function zelkova(x: number, z: number, y: number, toward: number, height: number): void {
    const fork = new Vector3(x, y + 4.6, z + toward * 0.16);
    rod(propB, new Vector3(x, y, z), fork, 0.2, bark);
    for (let i = -3; i <= 3; i++) {
      const spread = i / 3;
      const rise = (height - fork.y - 1.3) * (1 - 0.32 * spread ** 2);
      const elbow = fork.clone().add(new Vector3(spread * 1.8, rise * range(trees, 0.38, 0.65), toward * range(trees, 0.55, 1.7)));
      rod(propB, fork, elbow, 0.105, bark, 6);
      for (const side of [-1, 0, 1]) {
        const tip = new Vector3(x + spread * 3.6 + side, fork.y + rise + range(trees, -1, 0.6), z + toward * range(trees, 1.2, 3.5));
        rod(propB, elbow, tip, 0.045, bark, 5);
        for (const yaw of [-0.75, 0.75]) {
          const angle = yaw + range(trees, -0.4, 0.4);
          const size = range(trees, 2.6, 4.1);
          const base = tip.clone().setY(tip.y - size * 0.44);
          const light = range(trees, 0.42, 0.88);
          wall(frontB, base, new Vector3(Math.sin(angle), 0, Math.cos(angle)), size, size * 0.88, cellUV("foliage"), { color: [light, light, light] });
        }
      }
    }
  }
  zelkova(-5.4, FAR.walkB - 0.5, fk, 1, 15);
  zelkova(6.4, FAR.walkB - 0.5, fk, 1, 13.5);
  zelkova(5.1, NEAR.front - 0.65, 0, -1, 15.5);

  /** A double カーブミラー on an orange pole, its mirrors turned ±yaw about `face`. */
  const convex = new CircleGeometry(0.4, 20);
  {
    const p = convex.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, 0.08 * (1 - (p.getX(i) ** 2 + p.getY(i) ** 2) / 0.16));
    convex.computeVertexNormals();
  }
  const ring = new CylinderGeometry(0.44, 0.44, 0.07, 20, 1, false).rotateX(Math.PI / 2);
  const curveMirror = (x: number, z: number, face: 1 | -1, y0: number) => {
    rod(propB, new Vector3(x, y0, z), new Vector3(x, y0 + 2.95, z), 0.038, orange);
    rod(propB, new Vector3(x - 0.55, y0 + 2.5, z), new Vector3(x + 0.55, y0 + 2.5, z), 0.025, orange);
    for (const side of [-1, 1]) {
      const yaw = (face > 0 ? 0 : Math.PI) + side * 0.42;
      const at = new Vector3(x + side * 0.55, y0 + 2.5, z + face * 0.06);
      const q = new Quaternion().setFromAxisAngle(UP, yaw);
      propB.mesh(ring, new Matrix4().compose(at, q, new Vector3(1, 1, 1)), orange);
      mirrorB.mesh(convex, new Matrix4().compose(at.clone().add(new Vector3(0, 0, 0.036).applyQuaternion(q)), q, new Vector3(1, 1, 1)), {});
    }
    // The yellow-and-black band near the foot.
    rod(propB, new Vector3(x, y0 + 0.4, z), new Vector3(x, y0 + 1.0, z), 0.042, { color: rgb("#d9b21a", 0.8) });
  };
  curveMirror(3.95, NEAR.front - 0.25, -1, 0);
  curveMirror(-3.6, FAR.walkB - 0.55, 1, fk);

  // ---- signals ------------------------------------------------------------------
  interface SignalLamp {
    start: number;
    color: Color;
    on: (s: Signals) => boolean;
    gain: number;
    /** Faces the lane's far end (+z): its reflection streaks toward the player. */
    toward: boolean;
  }
  const lamps: SignalLamp[] = [];
  /** A horizontal car signal head facing `n`: 青 (left), 黄, 赤 (right) as seen by traffic. */
  const carHead = (c: Vector3, n: Vector3, which: "cross" | "lane") => {
    const right = new Vector3().crossVectors(UP, n);
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), n);
    propB.mesh(UNIT_BOX, new Matrix4().compose(c, q, new Vector3(1.25, 0.42, 0.22)), dark);
    propB.mesh(UNIT_BOX, new Matrix4().compose(c.clone().addScaledVector(n, -0.14), q, new Vector3(1.4, 0.56, 0.04)), dark);
    const colours: [string, Lamp][] = [["#00d4a8", "g"], ["#ffa21a", "y"], ["#ff2a14", "r"]];
    colours.forEach(([hex, lamp], i) => {
      // `right` is the right of someone facing the head: 青 goes on their left.
      const p = c.clone().addScaledVector(right, (i - 1) * 0.4).addScaledVector(n, 0.115).setY(c.y - 0.15);
      lamps.push({ start: signalB.count, color: new Color(hex), on: (s) => s[which] === lamp, gain: 7, toward: n.z > 0.5 });
      wall(signalB, p, n, 0.3, 0.3, cellUV("lens"), { color: [0.02, 0.02, 0.02] });
    });
  };
  /** A pedestrian head: red standing figure over green walking figure. */
  const pedHead = (c: Vector3, n: Vector3) => {
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), n);
    propB.mesh(UNIT_BOX, new Matrix4().compose(c.clone().setY(c.y + 0.35), q, new Vector3(0.36, 0.74, 0.2)), dark);
    const base = c.clone().addScaledVector(n, 0.105);
    lamps.push({ start: signalB.count, color: new Color("#ff2a14"), on: (s) => s.walk === "r", gain: 5, toward: n.z > 0.5 });
    wall(signalB, base.clone().setY(c.y + 0.38), n, 0.28, 0.32, cellUV("pedRed"), { color: [0.02, 0.02, 0.02] });
    lamps.push({ start: signalB.count, color: new Color("#18d6a0"), on: (s) => s.walk === "g", gain: 5, toward: n.z > 0.5 });
    wall(signalB, base.clone().setY(c.y + 0.02), n, 0.28, 0.32, cellUV("pedGreen"), { color: [0.02, 0.02, 0.02] });
  };
  // Pole A on the far pavement east of the zebra; pole B at the lane mouth's west corner.
  const poleA = new Vector3(3.1, fk, FAR.walkB - 0.4);
  const poleB = new Vector3(-3.35, fk, FAR.walkA + 0.4);
  rod(propB, poleA, poleA.clone().setY(fk + 5.3), 0.085, poleGrey);
  rod(propB, poleB, poleB.clone().setY(fk + 5.3), 0.085, poleGrey);
  rod(propB, poleA.clone().setY(fk + 5.1), new Vector3(poleA.x, fk + 5.1, FAR.centre - 1.6), 0.06, poleGrey);
  rod(propB, poleB.clone().setY(fk + 5.1), new Vector3(poleB.x, fk + 5.1, FAR.centre + 1.6), 0.06, poleGrey);
  const laneHeadAt = new Vector3(poleA.x - 0.9, fk + 4.6, poleA.z + 0.12);
  rod(propB, poleA.clone().setY(fk + 4.6), laneHeadAt.clone().setX(laneHeadAt.x + 0.6), 0.04, poleGrey);
  carHead(laneHeadAt, new Vector3(0, 0, 1), "lane");
  carHead(new Vector3(poleA.x - 0.3, fk + 5.1, FAR.centre - 1.7), new Vector3(-1, 0, 0), "cross");
  carHead(new Vector3(poleB.x + 0.3, fk + 5.1, FAR.centre + 1.7), new Vector3(1, 0, 0), "cross");
  pedHead(new Vector3(poleA.x, fk + 2.3, poleA.z + 0.1), new Vector3(0, 0, 1));
  pedHead(new Vector3(poleB.x, fk + 2.3, poleB.z - 0.1), new Vector3(0, 0, -1));
  // The 止まれ sign (inverted red triangle) on pole B, for the lane.
  {
    const tri = new BufferGeometry().setFromPoints([new Vector3(-0.4, 0.35, 0), new Vector3(0, -0.35, 0), new Vector3(0.4, 0.35, 0)]);
    tri.setAttribute("normal", new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    propB.mesh(tri, new Matrix4().makeTranslation(poleB.x, fk + 2.0, poleB.z + 0.1), { color: rgb("#b5141a", 0.9) });
  }

  // ---- materials and static meshes ---------------------------------------------
  const add = (m: Mesh | Points | InstancedMesh, name: string, order = 0) => {
    m.name = name;
    m.renderOrder = order;
    group.add(m);
    return m;
  };
  const groundMat = fakeLit(new MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0, envMapIntensity: 1.2 }), lights, "ground");
  add(new Mesh(groundB.build(), groundMat), "junction-ground");
  add(new Mesh(paintB.build(), markingMaterial(lights)), "junction-paint", 1);
  const facadeMat = fakeLit(new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 }), lights, "facade");
  add(new Mesh(facadeB.build(), facadeMat), "junction-buildings");
  const propMat = fakeLit(new MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35 }), lights, "none");
  add(new Mesh(propB.build(), propMat), "junction-props");
  add(new Mesh(mirrorB.build(), new MeshStandardMaterial({ color: "#dfe3e8", metalness: 1, roughness: 0.04, envMapIntensity: 1.4 })), "junction-mirrors");

  const atlas = canvasTexture(AW, AH, (ctx) => drawAtlas(ctx, mulberry(seed + 1)));
  const frontMat = new MeshBasicMaterial({ map: atlas, vertexColors: true, side: DoubleSide, alphaTest: 0.36 });
  add(new Mesh(frontB.build(), frontMat), "junction-fronts");
  const signalGeo = signalB.build();
  const signalColor = signalGeo.attributes.color as BufferAttribute;
  signalColor.setUsage(DynamicDrawUsage);
  add(new Mesh(signalGeo, new MeshBasicMaterial({ map: atlas, vertexColors: true })), "junction-signals");

  // ---- glow points (static + per-frame) -------------------------------------------
  const MAX_GLOW = glows.length + 6 + 12 * 6;
  const glowPos = new Float32Array(MAX_GLOW * 3);
  const glowCol = new Float32Array(MAX_GLOW * 3);
  const glowSize = new Float32Array(MAX_GLOW);
  glows.forEach((g, i) => {
    glowPos.set([g.p.x, g.p.y, g.p.z], i * 3);
    glowCol.set(g.color, i * 3);
    glowSize[i] = g.size;
  });
  const glowGeo = new BufferGeometry();
  glowGeo.setAttribute("position", new BufferAttribute(glowPos, 3).setUsage(DynamicDrawUsage));
  glowGeo.setAttribute("color", new BufferAttribute(glowCol, 3).setUsage(DynamicDrawUsage));
  glowGeo.setAttribute("aSize", new BufferAttribute(glowSize, 1).setUsage(DynamicDrawUsage));
  const glowMat = new PointsMaterial({ map: glowTexture(), vertexColors: true, size: 1, sizeAttenuation: true, transparent: true, depthWrite: false, blending: AdditiveBlending });
  glowMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aSize;")
      .replace("gl_PointSize = size;", "gl_PointSize = size * aSize;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <fog_fragment>", FOG_FADE);
  };
  glowMat.customProgramCacheKey = () => "junction-glow";
  const glowPoints = new Points(glowGeo, glowMat);
  glowPoints.frustumCulled = false;
  add(glowPoints, "junction-glows", 3);

  // ---- road light FX (static + per-frame) --------------------------------------------
  const MAX_FX = fx.length + 4 + 16 * 6;
  const fxPos = new Float32Array(MAX_FX * 12);
  const fxUv = new Float32Array(MAX_FX * 8);
  const fxCol = new Float32Array(MAX_FX * 12);
  const fxIndex: number[] = [];
  for (let i = 0; i < MAX_FX; i++) fxIndex.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  const fxGeo = new BufferGeometry();
  fxGeo.setAttribute("position", new BufferAttribute(fxPos, 3).setUsage(DynamicDrawUsage));
  fxGeo.setAttribute("uv", new BufferAttribute(fxUv, 2));
  fxGeo.setAttribute("color", new BufferAttribute(fxCol, 3).setUsage(DynamicDrawUsage));
  fxGeo.setIndex(fxIndex);
  const groundAt = (x: number, z: number) => {
    if (z < FAR.mouth + 1) {
      if (z > FAR.walkA) return Math.abs(x) > STREET.half ? fk : 0;
      if (z < FAR.walkB) return fk;
    }
    return 0;
  };
  let fxCount = 0;
  /** One road-light quad; `cone` 1 or -1 for a beam along +x or -x, else 0.
   * Written element by element: it runs for every car lamp every frame. */
  const writeQuad = (x: number, z: number, hx: number, hz: number, r: number, g: number, b: number, cone: number) => {
    const i = fxCount++;
    const y = groundAt(x, z) + 0.012;
    // Corners: (-x,+z), (+x,+z), (+x,-z), (-x,-z), wound to face up.
    const o = i * 12;
    fxPos[o] = x - hx;
    fxPos[o + 1] = y;
    fxPos[o + 2] = z + hz;
    fxPos[o + 3] = x + hx;
    fxPos[o + 4] = y;
    fxPos[o + 5] = z + hz;
    fxPos[o + 6] = x + hx;
    fxPos[o + 7] = y;
    fxPos[o + 8] = z - hz;
    fxPos[o + 9] = x - hx;
    fxPos[o + 10] = y;
    fxPos[o + 11] = z - hz;
    // u runs along a beam (0.5 at the car, 1 at the far end), v across it.
    const u0 = cone > 0 ? 0.5 : cone < 0 ? 1 : 0;
    const u1 = cone > 0 ? 1 : 0.5;
    const u3 = cone > 0 ? 0.5 : cone < 0 ? 1 : 0;
    const t = i * 8;
    fxUv[t] = u0;
    fxUv[t + 1] = 1;
    fxUv[t + 2] = u1;
    fxUv[t + 3] = 1;
    fxUv[t + 4] = u1;
    fxUv[t + 5] = 0;
    fxUv[t + 6] = u3;
    fxUv[t + 7] = 0;
    for (let k = 0; k < 4; k++) {
      fxCol[o + k * 3] = r;
      fxCol[o + k * 3 + 1] = g;
      fxCol[o + k * 3 + 2] = b;
    }
  };
  const writeFx = (f: Fx) => writeQuad(f.x, f.z, f.hx, f.hz, f.color[0], f.color[1], f.color[2], f.cone ?? 0);
  for (const f of fx) writeFx(f);
  const STATIC_FX = fxCount;
  const fxMat = new MeshBasicMaterial({
    map: fxTexture(),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  fxMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <fog_fragment>", FOG_FADE);
  };
  fxMat.customProgramCacheKey = () => "junction-fx";
  const fxMesh = new Mesh(fxGeo, fxMat);
  fxMesh.frustumCulled = false;
  add(fxMesh, "junction-roadlight", 2);

  // ---- fake lights: static slots first ------------------------------------------------
  const setLight = (i: number, l: Lit | null) => {
    const pos = slots.jlPos.value[i];
    if (!l) {
      pos.w = 0;
      return;
    }
    pos.set(l.p.x, l.p.y, l.p.z, l.power);
    slots.jlCol.value[i].set(l.color.r, l.color.g, l.color.b, 0);
    if (l.dir) slots.jlDir.value[i].set(l.dir.x, l.dir.y, l.dir.z, l.cone ?? 0.5);
    else slots.jlDir.value[i].set(0, 0, 0, -2);
  };
  // Pack the lit slots, in slot order, into the uniforms. Past `range` from
  // the eye a light is dropped; over `count`, the farthest go. The shader
  // already ignores dark slots and lights more than 40 m from a fragment.
  let budgetCount = JL_MAX;
  let budgetRange = Number.POSITIVE_INFINITY;
  const candidates: number[] = [];
  const candidateD: number[] = Array.from({ length: JL_MAX }, () => 0);
  const keep: boolean[] = Array.from({ length: JL_MAX }, () => false);
  const byDistance = (a: number, b: number) => candidateD[a] - candidateD[b] || a - b;
  const pack = (eye?: Vector3) => {
    candidates.length = 0;
    const r2 = budgetRange * budgetRange;
    for (let i = 0; i < JL_MAX; i++) {
      keep[i] = false;
      const p = slots.jlPos.value[i];
      if (p.w <= 0) continue;
      const d = eye ? (p.x - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.z - eye.z) ** 2 : 0;
      if (d > r2) continue;
      candidateD[i] = d;
      candidates.push(i);
    }
    if (candidates.length > budgetCount) {
      candidates.sort(byDistance);
      candidates.length = budgetCount;
    }
    for (const i of candidates) keep[i] = true;
    let n = 0;
    for (let i = 0; i < JL_MAX; i++) {
      if (!keep[i]) continue;
      lights.jlPos.value[n].copy(slots.jlPos.value[i]);
      lights.jlCol.value[n].copy(slots.jlCol.value[i]);
      lights.jlDir.value[n].copy(slots.jlDir.value[i]);
      n++;
    }
    lights.jlCount.value = n;
  };
  const DYN_SLOTS = 6;
  const staticSlots = Math.min(staticLights.length, JL_MAX - DYN_SLOTS - 1);
  // Keep the strongest if there are too many.
  staticLights.sort((a, b) => b.power - a.power);
  for (let i = 0; i < staticSlots; i++) setLight(i, staticLights[i]);
  const signalSlot = staticSlots;
  const carSlot0 = staticSlots + 1;

  // ---- traffic ------------------------------------------------------------------------
  const MAX_CARS = 12;
  const MAX_SCOOTERS = 5;
  const carMat = fakeLit(new MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.45, envMapIntensity: 1.3 }), lights, "none");
  const carMesh = new InstancedMesh(carGeometry(), carMat, MAX_CARS);
  const scootMesh = new InstancedMesh(scooterGeometry(), carMat, MAX_SCOOTERS);
  const lampMesh = new InstancedMesh(UNIT_BOX, new MeshBasicMaterial({ color: "#ffffff" }), (MAX_CARS + MAX_SCOOTERS) * 5);
  for (const m of [carMesh, scootMesh, lampMesh]) {
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(DynamicDrawUsage);
  }
  const ZERO = new Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < MAX_CARS; i++) carMesh.setMatrixAt(i, ZERO);
  for (let i = 0; i < MAX_SCOOTERS; i++) scootMesh.setMatrixAt(i, ZERO);
  for (let i = 0; i < lampMesh.count; i++) {
    lampMesh.setMatrixAt(i, ZERO);
    lampMesh.setColorAt(i, new Color(0, 0, 0));
  }
  carMesh.setColorAt(0, new Color(1, 1, 1));
  scootMesh.setColorAt(0, new Color(1, 1, 1));
  add(carMesh, "junction-cars");
  add(scootMesh, "junction-scooters");
  add(lampMesh, "junction-carlamps");

  const lanes: Lane[] = [
    { z: (FAR.walkA + FAR.centre) / 2, dir: -1, from: FAR.x + 4, to: -FAR.x - 4, speed: [8.5, 11.5], gap: [5, 16], stop: STOP_FAR.east + 0.3, timer: 2, kinds: [["sedan", 4], ["taxi", 3], ["van", 2], ["scooter", 2]] },
    { z: (FAR.walkB + FAR.centre) / 2, dir: 1, from: -FAR.x - 4, to: FAR.x + 4, speed: [8.5, 11.5], gap: [5, 16], stop: STOP_FAR.west - 0.3, timer: 6, kinds: [["sedan", 4], ["taxi", 3], ["van", 2], ["scooter", 2]] },
    { z: NEAR.mouth + 1.6, dir: 1, from: -NEAR.x - 4, to: NEAR.x + 4, speed: [5, 7.5], gap: [9, 26], stop: null, timer: 4, kinds: [["sedan", 2], ["taxi", 2], ["van", 3], ["scooter", 4]] },
    { z: NEAR.front - 2.6, dir: -1, from: NEAR.x + 4, to: -NEAR.x - 4, speed: [5, 7.5], gap: [12, 30], stop: null, timer: 11, kinds: [["sedan", 2], ["taxi", 2], ["van", 3], ["scooter", 4]] },
  ];
  const paints: Record<CarKind, string[]> = {
    sedan: ["#e9e9e6", "#0c0c0e", "#8e9297", "#1b2438", "#4a1418", "#d8d8d4"],
    taxi: ["#0b0c0e", "#203a2a", "#e0b41a", "#6d1a1a", "#1c2c58"],
    van: ["#ecebe6", "#d9dad6", "#b8bcc0", "#2a4a8a"],
    scooter: ["#d8d8d8", "#a01818", "#1d1d1f", "#2f5e9e"],
  };
  const cars: Car[] = [];
  const spawn = (lane: Lane) => {
    const total = lane.kinds.reduce((s, [, w]) => s + w, 0);
    let r = rand() * total;
    let kind: CarKind = "sedan";
    for (const [k, w] of lane.kinds) {
      if ((r -= w) <= 0) {
        kind = k;
        break;
      }
    }
    const pool = cars.filter((c) => (c.kind === "scooter") === (kind === "scooter"));
    const limit = kind === "scooter" ? MAX_SCOOTERS : MAX_CARS;
    let car = pool.find((c) => !c.active);
    if (!car) {
      if (pool.length >= limit) return;
      car = { active: false, lane, kind, x: 0, v: 0, vmax: 0, half: 0, braking: false, color: new Color() };
      cars.push(car);
    }
    const vmax = range(rand, lane.speed[0], lane.speed[1]) * (kind === "scooter" ? 0.85 : 1);
    Object.assign(car, {
      active: true,
      lane,
      kind,
      x: lane.from,
      v: vmax,
      vmax,
      half: kind === "scooter" ? 0.9 : (CAR_L * CAR_SCALE[kind].x) / 2,
      braking: false,
    });
    car.color.set(pick(rand, paints[kind]));
  };

  // ---- pedestrians -----------------------------------------------------------------------
  const MAX_WALKERS = 5;
  const PARTS = 5;
  const personMat = fakeLit(new MeshStandardMaterial({ vertexColors: false, roughness: 0.75, metalness: 0 }), lights, "none");
  const people = new InstancedMesh(new CapsuleGeometry(0.5, 1, 3, 8), personMat, MAX_WALKERS * PARTS);
  const brollyMat = fakeLit(new MeshStandardMaterial({ roughness: 0.25, metalness: 0, transparent: true, opacity: 0.62, side: DoubleSide, depthWrite: false }), lights, "none");
  const brollies = new InstancedMesh(umbrellaGeometry(), brollyMat, MAX_WALKERS);
  for (const m of [people, brollies]) {
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    for (let i = 0; i < m.count; i++) {
      m.setMatrixAt(i, ZERO);
      m.setColorAt(i, new Color(0.1, 0.1, 0.1));
    }
  }
  add(people, "junction-people");
  add(brollies, "junction-umbrellas", 2);
  // Back faces, then front faces, without three bumping the material twice a draw.
  frontAfterBack(brollies);
  const walkers: Walker[] = [];
  const coats = ["#14161b", "#22252c", "#3a3128", "#1c2433", "#4a4640", "#2b1f1f", "#5a5248"];
  const umbrellasC = ["#e8eef2", "#e8eef2", "#e8eef2", "#0e0f12", "#1e2a4a", "#6a1a22", "#2e4a3a"];
  const startWalker = (path: Vector3[]) => {
    let w = walkers.find((k) => !k.active);
    if (!w) {
      if (walkers.length >= MAX_WALKERS) return;
      w = { active: false, path, seg: 0, s: 0, speed: 1, phase: 0, coat: new Color(), brolly: new Color(), height: 1 };
      walkers.push(w);
    }
    Object.assign(w, { active: true, path, seg: 0, s: 0, speed: range(rand, 1.05, 1.45), phase: rand() * 6, height: range(rand, 0.93, 1.06) });
    w.coat.set(pick(rand, coats));
    const uc = pick(rand, umbrellasC);
    w.brolly.set(uc);
    if (uc === "#e8eef2") w.brolly.multiplyScalar(0.9);
  };
  const along = (z: number, y: number, dir: 1 | -1, span: number): Vector3[] => [new Vector3(-dir * span, y, z), new Vector3(dir * span, y, z)];
  const walkTimers = { farSide: 3, nearSide: 1, cross: 0, nearCross: 14 };
  let lastWalk = "r";

  // ---- per-frame ------------------------------------------------------------------------
  const tmpM = new Matrix4();
  const partM = new Matrix4();
  const tq = new Quaternion();
  const tv = new Vector3();
  const ts = new Vector3();
  const ZAXIS = new Vector3(0, 0, 1);
  const red = new Color();
  const XAXIS = new Vector3(1, 0, 0);
  const tq2 = new Quaternion();
  // Per-frame scratch, so tick() allocates nothing.
  const sig: Signals = { cross: "r", lane: "r", walk: "r", c: 0 };
  const inLane: Car[] = [];
  const lit: Car[] = [];
  let laneDir = 1;
  const byLaneOrder = (a: Car, b: Car) => (b.x - a.x) * laneDir;
  const byMouth = (a: Car, b: Car) => Math.abs(a.x) - Math.abs(b.x);
  const signalLit: Lit = { p: new Vector3(), color: new Color(), power: 2.5 };
  const carLit: Lit[] = Array.from({ length: DYN_SLOTS }, () => ({ p: new Vector3(), color: new Color(1, 0.96, 0.88), power: 30, dir: new Vector3(), cone: 0.8 }));
  const HEAD = [8, 6.7, 4.8];
  const TAIL_BRAKE = [7, 0.25, 0.12];
  const TAIL = [2.2, 0.08, 0.04];
  const TAXI = [2.4, 2.1, 1.1];
  const CAR_SIDES = [-0.69, 0.69];
  const SCOOTER_SIDES = [0];
  const LEGS = [
    [-0.1, 1],
    [0.1, -1],
  ] as const;
  let carLampCount = 0;
  let glowCount = glows.length;
  const pushGlow = (x: number, y: number, z: number, r: number, g: number, b: number, size: number) => {
    if (glowCount >= MAX_GLOW) return;
    const i = glowCount * 3;
    glowPos[i] = x;
    glowPos[i + 1] = y;
    glowPos[i + 2] = z;
    glowCol[i] = r;
    glowCol[i + 1] = g;
    glowCol[i + 2] = b;
    glowSize[glowCount++] = size;
  };
  const pq = new Quaternion();
  const pv = new Vector3();
  const ps = new Vector3();
  /** One capsule of a junction walker, posed in its body frame; returns the next index. */
  const part = (i: number, body: Matrix4, px: number, py: number, pz: number, sx: number, sy: number, sz: number, rz: number, rx: number, c: Color) => {
    pq.setFromAxisAngle(ZAXIS, rz).multiply(tq2.setFromAxisAngle(XAXIS, rx));
    partM.compose(pv.set(px, py, pz), pq, ps.set(sx, sy, sz)).premultiply(body);
    people.setMatrixAt(i, partM);
    people.setColorAt(i, c);
    return i + 1;
  };
  /** A lamp block on a car: local offset and size, HDR colour. */
  const carLamp = (base: Matrix4, lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, c: number[]) => {
    if (carLampCount >= lampMesh.count) return;
    partM.compose(tv.set(lx, ly, lz), tq.identity(), ts.set(sx, sy, sz)).premultiply(base);
    lampMesh.setMatrixAt(carLampCount, partM);
    lampMesh.setColorAt(carLampCount++, red.setRGB(c[0], c[1], c[2]));
  };

  function tick(t: number, dtIn: number, eye?: Vector3): void {
    const dt = Math.min(Math.max(dtIn, 0), 0.1);
    lights.jTime.value = t;
    signals(t, sig);

    // Signal lenses: lit colour, or a dark tinted glass.
    const col = signalColor.array as Float32Array;
    for (const l of lamps) {
      const on = l.on(sig);
      const k = on ? l.gain : 0.025;
      for (let v = 0; v < 6; v++) {
        const i = (l.start + v) * 3;
        col[i] = l.color.r * k;
        col[i + 1] = l.color.g * k;
        col[i + 2] = l.color.b * k;
      }
    }
    signalColor.needsUpdate = true;
    // The lane-facing head lights the far road a little in its colour.
    let laneLamp: SignalLamp | null = null;
    for (let i = 0; i < 3 && i < lamps.length; i++) {
      if (lamps[i].on(sig)) {
        laneLamp = lamps[i];
        break;
      }
    }
    if (laneLamp) {
      signalLit.p.copy(laneHeadAt).setZ(laneHeadAt.z + 0.4);
      signalLit.color.copy(laneLamp.color);
    }
    setLight(signalSlot, laneLamp ? signalLit : null);

    // Traffic.
    for (const lane of lanes) {
      lane.timer -= dt;
      if (lane.timer <= 0) {
        let last = Infinity;
        for (const c of cars) if (c.active && c.lane === lane) last = Math.min(last, (c.x - lane.from) * lane.dir);
        if (last > 9) {
          spawn(lane);
          lane.timer = range(rand, lane.gap[0], lane.gap[1]);
        } else lane.timer = 1;
      }
      inLane.length = 0;
      for (const c of cars) if (c.active && c.lane === lane) inLane.push(c);
      laneDir = lane.dir;
      inLane.sort(byLaneOrder);
      for (let i = 0; i < inLane.length; i++) {
        const car = inLane[i];
        let target = car.vmax;
        const front = car.x + lane.dir * car.half;
        if (lane.stop !== null && sig.cross !== "g") {
          const dist = (lane.stop - front) * lane.dir;
          const mustStop = sig.cross === "r" || dist > (car.v * car.v) / 8 + 1;
          if (dist > -0.2 && mustStop) target = Math.min(target, Math.sqrt(Math.max(0, 2 * 3.5 * (dist - 0.3))));
        }
        const ahead = inLane[i - 1];
        if (ahead) {
          const gap = (ahead.x - ahead.lane.dir * ahead.half - front) * lane.dir;
          target = Math.min(target, Math.sqrt(Math.max(0, 2 * 4 * (gap - 2.2))));
        }
        car.braking = target < car.v - 0.2 || car.v < 0.3;
        car.v += Math.max(-7 * dt, Math.min(2.6 * dt, target - car.v));
        car.v = Math.max(0, car.v);
        car.x += lane.dir * car.v * dt;
        if ((car.x - lane.to) * lane.dir > 0) car.active = false;
      }
    }

    // Write instances, lamps, glows and road light.
    carLampCount = 0;
    glowCount = glows.length;
    fxCount = STATIC_FX;
    let ci = 0;
    let si = 0;
    lit.length = 0;
    for (const car of cars) {
      if (!car.active) continue;
      const { lane } = car;
      const scooter = car.kind === "scooter";
      const scale = CAR_SCALE[car.kind];
      tq.setFromAxisAngle(UP, lane.dir > 0 ? 0 : Math.PI);
      const bob = scooter ? 0 : 0.008 * Math.sin(t * 9 + car.x);
      tmpM.compose(tv.set(car.x, bob, lane.z), tq, scale);
      if (scooter) {
        if (si >= MAX_SCOOTERS) continue;
        scootMesh.setMatrixAt(si, tmpM);
        scootMesh.setColorAt(si++, car.color);
      } else {
        if (ci >= MAX_CARS) continue;
        carMesh.setMatrixAt(ci, tmpM);
        carMesh.setColorAt(ci++, car.color);
      }
      const head = HEAD;
      const tail = car.braking ? TAIL_BRAKE : TAIL;
      const hx = scooter ? 0.75 : CAR_L / 2 + 0.005;
      const rx = scooter ? -0.92 : -CAR_L / 2 - 0.005;
      if (scooter) {
        carLamp(tmpM, hx, 0.98, 0, 0.06, 0.1, 0.14, head);
        carLamp(tmpM, rx, 0.72, 0, 0.04, 0.06, 0.12, tail);
      } else {
        for (const z of CAR_SIDES) {
          // Wrap the lenses around the corners: the lane sees cars side-on.
          carLamp(tmpM, hx - 0.11, 0.72, z, 0.26, 0.14, 0.35, head);
          carLamp(tmpM, rx + 0.09, 0.8, z, 0.22, 0.13, 0.35, tail);
        }
        if (car.kind === "taxi") carLamp(tmpM, -0.4, 1.55, 0, 0.36, 0.16, 0.12, TAXI);
      }
      // World positions for glows and road light.
      const fwd = lane.dir;
      const kx = scale.x;
      const frontX = car.x + fwd * hx * kx;
      const rearX = car.x + fwd * rx * kx;
      const ground = groundAt(car.x, lane.z);
      const sides = scooter ? SCOOTER_SIDES : CAR_SIDES;
      const towardLane = lane.z > 0 ? -1 : 1;
      for (const z of sides) {
        pushGlow(frontX + fwd * 0.05, ground + (scooter ? 0.98 : 0.72), lane.z + z, 1.5, 1.25, 0.9, scooter ? 0.9 : 1.25);
        if (car.braking) pushGlow(rearX - fwd * 0.05, ground + (scooter ? 0.72 : 0.8), lane.z + z, 0.9, 0.05, 0.02, 1.0);
        else pushGlow(rearX - fwd * 0.05, ground + (scooter ? 0.72 : 0.8), lane.z + z, 0.35, 0.02, 0.01, 0.7);
        if (fxCount < MAX_FX) writeQuad(frontX, lane.z + z + towardLane * 2.8, 0.16, 2.8, 0.62, 0.51, 0.37, 0);
        if (fxCount < MAX_FX) {
          if (car.braking) writeQuad(rearX, lane.z + z + towardLane * 1.8, 0.13, 1.8, 0.5, 0.03, 0.01, 0);
          else writeQuad(rearX, lane.z + z + towardLane * 1.8, 0.13, 1.8, 0.2, 0.012, 0.005, 0);
        }
      }
      // The beam on the road ahead.
      const beamLen = scooter ? 6 : 9;
      if (fxCount < MAX_FX) {
        if (scooter) writeQuad(frontX + fwd * beamLen / 2, lane.z, beamLen / 2, 1.6, 0.16, 0.15, 0.13, fwd);
        else writeQuad(frontX + fwd * beamLen / 2, lane.z, beamLen / 2, 2.6, 0.26, 0.25, 0.22, fwd);
      }
      if (car.kind === "taxi") pushGlow(car.x - fwd * 0.4 * kx, ground + 1.6, lane.z, 0.5, 0.45, 0.22, 0.9);
      // Rank cars for the fake-light slots by how near they are to a lane mouth.
      lit.push(car);
    }
    for (let i = ci; i < MAX_CARS; i++) carMesh.setMatrixAt(i, ZERO);
    for (let i = si; i < MAX_SCOOTERS; i++) scootMesh.setMatrixAt(i, ZERO);
    for (let i = carLampCount; i < lampMesh.count; i++) lampMesh.setMatrixAt(i, ZERO);
    carMesh.instanceMatrix.needsUpdate = true;
    scootMesh.instanceMatrix.needsUpdate = true;
    lampMesh.instanceMatrix.needsUpdate = true;
    if (carMesh.instanceColor) carMesh.instanceColor.needsUpdate = true;
    if (scootMesh.instanceColor) scootMesh.instanceColor.needsUpdate = true;
    if (lampMesh.instanceColor) lampMesh.instanceColor.needsUpdate = true;
    lit.sort(byMouth);
    for (let k = 0; k < DYN_SLOTS; k++) {
      const slot = carSlot0 + k;
      if (slot >= JL_MAX) break;
      const car = lit[k];
      if (!car) {
        setLight(slot, null);
        continue;
      }
      const fwd = car.lane.dir;
      const scooter = car.kind === "scooter";
      const l = carLit[k];
      l.p.set(car.x + fwd * (car.half + 0.2), groundAt(car.x, car.lane.z) + 0.75, car.lane.z);
      l.power = scooter ? 14 : 30;
      l.dir!.set(fwd * 0.97, -0.24, 0).normalize();
      l.cone = scooter ? 0.86 : 0.8;
      setLight(slot, l);
    }

    // Signal glows and their streaks on the far road (toward the lane).
    for (const l of lamps) {
      if (!l.on(sig)) continue;
      const i = l.start * 3;
      const pa = signalGeo.attributes.position.array as Float32Array;
      // Centre of the lens quad: midpoint of its first and third vertices.
      const x = (pa[i] + pa[i + 6]) / 2;
      const y = (pa[i + 1] + pa[i + 7]) / 2;
      const z = (pa[i + 2] + pa[i + 8]) / 2;
      const c = l.color;
      const k = l.toward ? 1 : 0.35;
      pushGlow(x, y, z, c.r * 0.7 * k, c.g * 0.7 * k, c.b * 0.7 * k, 0.9);
      pushGlow(x, y, z, c.r * 0.08 * k, c.g * 0.08 * k, c.b * 0.08 * k, 3.2);
      if (fxCount < MAX_FX && l.toward) writeQuad(x, z + 2.0 + y * 0.6, 0.22, 1.2 + y * 0.55, c.r * 0.3, c.g * 0.3, c.b * 0.3, 0);
    }

    // Pedestrians: along both pavements, over the zebra on green, across the near street.
    const W = 30;
    walkTimers.farSide -= dt;
    walkTimers.nearSide -= dt;
    walkTimers.nearCross -= dt;
    if (walkTimers.farSide <= 0) {
      const lane = rand() < 0.5 ? FAR.walkB - 1.0 : FAR.walkA + 0.75;
      startWalker(along(lane, fk, rand() < 0.5 ? 1 : -1, W));
      walkTimers.farSide = range(rand, 9, 22);
    }
    if (walkTimers.nearSide <= 0) {
      startWalker(along(NEAR.front - 0.45, 0, rand() < 0.5 ? 1 : -1, W));
      walkTimers.nearSide = range(rand, 10, 24);
    }
    if (walkTimers.nearCross <= 0) {
      // Along one edge, straight over the narrow street, and off along the other.
      const x = range(rand, -9, 9);
      const fromLaneSide = rand() < 0.5;
      const z0 = fromLaneSide ? NEAR.mouth + 0.5 : NEAR.front - 0.4;
      const z1 = fromLaneSide ? NEAR.front - 0.4 : NEAR.mouth + 0.5;
      const s0 = rand() < 0.5 ? -1 : 1;
      const x1 = x + range(rand, -1, 1);
      startWalker([new Vector3(x + s0 * 8, 0, z0), new Vector3(x, 0, z0), new Vector3(x1, 0, z1), new Vector3(x1 + (rand() < 0.5 ? -8 : 8), 0, z1)]);
      walkTimers.nearCross = range(rand, 16, 34);
    }
    if (sig.walk === "g" && lastWalk !== "g" && sig.c < 27) {
      // A pedestrian or two waiting at the far kerb step out when the walk lamp comes on.
      const n = rand() < 0.4 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const x = range(rand, ZEBRA.x0 + 0.5, ZEBRA.x1 - 0.5);
        const north = rand() < 0.5;
        const z0 = north ? FAR.walkB - 0.6 : FAR.walkA + 0.5;
        const z1 = north ? FAR.walkA + 0.5 : FAR.walkB - 0.6;
        const off = rand() < 0.5 ? -1 : 1;
        startWalker([new Vector3(x, fk, z0), new Vector3(x, fk, z1), new Vector3(x + off * 14, fk, z1)]);
      }
    }
    lastWalk = sig.walk;

    let pi = 0;
    let bi = 0;
    for (const w of walkers) {
      if (!w.active) continue;
      let a = w.path[w.seg];
      let b = w.path[w.seg + 1];
      let segLen = a.distanceTo(b);
      w.s += w.speed * dt;
      while (w.s > segLen && w.seg < w.path.length - 2) {
        w.s -= segLen;
        w.seg++;
        a = w.path[w.seg];
        b = w.path[w.seg + 1];
        segLen = a.distanceTo(b);
      }
      if (w.s > segLen) {
        w.active = false;
        continue;
      }
      const f = segLen > 0 ? w.s / segLen : 0;
      const x = a.x + (b.x - a.x) * f;
      const z = a.z + (b.z - a.z) * f;
      const y = groundAt(x, z);
      w.phase += (w.speed * dt * Math.PI) / 0.68;
      const yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
      const sway = Math.sin(w.phase) * 0.035;
      const bob = Math.abs(Math.sin(w.phase)) * 0.03;
      const hgt = w.height;
      tq.setFromAxisAngle(UP, yaw);
      const body = tmpM.compose(tv.set(x, y + bob, z), tq, ts.set(hgt, hgt, hgt));
      const legC = red.copy(w.coat).multiplyScalar(0.45);
      const swing = Math.sin(w.phase) * 0.42;
      // Legs hang from the hip; centre offset rotates with the swing.
      for (const [side, sgn] of LEGS) {
        const ang = swing * sgn;
        pi = part(pi, body, Math.sin(ang) * 0.42, 0.86 - Math.cos(ang) * 0.42, side, 0.14, 0.43, 0.14, ang, 0, legC);
      }
      pi = part(pi, body, 0, 1.13, 0, 0.3, 0.4, 0.46, -0.05 + sway * 0.3, sway, w.coat);
      pi = part(pi, body, 0.02, 1.66, 0, 0.22, 0.125, 0.2, 0, 0, red.setRGB(0.05, 0.04, 0.035));
      pi = part(pi, body, 0.14, 1.36, 0.14, 0.1, 0.2, 0.1, -0.9, 0, w.coat);
      // Umbrella in the right hand, tipped into the walk and swaying with it.
      tq.setFromAxisAngle(ZAXIS, -0.12 + sway).premultiply(tq2.setFromAxisAngle(XAXIS, -0.1 - sway * 0.5));
      partM.compose(tv.set(0.22, 1.25, 0.05), tq, ts.set(1, 1, 1)).premultiply(body);
      brollies.setMatrixAt(bi, partM);
      brollies.setColorAt(bi++, w.brolly);
    }
    for (let i = pi; i < people.count; i++) people.setMatrixAt(i, ZERO);
    for (let i = bi; i < brollies.count; i++) brollies.setMatrixAt(i, ZERO);
    people.instanceMatrix.needsUpdate = true;
    brollies.instanceMatrix.needsUpdate = true;
    if (people.instanceColor) people.instanceColor.needsUpdate = true;
    if (brollies.instanceColor) brollies.instanceColor.needsUpdate = true;

    glowGeo.setDrawRange(0, glowCount);
    for (const name of ["position", "color", "aSize"]) (glowGeo.attributes[name] as BufferAttribute).needsUpdate = true;
    fxGeo.setDrawRange(0, fxCount * 6);
    (fxGeo.attributes.position as BufferAttribute).needsUpdate = true;
    (fxGeo.attributes.uv as BufferAttribute).needsUpdate = true;
    (fxGeo.attributes.color as BufferAttribute).needsUpdate = true;
    pack(eye);
  }

  function setLightBudget(count: number, range: number): void {
    budgetCount = Math.max(0, Math.min(JL_MAX, Math.round(count)));
    budgetRange = Math.max(0, range);
  }

  // 止まれ and a stop line where the lane meets the near street (traffic heading +z keeps left: +x).
  if (typeof document !== "undefined") group.add(stopMarking({ z: NEAR.mouth - 0.4, facing: 1, span: [-2.4, 2.4], textX: 1.95 }));

  tick(0, 0);
  return { group, tick, setLightBudget, transient: [carMesh, scootMesh, lampMesh, people, brollies, glowPoints, fxMesh] };
}
