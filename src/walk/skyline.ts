/** Distant city massing around the backstreet.
 *
 * Rings of low-poly blocks 40-250 m out from the lane (both sides and past
 * both ends): very dark silhouettes, a few towers, rooftop water tanks,
 * penthouses and antenna masts, lit window cells drawn procedurally in the
 * fragment shader (warm and cool, whole floors dark, office floors lit in
 * bands), slow red aircraft-warning lights on the tallest tops and a handful
 * of rooftop neon signs glowing through the drizzle.
 *
 * Three draw calls: one merged mesh for every block, tank, mast and the dark
 * ground apron; one merged mesh for the sign faces (a canvas atlas); one
 * point cloud for the warning lights. No shadows, no raycasting, no per-frame
 * CPU work beyond the `time` uniform set by `update()`.
 *
 * Two tricks keep it cheap and in range:
 *  - Depth compression. The camera's far plane is 120 m, so the vertex
 *    shader pulls every vertex towards the eye along its own view ray
 *    (identity below 50 m, easing to `farLimit` at infinity). Scaling a
 *    view-space point along the ray leaves its screen position unchanged,
 *    so the silhouettes are exact; only depth is remapped, monotonically.
 *  - Atmospheric perspective is computed per fragment from the true eye
 *    distance with the scene's own FogExp2 colour and density (the material
 *    has `fog: true`, so three keeps `fogColor`/`fogDensity` in sync). The
 *    density is scaled by `haze` (default 0.55) so the far rows still read
 *    as layers instead of vanishing; lit windows, neon and warning lights
 *    are attenuated with a thinner `glow` factor so they shine through.
 *
 * Output is linear HDR, untonemapped, like the rest of the walk shaders.
 *
 * Every block stays outside the street volume: |x| > 20 m, or z > +20 m, or
 * z < -60 m. */
import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  Points,
  ShaderMaterial,
  SRGBColorSpace,
  Uniform,
  UniformsLib,
  UniformsUtils,
  type Texture,
} from "three";

export interface CitySkylineOptions {
  /** The camera's far plane; geometry is depth-compressed to fit inside it. */
  cameraFar?: number;
  /** Multiplier on the scene fog density for the silhouettes (1 = exact FogExp2). */
  haze?: number;
  /** Multiplier on the fog density for emissive light (windows, neon, beacons). */
  glow?: number;
  /** Brightness of the lit windows. */
  windows?: number;
  /** Brightness of the rooftop neon signs. */
  neon?: number;
  /** Brightness of the aircraft-warning lights. */
  beacons?: number;
  /** Warning-light size factor (pixels per metre at 1 m; scales with distance). */
  pointScale?: number;
}

export interface CitySkyline {
  group: Group;
  /** Advance the warning-light blink and neon flicker; pass elapsed seconds. */
  update(time: number): void;
  dispose(): void;
}

/* ------------------------------------------------------------------ layout */

/** The lane's centre line: x = 0, z in [STREET_Z0, STREET_Z1]. */
const STREET_Z0 = -46;
const STREET_Z1 = 6;
/** Exclusion volume around the street (nothing may enter it). */
const KEEP_X = 20;
const KEEP_NEAR_Z = 20;
const KEEP_FAR_Z = -60;
const R_MIN = 40;
const R_MAX = 250;
const CELL = 22;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Distance from a ground point to the street's centre line. */
function streetDistance(x: number, z: number) {
  const cz = Math.min(STREET_Z1, Math.max(STREET_Z0, z));
  return Math.hypot(x, z - cz);
}

/** True when an axis-aligned footprint stays clear of the street volume. */
function clearOfStreet(minX: number, maxX: number, minZ: number, maxZ: number) {
  const minAbsX = minX > 0 ? minX : maxX < 0 ? -maxX : 0;
  return minAbsX >= KEEP_X || minZ >= KEEP_NEAR_Z || maxZ <= KEEP_FAR_Z;
}

interface Block {
  x: number;
  z: number;
  yaw: number;
  hw: number;
  hd: number;
  h: number;
  r: number;
}

/** Hand-placed tall tops so a few towers always rise over the ends. */
const LANDMARKS: [number, number, number][] = [
  [-30, -100, 78],
  [42, -150, 80],
  [-70, -210, 72],
  [30, 75, 66],
  [-48, 115, 74],
  [95, 20, 60],
  [-110, -40, 64],
];

function layout(rand: () => number): Block[] {
  const blocks: Block[] = [];
  const span = Math.ceil(R_MAX / CELL) + 1;
  for (let i = -span; i <= span; i++) {
    for (let j = -span - 2; j <= span + 2; j++) {
      const ccx = i * CELL;
      const ccz = j * CELL + (STREET_Z0 + STREET_Z1) / 2;
      const r = streetDistance(ccx, ccz);
      if (r < R_MIN || r > R_MAX) continue;
      // Keep the lane reading as a road that carries on past both ends.
      if (Math.abs(ccx) < 12 && (ccz > KEEP_NEAR_Z || ccz < KEEP_FAR_Z)) continue;
      if (rand() > (r < 130 ? 0.88 : 0.74)) continue;
      const big = rand() < 0.25;
      const hw = (big ? 7 : 4.5) + rand() * (big ? 3 : 3.5);
      const hd = (big ? 7 : 4.5) + rand() * (big ? 3 : 3.5);
      const slackX = CELL / 2 - hw - 0.8;
      const slackZ = CELL / 2 - hd - 0.8;
      const x = ccx + (rand() * 2 - 1) * Math.max(0, slackX);
      const z = ccz + (rand() * 2 - 1) * Math.max(0, slackZ);
      const diag = Math.hypot(hw, hd);
      const yaw = diag < CELL / 2 - 1.2 && rand() < 0.3 ? (rand() * 2 - 1) * 0.35 : 0;
      const bound = yaw ? diag : 0;
      const bx = yaw ? bound : hw;
      const bz = yaw ? bound : hd;
      if (!clearOfStreet(x - bx, x + bx, z - bz, z + bz)) continue;
      let h = 9 + 26 * rand() ** 1.7;
      h *= 1 + 0.8 * Math.exp(-((x + 40) ** 2 + (z + 180) ** 2) / 90 ** 2) + 0.7 * Math.exp(-((x - 70) ** 2 + (z - 130) ** 2) / 70 ** 2);
      if (rand() < 0.035 + 0.05 * Math.min(1, Math.max(0, (r - 60) / 150))) h = 50 + 30 * rand();
      blocks.push({ x, z, yaw, hw, hd, h: Math.max(10, Math.min(80, h)), r });
    }
  }
  for (const [lx, lz, lh] of LANDMARKS) {
    let best: Block | undefined;
    let bestD = Infinity;
    for (const b of blocks) {
      const d = Math.hypot(b.x - lx, b.z - lz);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (best && bestD < CELL) {
      const { hw, hd } = best;
      best.h = lh;
      best.yaw = 0;
      best.hw = Math.max(hw, 8);
      best.hd = Math.max(hd, 8);
      if (!clearOfStreet(best.x - best.hw, best.x + best.hw, best.z - best.hd, best.z + best.hd)) {
        best.hw = hw;
        best.hd = hd;
      }
    }
  }
  // Step down distant roofs along the two sight lines to the evening sky.
  for (const b of blocks) {
    if (Math.abs(b.x) - b.hw < 14) b.h = Math.min(b.h, 12 + b.r * 0.14);
  }
  return blocks;
}

/* ---------------------------------------------------------------- geometry */

const KIND_ROOF = 0;
const KIND_WALL = 1;
const KIND_GROUND = 2;

class Builder {
  pos: number[] = [];
  nrm: number[] = [];
  a: number[] = [];
  b: number[] = [];

  private vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, top: number, kind: number, info: number[]) {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.a.push(u, v, top, kind);
    this.b.push(info[0], info[1], info[2], info[3]);
  }

  /** A quad p0-p1-p2-p3 (counter-clockwise seen from the front). */
  quad(p: number[][], n: number[], uv: number[][], top: number, kind: number, info: number[]) {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      this.vert(p[k][0], p[k][1], p[k][2], n[0], n[1], n[2], uv[k][0], uv[k][1], top, kind, info);
    }
  }

  /** Box with walls and roof (no floor). Walls carry window coordinates. */
  box(cx: number, cz: number, yaw: number, hw: number, hd: number, y0: number, y1: number, wallKind: number, info: number[], baseY = 0) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    // Corners counter-clockwise from above (x right, z towards viewer).
    const local = [
      [-hw, hd],
      [hw, hd],
      [hw, -hd],
      [-hw, -hd],
    ];
    const pts = local.map(([lx, lz]) => [cx + lx * c + lz * s, cz - lx * s + lz * c]);
    const top = y1 - baseY;
    let u = 0;
    for (let k = 0; k < 4; k++) {
      const p = pts[k];
      const q = pts[(k + 1) % 4];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const nx = -(q[1] - p[1]) / len;
      const nz = (q[0] - p[0]) / len;
      this.quad(
        [
          [p[0], y0, p[1]],
          [q[0], y0, q[1]],
          [q[0], y1, q[1]],
          [p[0], y1, p[1]],
        ],
        [nx, 0, nz],
        [
          [u, y0 - baseY],
          [u + len, y0 - baseY],
          [u + len, y1 - baseY],
          [u, y1 - baseY],
        ],
        top,
        wallKind,
        info,
      );
      u += len;
    }
    this.quad(
      [
        [pts[0][0], y1, pts[0][1]],
        [pts[1][0], y1, pts[1][1]],
        [pts[2][0], y1, pts[2][1]],
        [pts[3][0], y1, pts[3][1]],
      ],
      [0, 1, 0],
      [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0],
      ],
      top,
      KIND_ROOF,
      info,
    );
  }

  /** Low-poly upright cylinder with a lid (water tanks). */
  cylinder(cx: number, cz: number, r: number, y0: number, y1: number, segs = 8) {
    const info = [0, 3, 2, 0];
    const zero = [0, 0];
    for (let k = 0; k < segs; k++) {
      const a0 = (k / segs) * Math.PI * 2;
      const a1 = ((k + 1) / segs) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const x0 = cx + Math.cos(a0) * r;
      const z0 = cz - Math.sin(a0) * r;
      const x1 = cx + Math.cos(a1) * r;
      const z1 = cz - Math.sin(a1) * r;
      this.quad(
        [
          [x0, y0, z0],
          [x1, y0, z1],
          [x1, y1, z1],
          [x0, y1, z0],
        ],
        [Math.cos(am), 0, -Math.sin(am)],
        [zero, zero, zero, zero],
        0,
        KIND_ROOF,
        info,
      );
      for (const [px, py, pz] of [
        [cx, y1 + r * 0.25, cz],
        [x0, y1, z0],
        [x1, y1, z1],
      ]) {
        this.pos.push(px, py, pz);
        this.nrm.push(0, 1, 0);
        this.a.push(0, 0, 0, KIND_ROOF);
        this.b.push(0, 3, 2, 0);
      }
    }
  }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("aA", new Float32BufferAttribute(this.a, 4));
    g.setAttribute("aB", new Float32BufferAttribute(this.b, 4));
    g.computeBoundingSphere();
    return g;
  }
}

/* ------------------------------------------------------------------ shaders */

const VERT_COMMON = /* glsl */ `
  uniform float farLimit;
  varying vec3 vWorld;
  // Pull the vertex along its view ray so it fits inside the far plane.
  // Screen position is unchanged; depth is remapped monotonically.
  vec4 skylineClip(vec3 p) {
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = world.xyz;
    vec4 mv = viewMatrix * world;
    float d = length(mv.xyz);
    const float K0 = 50.0;
    float span = max(farLimit - K0, 1.0);
    float dc = d < K0 ? d : K0 + span * (1.0 - exp(-(d - K0) / span));
    mv.xyz *= dc / max(d, 1e-4);
    return projectionMatrix * mv;
  }
`;

const FRAG_COMMON = /* glsl */ `
  uniform vec3 fogColor;
  uniform float fogDensity;
  uniform float hazeScale;
  uniform float glowScale;
  varying vec3 vWorld;
  float hazeAmount(float d, float scale) {
    float x = fogDensity * scale * d;
    return 1.0 - exp(-x * x);
  }
  float h13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
`;

const blockVertex = /* glsl */ `
  attribute vec4 aA;
  attribute vec4 aB;
  varying vec4 vA;
  varying vec4 vB;
  varying vec3 vNormal;
  ${VERT_COMMON}
  void main() {
    vA = aA;
    vB = aB;
    vNormal = normal;
    gl_Position = skylineClip(position);
  }
`;

const blockFragment = /* glsl */ `
  uniform float windowIntensity;
  varying vec4 vA;
  varying vec4 vB;
  varying vec3 vNormal;
  ${FRAG_COMMON}

  void main() {
    float d = length(vWorld - cameraPosition);
    float kind = vA.w;
    float v = vA.y;
    vec3 n = normalize(vNormal);

    // Very dark massing; faces turned to the city glow read a touch lighter.
    vec3 base = vec3(0.0070, 0.0080, 0.0115);
    base *= 0.75 + 0.35 * abs(dot(n.xz, vec2(0.6, 0.8)));
    if (n.y > 0.5) base = vec3(0.011, 0.011, 0.015);
    if (kind > 1.5) base = vec3(0.009, 0.010, 0.014);

    vec3 emit = vec3(0.0);
    vec3 meanEmit = vec3(0.0);
    if (kind > 0.5 && kind < 1.5) {
      // Street glow washing up the lower walls.
      base += vec3(0.010, 0.007, 0.006) * exp(-max(v, 0.0) / 18.0);

      float seed = floor(vB.x * 997.0);
      float floorH = vB.y;
      float cellW = vB.z;
      float style = vB.w;
      vec2 g = vec2(vA.x / cellW, v / floorH);
      vec2 cell = floor(g);
      vec2 f = g - cell;

      // Window rectangle in the cell, lit odds, share of warm light.
      vec4 rect;
      float litP;
      float warmP;
      float lit;
      float r = h13(vec3(cell, seed));
      float floorRoll = h13(vec3(seed, cell.y, 7.0));
      if (style < 0.45) {
        // Flats: wide balcony windows, mostly warm, scattered.
        rect = vec4(0.14, 0.86, 0.22, 0.74);
        litP = 0.36 * 0.82;
        warmP = 0.8;
        lit = step(r, 0.36) * step(0.18, floorRoll);
      } else if (style < 0.8) {
        // Offices: ribbon glazing, cool fluorescent, lit in whole floors.
        rect = vec4(0.05, 0.95, 0.30, 0.86);
        litP = 0.5 * 0.85;
        warmP = 0.15;
        lit = step(floorRoll, 0.5) * step(r, 0.85);
      } else {
        // Hotels / mixed: small punched windows, sparse.
        rect = vec4(0.28, 0.72, 0.24, 0.70);
        litP = 0.3 * 0.85;
        warmP = 0.55;
        lit = step(r, 0.3) * step(0.15, floorRoll);
      }

      vec2 fw = max(fwidth(g), vec2(1e-3));
      float mx = smoothstep(rect.x - fw.x, rect.x + fw.x, f.x) * (1.0 - smoothstep(rect.y - fw.x, rect.y + fw.x, f.x));
      float my = smoothstep(rect.z - fw.y, rect.z + fw.y, f.y) * (1.0 - smoothstep(rect.w - fw.y, rect.w + fw.y, f.y));
      // No windows on the ground floor or in the parapet band.
      float inside = step(1.0, cell.y) * step(v, vA.z - 1.0);

      float r2 = h13(vec3(cell.yx, seed + 13.0));
      vec3 warm = mix(vec3(1.0, 0.56, 0.26), vec3(1.0, 0.76, 0.48), r2);
      vec3 cool = mix(vec3(0.60, 0.78, 1.0), vec3(0.82, 0.96, 0.90), r2);
      vec3 c = h13(vec3(cell, seed + 5.0)) < warmP ? warm : cool;
      float bright = 0.3 + 0.7 * h13(vec3(cell, seed + 9.0));
      emit = c * bright * lit * mx * my * inside;

      // Average for cells smaller than a pixel (no shimmer at range).
      vec3 meanC = mix(vec3(0.70, 0.86, 1.0), vec3(1.0, 0.66, 0.36), warmP);
      float area = (rect.y - rect.x) * (rect.w - rect.z);
      meanEmit = meanC * litP * area * 0.65 * step(floorH, v) * step(v, vA.z - 1.0);
      emit = mix(emit, meanEmit, smoothstep(0.3, 0.9, max(fw.x, fw.y)));
    }

    float fogA = hazeAmount(d, hazeScale);
    float glowA = hazeAmount(d, glowScale);
    vec3 col = mix(base, fogColor, fogA);
    col += emit * windowIntensity * (1.0 - glowA);
    // Lit floors scatter into the drizzle around the block.
    col += meanEmit * windowIntensity * 0.3 * fogA * (1.0 - glowA);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const signVertex = /* glsl */ `
  attribute float aSign;
  varying vec2 vUv;
  varying float vSign;
  ${VERT_COMMON}
  void main() {
    vUv = uv;
    vSign = aSign;
    gl_Position = skylineClip(position);
  }
`;

const signFragment = /* glsl */ `
  uniform sampler2D map;
  uniform float time;
  uniform float neon;
  varying vec2 vUv;
  varying float vSign;
  ${FRAG_COMMON}
  void main() {
    float d = length(vWorld - cameraPosition);
    vec3 tex = texture2D(map, vUv).rgb;
    // Slow breathing, and one tired tube that stutters now and then.
    float breathe = 0.92 + 0.08 * sin(time * 0.7 + vSign * 2.1);
    float burst = step(fract(time * 0.09 + vSign * 0.37), 0.06);
    float flick = step(0.5, h13(vec3(floor(time * 14.0), vSign, 3.0)));
    float stutter = 1.0 - burst * flick * step(1.5, vSign) * step(vSign, 2.5) * 0.85;
    float fogA = hazeAmount(d, hazeScale);
    float glowA = hazeAmount(d, glowScale);
    vec3 col = tex * neon * breathe * stutter * (1.0 - glowA) + fogColor * fogA;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const beaconVertex = /* glsl */ `
  attribute float aPhase;
  attribute float aMode;
  attribute float aSize;
  uniform float time;
  uniform float pointScale;
  varying float vBlink;
  ${VERT_COMMON}
  void main() {
    gl_Position = skylineClip(position);
    float d = length(vWorld - cameraPosition);
    if (aMode > 0.5) {
      // Medium-intensity obstruction light: a slow soft flash (~23/min).
      float x = fract(time / 2.6 + aPhase);
      vBlink = smoothstep(0.0, 0.1, x) * (1.0 - smoothstep(0.3, 0.7, x));
    } else {
      vBlink = 0.45;
    }
    gl_PointSize = clamp(pointScale * aSize / max(d, 1.0), 2.5, 18.0);
  }
`;

const beaconFragment = /* glsl */ `
  uniform float beacons;
  varying float vBlink;
  ${FRAG_COMMON}
  void main() {
    float d = length(vWorld - cameraPosition);
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(q, q);
    if (r2 > 1.0) discard;
    float fogA = hazeAmount(d, hazeScale);
    float glowA = hazeAmount(d, glowScale);
    // A hot core and a halo that swells in the haze.
    float shape = exp(-r2 * 14.0) + (0.18 + 0.35 * fogA) * exp(-r2 * 3.5) * (1.0 - r2);
    vec3 col = vec3(1.0, 0.07, 0.025) * beacons * vBlink * shape * (1.0 - 0.8 * glowA);
    gl_FragColor = vec4(col, 1.0);
  }
`;

/* --------------------------------------------------------------- sign atlas */

interface SignSlot {
  /** Atlas rect in pixels: x, y, w, h (canvas is 1024 x 1024). */
  rect: [number, number, number, number];
  /** Sign size in metres. */
  w: number;
  h: number;
}

const ATLAS = 1024;
const SIGN_SLOTS: SignSlot[] = [
  { rect: [0, 0, 1024, 256], w: 16, h: 4 },
  { rect: [0, 256, 1024, 256], w: 14, h: 3.5 },
  { rect: [0, 512, 256, 512], w: 3.2, h: 6.4 },
  { rect: [256, 512, 768, 256], w: 12, h: 4 },
  { rect: [256, 768, 768, 256], w: 10.5, h: 3.5 },
];

const JP_FONT = `"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic", "Meiryo", sans-serif`;

function neonText(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, maxW: number, size: number, tube: string, core: string) {
  ctx.font = `700 ${size}px ${JP_FONT}`;
  const w = ctx.measureText(text).width;
  if (w > maxW) ctx.font = `700 ${Math.floor((size * maxW) / w)}px ${JP_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = tube;
  ctx.shadowBlur = 28;
  ctx.fillStyle = tube;
  ctx.fillText(text, cx, cy);
  ctx.shadowBlur = 10;
  ctx.fillStyle = core;
  ctx.fillText(text, cx, cy);
  ctx.shadowBlur = 0;
}

function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, frame: string) {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = frame;
  ctx.lineWidth = 6;
  ctx.shadowColor = frame;
  ctx.shadowBlur = 16;
  ctx.strokeRect(x + 14, y + 14, w - 28, h - 28);
  ctx.shadowBlur = 0;
}

/** Original sign faces only (no real brands). */
function signAtlas(): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = ATLAS;
  canvas.height = ATLAS;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#050507";
    ctx.fillRect(0, 0, ATLAS, ATLAS);
    // 0: wide magenta tube sign.
    panel(ctx, 0, 0, 1024, 256, "#0b060a", "#ff3d8b");
    neonText(ctx, "ネオン横丁", 512, 132, 900, 170, "#ff2f7a", "#ffd6e6");
    // 1: cyan wordmark with kanji.
    panel(ctx, 0, 256, 1024, 256, "#05090c", "#36e3ff");
    neonText(ctx, "KAGEROU 陽炎", 512, 388, 920, 150, "#2fd8ff", "#e0fbff");
    // 2: vertical amber tategaki.
    panel(ctx, 0, 512, 256, 512, "#0c0805", "#ffb03a");
    const chars = ["カ", "ラ", "オ", "ケ", "月"];
    chars.forEach((ch, k) => neonText(ctx, ch, 128, 512 + 64 + k * 92, 200, 86, "#ffa020", "#fff0c8"));
    // 3: green café sign.
    panel(ctx, 256, 512, 768, 256, "#050b07", "#5dff9a");
    neonText(ctx, "喫茶 ほたる", 640, 644, 680, 150, "#3dff86", "#e4ffee");
    // 4: an LED board: a dusk gradient with white type.
    const grad = ctx.createLinearGradient(256, 768, 1024, 1024);
    grad.addColorStop(0, "#3a1f7a");
    grad.addColorStop(0.55, "#b2306e");
    grad.addColorStop(1, "#ff8a3c");
    ctx.fillStyle = grad;
    ctx.fillRect(256, 768, 768, 256);
    ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
    for (let y = 768; y < 1024; y += 6) ctx.fillRect(256, y, 768, 2);
    neonText(ctx, "雨の夜に", 640, 880, 640, 140, "#ffffff", "#ffffff");
    neonText(ctx, "SHIBUKI 24H", 640, 975, 600, 52, "#ffe2c8", "#ffffff");
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/* ------------------------------------------------------------------- build */

/** Build the distant city. Add `group` to the scene and call `update(t)` each frame. */
export function citySkyline(seed = 3, options: CitySkylineOptions = {}): CitySkyline {
  const rand = mulberry32(seed * 2654435761 + 17);
  const blocks = layout(rand);
  const build = new Builder();

  const beaconPos: number[] = [];
  const beaconPhase: number[] = [];
  const beaconMode: number[] = [];
  const beaconSize: number[] = [];
  const beacon = (x: number, y: number, z: number, flashing: boolean, phase: number, size = 1.4) => {
    beaconPos.push(x, y, z);
    beaconPhase.push(phase);
    beaconMode.push(flashing ? 1 : 0);
    beaconSize.push(size);
  };

  // Rooftop sign candidates: mid-height, unrotated, within ~150 m.
  const signHosts: { b: Block; score: number }[] = [];

  for (const b of blocks) {
    const style = rand();
    const info = [rand(), 3.1 + rand() * 0.9, style < 0.45 ? 2.6 + rand() * 0.9 : style < 0.8 ? 1.4 + rand() * 0.5 : 1.8 + rand() * 0.4, style];
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    const at = (lx: number, lz: number): [number, number] => [b.x + lx * c + lz * s, b.z - lx * s + lz * c];

    let roofHW = b.hw;
    let roofHD = b.hd;
    let roofY = b.h;
    let roofX = b.x;
    let roofZ = b.z;
    if (b.h > 24 && rand() < 0.3) {
      // Setback: a lower podium and a narrower shaft.
      const podium = b.h * (0.3 + rand() * 0.25);
      build.box(b.x, b.z, b.yaw, b.hw, b.hd, -1, podium, KIND_WALL, info);
      roofHW = b.hw * (0.55 + rand() * 0.25);
      roofHD = b.hd * (0.55 + rand() * 0.25);
      const [ox, oz] = at((rand() * 2 - 1) * (b.hw - roofHW), (rand() * 2 - 1) * (b.hd - roofHD));
      roofX = ox;
      roofZ = oz;
      build.box(ox, oz, b.yaw, roofHW, roofHD, podium - 0.1, b.h, KIND_WALL, info);
    } else {
      build.box(b.x, b.z, b.yaw, b.hw, b.hd, -1, b.h, KIND_WALL, info);
    }
    const local = (lx: number, lz: number): [number, number] => [roofX + lx * c + lz * s, roofZ - lx * s + lz * c];
    const clutterInfo = [0, 3, 2, 0];

    // Parapet lip.
    if (rand() < 0.5) build.box(roofX, roofZ, b.yaw, roofHW + 0.15, roofHD + 0.15, roofY - 0.2, roofY + 0.9, KIND_ROOF, clutterInfo);
    // Stair / lift penthouse.
    if (rand() < 0.6) {
      const pw = 1.5 + rand() * 1.5;
      const pd = 1.5 + rand() * 1.5;
      const [px, pz] = local((rand() * 2 - 1) * Math.max(0, roofHW - pw - 0.5), (rand() * 2 - 1) * Math.max(0, roofHD - pd - 0.5));
      build.box(px, pz, b.yaw, pw, pd, roofY, roofY + 2.6 + rand() * 1.6, KIND_ROOF, clutterInfo);
    }
    // Water tank on a stand.
    if (rand() < 0.45) {
      const tr = 1.0 + rand() * 0.9;
      const [tx, tz] = local((rand() * 2 - 1) * Math.max(0, roofHW - tr - 0.6), (rand() * 2 - 1) * Math.max(0, roofHD - tr - 0.6));
      const leg = 1.2 + rand() * 1.2;
      build.box(tx, tz, b.yaw, tr * 0.75, tr * 0.75, roofY, roofY + leg, KIND_ROOF, clutterInfo);
      build.cylinder(tx, tz, tr, roofY + leg, roofY + leg + 1.8 + rand() * 1.4);
    }
    // Plant boxes.
    const units = Math.floor(rand() * 3);
    for (let k = 0; k < units; k++) {
      const uw = 0.6 + rand() * 1.4;
      const ud = 0.6 + rand() * 1.4;
      const [ux, uz] = local((rand() * 2 - 1) * Math.max(0, roofHW - uw - 0.4), (rand() * 2 - 1) * Math.max(0, roofHD - ud - 0.4));
      build.box(ux, uz, b.yaw, uw, ud, roofY, roofY + 0.8 + rand() * 1.4, KIND_ROOF, clutterInfo);
    }
    // Antenna mast(s).
    const tall = b.h >= 45;
    if (rand() < (tall ? 0.75 : 0.25)) {
      const mh = tall ? 10 + rand() * 12 : 4 + rand() * 8;
      const mw = tall ? 0.35 : 0.14;
      const [mx, mz] = local((rand() * 2 - 1) * roofHW * 0.5, (rand() * 2 - 1) * roofHD * 0.5);
      build.box(mx, mz, b.yaw, mw, mw, roofY, roofY + mh, KIND_ROOF, clutterInfo);
      const bars = 1 + Math.floor(rand() * 3);
      for (let k = 0; k < bars; k++) {
        const by = roofY + mh * (0.45 + 0.5 * (k / Math.max(1, bars)));
        build.box(mx, mz, b.yaw + (k % 2 ? Math.PI / 2 : 0), 1.2 + rand() * 1.5, 0.06, by, by + 0.12, KIND_ROOF, clutterInfo);
      }
      if (tall) beacon(mx, roofY + mh + 0.4, mz, true, rand() * 0.15, 1.6);
    }
    // Obstruction lights on the roof corners of tall blocks.
    if (tall) {
      const flashing = b.h >= 60;
      const phase = rand() * 0.15;
      for (const [sx, sz] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const [lx, lz] = local(sx * (roofHW - 0.3), sz * (roofHD - 0.3));
        beacon(lx, roofY + 1.2, lz, flashing, phase);
      }
      if (b.h >= 70) {
        // Intermediate steady lights halfway up.
        const [lx, lz] = at(b.hw + 0.1, b.hd + 0.1);
        beacon(lx, b.h * 0.5, lz, false, 0, 1.0);
        const [mx, mz] = at(-b.hw - 0.1, -b.hd - 0.1);
        beacon(mx, b.h * 0.5, mz, false, 0, 1.0);
      }
    }
    if (b.yaw === 0 && b.h > 14 && b.h < 46 && b.r < 150 && roofHW === b.hw) {
      // Prefer blocks seen past the ends of the lane.
      const pastEnds = b.z > KEEP_NEAR_Z || b.z < KEEP_FAR_Z ? 1 : 0;
      signHosts.push({ b, score: pastEnds * 2 + rand() + (b.r < 100 ? 0.5 : 0) });
    }
  }

  // Dark ground apron (wet asphalt) around and past the ends of the street.
  const G = 20;
  const groundInfo = [0, 3, 2, 0];
  for (let gx = -260; gx < 260; gx += G) {
    for (let gz = -300; gz < 260; gz += G) {
      if (!clearOfStreet(gx, gx + G, gz, gz + G)) continue;
      const y = -0.06;
      build.quad(
        [
          [gx, y, gz + G],
          [gx + G, y, gz + G],
          [gx + G, y, gz],
          [gx, y, gz],
        ],
        [0, 1, 0],
        [
          [0, 0],
          [0, 0],
          [0, 0],
          [0, 0],
        ],
        0,
        KIND_GROUND,
        groundInfo,
      );
    }
  }

  // Rooftop signs.
  const signPos: number[] = [];
  const signUv: number[] = [];
  const signId: number[] = [];
  const canDrawSigns = typeof document !== "undefined";
  signHosts.sort((p, q) => q.score - p.score);
  const used: Block[] = [];
  for (const { b } of signHosts) {
    if (!canDrawSigns || used.length >= SIGN_SLOTS.length) break;
    if (used.some((u) => Math.hypot(u.x - b.x, u.z - b.z) < 50)) continue;
    const slot = SIGN_SLOTS[used.length];
    // Face the side of the block that looks towards the lane.
    const tz = Math.min(STREET_Z1, Math.max(STREET_Z0, b.z));
    const dx = -b.x;
    const dz = tz - b.z;
    let nx = 0;
    let nz = 0;
    let half: number;
    let edge: number;
    if (Math.abs(dx) > Math.abs(dz)) {
      nx = Math.sign(dx);
      half = b.hd;
      edge = b.hw;
    } else {
      nz = Math.sign(dz);
      half = b.hw;
      edge = b.hd;
    }
    const w = Math.min(slot.w, half * 2 - 0.6);
    const h = slot.h * (w / slot.w);
    const y0 = b.h + 1.4;
    const y1 = y0 + h;
    // Centre on the facing edge; t = (nz, -nx) is the viewer's right when facing it.
    const cx = b.x + nx * (edge - 0.6);
    const cz = b.z + nz * (edge - 0.6);
    const tx = nz;
    const tzv = -nx;
    const p0 = [cx - tx * w * 0.5, y0, cz - tzv * w * 0.5];
    const p1 = [cx + tx * w * 0.5, y0, cz + tzv * w * 0.5];
    const p2 = [cx + tx * w * 0.5, y1, cz + tzv * w * 0.5];
    const p3 = [cx - tx * w * 0.5, y1, cz - tzv * w * 0.5];
    const [rx, ry, rw, rh] = slot.rect;
    const u0 = rx / ATLAS;
    const u1 = (rx + rw) / ATLAS;
    const v1 = 1 - ry / ATLAS;
    const v0 = 1 - (ry + rh) / ATLAS;
    const quad = [p0, p1, p2, p0, p2, p3];
    const uvs = [
      [u0, v0],
      [u1, v0],
      [u1, v1],
      [u0, v0],
      [u1, v1],
      [u0, v1],
    ];
    for (let k = 0; k < 6; k++) {
      signPos.push(quad[k][0], quad[k][1], quad[k][2]);
      signUv.push(uvs[k][0], uvs[k][1]);
      signId.push(used.length);
    }
    // Dark backing box and legs, so the back and the frame read as silhouette.
    const bx = cx - nx * 0.35;
    const bz = cz - nz * 0.35;
    const bw = nx !== 0 ? 0.25 : w * 0.5 + 0.2;
    const bd = nx !== 0 ? w * 0.5 + 0.2 : 0.25;
    build.box(bx, bz, 0, bw, bd, y0 - 0.2, y1 + 0.2, KIND_ROOF, groundInfo);
    for (const side of [-0.35, 0.35]) {
      const lx = bx + tx * w * side - nx * 0.8;
      const lz = bz + tzv * w * side - nz * 0.8;
      build.box(lx, lz, 0, 0.12, 0.12, b.h, y0, KIND_ROOF, groundInfo);
    }
    used.push(b);
  }

  /* ------------------------------------------------------------ materials */

  const farLimit = (options.cameraFar ?? 120) * 0.93;
  const fogUniforms = () => {
    const u = UniformsUtils.clone(UniformsLib.fog);
    // Defaults if the scene has no FogExp2 (three refreshes these when it does).
    u.fogColor.value = new Color("#1c2331");
    u.fogDensity.value = 0.016;
    return u;
  };
  const shared = {
    farLimit: new Uniform(farLimit),
    hazeScale: new Uniform(options.haze ?? 0.55),
    glowScale: new Uniform(options.glow ?? 0.4),
  };
  const time = new Uniform(0);

  const blockMaterial = new ShaderMaterial({
    name: "CitySkylineBlocks",
    vertexShader: blockVertex,
    fragmentShader: blockFragment,
    uniforms: { ...fogUniforms(), ...shared, windowIntensity: new Uniform(options.windows ?? 0.6) },
    fog: true,
    toneMapped: false,
  });
  const blockGeometry = build.geometry();
  const blocksMesh = new Mesh(blockGeometry, blockMaterial);
  blocksMesh.name = "skyline-blocks";

  const group = new Group();
  group.name = "city-skyline";
  group.add(blocksMesh);

  let signTexture: Texture | undefined;
  let signGeometry: BufferGeometry | undefined;
  let signMaterial: ShaderMaterial | undefined;
  if (signPos.length) {
    signTexture = signAtlas();
    signGeometry = new BufferGeometry();
    signGeometry.setAttribute("position", new Float32BufferAttribute(signPos, 3));
    signGeometry.setAttribute("uv", new Float32BufferAttribute(signUv, 2));
    signGeometry.setAttribute("aSign", new Float32BufferAttribute(signId, 1));
    signGeometry.computeBoundingSphere();
    signMaterial = new ShaderMaterial({
      name: "CitySkylineSigns",
      vertexShader: signVertex,
      fragmentShader: signFragment,
      uniforms: { ...fogUniforms(), ...shared, map: new Uniform(signTexture), time, neon: new Uniform(options.neon ?? 1.6) },
      fog: true,
      toneMapped: false,
    });
    const signs = new Mesh(signGeometry, signMaterial);
    signs.name = "skyline-signs";
    group.add(signs);
  }

  const beaconGeometry = new BufferGeometry();
  beaconGeometry.setAttribute("position", new Float32BufferAttribute(beaconPos, 3));
  beaconGeometry.setAttribute("aPhase", new Float32BufferAttribute(beaconPhase, 1));
  beaconGeometry.setAttribute("aMode", new Float32BufferAttribute(beaconMode, 1));
  beaconGeometry.setAttribute("aSize", new Float32BufferAttribute(beaconSize, 1));
  beaconGeometry.computeBoundingSphere();
  const beaconMaterial = new ShaderMaterial({
    name: "CitySkylineBeacons",
    vertexShader: beaconVertex,
    fragmentShader: beaconFragment,
    uniforms: { ...fogUniforms(), ...shared, time, pointScale: new Uniform(options.pointScale ?? 900), beacons: new Uniform(options.beacons ?? 3) },
    fog: true,
    toneMapped: false,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const beacons = new Points(beaconGeometry, beaconMaterial);
  beacons.name = "skyline-beacons";
  beacons.renderOrder = 1;
  group.add(beacons);

  group.traverse((o) => {
    o.castShadow = false;
    o.receiveShadow = false;
    // Far backdrop: depth-compressed in the shader, so CPU culling and
    // raycasts against true positions would be wrong. Keep it out of both.
    o.frustumCulled = false;
    o.raycast = () => {};
  });

  return {
    group,
    update(t: number) {
      time.value = t;
    },
    dispose() {
      blockGeometry.dispose();
      blockMaterial.dispose();
      beaconGeometry.dispose();
      beaconMaterial.dispose();
      signGeometry?.dispose();
      signMaterial?.dispose();
      signTexture?.dispose();
    },
  };
}
