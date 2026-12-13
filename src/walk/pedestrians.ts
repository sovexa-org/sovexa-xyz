/** People in the lane: now and then someone walks in from the near street,
 * comes out of a shop or a block of flats, and walks the lane under the rain.
 *
 * Five regulars, each with a few errands:
 *  - a salaryman in charcoal with a clear vinyl umbrella and a briefcase,
 *    going home into the flats on the left or coming out of the flats on the
 *    right;
 *  - a commuter in trench-coat beige with a mask, dark umbrella and a tote on
 *    the shoulder, in or out of the kissa, or into the yakitori (the role is
 *    still called "woman");
 *  - a delivery rider in a rain jacket and helmet pushing a mamachari with a
 *    box on his back, who stops at a block of flats, waits and turns back;
 *  - someone in an olive raincoat with the hood up, who walks to the end,
 *    looks at the Sovexa window for a while and turns back, or goes into the
 *    ramen shop;
 *  - an older, grey-haired regular in a flat cap with a clear umbrella, who
 *    closes it under the eave and slides into the izakaya or the ramen shop
 *    (or comes out of the izakaya).
 *
 * The far end is closed by the Sovexa shop, so every errand starts or ends at
 * the near street (out of sight round the corner, |x| = 4.6) or in a doorway.
 * Paths: rails along the lane at |x| = 1.45, in along the left one and out
 * along the right one (keeping left; 1.3 for the rider, whose bike is on his
 * right, toward the middle), clear of every collider in layout.ts and
 * umbrellas.ts, with rounded corners into the doors and round the corners of
 * the near street. One errand per doorway at a time, and nobody sets off while
 * someone is at the lane mouth or about to leave through it.
 *
 * A person follows the rail with a lateral offset that the avoidance sets:
 * anything ahead within 4.5 m (the player, another person, a bike) is passed
 * with a smooth sidestep when the lane has room there (the room is worked out
 * from the colliders over the next 2.5 m), otherwise they slow and stop about a
 * metre short; the player coming up from behind is given room too. A hard check
 * never lets a step bring them within 0.72 m of the player. Blocked by the
 * player for 6 s, they give up: turn round and leave by the other side of the
 * lane if the player stands on theirs, or go back indoors; two people stuck
 * face to face squeeze past. At most two are out at once.
 *
 * `group.userData.lanePeople()` returns a snapshot of their state for tests;
 * `group.userData.ready` resolves once the model has loaded (nobody sets off
 * before that).
 *
 * Bodies: "Sam" (Innerscene, adapted from MakeHuman, CC0), a clothed,
 * skinned adult, one instance each (SkeletonUtils clone; geometry and textures
 * shared), loaded from public/walk/models/people/sam.glb. Each has its own
 * mixer: a walk chosen by role (brisk for the salaryman, the carry walk for the
 * umbrella-and-tote commuter and the rider pushing his bike, relaxed for the
 * others) played at the speed they travel, so the feet do not slide, and
 * cross-faded with the idle when they stop at a door or wait. After the mixer,
 * the legs and arms are posed on top: the rig's feet (free bones, set wide
 * apart like its splayed bind pose) are brought in under the hips and the legs
 * re-solved to them with two-bone IK, knees forward; two-bone IK holds the
 * umbrella hand steady in front of the chest with the fingers closed round the
 * shaft (or on the bike's bar), a bag damps its arm's swing, and a free arm's
 * swing is damped and kept in by the side. Variety comes from per-person
 * materials (top, trousers, shoes, skin and hair tints), size and build, and
 * what they wear over the model: hood, flat cap, helmet, a mask fitted to the
 * face, the delivery box. The model's long-sleeved top is tailored in the
 * shader into a suit jacket, a trench coat, a zipped jacket or a raincoat
 * (lapels, plackets, buttons, belt, pockets, seams and a weave in the normal;
 * see TAILOR), and coats get a skirt below the hips skinned to the pelvis and
 * thighs, giving way where a stride swings a leg into it (see buildCoat). Wet:
 * hems soaked dark and glossy, damp hair, a sheen on the skin, glossy shoes,
 * shoulders soaked on those without an umbrella.
 * They sample the baked light probes like the street, receive shadows and cast
 * none. Past 12 m a simplified set of meshes on the same skeleton is drawn,
 * and posed one frame in three (carried along rigidly in between).
 *
 * Umbrellas: a ribbed canopy with sagging panels and a scalloped rim, ribs and
 * tips, shaft and J handle; clear vinyl (translucent, clearcoat) or dark
 * fabric, both beaded with a droplet normal map. They close and lower before a
 * door and open on the way out. Drips run off the rib tips and footsteps
 * splash (one line-segment pool). Blob shadows sit under people and the bike.
 *
 * Appearing and vanishing (near street out of sight, doorways) uses a dithered
 * fade on the model and the props alike, so everything stays opaque and cheap.
 *
 * Draw calls: six per visible person (skin, eyes, brows, hair, clothes,
 * shoes; one more for a mask, one more for a coat's skirt), and for everyone together:
 * worn and carried props (1), vinyl canopies (1), dark canopies (1), drips and
 * splashes (1), blob shadows (1). Nothing casts shadows.
 *
 * Per frame on the CPU: one skeleton per person (shared by all its meshes, so
 * the bone matrices are flattened and uploaded once), clips pruned of the
 * tracks that never move, a clip that would not show not evaluated, nobody
 * posed while faded out, the figures' matrices updated by the pose and skipped
 * by the renderer's scene pass, only changed vertex ranges uploaded, and no
 * allocation. */
import {
  type AnimationAction,
  type AnimationClip,
  AnimationMixer,
  type Bone,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  type ColorRepresentation,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  LineBasicMaterial,
  LineSegments,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  RepeatWrapping,
  RGBAFormat,
  SkinnedMesh,
  Sphere,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  Vector4,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { type Box, colliders } from "./layout";
import { installProbes } from "./probes";
import { frontAfterBack, rainyPropColliders } from "./umbrellas";

export interface LanePeople {
  /** World-space group; add it at the origin. */
  group: Group;
  /** Advance people, umbrellas, drips. `t` elapsed seconds, `dt` frame step, player ground position. */
  tick(t: number, dt: number, playerX: number, playerZ: number): void;
  /** Hide these for reflection captures and the GI bake. */
  transient: Object3D[];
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

const range = (rng: Rng, a: number, b: number) => a + (b - a) * rng();
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const TAU = Math.PI * 2;
const wrapPi = (a: number) => a - TAU * Math.round(a / TAU);

const UP = new Vector3(0, 1, 0);
const XAXIS = new Vector3(1, 0, 0);
const ZAXIS = new Vector3(0, 0, 1);

/* ------------------------------------------------------------------ plan */

/** The near cross street: people walk along its lane-side edge, out of sight past |x| = 4.6. */
const NEAR_Z = 14.45;
const SPAWN_X = 4.6;
/** Lane rails (|x|): walkers and the rider (whose bike is on his right, toward the middle). */
const RAIL_X = 1.45;
const BIKE_X = 1.3;
/** The facades' gutter strip begins here; the walls at |x| = 3. */
const KERB_X = 2.68;
const PLAYER_R = 0.35;
/** Never closer than this to the player (centre to centre). */
const HARD = 0.72;
const LOOK = 4.5;
const MARGIN = 0.42;
const MAX_OUT = 2;

interface Door {
  side: -1 | 1;
  z: number;
  /** |x| under the eave or portal canopy, where umbrellas are closed or opened. */
  eave: number;
  /** Seconds to slide or unlock the door. */
  pause: number;
}

/** Door centres (street.ts: eateries' sliding doors at the lot centre, flats'
 * entrances at lot-local x = L/2 - 1.3), kept clear of menu boards and stands. */
const DOORS = {
  izakaya: { side: -1, z: -1.6, eave: 2.25, pause: 0.7 },
  kissa: { side: 1, z: -8.5, eave: 2.25, pause: 0.7 },
  ramen: { side: -1, z: -19.3, eave: 2.25, pause: 0.7 },
  yakitori: { side: 1, z: -20.0, eave: 2.25, pause: 0.7 },
  flatsL: { side: -1, z: -26.7, eave: 2.0, pause: 1.3 },
  flatsR: { side: 1, z: -25.3, eave: 2.0, pause: 1.3 },
} satisfies Record<string, Door>;
type DoorName = keyof typeof DOORS;

const groundAt = (x: number, z: number) => (z < 14 ? 0.04 * smooth(KERB_X - 0.05, KERB_X + 0.05, Math.abs(x)) : 0);

/* ------------------------------------------------------------------ rails */

interface Rail {
  x: Float32Array;
  z: Float32Array;
  s: Float32Array;
  len: number;
}

interface RailPoint {
  x: number;
  z: number;
  hx: number;
  hz: number;
}

/** A polyline with its corners rounded (quadratic, up to `radius`), sampled every 5 cm. */
function makeRail(pts: [number, number][], radius = 0.8): Rail {
  const out: [number, number][] = [pts[0]];
  const push = (x: number, z: number) => {
    const [px, pz] = out[out.length - 1];
    const d = Math.hypot(x - px, z - pz);
    const n = Math.max(1, Math.ceil(d / 0.05));
    for (let i = 1; i <= n; i++) out.push([px + ((x - px) * i) / n, pz + ((z - pz) * i) / n]);
  };
  for (let i = 1; i < pts.length - 1; i++) {
    const [ax, az] = pts[i - 1];
    const [px, pz] = pts[i];
    const [bx, bz] = pts[i + 1];
    const la = Math.hypot(px - ax, pz - az);
    const lb = Math.hypot(bx - px, bz - pz);
    const d = Math.min(radius, la / 2, lb / 2);
    if (d < 1e-3) {
      push(px, pz);
      continue;
    }
    const sx = px + ((ax - px) / la) * d;
    const sz = pz + ((az - pz) / la) * d;
    const ex = px + ((bx - px) / lb) * d;
    const ez = pz + ((bz - pz) / lb) * d;
    push(sx, sz);
    const n = Math.max(2, Math.ceil((2 * d) / 0.05));
    for (let j = 1; j <= n; j++) {
      const t = j / n;
      const u = 1 - t;
      out.push([u * u * sx + 2 * u * t * px + t * t * ex, u * u * sz + 2 * u * t * pz + t * t * ez]);
    }
  }
  push(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  const x = new Float32Array(out.length);
  const z = new Float32Array(out.length);
  const s = new Float32Array(out.length);
  out.forEach(([px, pz], i) => {
    x[i] = px;
    z[i] = pz;
    if (i) s[i] = s[i - 1] + Math.hypot(px - out[i - 1][0], pz - out[i - 1][1]);
  });
  return { x, z, s, len: s[out.length - 1] };
}

function railAt(r: Rail, s: number, out: RailPoint): RailPoint {
  const n = r.s.length;
  const t = clamp(s, 0, r.len);
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (r.s[mid] <= t) lo = mid;
    else hi = mid;
  }
  const seg = r.s[hi] - r.s[lo] || 1;
  const f = (t - r.s[lo]) / seg;
  out.x = r.x[lo] + (r.x[hi] - r.x[lo]) * f;
  out.z = r.z[lo] + (r.z[hi] - r.z[lo]) * f;
  // Heading over a short window, so it turns smoothly through the corners.
  const a = Math.max(0, lo - 2);
  const b = Math.min(n - 1, hi + 2);
  const dx = r.x[b] - r.x[a];
  const dz = r.z[b] - r.z[a];
  const l = Math.hypot(dx, dz) || 1;
  out.hx = dx / l;
  out.hz = dz / l;
  return out;
}

/** Arc length at the rail sample nearest (x, z). */
function railS(r: Rail, x: number, z: number): number {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < r.s.length; i++) {
    const d = (r.x[i] - x) ** 2 + (r.z[i] - z) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return r.s[best];
}

/* ------------------------------------------------------------- prop bones */

/* Props are skinned on the CPU to a handful of bones. HEAD, NECK and CHEST
 * follow the character's own bones and their geometry is authored in the
 * model's space (Sam stands facing +z, left is +x, feet at y = 0, top of the
 * hair at 1.787); the others are placed directly and authored at their pivot. */
const HEAD = 0;
const NECK = 1;
const CHEST = 2;
const UMB = 3;
const BAG = 4;
const BIKE = 5;
const F_WHEEL = 6;
const R_WHEEL = 7;
const NB = 8;

/* --------------------------------------------------------------- geometry */

interface Ring {
  y: number;
  rx: number;
  rz?: number;
  x?: number;
  z?: number;
}

/** A closed stack of elliptical rings, listed top to bottom, normals outward. */
function rings(list: Ring[], seg = 14, capTop = true, capBottom = true): BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const r of list) {
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * TAU;
      pos.push((r.x ?? 0) + r.rx * Math.cos(a), r.y, (r.z ?? 0) + (r.rz ?? r.rx) * Math.sin(a));
    }
  }
  for (let i = 0; i < list.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j;
      const b = i * seg + ((j + 1) % seg);
      const c = (i + 1) * seg + j;
      const d = (i + 1) * seg + ((j + 1) % seg);
      idx.push(a, b, c, b, d, c);
    }
  }
  if (capTop) {
    const t = pos.length / 3;
    const r = list[0];
    pos.push(r.x ?? 0, r.y, r.z ?? 0);
    for (let j = 0; j < seg; j++) idx.push(t, (j + 1) % seg, j);
  }
  if (capBottom) {
    const t = pos.length / 3;
    const L = list.length - 1;
    const r = list[L];
    pos.push(r.x ?? 0, r.y, r.z ?? 0);
    for (let j = 0; j < seg; j++) idx.push(t, L * seg + j, L * seg + ((j + 1) % seg));
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function ellipsoid(rx: number, ry: number, rz: number, cx: number, cy: number, cz: number, ws = 14, hs = 10, thetaLength = Math.PI, phiStart = 0, phiLength = TAU): BufferGeometry {
  const g = new SphereGeometry(1, ws, hs, phiStart, phiLength, 0, thetaLength);
  g.applyMatrix4(new Matrix4().makeScale(rx, ry, rz).setPosition(cx, cy, cz));
  return g;
}

/** A cylinder from a to b. */
function tube(a: Vector3, b: Vector3, r0: number, r1 = r0, seg = 6): BufferGeometry {
  const d = b.clone().sub(a);
  const len = d.length();
  const g = new CylinderGeometry(r1, r0, len, seg, 1, false);
  const q = new Quaternion().setFromUnitVectors(UP, d.normalize());
  g.applyMatrix4(new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new Vector3(1, 1, 1)));
  return g;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0): BufferGeometry {
  const g = new BoxGeometry(w, h, d);
  g.applyMatrix4(new Matrix4().makeRotationX(rx).setPosition(x, y, z));
  return g;
}

/** Turn a shell inside out (for the inner face of a hood). */
function flip(g: BufferGeometry): BufferGeometry {
  const idx = g.index!.array;
  const out: number[] = [];
  for (let i = 0; i < idx.length; i += 3) out.push(idx[i], idx[i + 2], idx[i + 1]);
  g.setIndex(out);
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return g;
}

/** Vertex data for one draw call's share of one person. */
interface PartData {
  pos: Float32Array;
  nrm: Float32Array;
  /** Positions and normals with the umbrella closed (equal to pos/nrm elsewhere). */
  cpos: Float32Array;
  cnrm: Float32Array;
  col: Float32Array;
  rough: Float32Array;
  uv: Float32Array;
  b0: Uint8Array;
  idx: Uint32Array;
  count: number;
}

interface AddOpts {
  bone: number;
  color: ColorRepresentation | ((p: Vector3, n: Vector3) => Color);
  rough: number | ((p: Vector3, n: Vector3) => number);
  /** Map an open-umbrella vertex (and normal) to its closed place, in place. */
  closed?: (p: Vector3, n: Vector3) => void;
}

class Acc {
  pos: number[] = [];
  nrm: number[] = [];
  cpos: number[] = [];
  cnrm: number[] = [];
  col: number[] = [];
  rough: number[] = [];
  uv: number[] = [];
  b0: number[] = [];
  idx: number[] = [];

  add(geo: BufferGeometry, o: AddOpts): void {
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const pa = geo.attributes.position;
    const na = geo.attributes.normal;
    const ua = geo.attributes.uv;
    const base = this.pos.length / 3;
    const v = new Vector3();
    const n = new Vector3();
    const cv = new Vector3();
    const cn = new Vector3();
    const c = new Color();
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i);
      n.fromBufferAttribute(na, i);
      if (typeof o.color === "function") c.copy(o.color(v, n));
      else c.set(o.color);
      const r = typeof o.rough === "function" ? o.rough(v, n) : o.rough;
      cv.copy(v);
      cn.copy(n);
      o.closed?.(cv, cn);
      this.pos.push(v.x, v.y, v.z);
      this.cpos.push(cv.x, cv.y, cv.z);
      this.nrm.push(n.x, n.y, n.z);
      this.cnrm.push(cn.x, cn.y, cn.z);
      this.col.push(c.r, c.g, c.b);
      this.rough.push(r);
      this.uv.push(ua ? ua.getX(i) : 0, ua ? ua.getY(i) : 0);
      this.b0.push(o.bone);
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) this.idx.push(base + geo.index.getX(i));
    else for (let i = 0; i < pa.count; i++) this.idx.push(base + i);
    geo.dispose();
  }

  data(): PartData {
    return {
      pos: new Float32Array(this.pos),
      nrm: new Float32Array(this.nrm),
      cpos: new Float32Array(this.cpos),
      cnrm: new Float32Array(this.cnrm),
      col: new Float32Array(this.col),
      rough: new Float32Array(this.rough),
      uv: new Float32Array(this.uv),
      b0: new Uint8Array(this.b0),
      idx: new Uint32Array(this.idx),
      count: this.pos.length / 3,
    };
  }
}

/* ------------------------------------------------------------------ looks */

type Role = "salaryman" | "woman" | "rider" | "hood" | "regular";
/** Clips kept in sam.glb (played in place). */
type Clip = "Walk_Relaxed" | "Walk_Brisk" | "Walk_Carry" | "Idle_Standing";
/** Travel speed of each walk at the file's own scale (its root node is scaled 1.058), m/s. */
const CLIP_SPEED: Record<Clip, number> = { Walk_Relaxed: 1.3, Walk_Brisk: 1.7, Walk_Carry: 1.2, Idle_Standing: 1 };
const FILE_SCALE = 1.0581554;
/** Top of the hair in model units. */
const MODEL_TOP = 1.787;

interface Look {
  role: Role;
  /** Height to the top of the head, metres. */
  height: number;
  /** Width and depth relative to the height. */
  build: number;
  speed: number;
  gait: Clip;
  top: string;
  topRough: number;
  trousers: string;
  trouserRough: number;
  /** Tints over the model's own textures. */
  shoes: string;
  skin: string;
  hairColor: string;
  head: "cap" | "helmet" | "hood" | "mask" | null;
  hatColor: string;
  umbrella: "clear" | "dark" | null;
  umbrellaColor: string;
  bag: "briefcase" | "tote" | "box" | null;
  bike: boolean;
  /** What the top is made to read as (see dressMaterial): a knit, a suit
   * jacket, a trench coat, a zipped jacket, a zipped raincoat. */
  outer: Outer;
  /** Shirt or inner layer showing in a jacket's opening, and the tie. */
  inner: string;
  tie: string;
  /** Bottom of the coat's skirt (model units, 0 = none), its flare, and whether its fronts part (a suit jacket). */
  hem: number;
  flare: number;
  cutaway: boolean;
  /** Reflective band round the chest and sleeves. */
  reflect: boolean;
  trips: Trip[];
}

type Outer = "knit" | "suit" | "trench" | "zip" | "raincoat";
const OUTER_ID: Record<Outer, number> = { knit: 0, suit: 1, trench: 2, zip: 3, raincoat: 4 };

type Trip = `in:${DoorName}` | `out:${DoorName}` | `deliver:${"flatsL" | "flatsR"}` | "far";

const LOOKS: Look[] = [
  {
    role: "salaryman", height: 1.73, build: 1.0, speed: 1.42, gait: "Walk_Brisk", top: "#23262e", topRough: 0.74, trousers: "#1c1e24", trouserRough: 0.7,
    shoes: "#2c2522", skin: "#f1dccd", hairColor: "#141210", head: null, hatColor: "#000000",
    umbrella: "clear", umbrellaColor: "#e6eef2", bag: "briefcase", bike: false,
    outer: "suit", inner: "#c4c9cf", tie: "#3a1e2b", hem: 0.785, flare: 0.012, cutaway: true, reflect: false,
    trips: ["in:flatsL", "out:flatsR"],
  },
  {
    role: "woman", height: 1.67, build: 0.96, speed: 1.22, gait: "Walk_Carry", top: "#8f7a58", topRough: 0.66, trousers: "#1b1819", trouserRough: 0.72,
    shoes: "#3a2c24", skin: "#f6e2d4", hairColor: "#2b1d16", head: "mask", hatColor: "#e4e6e8",
    umbrella: "dark", umbrellaColor: "#1c2338", bag: "tote", bike: false,
    outer: "trench", inner: "#4a423c", tie: "#000000", hem: 0.47, flare: 0.05, cutaway: false, reflect: false,
    trips: ["out:kissa", "in:kissa", "in:yakitori"],
  },
  {
    role: "rider", height: 1.76, build: 1.03, speed: 1.02, gait: "Walk_Carry", top: "#1f2b39", topRough: 0.42, trousers: "#121417", trouserRough: 0.5,
    shoes: "#55504c", skin: "#e6c9b4", hairColor: "#1a1714", head: "helmet", hatColor: "#2a2d32",
    umbrella: null, umbrellaColor: "#000000", bag: "box", bike: true,
    outer: "zip", inner: "#000000", tie: "#000000", hem: 0, flare: 0, cutaway: false, reflect: true,
    trips: ["deliver:flatsR", "deliver:flatsL"],
  },
  {
    role: "hood", height: 1.69, build: 1.0, speed: 1.34, gait: "Walk_Relaxed", top: "#465039", topRough: 0.36, trousers: "#23252b", trouserRough: 0.66,
    shoes: "#262626", skin: "#efd6c4", hairColor: "#18140f", head: "hood", hatColor: "#465039",
    umbrella: null, umbrellaColor: "#000000", bag: null, bike: false,
    outer: "raincoat", inner: "#000000", tie: "#000000", hem: 0.645, flare: 0.025, cutaway: false, reflect: false,
    trips: ["far", "in:ramen"],
  },
  {
    role: "regular", height: 1.66, build: 1.04, speed: 1.12, gait: "Walk_Relaxed", top: "#2c3029", topRough: 0.62, trousers: "#45464a", trouserRough: 0.74,
    shoes: "#3b2e25", skin: "#ecd0bb", hairColor: "#77736d", head: "cap", hatColor: "#3b352d",
    umbrella: "clear", umbrellaColor: "#dde8ee", bag: null, bike: false,
    outer: "zip", inner: "#000000", tie: "#000000", hem: 0, flare: 0, cutaway: false, reflect: false,
    trips: ["in:izakaya", "in:ramen", "out:izakaya"],
  },
];

/** The umbrella hand: right for everyone carrying one. */
const UMB_SIDE = -1;

/** Clear canopy: radius, apex height above the grip, drop to the rim. */
const CANOPY_R = 0.52;
const APEX = 0.88;
const DROP = 0.27;

/** Canopy height at fraction v of the radius, angle a (8 ribs). */
function canopyPoint(v: number, a: number, out: Vector3): Vector3 {
  const g = Math.abs(Math.sin(4 * a)); // 0 on a rib, 1 mid-panel
  const r = CANOPY_R * v * (1 - 0.05 * g * v);
  const y = APEX - DROP * v ** 1.7 - 0.02 * g * Math.sin(Math.PI * v) + 0.03 * g * v ** 6;
  return out.set(r * Math.cos(a), y, r * Math.sin(a));
}

/** Where a canopy point goes when the umbrella is closed: folded down the shaft. */
function closeCanopy(p: Vector3, n: Vector3): void {
  const r = Math.hypot(p.x, p.z);
  const a = Math.atan2(p.z, p.x);
  const v = clamp(r / CANOPY_R, 0, 1.05);
  const g = Math.abs(Math.sin(4 * a));
  const rc = 0.008 + 0.03 * Math.sin(Math.PI * Math.min(v, 1) * 0.85 + 0.15) * (0.55 + 0.45 * g);
  const below = APEX - p.y;
  const yc = APEX + 0.005 - v * 0.6 - below * 0.1;
  p.set(rc * Math.cos(a), yc, rc * Math.sin(a));
  n.set(Math.cos(a), 0.12, Math.sin(a)).normalize();
}

interface Built {
  body: PartData;
  vinyl: PartData;
  canopy: PartData;
}

/** Everything a person carries or wears over the model: hat, hood or mask,
 * bags, umbrella, bike. */
function buildProps(look: Look): Built {
  const body = new Acc();
  const vinyl = new Acc();
  const canopy = new Acc();
  const C = (hex: string) => new Color(hex);
  const tmp = new Color();
  const hat = C(look.hatColor);
  const tilt = (g: BufferGeometry, a: number, cy: number, cz = 0) => {
    g.translate(0, -cy, -cz);
    g.applyMatrix4(new Matrix4().makeRotationX(a));
    g.translate(0, cy, cz);
    return g;
  };

  // ---- head (model space; the skull is about 0.16 wide, 0.22 deep, its
  // centre near (0, 1.67, 0.045), the hair reaching y = 1.787)
  switch (look.head) {
    case "cap": {
      // Flat cap: a soft crown pulled forward over the brow, and a short peak.
      const wet = (_p: Vector3, n: Vector3) => tmp.copy(hat).multiplyScalar(n.y > 0.5 ? 0.82 : 1);
      body.add(tilt(ellipsoid(0.094, 0.068, 0.124, 0, 1.728, 0.036, 18, 8, Math.PI * 0.5), 0.12, 1.728, 0.036), { bone: HEAD, color: wet, rough: 0.82 });
      body.add(tilt(rings([{ y: 1.732, rx: 0.095, rz: 0.125, z: 0.036 }, { y: 1.712, rx: 0.088, rz: 0.115, z: 0.036 }], 18, false, false), 0.12, 1.728, 0.036), { bone: HEAD, color: hat, rough: 0.85 });
      body.add(tilt(ellipsoid(0.074, 0.008, 0.05, 0, 1.712, 0.158, 12, 4), 0.2, 1.712, 0.158), { bone: HEAD, color: tmp.copy(hat).multiplyScalar(0.8), rough: 0.8 });
      break;
    }
    case "helmet":
      body.add(ellipsoid(0.108, 0.104, 0.128, 0, 1.69, 0.042, 18, 10, Math.PI * 0.52), { bone: HEAD, color: hat, rough: 0.22 });
      body.add(rings([{ y: 1.69, rx: 0.109, rz: 0.129, z: 0.042 }, { y: 1.675, rx: 0.106, rz: 0.126, z: 0.042 }], 18, false, false), { bone: HEAD, color: "#15171a", rough: 0.4 });
      body.add(box(0.17, 0.01, 0.04, 0, 1.69, 0.18, 0.3), { bone: HEAD, color: "#15171a", rough: 0.4 });
      break;
    case "hood": {
      // A raincoat hood: snug over the crown, open at the face from the brow to
      // the chin, closed round the neck and spreading onto the collar. The
      // part above the jaw follows the head, the cowl below it the neck.
      const prof = [
        { y: 1.818, rx: 0.02, rz: 0.03, z: 0.035, open: 0 },
        { y: 1.8, rx: 0.068, rz: 0.088, z: 0.035, open: 0 },
        { y: 1.765, rx: 0.092, rz: 0.118, z: 0.037, open: 0.75 },
        { y: 1.715, rx: 0.1, rz: 0.128, z: 0.035, open: 1.0 },
        { y: 1.655, rx: 0.104, rz: 0.13, z: 0.03, open: 1.05 },
        { y: 1.6, rx: 0.1, rz: 0.122, z: 0.022, open: 0.95 },
        { y: 1.555, rx: 0.094, rz: 0.11, z: 0.008, open: 0.55 },
        { y: 1.525, rx: 0.1, rz: 0.106, z: -0.004, open: 0 },
        { y: 1.49, rx: 0.13, rz: 0.115, z: -0.015, open: 0 },
        { y: 1.465, rx: 0.155, rz: 0.12, z: -0.02, open: 0 },
      ];
      const SEG = 28;
      // One shell, its normals smoothed across the whole; then rows 0..6 go to
      // the head and rows 6..9 to the neck (row 6 in both, so they meet).
      const shell = (inset: number): [BufferGeometry, BufferGeometry] => {
        const pos: number[] = [];
        const quads: number[][] = prof.map(() => []);
        for (const r of prof) {
          for (let j = 0; j <= SEG; j++) {
            const a = (j / SEG) * TAU + Math.PI / 2; // j = 0 at the front (+z)
            pos.push((r.rx - inset) * Math.cos(a), r.y - (r === prof[0] ? inset : 0), r.z + (r.rz - inset) * Math.sin(a));
          }
        }
        for (let i = 0; i < prof.length - 1; i++) {
          const both = prof[i].open > 0 && prof[i + 1].open > 0;
          const open = Math.max(prof[i].open, prof[i + 1].open) * (both ? 1 : 0.5);
          for (let j = 0; j < SEG; j++) if (Math.abs(wrapPi(((j + 0.5) / SEG) * TAU)) >= open) quads[i].push(j);
        }
        const quadIdx = (i: number, j: number, base: number) => {
          const a0 = (i - base) * (SEG + 1) + j;
          const c0 = a0 + SEG + 1;
          return [a0, c0, a0 + 1, a0 + 1, c0, c0 + 1];
        };
        const whole = new BufferGeometry();
        whole.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
        whole.setIndex(quads.flatMap((q, i) => q.flatMap((j) => quadIdx(i, j, 0))));
        whole.computeVertexNormals();
        const part = (r0: number, r1: number) => {
          const g = new BufferGeometry();
          const from = r0 * (SEG + 1) * 3;
          const to = (r1 + 1) * (SEG + 1) * 3;
          g.setAttribute("position", new BufferAttribute((whole.attributes.position.array as Float32Array).slice(from, to), 3));
          g.setAttribute("normal", new BufferAttribute((whole.attributes.normal.array as Float32Array).slice(from, to), 3));
          const idx: number[] = [];
          for (let i = r0; i < r1; i++) for (const j of quads[i]) idx.push(...quadIdx(i, j, r0));
          g.setIndex(idx);
          return g;
        };
        const out: [BufferGeometry, BufferGeometry] = [part(0, 6), part(6, prof.length - 1)];
        whole.dispose();
        return out;
      };
      const hoodColor = (_p: Vector3, n: Vector3) => tmp.copy(hat).multiplyScalar(n.y > 0.4 ? 0.8 : 1);
      const hoodRough = (_p: Vector3, n: Vector3) => (n.y > 0.4 ? 0.2 : 0.3);
      const outer = shell(0);
      const inner = shell(0.008);
      [HEAD, NECK].forEach((bone, i) => {
        body.add(outer[i], { bone, color: hoodColor, rough: hoodRough });
        body.add(flip(inner[i]), { bone, color: tmp.copy(hat).multiplyScalar(0.4), rough: 0.7 });
      });
      break;
    }
    case "mask":
      // The mask itself is shrink-wrapped from the face (see faceMask); here its ear loops.
      for (const s of [1, -1]) body.add(tube(new Vector3(0.05 * s, 1.61, 0.14), new Vector3(0.085 * s, 1.632, 0.03), 0.0018, 0.0018, 4), { bone: HEAD, color: hat, rough: 0.9 });
      break;
  }

  if (look.bag === "box") {
    // Insulated delivery box on the back, and its shoulder straps.
    body.add(box(0.42, 0.44, 0.27, 0, 1.24, -0.285), { bone: CHEST, color: (p) => tmp.set(p.y > 1.45 ? "#3b3d41" : "#1d1e21"), rough: 0.45 });
    for (const s of [1, -1]) {
      // Over the shoulder and down the chest.
      const pts = [new Vector3(0.1 * s, 1.47, -0.14), new Vector3(0.1 * s, 1.5, -0.02), new Vector3(0.1 * s, 1.47, 0.07), new Vector3(0.105 * s, 1.34, 0.145), new Vector3(0.11 * s, 1.18, 0.14)];
      for (let i = 0; i < pts.length - 1; i++) body.add(tube(pts[i], pts[i + 1], 0.012, 0.012, 4), { bone: CHEST, color: "#1a1a1c", rough: 0.6 });
    }
  }

  // ---- bags (BAG bone, authored at the pivot)
  if (look.bag === "briefcase") {
    const handle = new TorusGeometry(0.042, 0.008, 6, 10, Math.PI);
    handle.rotateY(Math.PI / 2);
    handle.translate(0, -0.05, 0);
    body.add(handle, { bone: BAG, color: "#141415", rough: 0.4 });
    body.add(box(0.085, 0.29, 0.4, 0, -0.195, 0), { bone: BAG, color: "#101012", rough: 0.42 });
    body.add(box(0.088, 0.02, 0.405, 0, -0.08, 0), { bone: BAG, color: "#2a2a2c", rough: 0.3 });
  } else if (look.bag === "tote") {
    const wetBand = (y: number, hem: number, band: number) => 1 - smooth(hem, hem + band, y);
    for (const z of [0.06, -0.06]) body.add(box(0.008, 0.4, 0.025, 0.035, -0.2, z), { bone: BAG, color: "#9c927c", rough: 0.85 });
    body.add(box(0.07, 0.32, 0.31, 0.05, -0.53, 0), { bone: BAG, color: (p) => tmp.set("#b3a88f").multiplyScalar(1 - 0.35 * wetBand(p.y, -0.73, 0.06)), rough: 0.9 });
  }

  // ---- umbrella (UMB bone: grip at the origin, shaft up +y)
  if (look.umbrella) {
    const clear = look.umbrella === "clear";
    const plastic = clear ? "#e7ecee" : "#141416";
    const metal = clear ? "#c9cfd3" : "#2a2b2e";
    const grip = new CylinderGeometry(0.0135, 0.0135, 0.15, 8);
    grip.translate(0, -0.05, 0);
    body.add(grip, { bone: UMB, color: plastic, rough: 0.3 });
    const hook = new TorusGeometry(0.035, 0.012, 6, 10, Math.PI);
    hook.rotateZ(Math.PI);
    hook.rotateY(Math.PI / 2);
    hook.translate(0, -0.125, 0.035);
    body.add(hook, { bone: UMB, color: plastic, rough: 0.3 });
    body.add(tube(new Vector3(0, 0.02, 0), new Vector3(0, APEX + 0.05, 0), 0.0065, 0.006, 6), { bone: UMB, color: metal, rough: 0.35 });
    // Canopy: 8 panels, sagging between the ribs, the rim scalloped.
    const NR = 8;
    const SEG = 48;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const p = new Vector3();
    pos.push(0, APEX + 0.004, 0);
    uv.push(0, 0);
    for (let i = 1; i <= NR; i++) {
      const v = i / NR;
      for (let j = 0; j <= SEG; j++) {
        const a = (j / SEG) * TAU;
        canopyPoint(v, a, p);
        pos.push(p.x, p.y, p.z);
        uv.push((j / SEG) * 8, v * 2.6);
      }
    }
    const row = SEG + 1;
    for (let j = 0; j < SEG; j++) idx.push(0, 1 + j + 1, 1 + j);
    for (let i = 0; i < NR - 1; i++) {
      for (let j = 0; j < SEG; j++) {
        const a = 1 + i * row + j;
        const bb = a + 1;
        const c = a + row;
        const d = c + 1;
        idx.push(a, bb, c, bb, d, c);
      }
    }
    const cg = new BufferGeometry();
    cg.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    cg.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    cg.setIndex(idx);
    cg.computeVertexNormals();
    // The seam column: share normals across it so the canopy shades smoothly.
    const n = cg.attributes.normal;
    for (let i = 0; i < NR; i++) {
      const a = 1 + i * row;
      const bb = a + SEG;
      const nx = n.getX(a) + n.getX(bb);
      const ny = n.getY(a) + n.getY(bb);
      const nz = n.getZ(a) + n.getZ(bb);
      const l = Math.hypot(nx, ny, nz) || 1;
      n.setXYZ(a, nx / l, ny / l, nz / l);
      n.setXYZ(bb, nx / l, ny / l, nz / l);
    }
    const col = C(look.umbrellaColor);
    (clear ? vinyl : canopy).add(cg, { bone: UMB, color: col, rough: 0.2, closed: closeCanopy });
    // Ribs under the canopy, and their tips.
    const q = new Vector3();
    for (let r = 0; r < 8; r++) {
      const a = (r / 8) * TAU;
      for (let i = 0; i < 4; i++) {
        canopyPoint(0.05 + (i / 4) * 0.95, a, p);
        canopyPoint(0.05 + ((i + 1) / 4) * 0.95, a, q);
        p.y -= 0.006;
        q.y -= 0.006;
        body.add(tube(p.clone(), q.clone(), 0.003, 0.003, 4), { bone: UMB, color: metal, rough: 0.35, closed: closeCanopy });
      }
      canopyPoint(1, a, p);
      body.add(ellipsoid(0.007, 0.012, 0.007, p.x, p.y - 0.006, p.z, 5, 4), { bone: UMB, color: plastic, rough: 0.3, closed: closeCanopy });
    }
    // Runner and stretchers' hub on the shaft.
    body.add(tube(new Vector3(0, APEX - 0.32, 0), new Vector3(0, APEX - 0.25, 0), 0.012, 0.01, 6), { bone: UMB, color: plastic, rough: 0.35 });
  }

  // ---- bicycle (BIKE / wheel bones, bike-local: centreline x = 0, +z forward)
  if (look.bike) {
    const frame = "#2e3a48";
    const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
    const RA = V(0, 0.33, -0.55);
    const FA = V(0, 0.33, 0.47);
    const BB = V(0, 0.28, -0.08);
    const ST = V(0, 0.78, -0.25);
    const HTt = V(0, 0.86, 0.3);
    const HTb = V(0, 0.68, 0.35);
    const LOW = V(0, 0.42, 0.14);
    const add = (g: BufferGeometry, c: string, r = 0.4) => body.add(g, { bone: BIKE, color: c, rough: r });
    add(tube(BB, ST, 0.017), frame);
    add(tube(BB, LOW, 0.02), frame);
    add(tube(LOW, HTb, 0.02), frame);
    add(tube(HTb, HTt, 0.021), frame);
    for (const s of [1, -1]) {
      add(tube(BB, V(0.045 * s, RA.y, RA.z), 0.009), frame);
      add(tube(V(0, 0.74, -0.27), V(0.045 * s, RA.y, RA.z), 0.008), frame);
      add(tube(HTb, V(0.045 * s, FA.y, FA.z), 0.011), "#8d939a", 0.3);
    }
    add(tube(HTt, V(0, 0.99, 0.27), 0.014), "#8d939a", 0.3);
    add(tube(V(0, 0.99, 0.27), V(0.13, 0.995, 0.27), 0.011), "#8d939a", 0.3);
    add(tube(V(0, 0.99, 0.27), V(-0.13, 0.995, 0.27), 0.011), "#8d939a", 0.3);
    for (const s of [1, -1]) {
      add(tube(V(0.13 * s, 0.995, 0.27), V(0.26 * s, 0.995, 0.19), 0.011), "#8d939a", 0.3);
      add(tube(V(0.25 * s, 0.995, 0.196), V(0.3 * s, 0.995, 0.164), 0.017), "#111214", 0.6);
    }
    add(tube(ST, V(0, 0.9, -0.29), 0.012), "#8d939a", 0.3);
    add(ellipsoid(0.075, 0.035, 0.13, 0, 0.93, -0.29, 10, 6), "#111113", 0.35);
    // Mudguards, chain guard, rear rack, front basket.
    for (const z of [RA.z, FA.z]) {
      const g = new TorusGeometry(0.345, 0.022, 3, 18, 2.3);
      g.applyMatrix4(new Matrix4().makeScale(1, 1, 1.6));
      g.rotateZ(Math.PI / 2 - 1.15);
      g.rotateY(Math.PI / 2);
      g.translate(0, 0.33, z);
      add(g, "#a4a9ae", 0.25);
    }
    add(box(0.012, 0.09, 0.46, 0.055, 0.31, -0.3), "#1d2026", 0.4);
    add(box(0.15, 0.012, 0.32, 0, 0.73, -0.5), "#1d2026", 0.4);
    add(tube(V(0, 0.73, -0.36), V(0.04, 0.4, -0.5), 0.006), "#1d2026");
    const basket = "#26282b";
    add(box(0.36, 0.008, 0.27, 0, 0.82, 0.52), basket);
    add(box(0.36, 0.22, 0.008, 0, 0.92, 0.385), basket);
    add(box(0.36, 0.22, 0.008, 0, 0.92, 0.655), basket);
    for (const s of [1, -1]) add(box(0.008, 0.22, 0.27, 0.18 * s, 0.92, 0.52), basket);
    // Wheels (own bones, axle at the origin).
    for (const bone of [F_WHEEL, R_WHEEL]) {
      const w = (g: BufferGeometry, c: string, r: number) => body.add(g, { bone, color: c, rough: r });
      const tyre = new TorusGeometry(0.308, 0.022, 6, 32);
      tyre.rotateY(Math.PI / 2);
      w(tyre, "#0e0e0f", 0.45);
      const rim = new TorusGeometry(0.287, 0.008, 4, 32);
      rim.rotateY(Math.PI / 2);
      w(rim, "#b9bec3", 0.2);
      const hub = new CylinderGeometry(0.02, 0.02, 0.1, 8);
      hub.rotateZ(Math.PI / 2);
      w(hub, "#9aa0a6", 0.3);
      for (let i = 0; i < 16; i++) {
        const sp = box(0.003, 0.27, 0.003, (i % 2 ? 1 : -1) * 0.018, 0.14, 0);
        sp.applyMatrix4(new Matrix4().makeRotationX((i / 16) * TAU));
        w(sp, "#b9bec3", 0.25);
      }
    }
  }

  return { body: body.data(), vinyl: vinyl.data(), canopy: canopy.data() };
}

/* -------------------------------------------------------------- materials */

/** Beads of rain on the canopies: a tileable normal map. */
function dropletNormals(seed: number): DataTexture {
  const n = 128;
  const rng = mulberry(seed ^ 0x5eed);
  const hgt = new Float32Array(n * n);
  const bumpAt = (cx: number, cy: number, r: number, amp: number) => {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) {
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const d2 = ((x - cx) ** 2 + (y - cy) ** 2) / (r * r);
        if (d2 >= 1) continue;
        const i = ((y + n) % n) * n + ((x + n) % n);
        hgt[i] = Math.max(hgt[i], amp * Math.pow(1 - d2, 0.6));
      }
    }
  };
  for (let i = 0; i < 260; i++) {
    const r = 0.8 + Math.pow(rng(), 3) * 3.2;
    bumpAt(rng() * n, rng() * n, r, r * 0.6);
  }
  for (let i = 0; i < 6; i++) {
    let x = rng() * n;
    let y = rng() * n;
    const len = 10 + rng() * 30;
    for (let t = 0; t < len; t++) {
      bumpAt(x, y, 1.2, 0.8);
      y += 1;
      x += (rng() - 0.5) * 0.8;
    }
    bumpAt(x, y, 2.6, 1.8);
  }
  const data = new Uint8Array(n * n * 4);
  const at = (x: number, y: number) => hgt[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * 0.9;
      const dy = (at(x, y - 1) - at(x, y + 1)) * 0.9;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * n + x) * 4;
      data[i] = ((dx / l) * 0.5 + 0.5) * 255;
      data[i + 1] = ((dy / l) * 0.5 + 0.5) * 255;
      data[i + 2] = ((1 / l) * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  const tex = new DataTexture(data, n, n, RGBAFormat);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** A soft round blob, black with falling alpha. */
function blobTexture(): DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const r = Math.hypot((x + 0.5) / n - 0.5, (y + 0.5) / n - 0.5) * 2;
      data[(y * n + x) * 4 + 3] = Math.round(255 * (1 - smooth(0.15, 1, r)) ** 1.6);
    }
  }
  const tex = new DataTexture(data, n, n, RGBAFormat);
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Per-vertex fade (dithered, or alpha for see-through materials) and, for the
 * bodies, per-vertex roughness. */
function patch(mat: MeshStandardMaterial, key: string, rough: boolean, alphaFade: boolean): void {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute float aFade;\nvarying float vFade;\n${rough ? "attribute float aRough;\nvarying float vRough;" : ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvFade = aFade;\n${rough ? "vRough = aRough;" : ""}`);
    let frag = shader.fragmentShader.replace("#include <common>", `#include <common>\nvarying float vFade;\n${rough ? "varying float vRough;" : ""}`);
    frag = alphaFade
      ? frag.replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= vFade;")
      : frag.replace(
          "#include <clipping_planes_fragment>",
          `#include <clipping_planes_fragment>
          if (vFade < 0.999) {
            float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (ign >= vFade) discard;
          }`,
        );
    if (rough) frag = frag.replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRough;");
    shader.fragmentShader = frag;
  };
  mat.customProgramCacheKey = () => `lane-people-${key}`;
}

/* ----------------------------------------------------------- dynamic mesh */

interface Slot {
  data: PartData;
  /** First vertex of this person in the shared buffers. */
  start: number;
}

/** One draw call's shared buffers, each person a fixed vertex range. */
class Batch {
  geo = new BufferGeometry();
  pos: Float32Array;
  nrm: Float32Array;
  fade: Float32Array;
  index: Uint32Array;
  slots: Slot[] = [];
  /** Per person: skinned this frame, and the fade last written. */
  private dirty: boolean[] = [];
  private lastFade: number[] = [];
  private fadeDirty: boolean[] = [];
  private attrs: BufferAttribute[];
  constructor(parts: PartData[], rough: boolean) {
    let total = 0;
    let tri = 0;
    for (const d of parts) {
      this.slots.push({ data: d, start: total });
      this.dirty.push(false);
      this.lastFade.push(-1);
      this.fadeDirty.push(false);
      total += d.count;
      tri += d.idx.length;
    }
    const n = Math.max(total, 1);
    this.pos = new Float32Array(n * 3);
    this.nrm = new Float32Array(n * 3);
    this.fade = new Float32Array(n);
    const col = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2);
    const ro = new Float32Array(n);
    for (const s of this.slots) {
      col.set(s.data.col, s.start * 3);
      uv.set(s.data.uv, s.start * 2);
      ro.set(s.data.rough, s.start);
    }
    this.index = new Uint32Array(Math.max(tri, 3));
    const g = this.geo;
    g.setAttribute("position", new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    g.setAttribute("normal", new BufferAttribute(this.nrm, 3).setUsage(DynamicDrawUsage));
    g.setAttribute("aFade", new BufferAttribute(this.fade, 1).setUsage(DynamicDrawUsage));
    g.setAttribute("color", new BufferAttribute(col, 3));
    g.setAttribute("uv", new BufferAttribute(uv, 2));
    if (rough) g.setAttribute("aRough", new BufferAttribute(ro, 1));
    g.setIndex(new BufferAttribute(this.index, 1));
    g.setDrawRange(0, 0);
    this.attrs = [g.attributes.position as BufferAttribute, g.attributes.normal as BufferAttribute];
  }

  /** Draw only these people. */
  show(active: boolean[]): void {
    let n = 0;
    for (let i = 0; i < this.slots.length; i++) {
      if (!active[i]) continue;
      const s = this.slots[i];
      const src = s.data.idx;
      for (let j = 0; j < src.length; j++) this.index[n + j] = src[j] + s.start;
      n += src.length;
    }
    this.geo.setDrawRange(0, n);
    this.geo.index!.needsUpdate = true;
  }

  /** Set one person's fade (uploaded only when it changes). */
  setFade(i: number, fade: number): void {
    const { data: d, start } = this.slots[i];
    if (!d.count || this.lastFade[i] === fade) return;
    this.lastFade[i] = fade;
    this.fade.fill(fade, start, start + d.count);
    this.fadeDirty[i] = true;
  }

  /** Skin one person into the shared buffers. */
  skin(i: number, mats: Float32Array, open: number, fade: number): void {
    const { data: d, start } = this.slots[i];
    if (!d.count) return;
    this.setFade(i, fade);
    this.dirty[i] = true;
    const P = this.pos;
    const N = this.nrm;
    const dp = d.pos;
    const dn = d.nrm;
    const b0s = d.b0;
    const closing = open < 1;
    for (let v = 0, i3 = 0, o3 = start * 3; v < d.count; v++, i3 += 3, o3 += 3) {
      let px = dp[i3];
      let py = dp[i3 + 1];
      let pz = dp[i3 + 2];
      let nx = dn[i3];
      let ny = dn[i3 + 1];
      let nz = dn[i3 + 2];
      const b0 = b0s[v];
      if (closing && b0 === UMB) {
        const cp = d.cpos;
        const cn = d.cnrm;
        px = cp[i3] + (px - cp[i3]) * open;
        py = cp[i3 + 1] + (py - cp[i3 + 1]) * open;
        pz = cp[i3 + 2] + (pz - cp[i3 + 2]) * open;
        nx = cn[i3] + (nx - cn[i3]) * open;
        ny = cn[i3 + 1] + (ny - cn[i3 + 1]) * open;
        nz = cn[i3 + 2] + (nz - cn[i3 + 2]) * open;
      }
      const m = b0 * 16;
      const m0 = mats[m];
      const m1 = mats[m + 1];
      const m2 = mats[m + 2];
      const m4 = mats[m + 4];
      const m5 = mats[m + 5];
      const m6 = mats[m + 6];
      const m8 = mats[m + 8];
      const m9 = mats[m + 9];
      const m10 = mats[m + 10];
      P[o3] = m0 * px + m4 * py + m8 * pz + mats[m + 12];
      P[o3 + 1] = m1 * px + m5 * py + m9 * pz + mats[m + 13];
      P[o3 + 2] = m2 * px + m6 * py + m10 * pz + mats[m + 14];
      const mx = m0 * nx + m4 * ny + m8 * nz;
      const my = m1 * nx + m5 * ny + m9 * nz;
      const mz = m2 * nx + m6 * ny + m10 * nz;
      const l = 1 / (Math.sqrt(mx * mx + my * my + mz * mz) || 1);
      N[o3] = mx * l;
      N[o3 + 1] = my * l;
      N[o3 + 2] = mz * l;
    }
  }

  /** Upload the ranges written this frame. */
  commit(): void {
    const fadeAttr = this.geo.attributes.aFade as BufferAttribute;
    let any = false;
    let anyFade = false;
    for (const a of this.attrs) a.clearUpdateRanges();
    fadeAttr.clearUpdateRanges();
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (this.dirty[i]) {
        for (const a of this.attrs) a.addUpdateRange(s.start * a.itemSize, s.data.count * a.itemSize);
        this.dirty[i] = false;
        any = true;
      }
      if (this.fadeDirty[i]) {
        fadeAttr.addUpdateRange(s.start, s.data.count);
        this.fadeDirty[i] = false;
        anyFade = true;
      }
    }
    if (any) for (const a of this.attrs) a.needsUpdate = true;
    if (anyFade) fadeAttr.needsUpdate = true;
  }
}

/* ---------------------------------------------------------------- people */

interface Pause {
  s: number;
  time: number;
}

interface Leg {
  rail: Rail;
  end: "vanish" | "wait";
  wait: number;
  fadeIn: number;
  fadeOut: number;
  pauses: Pause[];
  /** Umbrella wanted closed for s >= closeFrom or s < openFrom. */
  closeFrom: number;
  openFrom: number;
  /** Before this s (coming out of a door), a long block sends them back in. */
  emerging: number;
  door: Door | null;
  /** Slow to a stop at the end (door, waiting spot) rather than walking off. */
  arrive: boolean;
  lookUp: boolean;
}

interface Person {
  look: Look;
  k: number;
  index: number;
  active: boolean;
  leg: Leg | null;
  s: number;
  off: number;
  v: number;
  x: number;
  z: number;
  yaw: number;
  yawRate: number;
  /** Their instance of the model, once it has loaded. */
  body: Body | null;
  /** Walk weight 0..1 (idle the rest). */
  m: number;
  pauseIdx: number;
  pauseT: number;
  waitT: number;
  blockedT: number;
  ghostT: number;
  fade: number;
  umbOpen: number;
  umbLow: number;
  ax: number;
  az: number;
  vax: number;
  vaz: number;
  bagA: number;
  headYaw: number;
  wheelA: number;
  away: number;
  cooldown: number;
  lastTrip: string;
  seed: number;
  /** Lateral extents (left/right of the heading) and front/back, metres. */
  eL: number;
  eR: number;
  front: number;
  back: number;
}

function leg(pts: [number, number][], o: Partial<Leg> = {}): Leg {
  return {
    rail: makeRail(pts),
    end: "vanish",
    wait: 0,
    fadeIn: 0,
    fadeOut: 0,
    pauses: [],
    closeFrom: Infinity,
    openFrom: -Infinity,
    emerging: -1,
    door: null,
    arrive: false,
    lookUp: false,
    ...o,
  };
}

/** From the near street (out of sight round the corner) to a lane rail at x = side * laneX. */
const fromNear = (side: -1 | 1, laneX: number, rider: boolean): [number, number][] =>
  rider
    ? // Bike on his right: he comes along from +x with the bike toward the buildings.
      [[SPAWN_X, NEAR_Z + 0.15], [1.2, NEAR_Z + 0.15], [side * laneX, 12.6]]
    : [[side * SPAWN_X, NEAR_Z], [side * 2.15, NEAR_Z], [side * laneX, 12.8]];

/** From a lane rail out to the near street. */
const toNear = (side: -1 | 1, laneX: number, rider: boolean): [number, number][] =>
  rider ? [[side * laneX, 12.6], [-1.2, NEAR_Z + 0.15], [-SPAWN_X, NEAR_Z + 0.15]] : [[side * laneX, 12.8], [side * 2.15, NEAR_Z], [side * SPAWN_X, NEAR_Z]];

/** In from the near street on the left (keeping left), crossing over a few
 * metres short of a door on the right. */
function doorIn(d: Door): Leg {
  const sd = d.side;
  const from = fromNear(-1, RAIL_X, false);
  if (sd > 0) from.push([-RAIL_X, d.z + 4.5], [RAIL_X, d.z + 1.0]);
  const pts: [number, number][] = [...from, [sd * RAIL_X, d.z + 0.75], [sd * 2.2, d.z], [sd * 2.62, d.z], [sd * 3.45, d.z]];
  const L = leg(pts, { door: d, arrive: true, fadeIn: 0.8 });
  const r = L.rail;
  const sDoor = railS(r, sd * 2.62, d.z);
  L.pauses = [{ s: sDoor, time: d.pause }];
  L.closeFrom = railS(r, sd * 2.2, d.z) - 0.9;
  L.fadeOut = r.len - railS(r, sd * 2.72, d.z);
  return L;
}

/** Out of a door and away up the right-hand rail (keeping left, heading +z). */
function doorOut(d: Door, rider: boolean): Leg {
  const sd = d.side;
  const pts: [number, number][] = [[sd * 3.45, d.z], [sd * 2.62, d.z], [sd * d.eave, d.z], [sd * RAIL_X, d.z + 0.9]];
  if (sd < 0) pts.push([RAIL_X, d.z + 4.0]);
  pts.push(...toNear(1, RAIL_X, rider));
  const L = leg(pts, { door: d });
  const r = L.rail;
  const sOpen = railS(r, sd * d.eave, d.z);
  L.pauses = [{ s: sOpen, time: 0.25 }];
  L.openFrom = sOpen;
  L.emerging = sOpen;
  L.fadeIn = 0.75;
  L.fadeOut = 0.8;
  return L;
}

/** Turn round from (x, z) and leave by the near street: keeping left, unless
 * the player stands on that line ahead, then down the other side. */
function uturn(x: number, z: number, rider: boolean, px: number, pz: number): Leg {
  // The rider keeps his bike toward the middle on the right side, toward the wall on the left.
  const lines = rider ? [BIKE_X, -0.9] : [RAIL_X, -RAIL_X];
  const inWay = (lx: number) => (pz > z - 1.2 ? Math.abs(px - lx) : 9);
  const lx = inWay(lines[0]) < 1.4 && inWay(lines[1]) > inWay(lines[0]) ? lines[1] : lines[0];
  const side = lx > 0 ? 1 : -1;
  const pts: [number, number][] = [[x, z]];
  if (z < 11.6) pts.push([lx, Math.min(z + 0.8, 11.6)]);
  pts.push(...toNear(side, Math.abs(lx), rider));
  if (pts.length > 1 && Math.hypot(pts[1][0] - x, pts[1][1] - z) < 0.05) pts.splice(1, 1);
  return leg(pts, { fadeOut: 0.8 });
}

function tripLeg(trip: Trip, rng: Rng): Leg {
  const [kind, where] = trip.split(":") as [string, DoorName | undefined];
  if (kind === "in") {
    const d = DOORS[where!];
    return doorIn(d);
  }
  if (kind === "out") return doorOut(DOORS[where!], false);
  if (kind === "deliver") {
    const pts: [number, number][] =
      where === "flatsR"
        ? [...fromNear(-1, BIKE_X, true), [-BIKE_X, -21.5], [0.3, -25.3], [1.3, -25.3]]
        : [...fromNear(-1, BIKE_X, true), [-BIKE_X, -25.9], [-1.4, -26.7], [-1.75, -26.7]];
    return leg(pts, { end: "wait", wait: range(rng, 6, 10), arrive: true, fadeIn: 0.8 });
  }
  // far: walk to the end and look at the shop window.
  return leg([...fromNear(-1, RAIL_X, false), [-RAIL_X, -39.5], [-0.45, -42.6], [-0.45, -43.55]], {
    end: "wait",
    wait: range(rng, 5, 9),
    arrive: true,
    lookUp: true,
    fadeIn: 0.8,
  });
}

/* ------------------------------------------------------------- characters */

/** "Sam" (Innerscene, from MakeHuman, CC0): a clothed, skinned adult with
 * walk and idle clips, optimised into public/walk/models/people/sam.glb with a
 * simplified second set of meshes (`*_lod1`) on the same skeleton. */
const MODEL_URL = "/walk/models/people/sam.glb";
/** Beyond this distance from the player, the simplified meshes. */
const LOD_DIST = 12;

interface Rig {
  scene: Object3D;
  clips: Map<string, AnimationClip>;
  /** Idle-pose local rotations of the arm bones. */
  idle: Map<string, Quaternion>;
  /** Each hand's finger direction and palm normal in the hand bone's own frame. */
  hand: { l: [Vector3, Vector3]; r: [Vector3, Vector3] };
  /** The ankle (the foot bone's origin) in each calf's own frame: the rig's
   * feet are not children of the calves, so the leg IK aims this point. */
  ankle: { l: Vector3; r: Vector3 };
}

/** Drop the tracks that never change and are the same in every clip (scale
 * everywhere, most positions): their value goes into the rest pose instead,
 * so the mixer interpolates and blends less than half as many tracks. Only
 * scale and position tracks go; rotations are kept, since the arm and finger
 * poses are layered on the mixer's output every frame. */
function pruneClips(scene: Object3D, clips: AnimationClip[]): void {
  const constant = new Map<string, Float32Array | null>();
  for (const clip of clips) {
    for (const track of clip.tracks) {
      if (!/\.(position|scale)$/.test(track.name)) {
        constant.set(track.name, null);
        continue;
      }
      // Set by setInterpolation (GLTFLoader's for cubic splines); missing from the types.
      const it = (track as unknown as { createInterpolant(): { evaluate(t: number): ArrayLike<number> } }).createInterpolant();
      const first = Float32Array.from(it.evaluate(0));
      let same = true;
      for (let i = 1; i <= 24 && same; i++) {
        const v = it.evaluate((i / 24) * clip.duration);
        for (let c = 0; c < first.length; c++) if (Math.abs(v[c] - first[c]) > 1e-6) same = false;
      }
      const prev = constant.get(track.name);
      if (!same || prev === null) constant.set(track.name, null);
      else if (prev === undefined) constant.set(track.name, first);
      else if (prev.some((x, c) => Math.abs(x - first[c]) > 1e-6)) constant.set(track.name, null);
    }
  }
  for (const clip of clips) {
    clip.tracks = clip.tracks.filter((track) => {
      const v = constant.get(track.name);
      // A track every clip has, and constant in all of them.
      if (!v || !clips.every((c) => c.tracks.some((t) => t.name === track.name))) return true;
      const dot = track.name.lastIndexOf(".");
      const node = scene.getObjectByName(track.name.slice(0, dot));
      if (!node) return true;
      (track.name.endsWith(".scale") ? node.scale : node.position).fromArray(v);
      return false;
    });
  }
}

let rigPromise: Promise<Rig> | null = null;
function loadRig(): Promise<Rig> {
  rigPromise ??= new GLTFLoader().loadAsync(MODEL_URL).then((gltf) => {
    const scene = gltf.scene;
    // The file's root is scaled; each person sets their own scale instead.
    scene.traverse((o) => {
      if (o.scale.x !== 1 && !(o as Bone).isBone) o.scale.setScalar(1);
    });
    pruneClips(scene, gltf.animations);
    const clips = new Map(gltf.animations.map((c) => [c.name, c]));
    // The ankles in the calves' frames, from the bind pose (the skin's inverse bind matrices).
    let skeleton: SkinnedMesh["skeleton"] | null = null;
    scene.traverse((o) => {
      if ((o as SkinnedMesh).isSkinnedMesh) skeleton ??= (o as SkinnedMesh).skeleton;
    });
    const ankleIn = (s: "l" | "r") => {
      const sk = skeleton!;
      const inv = (n: string) => sk.boneInverses[sk.bones.findIndex((b) => b.name === n)];
      return new Vector3().setFromMatrixPosition(inv(`foot_${s}`).clone().invert()).applyMatrix4(inv(`calf_${s}`));
    };
    const ankle = { l: ankleIn("l"), r: ankleIn("r") };
    // Sample the idle pose once: arm rotations to damp swings toward, and the
    // hanging hands' orientation that grips are built from.
    const probe = cloneSkinned(scene);
    const mixer = new AnimationMixer(probe);
    mixer.clipAction(clips.get("Idle_Standing")!).play();
    mixer.update(0);
    probe.updateMatrixWorld(true);
    const idle = new Map<string, Quaternion>();
    for (const n of ARM_BONES) idle.set(n, probe.getObjectByName(n)!.quaternion.clone());
    const at = (n: string) => probe.getObjectByName(n)!.getWorldPosition(new Vector3());
    const handFrame = (s: "l" | "r"): [Vector3, Vector3] => {
      const h = at(`hand_${s}`);
      const f = at(`middle_01_${s}`).sub(h).normalize();
      const across = at(`index_01_${s}`).sub(at(`pinky_01_${s}`));
      // The fingers curl toward the palm: that side of the knuckles' line.
      const n = new Vector3().crossVectors(f, across).multiplyScalar(s === "l" ? 1 : -1);
      n.addScaledVector(f, -n.dot(f)).normalize();
      const q = probe.getObjectByName(`hand_${s}`)!.getWorldQuaternion(new Quaternion()).invert();
      return [f.applyQuaternion(q), n.applyQuaternion(q)];
    };
    const hand = { l: handFrame("l"), r: handFrame("r") };
    mixer.stopAllAction();
    return { scene, clips, idle, hand, ankle };
  });
  return rigPromise;
}

const ARM_BONES = ["upperarm_l", "lowerarm_l", "hand_l", "upperarm_r", "lowerarm_r", "hand_r"];
const FINGERS = ["index", "middle", "ring", "pinky"];

/** Dithered fade, so everything stays opaque. */
const DITHER = /* glsl */ `
  if (uFade < 0.999) {
    float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (ign >= uFade) discard;
  }`;

/** Tailoring, in the clothes' fragment shader: the long-sleeved top cut, by
 * its bind-pose position (model units: x to the left, y up, z forward), into
 * a suit jacket (lapels and a notch, the shirt and tie in the V, two buttons,
 * the fronts curving apart below them, flap pockets, a breast welt), a trench
 * coat (wide lapels, double-breasted over to the right, belt and buckle,
 * storm flap, back yoke and vent, epaulettes, slanted pockets) or a zipped
 * jacket or raincoat (zip and stand collar; a storm flap with snaps, a yoke
 * and patch pockets; a reflective band). Seams sink and edges step in a bump
 * on the normal, with a fine twill or ripstop weave that fades out before it
 * would alias. `uStyle`: outer (0 knit, 1 suit, 2 trench, 3 zip, 4
 * raincoat), reflective band, the coat's bottom, cutaway. */
const TAILOR = /* glsl */ `
uniform vec4 uStyle;
uniform vec3 uInner, uTie;
varying vec3 vBindP;
varying vec3 vBindN;
float jLine(float d, float w) {
  float aa = max(fwidth(d), 1e-5);
  return 1.0 - smoothstep(w, w + 1.5 * aa, abs(d));
}
float jIn(float d) {
  float aa = max(fwidth(d), 1e-5);
  return smoothstep(-aa, aa, d);
}
float jSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
float jButton(vec2 p, vec2 c, float on, inout float lift) {
  float d = length(p - c) / 0.0085;
  lift += on * 0.0018 * max(0.0, 1.0 - d * d);
  return on * (1.0 - smoothstep(0.85, 1.1, d));
}
void tailor(inout vec3 col, inout float h, inout float rough, bool frontFacing) {
  float style = uStyle.x;
  if (style < 0.5) return;
  vec3 P = vBindP;
  float ax = abs(P.x);
  float front = jIn(P.z - 0.015);
  float back = 1.0 - front;
  // The sleeves start along a line from the armpit up to the shoulder point.
  float armX = 0.168 + max(P.y - 1.22, 0.0) * 0.16;
  float sleeve = jIn(ax - armX) * step(1.0, P.y);
  float torso = 1.0 - sleeve;
  float seam = 0.0;
  float edge = 0.0;
  float lift = 0.0;
  float button = 0.0;
  // Armholes, side seams (where the body turns sideways), the back seam.
  seam += jLine(ax - armX, 0.0011) * step(1.2, P.y) * step(P.y, 1.47);
  seam += jLine(vBindN.z, 0.035) * torso * step(P.y, 1.23);
  seam += back * jLine(P.x, 0.001) * torso;
  // The collar: a band round the neck, stepped at its lower edge.
  float collarY = style > 2.5 ? 1.452 : 1.462;
  float collar = jIn(P.y - collarY) * torso;
  edge += jLine(P.y - collarY, 0.0012) * torso;
  lift += collar * 0.0012;
  col *= 1.0 - 0.12 * collar;
  if (style < 1.5) {
    // Suit jacket: the V from the collar down to the top button, lapels round it.
    float vt = clamp((P.y - 1.11) / 0.36, 0.0, 1.0);
    float above = jIn(P.y - 1.11);
    float vHalf = 0.072 * pow(vt, 0.8);
    float inV = front * above * (1.0 - jIn(ax - vHalf));
    float lapW = 0.045 * smoothstep(0.0, 0.3, vt) * (1.0 - 0.45 * smoothstep(0.78, 0.86, vt));
    float lapel = front * above * (1.0 - inV) * (1.0 - jIn(ax - vHalf - lapW));
    lift += lapel * (0.0016 - 0.0012 * clamp((ax - vHalf) / max(lapW, 1e-3), 0.0, 1.0));
    edge += front * above * jLine(ax - vHalf - lapW, 0.0012) * step(vt, 0.99);
    edge += lapel * jLine(P.y - 1.398, 0.0012);
    // Closed down to the button, then the fronts curve apart (the skirt is cut the same way).
    float ex = 0.006 + max(0.0, 0.95 - P.y) * 0.6;
    edge += front * (1.0 - above) * jLine(P.y > 0.95 ? P.x - 0.006 : ax - ex, 0.0012);
    float parted = front * (1.0 - above) * (1.0 - jIn(ax - ex)) * step(P.y, 0.95);
    // The shirt in the V and below the button, the tie, the collar points.
    float tieW = 0.010 + max(0.0, 1.445 - P.y) * 0.07;
    float tie = inV * (1.0 - jIn(ax - tieW)) * step(P.y, 1.452);
    col = mix(col, uInner, inV);
    col = mix(col, uInner * 0.55, parted);
    col = mix(col, uTie, tie);
    seam += inV * jLine(ax - tieW, 0.0008);
    lift += tie * 0.002;
    // The shirt collar round the neck, a shadow under the knot.
    float shirtCollar = inV * jIn(P.y - 1.44);
    lift += shirtCollar * 0.0015;
    edge += inV * jLine(P.y - 1.44, 0.0008) * jIn(ax - 0.012);
    col *= 1.0 - 0.25 * inV * (1.0 - jIn(ax - 0.02)) * jLine(P.y - 1.432, 0.004);
    button += jButton(P.xy, vec2(0.006, 1.10), front, lift);
    button += jButton(P.xy, vec2(0.006, 1.00), front, lift);
    // Flap pockets at the hips, a welt on the left breast.
    float hip = front * torso * step(0.07, ax) * step(ax, 0.165);
    edge += hip * jLine(P.y - 0.952, 0.0011);
    seam += hip * jLine(P.y - 0.978, 0.0009);
    lift += hip * step(0.952, P.y) * step(P.y, 0.978) * 0.0012;
    float welt = front * step(0.066, P.x) * step(P.x, 0.122);
    float wy = 1.285 + (P.x - 0.066) * 0.12;
    edge += welt * (jLine(P.y - wy, 0.001) + jLine(P.y - wy - 0.013, 0.001));
  } else if (style < 2.5) {
    // Trench: wide lapels to the chest, the inner layer in the V.
    float vt = clamp((P.y - 1.27) / 0.2, 0.0, 1.0);
    float above = jIn(P.y - 1.27);
    float vHalf = 0.078 * pow(vt, 0.75);
    float inV = front * above * (1.0 - jIn(ax - vHalf));
    float lapW = 0.06 * smoothstep(0.0, 0.25, vt) * (1.0 - 0.4 * smoothstep(0.7, 0.8, vt));
    float lapel = front * above * (1.0 - inV) * (1.0 - jIn(ax - vHalf - lapW));
    lift += lapel * (0.0022 - 0.0016 * clamp((ax - vHalf) / max(lapW, 1e-3), 0.0, 1.0));
    edge += front * above * jLine(ax - vHalf - lapW, 0.0013) * step(vt, 0.99);
    edge += lapel * jLine(P.y - 1.418, 0.0012);
    col = mix(col, uInner, inV);
    lift += inV * 0.0003 * sin(P.x * 900.0);
    // Double-breasted, the left front over the right down to the hem; two rows of buttons.
    float ov = front * (1.0 - above);
    edge += ov * jLine(P.x - 0.075, 0.0014);
    lift += ov * jIn(0.075 - P.x) * jIn(P.x + 0.11) * 0.0012;
    for (int i = 0; i < 3; i++) {
      float y = 1.2 - 0.085 * float(i);
      button += jButton(P.xy, vec2(0.05, y), front, lift) + jButton(P.xy, vec2(-0.05, y), front, lift);
    }
    button += jButton(P.xy, vec2(0.05, 0.86), front, lift) + jButton(P.xy, vec2(0.05, 0.76), front, lift);
    // Belt and buckle.
    float belt = torso * jIn(P.y - 0.955) * (1.0 - jIn(P.y - 0.995));
    edge += torso * (jLine(P.y - 0.955, 0.0011) + jLine(P.y - 0.995, 0.0011));
    lift += belt * 0.0022;
    col *= 1.0 - 0.1 * belt;
    vec2 bq = abs(vec2(P.x - 0.03, P.y - 0.975)) - vec2(0.017, 0.025);
    float buckle = front * jLine(max(bq.x, bq.y) + 0.003, 0.003);
    col = mix(col, vec3(0.08, 0.075, 0.07), buckle);
    rough -= buckle * 0.35;
    lift += buckle * 0.0025;
    // Storm flap on the right breast, the yoke across the back, epaulettes.
    edge += front * torso * step(P.x, -0.02) * step(-0.16, P.x) * jLine(P.y - (1.265 - (P.x + 0.02) * 0.15), 0.0012);
    edge += back * torso * jLine(P.y - 1.29, 0.0012);
    float onTop = step(0.6, vBindN.y) * jIn(ax - 0.1) * (1.0 - jIn(ax - armX)) * torso;
    float ep = onTop * (1.0 - jIn(abs(P.z - 0.005) - 0.017));
    edge += onTop * jLine(abs(P.z - 0.005) - 0.017, 0.001);
    lift += ep * 0.0018;
    // Slanted pockets on the skirt, the back vent.
    float pk = jSeg(vec2(ax, P.y), vec2(0.095, 0.875), vec2(0.15, 0.79));
    edge += front * step(P.y, 0.9) * jLine(pk, 0.0012);
    lift += front * step(P.y, 0.9) * (1.0 - jIn(pk - 0.007)) * 0.0008;
    edge += back * jLine(P.x, 0.0012) * step(P.y, 0.7);
  } else {
    // Zip up the front: the tape dark, the teeth in the bump.
    float zip = front * (1.0 - jIn(ax - 0.0045)) * step(P.y, collarY + 0.06);
    col = mix(col, vec3(0.05), zip * 0.9);
    lift += zip * 0.0004 * (0.5 + 0.5 * sin(P.y * 1500.0));
    edge += front * jLine(ax - 0.0045, 0.0006);
    rough -= zip * 0.3;
    if (style > 3.5) {
      // Raincoat: a storm flap over the zip with snaps, a yoke, patch pockets.
      edge += front * jLine(P.x - 0.03, 0.0013);
      lift += front * jIn(0.03 - P.x) * jIn(P.x + 0.004) * 0.0015;
      for (int i = 0; i < 7; i++) button += jButton(P.xy, vec2(0.016, 1.42 - 0.115 * float(i)), front, lift);
      seam += torso * jLine(P.y - 1.36, 0.0011);
      vec2 pq = abs(vec2(ax - 0.12, P.y - 0.78)) - vec2(0.05, 0.06);
      float pd = max(pq.x, pq.y);
      float low = front * step(P.y, 0.9);
      edge += low * jLine(pd, 0.0012);
      edge += low * step(abs(ax - 0.12), 0.05) * jLine(P.y - 0.82, 0.0011);
      lift += low * step(pd, 0.0) * 0.0012;
    } else {
      // Zipped pockets slanting at the hips and across the chest.
      edge += front * torso * jLine(jSeg(vec2(ax, P.y), vec2(0.1, 1.06), vec2(0.13, 0.94)), 0.0013);
      edge += front * jLine(jSeg(P.xy, vec2(0.06, 1.3), vec2(0.12, 1.33)), 0.0012);
    }
    if (uStyle.y > 0.5) {
      float band = jIn(P.y - 1.165) * (1.0 - jIn(P.y - 1.195));
      col = mix(col, vec3(0.62, 0.64, 0.66), band);
      rough -= band * 0.25;
      edge += jLine(P.y - 1.165, 0.0008) + jLine(P.y - 1.195, 0.0008);
    }
  }
  col *= 1.0 - 0.6 * clamp(button, 0.0, 1.0);
  rough -= 0.3 * clamp(button, 0.0, 1.0);
  // The weave: wool twill, steep gabardine twill, nylon ripstop.
  vec2 wp = vec2(P.x + P.z, P.y);
  float freq = style < 1.5 ? 2300.0 : style < 2.5 ? 2000.0 : 1300.0;
  float wv = style < 2.5 ? sin((wp.x * (style < 1.5 ? 1.0 : 0.55) + wp.y) * freq) : max(sin(wp.x * freq), sin(wp.y * freq));
  float fine = 1.0 - smoothstep(0.2, 0.5, fwidth(wp.y) * freq / 6.2832);
  h += wv * fine * (style < 1.5 ? 0.00003 : 0.00005);
  h += lift - 0.0007 * clamp(seam, 0.0, 1.0) - 0.0006 * clamp(edge, 0.0, 1.0);
  col *= 1.0 - 0.38 * clamp(seam, 0.0, 1.0) - 0.5 * clamp(edge, 0.0, 1.0);
  // The inside of a coat, under its skirt.
  col *= frontFacing ? 1.0 : 0.5;
}
`;

/** A coat skirt's axis (z, bind pose), its clearance over the legs, and the width of its easing in (model units). */
const COAT_CZ = 0.012;
const COAT_MARGIN = 0.014;
const COAT_EASE = 0.045;

/** The legs as a coat's skirt sees them, in its (posed) model space: per leg
 * high on the thigh, the knee and down the calf; and the radii there. */
interface CoatLegs {
  joints: Vector3[];
  radii: Vector3;
}

/** A person's own copy of one of the model's materials: tinted, wet, faded.
 * With `legs`, the clothes' material for a coat's skirt (see buildCoat). */
function dressMaterial(kind: string, src: MeshStandardMaterial, look: Look, fade: { value: number }, legs?: CoatLegs): MeshStandardMaterial {
  const uniforms: Record<string, { value: unknown }> = { uFade: fade };
  let vert = "";
  let vertMain = "";
  let frag = "";
  let afterMap = "";
  let afterColor = "";
  let afterRough = "";
  let afterNormal = "";
  let afterSkin = "";
  let mat: MeshStandardMaterial;
  const exposed = look.umbrella === null;
  switch (kind) {
    case "body":
      // Skin with a little sheen of rain.
      mat = new MeshPhysicalMaterial({ map: src.map, color: look.skin, roughness: 0.48, clearcoat: exposed ? 0.35 : 0.18, clearcoatRoughness: 0.4, side: DoubleSide });
      break;
    case "eyes":
      mat = new MeshStandardMaterial({ map: src.map, roughness: 0.1 });
      break;
    case "mask":
      mat = new MeshStandardMaterial({ color: look.hatColor, roughness: 0.9, side: DoubleSide });
      break;
    case "brows":
      mat = new MeshStandardMaterial({ map: src.map, alphaTest: src.alphaTest || 0.35, side: DoubleSide, roughness: 0.7 });
      break;
    case "hair":
      // The strands keep their texture's light and dark, recoloured; damp, so glossier.
      mat = new MeshStandardMaterial({ map: src.map, alphaTest: src.alphaTest || 0.28, side: DoubleSide, roughness: exposed && look.head === null ? 0.3 : 0.45 });
      uniforms.uHair = { value: new Color(look.hairColor) };
      frag = "uniform vec3 uHair;";
      afterMap = "{ float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)); diffuseColor.rgb = uHair * (0.45 + 2.4 * l); }";
      break;
    case "shoes":
      // Wet leather.
      mat = new MeshStandardMaterial({ map: src.map, normalMap: src.normalMap, normalScale: src.normalScale.clone(), color: look.shoes, roughness: 0.26 });
      break;
    default: {
      // Clothes: one draw for top, trousers, ankle linings and scalp; a part
      // mask picks the colour. Hems soaked dark and glossy; shoulders too when
      // there is no umbrella over them. The top is cut, in the shader, into
      // what the person wears over a shirt (see TAILOR).
      mat = new MeshStandardMaterial({ normalMap: src.normalMap, normalScale: src.normalScale.clone(), roughness: 1, side: DoubleSide });
      uniforms.uTop = { value: new Color(look.top) };
      uniforms.uBottom = { value: new Color(look.trousers) };
      uniforms.uLining = { value: new Color("#0b0b0d") };
      uniforms.uScalp = { value: new Color(look.hairColor).multiplyScalar(0.8) };
      uniforms.uRough = { value: new Vector4(look.topRough, look.trouserRough, 0.8, 0.6) };
      uniforms.uSoak = { value: exposed ? 1 : 0 };
      uniforms.uStyle = { value: new Vector4(OUTER_ID[look.outer], look.reflect ? 1 : 0, look.hem, look.cutaway ? 1 : 0) };
      uniforms.uInner = { value: new Color(look.inner) };
      uniforms.uTie = { value: new Color(look.tie) };
      vert = "attribute vec4 _part;\nvarying vec4 vPart;\nvarying vec3 vBindP;\nvarying vec3 vBindN;";
      vertMain = "vPart = _part;\nvBindP = position;\nvBindN = normal;";
      if (legs) {
        // The skirt gives way to the legs where skinning leaves a thigh (or a
        // knee) in it: each leg two tapered capsules, hip to knee and down the
        // calf; a vertex inside one (or nearly) is moved out of it, level (so
        // the hem stays level), easing in. Not the rows tucked under the top.
        uniforms.uLeg = { value: legs.joints };
        uniforms.uLegR = { value: legs.radii };
        vert += "\nuniform vec3 uLeg[6];\nuniform vec3 uLegR;";
        afterSkin = `
          {
            // Out along the coat's own outward direction (skinned like the cloth).
            vec4 rd = bindMatrix * vec4(normalize(vec3(position.x, 0.0, position.z - ${COAT_CZ.toFixed(3)})), 0.0);
            vec3 od = (bindMatrixInverse * (boneMatX * rd * skinWeight.x + boneMatY * rd * skinWeight.y + boneMatZ * rd * skinWeight.z + boneMatW * rd * skinWeight.w)).xyz;
            vec3 o = normalize(vec3(od.x, 0.0, od.z) + vec3(0.0, 0.0, 1e-5));
            float push = 0.0;
            for (int s = 0; s < 2; s++) {
              float most = 0.0;
              for (int g = 0; g < 2; g++) {
                vec3 a = uLeg[s * 3 + g];
                vec3 ab = uLeg[s * 3 + g + 1] - a;
                float t = clamp(dot(transformed - a, ab) / dot(ab, ab), 0.0, 1.0);
                vec3 d = transformed - a - ab * t;
                float dl = max(length(d), 1e-5);
                float r = (g == 0 ? mix(uLegR.x, uLegR.y, t) : mix(uLegR.y, uLegR.z, t)) + ${COAT_MARGIN.toFixed(3)};
                // How far out along o to clear the leg (moving out along o
                // takes it away from the leg's axis at the rate d/|d|·o).
                float need = (r - dl) / max(dot(d, o) / dl, 0.6);
                most = max(most, need > ${COAT_EASE.toFixed(3)} ? need : max(0.0, need + ${COAT_EASE.toFixed(3)}) * max(0.0, need + ${COAT_EASE.toFixed(3)}) / ${(4 * COAT_EASE).toFixed(3)});
              }
              push += most;
            }
            transformed += o * push * smoothstep(0.9, 0.87, position.y);
          }`;
      }
      frag = `uniform vec3 uTop, uBottom, uLining, uScalp;\nuniform vec4 uRough;\nuniform float uSoak;\nvarying vec4 vPart;\n${TAILOR}`;
      afterColor = `
        float wetHem = (1.0 - smoothstep(0.1, 0.38, vBindP.y)) * vPart.g;
        float wetTop = uSoak * smoothstep(0.35, 0.85, vBindN.y) * vPart.r;
        float wetCoat = uStyle.z > 0.0 ? (1.0 - smoothstep(uStyle.z, uStyle.z + 0.09, vBindP.y)) * vPart.r * 0.7 : 0.0;
        float wet = max(max(wetHem, wetTop), wetCoat);
        diffuseColor.rgb *= (uTop * vPart.r + uBottom * vPart.g + uLining * vPart.b + uScalp * vPart.a) * (1.0 - 0.5 * wet);
        float jH = 0.0;
        float jRough = 0.0;
        vec3 jCol = diffuseColor.rgb;
        tailor(jCol, jH, jRough, gl_FrontFacing);
        diffuseColor.rgb = mix(diffuseColor.rgb, jCol, vPart.r);
        jH *= vPart.r;`;
      afterRough = "roughnessFactor = mix(dot(vPart, uRough) + jRough * vPart.r, 0.28, wet);";
      afterNormal = `
        {
          // Seams, edges, buttons and the weave as a bump on the shading normal.
          vec3 dpx = dFdx(-vViewPosition);
          vec3 dpy = dFdy(-vViewPosition);
          vec3 r1 = cross(dpy, normal);
          vec3 r2 = cross(normal, dpx);
          float det = dot(dpx, r1);
          vec3 grad = sign(det) * (dFdx(jH) * r1 + dFdy(jH) * r2);
          normal = normalize(abs(det) * normal - grad);
        }`;
    }
  }
  const name = legs ? `${kind}-coat` : kind;
  mat.name = `lane-sam-${name}`;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${vert}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${vertMain}`)
      .replace("#include <skinning_vertex>", `#include <skinning_vertex>\n${afterSkin}`);
    let f = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uFade;\n${frag}`)
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n${DITHER}`);
    if (afterMap) f = f.replace("#include <map_fragment>", `#include <map_fragment>\n${afterMap}`);
    if (afterColor) f = f.replace("#include <color_fragment>", `#include <color_fragment>\n${afterColor}`);
    if (afterRough) f = f.replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${afterRough}`);
    if (afterNormal) f = f.replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${afterNormal}`);
    shader.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `lane-sam-${name}`;
  return mat;
}

/** A surgical mask over the nose, mouth and chin: a grid laid over the face
 * (the front-most skin near each point, lifted a few millimetres), filled out
 * over the hollows, and skinned like the skin beneath it. */
function faceMask(face: SkinnedMesh): SkinnedMesh {
  const g = face.geometry;
  const pos = g.attributes.position;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  // Face vertices in front of the ears, around the mask.
  const near: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > 1.52 && y < 1.645 && pos.getZ(i) > 0.03 && Math.abs(pos.getX(i)) < 0.09) near.push(i);
  }
  const NU = 18;
  const NV = 10;
  const P: number[] = [];
  const SI: number[] = [];
  const SW: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= NV; j++) {
    for (let i = 0; i <= NU; i++) {
      const u = (i / NU) * 2 - 1;
      const v = j / NV;
      const x = 0.075 * u;
      const y0 = 1.546 + 0.022 * u * u;
      const y1 = 1.628 - 0.014 * u * u;
      const y = y0 + (y1 - y0) * v;
      // The front-most skin within 7 mm, else the nearest vertex.
      let best = -1;
      let nearest = near[0];
      let bz = -Infinity;
      let bd = Infinity;
      for (const k of near) {
        const d = Math.hypot(pos.getX(k) - x, pos.getY(k) - y);
        if (d < bd) {
          bd = d;
          nearest = k;
        }
        if (d < 0.007 && pos.getZ(k) > bz) {
          bz = pos.getZ(k);
          best = k;
        }
      }
      if (best < 0) {
        best = nearest;
        bz = pos.getZ(best);
      }
      const r = 1 - (x / 0.08) ** 2 - ((y - 1.585) / 0.065) ** 2;
      const fill = 0.112 + 0.058 * Math.sqrt(Math.max(0, r));
      // Pleats: three soft folds across the front.
      const pleat = 0.0025 * Math.sin(v * Math.PI * 3) * (1 - u * u);
      P.push(x, y, Math.max(bz + 0.005, fill) + pleat);
      for (let c = 0; c < 4; c++) {
        SI.push(si.getComponent(best, c));
        SW.push(sw.getComponent(best, c));
      }
    }
  }
  const row = NU + 1;
  for (let j = 0; j < NV; j++) {
    for (let i = 0; i < NU; i++) {
      const a = j * row + i;
      idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  }
  const mg = new BufferGeometry();
  mg.setAttribute("position", new BufferAttribute(new Float32Array(P), 3));
  mg.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(SI), 4));
  mg.setAttribute("skinWeight", new BufferAttribute(new Float32Array(SW), 4));
  mg.setIndex(idx);
  mg.computeVertexNormals();
  const mask = new SkinnedMesh(mg, face.material);
  mask.name = "mask";
  mask.bind(face.skeleton, face.bindMatrix);
  return mask;
}

/** Bind (mesh-space) position of a bone's origin. */
function bindPos(mesh: SkinnedMesh, bone: number, out = new Vector3()): Vector3 {
  return out.setFromMatrixPosition(new Matrix4().copy(mesh.skeleton.boneInverses[bone]).invert().premultiply(mesh.bindMatrix.clone().invert()));
}

/** The legs as a coat sees them, from the trousers in the bind pose: per leg
 * the middle of the thigh high up and at the knee (in the thigh's frame) and
 * of the calf (in the calf's); and the radii there, the larger leg's, at the
 * 90th percentile (so a crease does not count). */
function legShape(clothes: SkinnedMesh): { local: Vector3[]; radii: Vector3 } {
  const g = clothes.geometry;
  const P = g.attributes.position;
  const T = g.attributes._part;
  const sk = clothes.skeleton;
  const bi = (n: string) => sk.bones.findIndex((b) => b.name === n);
  const radii = new Vector3();
  const local: Vector3[] = [];
  const bands: [number, number, number][] = [
    [0, 0.25, 0.45],
    [0, 0.85, 1.05],
    [1, 0.2, 0.45],
  ];
  const v = new Vector3();
  const ab = new Vector3();
  for (const s of ["l", "r"] as const) {
    const sx = s === "l" ? 1 : -1;
    const ids = [bi(`thigh_${s}`), bi(`calf_${s}`), bi(`foot_${s}`)];
    const pts = ids.map((b) => bindPos(clothes, b));
    for (const [seg, t0, t1] of bands) {
      const a = pts[seg];
      ab.subVectors(pts[seg + 1], a);
      const band: Vector3[] = [];
      for (let i = 0; i < P.count; i++) {
        if (T.getComponent(i, 1) < 0.5 || P.getX(i) * sx < 0.015) continue;
        v.fromBufferAttribute(P, i);
        const t = v.clone().sub(a).dot(ab) / ab.lengthSq();
        if (t >= t0 && t <= t1) band.push(v.clone());
      }
      const c = new Vector3();
      for (const q of band) c.add(q);
      c.divideScalar(Math.max(1, band.length));
      const d = band.map((q) => {
        q.sub(c);
        return q.addScaledVector(ab, -q.dot(ab) / ab.lengthSq()).length();
      });
      d.sort((p, q) => p - q);
      const k = local.length % 3;
      radii.setComponent(k, Math.max(radii.getComponent(k), d.length ? d[Math.floor(d.length * 0.9)] : 0.07));
      // Into the frame of the bone it moves with.
      local.push(c.applyMatrix4(clothes.bindMatrix).applyMatrix4(sk.boneInverses[ids[seg]]));
    }
  }
  return { local, radii };
}

/** A coat's skirt below the top's hem: a ring stack round the hips and legs,
 * built from the clothes in their bind pose (inside the top above its hem,
 * clear of the trousers below it, easing toward the bottom into a smooth,
 * slightly flared oval: the hem ring is level, its vertices evenly spaced).
 * Skinned to the top's own weights at the hem, giving way downward to the
 * pelvis and the thighs: the front panels follow the thigh on their side
 * (the middle both), the back panels mostly the pelvis, all with a smooth
 * falloff round the ring, so the hem swings without twisting or lifting.
 * Where skinning leaves a thigh or a knee in it (the stride's forward thigh
 * under the panel ahead of it), the shader moves the cloth out over the leg
 * (see dressMaterial, and CoatLegs, set each pose).
 * A suit jacket's fronts part below the button. Drawn with a copy of the
 * clothes' material (it is "top" in the part mask), so the coat's seams and
 * edges run on down it: one more draw call. */
function buildCoat(clothes: SkinnedMesh, look: Look): SkinnedMesh {
  const g = clothes.geometry;
  const P = g.attributes.position;
  const T = g.attributes._part;
  const UV = g.attributes.uv;
  const bones = clothes.skeleton.bones;
  const bi = (n: string) => bones.findIndex((b) => b.name === n);
  const PELVIS = bi("pelvis");
  const THIGH_L = bi("thigh_l");
  const THIGH_R = bi("thigh_r");
  const SEG = 40;
  const CZ = COAT_CZ;
  const bin = (x: number, z: number) => ((Math.round((Math.atan2(x, z - CZ) / TAU) * SEG) % SEG) + SEG) % SEG;
  /** Largest radius per angle of one part's vertices in a band of heights, widened to the neighbouring angles. */
  const profile = (part: number, y0: number, y1: number) => {
    const r = new Float32Array(SEG);
    for (let i = 0; i < P.count; i++) {
      const y = P.getY(i);
      if (y < y0 || y > y1 || T.getComponent(i, part) < 0.5) continue;
      const b = bin(P.getX(i), P.getZ(i));
      r[b] = Math.max(r[b], Math.hypot(P.getX(i), P.getZ(i) - CZ));
    }
    return r.map((_, j) => Math.max(r[j], 0.85 * r[(j + 1) % SEG], 0.85 * r[(j + SEG - 1) % SEG]));
  };
  const rTop = profile(0, 0.93, 1.0);
  const rHem = profile(0, 0.88, 0.95);
  // Per angle, the top's vertex nearest its hem and nearest the skirt's top
  // row: their texture coordinates (so the cloth's folds run on down) and
  // skin weights (so the skirt meets the top's hem wherever it moves).
  const SI = g.attributes.skinIndex;
  const SW = g.attributes.skinWeight;
  const nearest = (y0: number) => {
    const pick = new Int32Array(SEG).fill(-1);
    const best = new Float32Array(SEG).fill(Infinity);
    for (let i = 0; i < P.count; i++) {
      if (T.getComponent(i, 0) < 0.5 || P.getY(i) > 1.0) continue;
      const b = bin(P.getX(i), P.getZ(i));
      const d = Math.abs(P.getY(i) - y0);
      if (d < best[b]) {
        best[b] = d;
        pick[b] = i;
      }
    }
    // Angles with no vertex of their own borrow a neighbour's.
    for (let k = 0; k < SEG; k++) for (let j = 1; pick[k] < 0 && j < SEG; j++) pick[k] = pick[(k + j) % SEG];
    return pick;
  };
  const atHem = nearest(0.905);
  const atTop = nearest(0.965);
  const bottom = look.hem;
  const rows: number[] = [0.965, 0.905];
  const n = Math.max(2, Math.ceil((0.885 - bottom) / 0.035));
  for (let k = 0; k <= n; k++) rows.push(0.885 - ((0.885 - bottom) * k) / n);
  const pos: number[] = [];
  const uv: number[] = [];
  const si: number[] = [];
  const sw: number[] = [];
  const part: number[] = [];
  const radius = new Float32Array(SEG);
  const tmpR = new Float32Array(SEG);
  const fit = new Float32Array(SEG);
  const arc = new Float32Array(SEG + 1);
  const wt = new Map<number, number>();
  /** The ring's radius at any angle (linear between the samples). */
  const radiusAt = (a: number) => {
    const f = ((((a / TAU) * SEG) % SEG) + SEG) % SEG;
    const k = Math.floor(f);
    return radius[k] + (radius[(k + 1) % SEG] - radius[k]) * (f - k);
  };
  for (const y of rows) {
    const t = clamp((0.9 - y) / (0.9 - bottom), 0, 1);
    // From the top's hem shape to a smooth oval, over the first hand's breadth.
    const ease = smooth(0, 1, (0.885 - y) / 0.2);
    const legs = y < 0.9 ? profile(1, y - 0.03, y + 0.03) : null;
    for (let j = 0; j < SEG; j++) {
      let r: number;
      if (y > 0.95) r = rTop[j] - 0.008;
      else if (y > 0.9) r = rHem[j] - 0.002;
      else r = Math.max(rHem[j] + 0.006 + look.flare * t ** 1.3, legs![j] + 0.03 + 0.016 * t);
      radius[j] = r;
    }
    if (y < 0.9) {
      // Smooth round the ring: a coat hangs, it does not cling.
      for (let pass = 0; pass < 3; pass++) {
        for (let j = 0; j < SEG; j++) tmpR[j] = 0.5 * radius[j] + 0.25 * (radius[(j + 1) % SEG] + radius[(j + SEG - 1) % SEG]);
        radius.set(tmpR);
      }
      // Lower down, an oval (the first harmonics) laid over all of it, so the
      // hem line runs level and smooth, with no lobes where the legs are.
      let lift = 0;
      for (let j = 0; j < SEG; j++) fit[j] = 0;
      for (let h = 0; h <= 2; h++) {
        let c = 0;
        let s = 0;
        for (let j = 0; j < SEG; j++) {
          const a = (j / SEG) * TAU * h;
          c += radius[j] * Math.cos(a);
          s += radius[j] * Math.sin(a);
        }
        const k = (h ? 2 : 1) / SEG;
        for (let j = 0; j < SEG; j++) {
          const a = (j / SEG) * TAU * h;
          fit[j] += k * (c * Math.cos(a) + s * Math.sin(a));
        }
      }
      for (let j = 0; j < SEG; j++) lift = Math.max(lift, radius[j] - fit[j]);
      for (let j = 0; j < SEG; j++) radius[j] += (fit[j] + lift - radius[j]) * ease;
    }
    // Vertices evenly spaced along the ring (toward the hem; equal angles at the top, to meet the top's hem).
    arc[0] = 0;
    for (let j = 0; j < SEG; j++) {
      const a0 = (j / SEG) * TAU;
      const a1 = ((j + 1) / SEG) * TAU;
      const r0 = radius[j];
      const r1 = radius[(j + 1) % SEG];
      arc[j + 1] = arc[j] + Math.hypot(r1 * Math.sin(a1) - r0 * Math.sin(a0), r1 * Math.cos(a1) - r0 * Math.cos(a0));
    }
    for (let j = 0, seg = 0; j <= SEG; j++) {
      const s = (arc[SEG] * j) / SEG;
      while (seg < SEG - 1 && arc[seg + 1] < s) seg++;
      const even = ((seg + (s - arc[seg]) / Math.max(arc[seg + 1] - arc[seg], 1e-6)) / SEG) * TAU;
      const a = j === SEG ? TAU : (j / SEG) * TAU + (even - (j / SEG) * TAU) * ease;
      const r = radiusAt(a);
      const x = r * Math.sin(a);
      const z = CZ + r * Math.cos(a);
      const k = bin(x, z);
      pos.push(x, y, z);
      const src = y > 0.95 ? atTop[k] : atHem[k];
      uv.push(UV.getX(atHem[k]), UV.getY(atHem[k]) - (0.9 - y) * 0.22);
      // The top's own weights at the hem, giving way toward the bottom to the
      // pelvis and the thighs: a front panel follows the thigh on its side
      // (the middle, both), a back panel mostly hangs from the pelvis.
      const leg = smooth(0, 1, (0.885 - y) / 0.28);
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const front = smooth(-0.55, 0.75, ca);
      const follow = leg * (0.15 + 0.3 * front);
      const sideL = smooth(-0.62, 0.62, sa);
      const wl = follow * sideL;
      const wr = follow * (1 - sideL);
      wt.clear();
      const add = (b: number, w: number) => w > 0 && wt.set(b, (wt.get(b) ?? 0) + w);
      for (let c = 0; c < 4; c++) add(SI.getComponent(src, c), SW.getComponent(src, c) * (1 - leg));
      add(PELVIS, leg - wl - wr);
      add(THIGH_L, wl);
      add(THIGH_R, wr);
      const top4 = [...wt.entries()].sort((p, q) => q[1] - p[1]).slice(0, 4);
      const sum = top4.reduce((acc, e) => acc + e[1], 0) || 1;
      for (let c = 0; c < 4; c++) {
        si.push(top4[c]?.[0] ?? 0);
        sw.push((top4[c]?.[1] ?? 0) / sum);
      }
      part.push(255, 0, 0, 0);
    }
  }
  const idx: number[] = [];
  const row = SEG + 1;
  /** A suit jacket's fronts curve apart below the button (shared with the shader). */
  const parted = (x: number, y: number, z: number) => look.cutaway && z > 0.02 && Math.abs(x) < 0.006 + Math.max(0, 0.95 - y) * 0.6;
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < SEG; j++) {
      const a = i * row + j;
      const xm = (pos[a * 3] + pos[(a + 1) * 3]) / 2;
      const zm = (pos[a * 3 + 2] + pos[(a + 1) * 3 + 2]) / 2;
      if (rows[i + 1] < 0.9 && parted(xm, (rows[i] + rows[i + 1]) / 2, zm)) continue;
      idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  geo.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(si), 4));
  geo.setAttribute("skinWeight", new BufferAttribute(new Float32Array(sw), 4));
  geo.setAttribute("_part", new BufferAttribute(new Uint8Array(part), 4, true));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const coat = new SkinnedMesh(geo, clothes.material);
  coat.name = "coat";
  coat.bind(clothes.skeleton, clothes.bindMatrix);
  return coat;
}

/** One person's instance of the model. */
interface Body {
  root: Object3D;
  mixer: AnimationMixer;
  walk: AnimationAction;
  idle: AnimationAction;
  /** Walk travel speed at timeScale 1 for this person's size, m/s. */
  clipSpeed: number;
  scale: number;
  lods: [SkinnedMesh[], SkinnedMesh[]];
  lod: number;
  fade: { value: number };
  bone: Record<string, Bone>;
  /** Inverse bind matrices of the bones props follow (model space to bone). */
  inv: Record<string, Matrix4>;
  fingers: { l: Bone[][]; r: Bone[][] };
  /** Upper arm, forearm, hand; and their idle rotations. */
  arm: { l: Bone[]; r: Bone[] };
  armIdle: { l: Quaternion[]; r: Quaternion[] };
  /** Thigh, calf, foot. */
  leg: { l: Bone[]; r: Bone[] };
  /** A coat's skirt, its uniforms of the legs, and their points in the thighs' and calves' frames. */
  coat: { mesh: SkinnedMesh; legs: CoatLegs; local: Vector3[] } | null;
  feet: [number, number];
  /** Animation time not yet given to the mixer (the far LOD poses less often). */
  pending: number;
  /** The root's world matrix and the props' matrices at the last full pose. */
  lastRoot: Matrix4;
  lastMats: Float32Array;
  posed: boolean;
}

function makeBody(rig: Rig, look: Look, phase: number): Body {
  const root = cloneSkinned(rig.scene);
  root.name = `lane-person-${look.role}`;
  const scale = look.height / MODEL_TOP;
  root.scale.set(scale * look.build, scale, scale * look.build);
  const fade = { value: 0 };
  const lods: [SkinnedMesh[], SkinnedMesh[]] = [[], []];
  const dressed = new Map<string, MeshStandardMaterial>();
  // Generous bounds in model space (a raised arm, a swinging bag).
  const bounds = new Sphere(new Vector3(0, 0.95, 0.05), 1.15);
  const meshes: SkinnedMesh[] = [];
  root.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) meshes.push(o as SkinnedMesh);
  });
  // One skeleton for all of a person's meshes (the file has a single skin):
  // the renderer then flattens and uploads the bone matrices once, not once a mesh.
  const skeleton = meshes[0].skeleton;
  for (const m of meshes) m.skeleton = skeleton;
  const names = new Set(meshes.map((m) => m.name));
  for (const mesh of meshes) {
    const kind = mesh.name.replace(/_lod1$/, "");
    const src = mesh.material as MeshStandardMaterial;
    if (!dressed.has(kind)) dressed.set(kind, dressMaterial(kind, src, look, fade));
    mesh.material = dressed.get(kind)!;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.boundingSphere = bounds.clone();
    mesh.frustumCulled = true;
    if (mesh.name.endsWith("_lod1")) lods[1].push(mesh);
    else if (names.has(`${mesh.name}_lod1`)) lods[0].push(mesh);
    // Eyes and brows serve both.
  }
  for (const m of lods[1]) m.visible = false;
  if (look.head === "mask") {
    const face = lods[0].find((m) => m.name === "body")!;
    const mask = faceMask(face);
    mask.material = dressMaterial("mask", face.material as MeshStandardMaterial, look, fade);
    mask.receiveShadow = true;
    mask.boundingSphere = bounds.clone();
    face.parent!.add(mask);
    meshes.push(mask);
  }
  let coatRig: Body["coat"] = null;
  if (look.hem > 0) {
    // The coat's skirt serves both levels of detail.
    const clothes = lods[0].find((m) => m.name === "clothes")!;
    const coat = buildCoat(clothes, look);
    const shape = legShape(clothes);
    const legs: CoatLegs = { joints: shape.local.map(() => new Vector3()), radii: shape.radii };
    coat.material = dressMaterial("clothes", clothes.material as MeshStandardMaterial, look, fade, legs);
    coatRig = { mesh: coat, legs, local: shape.local };
    coat.receiveShadow = true;
    coat.boundingSphere = bounds.clone();
    clothes.parent!.add(coat);
    meshes.push(coat);
  }
  // Street light from the baked probes, like everything else in the lane.
  installProbes(root);

  const bone: Record<string, Bone> = {};
  root.traverse((o) => {
    if ((o as Bone).isBone) bone[o.name] = o as Bone;
  });
  const inv: Record<string, Matrix4> = {};
  for (const n of ["head", "neck_01", "spine_03"]) inv[n] = skeleton.boneInverses[skeleton.bones.indexOf(bone[n])];
  const fingers = { l: [] as Bone[][], r: [] as Bone[][] };
  for (const s of ["l", "r"] as const) {
    for (const f of FINGERS) fingers[s].push([1, 2, 3].map((i) => bone[`${f}_0${i}_${s}`]));
    fingers[s].push([bone[`thumb_02_${s}`], bone[`thumb_03_${s}`]]);
  }
  const arm = { l: ["upperarm_l", "lowerarm_l", "hand_l"].map((n) => bone[n]), r: ["upperarm_r", "lowerarm_r", "hand_r"].map((n) => bone[n]) };
  const armIdle = { l: arm.l.map((b) => rig.idle.get(b.name)!), r: arm.r.map((b) => rig.idle.get(b.name)!) };
  const leg = { l: ["thigh_l", "calf_l", "foot_l"].map((n) => bone[n]), r: ["thigh_r", "calf_r", "foot_r"].map((n) => bone[n]) };

  const mixer = new AnimationMixer(root);
  const walk = mixer.clipAction(rig.clips.get(look.gait)!);
  const idle = mixer.clipAction(rig.clips.get("Idle_Standing")!);
  for (const a of [walk, idle]) {
    a.play();
    a.time = phase * a.getClip().duration;
  }
  walk.setEffectiveWeight(0);
  idle.setEffectiveWeight(1);
  root.visible = false;
  return {
    root,
    mixer,
    walk,
    idle,
    clipSpeed: (CLIP_SPEED[look.gait] / FILE_SCALE) * scale,
    scale,
    lods,
    lod: 0,
    fade,
    bone,
    inv,
    fingers,
    arm,
    armIdle,
    leg,
    coat: coatRig,
    feet: [0, 0],
    pending: 0,
    lastRoot: new Matrix4(),
    lastMats: new Float32Array(NB * 16),
    posed: false,
  };
}

/* ------------------------------------------------------------------- main */

export function lanePeople(seed = 19): LanePeople {
  const rng = mulberry(seed);
  const group = new Group();
  group.name = "lane-people";

  // Obstacles: layout colliders and the rainy props, as boxes.
  const boxes: Box[] = [...colliders(), ...rainyPropColliders().map(([minX, minZ, maxX, maxZ]) => ({ minX, minZ, maxX, maxZ }))];

  // ---- people and their geometry
  const people: Person[] = LOOKS.map((look, index) => ({
    look,
    k: look.height / 1.72,
    index,
    active: false,
    leg: null,
    s: 0,
    off: 0,
    v: 0,
    x: 0,
    z: 0,
    yaw: 0,
    yawRate: 0,
    body: null,
    m: 0,
    pauseIdx: 0,
    pauseT: 0,
    waitT: 0,
    blockedT: 0,
    ghostT: 0,
    fade: 0,
    umbOpen: 1,
    umbLow: 0,
    ax: 0,
    az: 0,
    vax: 0,
    vaz: 0,
    bagA: 0,
    headYaw: 0,
    wheelA: 0,
    away: 0,
    cooldown: 0,
    lastTrip: "",
    seed: rng() * 100,
    eL: 0.3,
    eR: look.bike ? 0.84 : 0.3,
    front: look.bike ? 0.88 : 0.3,
    back: look.bike ? 0.92 : 0.3,
  }));
  const built = LOOKS.map(buildProps);
  const bodyBatch = new Batch(built.map((b) => b.body), true);
  const vinylBatch = new Batch(built.map((b) => b.vinyl), false);
  const canopyBatch = new Batch(built.map((b) => b.canopy), false);

  const drops = dropletNormals(seed);
  const bodyMat = new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  patch(bodyMat, "body", true, false);
  const vinylMat = new MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.1,
    metalness: 0,
    transparent: true,
    opacity: 0.3,
    side: DoubleSide,
    depthWrite: false,
    normalMap: drops,
    normalScale: new Vector2(0.7, 0.7),
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    ior: 1.5,
  });
  patch(vinylMat, "vinyl", false, true);
  const canopyMat = new MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.32,
    metalness: 0,
    side: DoubleSide,
    normalMap: drops,
    normalScale: new Vector2(0.55, 0.55),
    clearcoat: 0.7,
    clearcoatRoughness: 0.12,
  });
  patch(canopyMat, "canopy", false, false);

  const meshes: Mesh[] = [];
  const addMesh = (b: Batch, mat: Material, name: string, order = 0) => {
    const mesh = new Mesh(b.geo, mat);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = order;
    group.add(mesh);
    meshes.push(mesh);
    return mesh;
  };
  addMesh(bodyBatch, bodyMat, "lane-people-bodies");
  addMesh(canopyBatch, canopyMat, "lane-people-canopies");
  // Back faces, then front faces, without three bumping the material twice a draw.
  frontAfterBack(addMesh(vinylBatch, vinylMat, "lane-people-vinyl", 3));

  // ---- the people themselves: one instance of the model each, once it loads
  let rig: Rig | null = null;
  const figures = new Group();
  figures.name = "lane-people-figures";
  group.add(figures);
  group.userData.ready = loadRig()
    .then((r) => {
      rig = r;
      people.forEach((p, i) => {
        p.body = makeBody(r, p.look, (i * 0.618) % 1);
        figures.add(p.body.root);
      });
    })
    .catch((error) => console.warn("lane people: model failed to load", error));

  // ---- blob shadows: a quad under each person and one under the bike
  const NQ = people.length * 2;
  const shPos = new Float32Array(NQ * 4 * 3);
  const shCol = new Float32Array(NQ * 4 * 4).fill(1);
  const shUv = new Float32Array(NQ * 4 * 2);
  const shIdx: number[] = [];
  for (let q = 0; q < NQ; q++) {
    shUv.set([0, 0, 1, 0, 1, 1, 0, 1], q * 8);
    const o = q * 4;
    shIdx.push(o, o + 2, o + 1, o, o + 3, o + 2);
  }
  const shGeo = new BufferGeometry();
  shGeo.setAttribute("position", new BufferAttribute(shPos, 3).setUsage(DynamicDrawUsage));
  shGeo.setAttribute("color", new BufferAttribute(shCol, 4).setUsage(DynamicDrawUsage));
  shGeo.setAttribute("uv", new BufferAttribute(shUv, 2));
  shGeo.setIndex(shIdx);
  const shadows = new Mesh(
    shGeo,
    new MeshBasicMaterial({ map: blobTexture(), vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
  );
  shadows.name = "lane-people-shadows";
  shadows.frustumCulled = false;
  shadows.renderOrder = 1;
  group.add(shadows);
  let shN = 0;
  const blob = (x: number, z: number, hx: number, hz: number, len: number, wid: number, alpha: number) => {
    if (shN >= NQ) return;
    const y = groundAt(x, z) + 0.006;
    const rx = -hz;
    const rz = hx;
    for (let i = 0; i < 4; i++) {
      const a = i === 0 || i === 3 ? -wid : wid;
      const b = i < 2 ? -len : len;
      const o = (shN * 4 + i) * 3;
      shPos[o] = x + rx * a + hx * b;
      shPos[o + 1] = y;
      shPos[o + 2] = z + rz * a + hz * b;
      shCol[(shN * 4 + i) * 4 + 3] = alpha;
    }
    shN++;
  };

  // ---- drips and splashes: short line segments
  const MAXP = 120;
  const pp = new Float32Array(MAXP * 3);
  const pv = new Float32Array(MAXP * 3);
  const plife = new Float32Array(MAXP);
  const pkind = new Uint8Array(MAXP);
  const lnPos = new Float32Array(MAXP * 6);
  const lnCol = new Float32Array(MAXP * 8);
  const lnGeo = new BufferGeometry();
  lnGeo.setAttribute("position", new BufferAttribute(lnPos, 3).setUsage(DynamicDrawUsage));
  lnGeo.setAttribute("color", new BufferAttribute(lnCol, 4).setUsage(DynamicDrawUsage));
  const lines = new LineSegments(lnGeo, new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
  lines.name = "lane-people-drips";
  lines.frustumCulled = false;
  lines.renderOrder = 2;
  group.add(lines);
  const spawnDrop = (x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, kind: number) => {
    for (let i = 0; i < MAXP; i++) {
      if (plife[i] > 0) continue;
      const i3 = i * 3;
      pp[i3] = x;
      pp[i3 + 1] = y;
      pp[i3 + 2] = z;
      pv[i3] = vx;
      pv[i3 + 1] = vy;
      pv[i3 + 2] = vz;
      plife[i] = life;
      pkind[i] = kind;
      return;
    }
  };

  // ---- pose scratch
  const mats = new Float32Array(NB * 16);
  const M = new Matrix4();
  const Md = new Matrix4();
  const tq2 = new Quaternion();
  const yawQ = new Quaternion();
  const q1 = new Quaternion();
  const q2 = new Quaternion();
  const q3 = new Quaternion();
  const qUp = new Quaternion();
  const qDown = new Quaternion();
  const ONE = new Vector3(1, 1, 1);
  const v1 = new Vector3();
  const v2 = new Vector3();
  const v3 = new Vector3();
  const vS = new Vector3();
  const vE = new Vector3();
  const vW = new Vector3();
  const elbow = new Vector3();
  const wrist = new Vector3();
  const pole = new Vector3();
  const hint = new Vector3();
  const target = new Vector3();
  const umbP = new Vector3();
  const bagP = new Vector3();
  const umbQ = new Quaternion();
  const bikeP = new Vector3();
  const bikeQ = new Quaternion();
  const ribTip = new Vector3();
  const bodyX = new Vector3();
  const bodyZ = new Vector3();
  const fa = new Vector3();
  const fb = new Vector3();
  const u1 = new Vector3();
  const n1 = new Vector3();
  const u2 = new Vector3();
  const n2 = new Vector3();
  const B1 = new Matrix4();
  const B2 = new Matrix4();
  const saved = [new Quaternion(), new Quaternion(), new Quaternion()];
  const rx = (a: number) => tq2.setFromAxisAngle(XAXIS, a);
  const rz = (a: number) => tq2.setFromAxisAngle(ZAXIS, a);
  /** Finger curl per joint (the thumb has its own). */
  const CURL = [1.05, 1.25, 0.8];

  /** Skin matrix of a prop bone placed at `p` with rotation `q` (authored at its pivot). */
  const setBone = (b: number, p: Vector3, q: Quaternion) => {
    M.compose(p, q, ONE);
    M.toArray(mats, b * 16);
  };
  /** Skin matrix of a prop bone that follows one of the model's bones. */
  const follow = (b: number, body: Body, name: string) => {
    M.multiplyMatrices(body.bone[name].matrixWorld, body.inv[name]);
    M.toArray(mats, b * 16);
  };

  const worldPos = (o: Object3D, out: Vector3) => out.setFromMatrixPosition(o.matrixWorld);
  /** Give a bone this world rotation (its parent's world matrix is current). */
  const setWorldQuat = (bone: Object3D, q: Quaternion) => {
    bone.parent!.matrixWorld.decompose(v3, q3, v2);
    bone.quaternion.copy(q3.invert().multiply(q));
    bone.updateMatrixWorld(true);
  };
  const worldQuat = (bone: Object3D, out: Quaternion) => {
    bone.matrixWorld.decompose(v3, out, v2);
    return out;
  };
  /** Turn a bone by `angle` about a world axis. */
  const turnWorld = (bone: Object3D, axis: Vector3, angle: number) => {
    if (Math.abs(angle) < 1e-5) return;
    q1.setFromAxisAngle(axis, angle).multiply(worldQuat(bone, q2));
    setWorldQuat(bone, q1);
  };

  /** Rotation taking the frame (u1, n1) to (u2, n2), as a quaternion. */
  const frameTurn = (u1: Vector3, n1: Vector3, u2: Vector3, n2: Vector3, out: Quaternion) => {
    B1.makeBasis(u1, n1, fa.crossVectors(u1, n1));
    B2.makeBasis(u2, n2, fb.crossVectors(u2, n2));
    return out.setFromRotationMatrix(B2.multiply(B1.transpose()));
  };

  /** The end of a two-bone chain: the hand bone's origin, or (the legs) a point in the lower bone's frame. */
  const chainEnd = (lower: Bone, end: Bone | Vector3, out: Vector3) =>
    (end as Bone).isBone ? worldPos(end as Bone, out) : out.copy(end as Vector3).applyMatrix4(lower.matrixWorld);

  /** Two-bone IK: the chain's end to `T`, the middle joint toward `hint`,
   * blended with the animated pose by `w`. The upper bone keeps the middle
   * joint's hinge in the chain's plane, so the lower one only bends about it. */
  const reach = (upper: Bone, lower: Bone, end: Bone | Vector3, T: Vector3, hint: Vector3, w: number) => {
    if (w <= 0) return;
    saved[0].copy(upper.quaternion);
    saved[1].copy(lower.quaternion);
    worldPos(upper, vS);
    worldPos(lower, vE);
    chainEnd(lower, end, vW);
    const a = vS.distanceTo(vE);
    const b = vE.distanceTo(vW);
    const dir = v1.copy(T).sub(vS);
    let d = dir.length() || 1e-4;
    dir.divideScalar(d);
    d = clamp(d, Math.abs(a - b) + 1e-3, a + b - 1e-3);
    wrist.copy(vS).addScaledVector(dir, d);
    const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
    const sinA = Math.sqrt(1 - cosA * cosA);
    const perp = pole.copy(hint).addScaledVector(dir, -hint.dot(dir));
    if (perp.lengthSq() < 1e-8) perp.set(0, -1, 0);
    perp.normalize();
    elbow.copy(vS).addScaledVector(dir, a * cosA).addScaledVector(perp, a * sinA);
    // Upper bone: current (direction, bend normal) to the wanted ones.
    u1.subVectors(vE, vS).normalize();
    n1.subVectors(vW, vE).cross(u1);
    u2.subVectors(elbow, vS).normalize();
    n2.subVectors(wrist, elbow).cross(u2);
    if (n1.lengthSq() < 1e-8 || n2.lengthSq() < 1e-8) q1.setFromUnitVectors(u1, u2);
    else {
      n1.normalize();
      n2.normalize();
      frameTurn(u1, n1, u2, n2, q1);
    }
    q1.multiply(worldQuat(upper, q2));
    setWorldQuat(upper, q1);
    // Lower bone: about its hinge to the end's target.
    worldPos(lower, vE);
    chainEnd(lower, end, vW);
    q1.setFromUnitVectors(v1.subVectors(vW, vE).normalize(), v2.subVectors(wrist, vE).normalize());
    q1.multiply(worldQuat(lower, q2));
    setWorldQuat(lower, q1);
    if (w < 1) {
      upper.quaternion.copy(saved[2].copy(saved[0]).slerp(upper.quaternion, w));
      lower.quaternion.copy(saved[2].copy(saved[1]).slerp(lower.quaternion, w));
      upper.updateMatrixWorld(true);
    }
  };

  /** Point a hand's fingers along `f` with the palm toward `n` (world), blended by `w`. */
  const orientHand = (body: Body, side: "l" | "r", f: Vector3, n: Vector3, w: number) => {
    const hand = body.arm[side][2];
    const [fl, nl] = rig!.hand[side];
    n.addScaledVector(f.normalize(), -n.dot(f)).normalize();
    frameTurn(fl, nl, f, n, q1);
    if (w < 1) q1.copy(worldQuat(hand, q2).slerp(q1, w));
    setWorldQuat(hand, q1);
  };
  /** Close the fingers round a handle (0 open .. 1 fist). */
  const curl = (body: Body, side: "l" | "r", c: number) => {
    const f = body.fingers[side];
    const last = f.length - 1;
    for (let i = 0; i <= last; i++) {
      const chain = f[i];
      for (let j = 0; j < chain.length; j++) chain[j].quaternion.multiply(rx(c * (i === last ? 0.35 : CURL[j])));
    }
    body.arm[side][2].updateMatrixWorld(true);
  };
  /** Damp an animated arm toward the idle pose (a bag in the hand, cold hands). */
  const damp = (body: Body, side: "l" | "r", k: number) => {
    const arm = body.arm[side];
    const idle = body.armIdle[side];
    arm[0].quaternion.slerp(idle[0], k);
    arm[1].quaternion.slerp(idle[1], k);
    arm[0].updateMatrixWorld(true);
  };
  /** A free arm: its swing damped and kept in by the side. A walk's arms swing
   * out from the shoulder; the more they swing the further they are brought in. */
  const relaxArm = (body: Body, side: "l" | "r", k: number, inward: number) => {
    damp(body, side, k);
    const sx = side === "l" ? 1 : -1;
    // How far the elbow stands out from the body's side plane, beyond hanging straight down.
    worldPos(body.arm[side][0], vS);
    worldPos(body.arm[side][1], vE);
    const out = vE.sub(vS).dot(bodyX) * sx;
    const len = vE.length() || 1;
    const spread = Math.asin(clamp(out / len, -1, 1));
    turnWorld(body.arm[side][0], bodyZ, -sx * Math.max(0, Math.min(spread - 0.06, inward)));
  };
  /** Where the hand closes: in the palm, a little past the knuckles' line. */
  const gripPoint = (body: Body, side: "l" | "r", out: Vector3) => {
    const hand = body.arm[side][2];
    const [fl, nl] = rig!.hand[side];
    worldQuat(hand, q3);
    worldPos(hand, out);
    out.addScaledVector(v1.copy(fl).applyQuaternion(q3), 0.078 * body.scale);
    return out.addScaledVector(v1.copy(nl).applyQuaternion(q3), 0.022 * body.scale);
  };

  /** Stance width: the rig's feet sit wide apart (its bind pose stands with
   * the legs splayed), so they are brought in under the hips, a little closer
   * still when walking, and the legs re-solved to them; the knees forward. */
  const FOOT_X_STAND = 0.112;
  const FOOT_X_WALK = 0.088;
  const legs = (body: Body, m: number) => {
    for (let s = 0; s < 2; s++) {
      const side = s ? "r" : "l";
      const sx = s ? -1 : 1;
      const [thigh, calf, foot] = body.leg[side];
      const ankle = rig!.ankle[side];
      foot.position.x = sx * (FOOT_X_STAND + (FOOT_X_WALK - FOOT_X_STAND) * m);
      foot.updateMatrixWorld(true);
      worldPos(foot, target);
      hint.copy(bodyZ).addScaledVector(bodyX, sx * 0.12);
      reach(thigh, calf, ankle, target, hint, 1);
      // Out of reach (a straight leg): the foot goes where the ankle is.
      chainEnd(calf, ankle, v1);
      if (v1.distanceToSquared(target) > 1e-6) {
        foot.position.copy(foot.parent!.worldToLocal(v1));
        foot.updateMatrixWorld(true);
      }
    }
  };

  /** A coat's legs: high on the thigh, the knee and down the calf, as posed, in the coat's model space. */
  const coatLegs = (body: Body) => {
    const c = body.coat!;
    M.copy(c.mesh.matrixWorld).invert();
    for (let i = 0; i < 6; i++) {
      const [thigh, calf] = body.leg[i < 3 ? "l" : "r"];
      c.legs.joints[i].copy(c.local[i]).applyMatrix4((i % 3 < 2 ? thigh : calf).matrixWorld).applyMatrix4(M);
    }
  };

  /** Pose one person's model and fill `mats` with their props' matrices. */
  function pose(p: Person, body: Body, t: number, dt: number): void {
    const L = p.look;
    const root = body.root;
    const sc = body.scale;
    yawQ.setFromAxisAngle(UP, p.yaw);
    bodyX.set(1, 0, 0).applyQuaternion(yawQ);
    bodyZ.set(0, 0, 1).applyQuaternion(yawQ);
    root.position.set(p.x, groundAt(p.x, p.z), p.z);
    root.quaternion.copy(yawQ);

    // Gait: the walk at the speed it travels, idle when standing; the weights
    // always sum to one, so the rest pose never shows through. Snapped at the
    // ends, so the mixer does not evaluate a clip that would not show.
    const turning = Math.min(1, Math.abs(p.yawRate) * 0.35);
    const wWalk = p.m > 0.995 ? 1 : p.m < 0.005 ? 0 : p.m;
    body.walk.setEffectiveWeight(wWalk);
    body.idle.setEffectiveWeight(1 - wWalk);
    body.walk.timeScale = Math.max(p.v, turning * 0.45) / body.clipSpeed;
    body.mixer.update(dt);
    root.updateMatrixWorld(true);
    const bn = body.bone;

    legs(body, p.m);
    if (body.coat) coatLegs(body);

    // Head: a glance at the player, eyes up to the shop window.
    turnWorld(bn.neck_01, UP, p.headYaw * 0.35);
    turnWorld(bn.head, UP, p.headYaw * 0.6);
    if (p.leg?.lookUp && p.waitT > 0) turnWorld(bn.head, bodyX, -0.22);

    // Umbrella hand (right): wrist in front of the chest, held there whatever
    // the walk does, the hand round the shaft; lowered, the arm walks again.
    const lowered = smooth(0, 1, p.umbLow);
    const armR = body.arm.r;
    if (L.umbrella) {
      M.multiplyMatrices(bn.spine_03.matrixWorld, body.inv.spine_03);
      target.set(-0.075, 1.17, 0.2).applyMatrix4(M);
      hint.set(-0.7, -0.5, -0.6).applyQuaternion(yawQ);
      reach(armR[0], armR[1], armR[2], target, hint, 1 - lowered);
      orientHand(body, "r", v1.copy(bodyZ).addScaledVector(bodyX, 0.2).addScaledVector(UP, -0.25), v2.copy(bodyX), 1 - lowered);
      curl(body, "r", 1);
    }
    // Bike: right hand on the bar.
    if (L.bike) {
      v1.set(0.26, 0.995, 0.2).applyQuaternion(bikeQ).add(bikeP);
      target.copy(v1).addScaledVector(bodyZ, -0.07 * sc).addScaledVector(bodyX, 0.012);
      hint.set(-0.8, -0.4, -0.5).applyQuaternion(yawQ);
      reach(armR[0], armR[1], armR[2], target, hint, 1);
      orientHand(body, "r", v1.copy(bodyZ).addScaledVector(bodyX, -0.35).addScaledVector(UP, -0.2), v2.set(0, -1, 0), 1);
      curl(body, "r", 0.85);
    }
    // Hands free: the swing damped and brought in (both for the hood, hands cold).
    if (!L.umbrella && !L.bike) relaxArm(body, "r", 0.4, 0.14);
    // Left hand: briefcase, tote strap, or free.
    const armL = body.arm.l;
    if (L.bag === "briefcase") {
      damp(body, "l", 0.45);
      turnWorld(armL[0], bodyZ, 0.07);
      curl(body, "l", 0.9);
    } else if (L.bag === "tote") {
      damp(body, "l", 0.75);
      turnWorld(armL[0], bodyZ, 0.16);
      turnWorld(armL[1], bodyX, -0.35);
      curl(body, "l", 0.75);
    } else relaxArm(body, "l", L.bike ? 0.45 : 0.32, 0.14);

    // Props that follow the model.
    follow(HEAD, body, "head");
    follow(NECK, body, "neck_01");
    follow(CHEST, body, "spine_03");

    const clip = body.walk.getClip();
    const phi = (TAU * body.walk.time) / clip.duration;
    const A = 0.3 * p.m;

    // Bags.
    if (L.bag === "briefcase") {
      // The case hangs from the hand, lagging its swing.
      gripPoint(body, "l", bagP);
      const sw = v2.copy(bagP).sub(worldPos(armL[0], v3)).dot(bodyZ);
      p.bagA += (-1.2 * sw - p.bagA) * Math.min(1, dt * 5);
      q1.copy(yawQ).multiply(rx(p.bagA)).multiply(rz(-0.05));
      setBone(BAG, bagP, q1);
    } else if (L.bag === "tote") {
      p.bagA += (0.07 * p.m * Math.sin(phi * 2 - 0.6) - p.bagA) * Math.min(1, dt * 4);
      worldPos(armL[0], v1).addScaledVector(bodyX, -0.03 * sc).addScaledVector(UP, 0.035 * sc).addScaledVector(bodyZ, -0.01 * sc);
      q1.copy(yawQ).multiply(rz(0.14)).multiply(rx(p.bagA));
      setBone(BAG, v1, q1);
    }

    // Umbrella: a lagging spring on the tilt, tipped away from anyone close.
    if (L.umbrella) {
      gripPoint(body, "r", umbP);
      const tx = -0.24 + 0.1 * p.v + 0.03 * Math.sin(t * 0.7 + p.seed);
      const tz = UMB_SIDE * 0.07 + 0.04 * Math.sin(t * 0.53 + p.seed * 2) + p.away * 0.32;
      const fx = 0.9 * A * Math.sin(2 * phi);
      const fz = 0.7 * A * Math.cos(phi) - p.yawRate * p.v * 0.08;
      const w = 7;
      const z = 0.3;
      // In steps of at most 1/30 s (the far LOD poses less often).
      for (let left = Math.min(dt, 0.12); left > 1e-6; left -= 1 / 30) {
        const h = Math.min(left, 1 / 30);
        p.vax += (w * w * (tx + fx * 0.15 - p.ax) - 2 * z * w * p.vax) * h;
        p.vaz += (w * w * (tz + fz * 0.15 - p.az) - 2 * z * w * p.vaz) * h;
        p.ax += p.vax * h;
        p.az += p.vaz * h;
      }
      qUp.copy(yawQ).multiply(rx(p.ax)).multiply(rz(p.az));
      qDown.copy(yawQ).multiply(rx(Math.PI - 0.5)).multiply(rz(UMB_SIDE * 0.1));
      umbQ.slerpQuaternions(qUp, qDown, lowered);
      setBone(UMB, umbP, umbQ);
    }

    // Bicycle at his right, leaning a little toward him, wheels rolling.
    if (L.bike) {
      setBone(BIKE, bikeP, bikeQ);
      v1.set(0, 0.33, 0.47).applyQuaternion(bikeQ).add(bikeP);
      q1.copy(bikeQ).multiply(rx(p.wheelA));
      setBone(F_WHEEL, v1, q1);
      v1.set(0, 0.33, -0.55).applyQuaternion(bikeQ).add(bikeP);
      q1.copy(bikeQ).multiply(rx(p.wheelA));
      setBone(R_WHEEL, v1, q1);
    }
  }

  /** Between full poses (the far LOD): move the posed model and its props
   * along with the person, rigidly. */
  function carry(p: Person, body: Body): void {
    const root = body.root;
    yawQ.setFromAxisAngle(UP, p.yaw);
    root.position.set(p.x, groundAt(p.x, p.z), p.z);
    root.quaternion.copy(yawQ);
    root.updateMatrixWorld(true);
    // Props: the change of the root's transform applied to their last matrices.
    Md.copy(body.lastRoot).invert().premultiply(root.matrixWorld);
    for (let b = 0; b < NB; b++) {
      M.fromArray(body.lastMats, b * 16).premultiply(Md);
      M.toArray(mats, b * 16);
    }
    // The wheels keep turning.
    if (p.look.bike) {
      bikeQ.copy(yawQ).multiply(rz(-0.07));
      for (const [b, az] of WHEELS) {
        v1.set(0, 0.33, az).applyQuaternion(bikeQ).add(bikeP);
        q1.copy(bikeQ).multiply(rx(p.wheelA));
        setBone(b, v1, q1);
      }
    }
  }
  const WHEELS: [number, number][] = [
    [F_WHEEL, 0.47],
    [R_WHEEL, -0.55],
  ];

  // ---- motion -------------------------------------------------------------
  const RP: RailPoint = { x: 0, z: 0, hx: 0, hz: -1 };
  const RA: RailPoint = { x: 0, z: 0, hx: 0, hz: -1 };
  let clock = 0;
  let nextSpawn = 2.5;
  let first = true;

  interface Obstacle {
    x: number;
    z: number;
    r: number;
    player: boolean;
    owner: number;
  }
  /** A pool, reused every frame: the player, four people, two points of a bike. */
  const obstacles: Obstacle[] = Array.from({ length: 1 + people.length * 3 }, () => ({ x: 0, z: 0, r: 0, player: false, owner: -1 }));
  let nObs = 0;
  const obstacle = (x: number, z: number, r: number, player: boolean, owner: number) => {
    const o = obstacles[nObs++];
    o.x = x;
    o.z = z;
    o.r = r;
    o.player = player;
    o.owner = owner;
  };

  /** Ground footprint: body centre, and the bike as a segment. */
  const bikeSeg = (p: Person, x: number, z: number, yaw: number, out: number[]) => {
    const hx = Math.sin(yaw);
    const hz = Math.cos(yaw);
    // Right of the heading is (-hz, hx); the bike's centreline is 0.52 m that way.
    const bx = x - hz * 0.52;
    const bz = z + hx * 0.52;
    out[0] = bx - hx * p.back;
    out[1] = bz - hz * p.back;
    out[2] = bx + hx * p.front;
    out[3] = bz + hz * p.front;
    return out;
  };
  const segBuf = [0, 0, 0, 0];
  const segDist = (px: number, pz: number, s: number[]) => {
    const dx = s[2] - s[0];
    const dz = s[3] - s[1];
    const l2 = dx * dx + dz * dz || 1;
    const f = clamp(((px - s[0]) * dx + (pz - s[1]) * dz) / l2, 0, 1);
    return Math.hypot(px - (s[0] + dx * f), pz - (s[1] + dz * f));
  };
  /** Distance from a point to a person's footprint (body circle centre; bike segment counted 0.25 m nearer). */
  const footDist = (p: Person, x: number, z: number, yaw: number, px: number, pz: number) => {
    let d = Math.hypot(px - x, pz - z);
    if (p.look.bike) d = Math.min(d, segDist(px, pz, bikeSeg(p, x, z, yaw, segBuf)) + 0.25);
    return d;
  };

  /** Free lateral range of the body centre in rail-offset units, at a lane-parallel point. */
  const range2 = [0, 0];
  const freeRange = (p: Person, x: number, z: number, hz: number, railX: number): number[] => {
    const rxs = -hz; // right.x: +1 heading -z, -1 heading +z
    const extPlus = rxs > 0 ? p.eR : p.eL;
    const extMinus = rxs > 0 ? p.eL : p.eR;
    // Over the body's length and the next 2.5 m, so a sidestep never walks into a prop.
    const ahead = -rxs * 2.5;
    const z0 = Math.min(z - p.back - 0.08, z + ahead - 0.08);
    const z1 = Math.max(z + p.front + 0.08, z + ahead + 0.08);
    // Sidesteps stay off the gutter strip.
    let lo = -2.6 + extMinus;
    let hi = 2.6 - extPlus;
    for (const b of boxes) {
      if (b.maxZ < z0 || b.minZ > z1) continue;
      if ((b.minX + b.maxX) / 2 < x) lo = Math.max(lo, b.maxX + extMinus + 0.05);
      else hi = Math.min(hi, b.minX - extPlus - 0.05);
    }
    const a = (lo - railX) * rxs;
    const c = (hi - railX) * rxs;
    range2[0] = Math.min(a, c);
    range2[1] = Math.max(a, c);
    return range2;
  };

  const finish = (p: Person) => {
    p.active = false;
    p.leg = null;
    p.cooldown = clock + range(rng, 30, 90);
  };

  const startLeg = (p: Person, L: Leg, s = 0) => {
    p.leg = L;
    p.s = s;
    p.off = 0;
    p.pauseIdx = 0;
    while (p.pauseIdx < L.pauses.length && L.pauses[p.pauseIdx].s < s - 1e-3) p.pauseIdx++;
    p.pauseT = -1;
    p.waitT = 0;
    p.blockedT = 0;
  };

  function spawn(px: number, pz: number): boolean {
    const idle = people.filter((p) => !p.active && clock >= p.cooldown);
    if (!idle.length) return false;
    const busy = people.filter((p) => p.active);
    const order = first ? [people[1], ...idle] : idle.sort(() => rng() - 0.5);
    for (const p of order) {
      if (p.active || clock < p.cooldown) continue;
      let trips = p.look.trips.filter((t) => t !== p.lastTrip);
      if (first && p.look.role === "woman") trips = ["out:kissa"];
      trips = trips.sort(() => rng() - 0.5);
      for (const trip of trips) {
        const L = tripLeg(trip, rng);
        railAt(L.rail, Math.min(L.rail.len, 2.5), RP);
        // Not into the player's face, nor on top of someone else's start.
        if (Math.hypot(RP.x - px, RP.z - pz) < 2.2) continue;
        if (busy.some((o) => Math.hypot(o.x - RP.x, o.z - RP.z) < 3)) continue;
        if (busy.some((o) => o.leg && o.leg.rail.x[0] === L.rail.x[0] && o.s < 6)) continue;
        // One errand per doorway at a time.
        if (busy.some((o) => o.lastTrip.split(":")[1] === trip.split(":")[1] && trip.includes(":"))) continue;
        // Keep the lane mouth to one person at a time: nobody near it, nobody about to leave through it.
        if (busy.some((o) => o.z > 6 || (o.leg && o.leg.rail.z[o.leg.rail.z.length - 1] > 14 && o.z > -6))) continue;
        startLeg(p, L);
        p.active = true;
        p.lastTrip = trip;
        p.v = 0;
        p.fade = 0;
        p.m = 0;
        p.umbOpen = L.openFrom > 0 ? 0 : 1;
        p.umbLow = L.openFrom > 0 ? 1 : 0;
        p.ax = -0.2;
        p.az = 0;
        p.vax = p.vaz = 0;
        p.ghostT = 0;
        p.away = 0;
        if (p.body) p.body.posed = false;
        railAt(L.rail, 0, RP);
        p.x = RP.x;
        p.z = RP.z;
        p.yaw = Math.atan2(RP.hx, RP.hz);
        p.yawRate = 0;
        p.v = Math.min(p.look.speed, 0.8);
        first = false;
        return true;
      }
    }
    return false;
  }

  /** Would a step to (x, z) bring them too close: 1 to the player, 2 to someone else, 0 no. */
  function tooClose(p: Person, x: number, z: number, prevX: number, prevZ: number, prevYaw: number, px: number, pz: number, dOld: number): number {
    const d = footDist(p, x, z, prevYaw, px, pz);
    if (d < HARD && d < dOld - 1e-6) return 1;
    if (p.ghostT > 0) return 0;
    for (const o of people) {
      if (o === p || !o.active || o.fade < 0.3) continue;
      const d = Math.hypot(o.x - x, o.z - z);
      if (d < 0.62 && d < Math.hypot(o.x - prevX, o.z - prevZ) - 1e-6) return 2;
    }
    return 0;
  }

  function move(p: Person, dt: number, px: number, pz: number): void {
    const L = p.leg!;
    const r = L.rail;
    const look = p.look;
    railAt(r, p.s, RP);
    const prevX = p.x;
    const prevZ = p.z;
    const prevYaw = p.yaw;

    // Waiting at the end (a door they deliver to, the shop window).
    if (p.waitT > 0) {
      p.waitT -= dt;
      p.v = Math.max(0, p.v - 3 * dt);
      if (p.waitT <= 0) startLeg(p, uturn(p.x, p.z, look.bike, px, pz));
      faceToward(p, Math.atan2(RP.hx, RP.hz), dt);
      return;
    }

    // Umbrella wanted closed near a door; it closes, then comes down.
    const wantClosed = look.umbrella !== null && (p.s >= L.closeFrom || p.s < L.openFrom);
    if (look.umbrella) {
      if (wantClosed) {
        if (p.umbOpen > 0) p.umbOpen = Math.max(0, p.umbOpen - dt / 0.7);
        else p.umbLow = Math.min(1, p.umbLow + dt / 0.5);
      } else if (p.umbLow > 0) p.umbLow = Math.max(0, p.umbLow - dt / 0.5);
      else p.umbOpen = Math.min(1, p.umbOpen + dt / 0.9);
    }
    const umbReady = !look.umbrella || (wantClosed ? p.umbLow >= 1 : p.umbOpen >= 1);

    // Pauses: stop on the mark for the door or the umbrella.
    let vDes = look.speed;
    const pause = L.pauses[p.pauseIdx];
    if (pause) {
      const d = pause.s - p.s;
      if (p.pauseT < 0 && d <= 0.02) p.pauseT = pause.time;
      if (p.pauseT >= 0) {
        p.pauseT -= dt;
        // The umbrella is opened before stepping out from the eave.
        const openNow = L.openFrom > 0 && pause.s >= L.openFrom - 1e-3;
        const ready = openNow ? !look.umbrella || p.umbOpen >= 1 : umbReady;
        if (p.pauseT > 0 || !ready) vDes = 0;
        else {
          p.pauseIdx++;
          p.pauseT = -1;
        }
        if (openNow && look.umbrella) {
          // At the mark the umbrella goes up.
          L.openFrom = Math.min(L.openFrom, p.s);
        }
      } else vDes = Math.min(vDes, Math.max(0.25, d * 1.3));
    }
    const remaining = r.len - p.s;
    if (L.arrive) vDes = Math.min(vDes, Math.max(0.22, remaining * 0.9));

    // Lateral room: only on straight runs along the lane, with no corner ahead.
    railAt(r, Math.min(r.len, p.s + 1.6), RA);
    const parallel = Math.abs(RP.hz) > 0.97 && Math.abs(RA.hz) > 0.97;
    const railX = RP.x;
    let flo: number;
    let fhi: number;
    if (parallel) {
      freeRange(p, railX + -RP.hz * p.off, RP.z, RP.hz, railX);
      flo = range2[0];
      fhi = range2[1];
    } else {
      flo = Math.min(0, p.off);
      fhi = Math.max(0, p.off);
    }
    let lo = flo;
    let hi = fhi;

    // Avoidance.
    nObs = 0;
    obstacle(px, pz, PLAYER_R, true, -1);
    for (const o of people) {
      if (o === p || !o.active || o.fade < 0.3) continue;
      obstacle(o.x, o.z, 0.3, false, o.index);
      if (o.look.bike) {
        bikeSeg(o, o.x, o.z, o.yaw, segBuf);
        obstacle(segBuf[0] * 0.75 + segBuf[2] * 0.25, segBuf[1] * 0.75 + segBuf[3] * 0.25, 0.4, false, o.index);
        obstacle(segBuf[0] * 0.25 + segBuf[2] * 0.75, segBuf[1] * 0.25 + segBuf[3] * 0.75, 0.4, false, o.index);
      }
    }
    const hx = RP.hx;
    const hz = RP.hz;
    const rxv = -hz;
    const rzv = hx;
    const cx = RP.x + rxv * p.off;
    const cz = RP.z + rzv * p.off;
    let vCap = Infinity;
    let blocked = false;
    let blocker: "player" | "ped" | null = null;
    let away = 0;
    for (let oi = 0; oi < nObs; oi++) {
      const o = obstacles[oi];
      if (!o.player && p.ghostT > 0) continue;
      const dx = o.x - cx;
      const dz = o.z - cz;
      const along = dx * hx + dz * hz;
      const lat = dx * rxv + dz * rzv;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.6 && along > -0.6) away = Math.max(-1, Math.min(1, away - Math.sign(lat) * (1 - dist / 1.6)));
      // The player coming up from behind gets room to pass too.
      if (along < -(p.back + o.r + (o.player ? 1.0 : 0)) || along > LOOK) continue;
      const clearR = p.eR + o.r + MARGIN;
      const clearL = p.eL + o.r + MARGIN;
      const oc = p.off + lat;
      const conflict = lat < clearR - 0.12 && lat > -(clearL - 0.12);
      if (!conflict) {
        // Keep the side it is on, inside a small hysteresis band.
        if (lat >= 0) hi = Math.min(hi, Math.max(oc - clearR + 0.06, Math.min(p.off, hi)));
        else lo = Math.max(lo, Math.min(oc + clearL - 0.06, Math.max(p.off, lo)));
        continue;
      }
      // Pass with the obstacle on our right (step left) or on our left (step right).
      const hiA = oc - clearR;
      const loB = oc + clearL;
      const okA = hiA >= lo;
      const okB = loB <= hi;
      const costA = okA ? Math.abs(clamp(0, lo, Math.min(hi, hiA)) - p.off) : Infinity;
      const costB = okB ? Math.abs(clamp(0, Math.max(lo, loB), hi) - p.off) : Infinity;
      const preferA = o.player ? costA <= costB : okA;
      if (okA && (preferA || !okB)) hi = Math.min(hi, hiA);
      else if (okB) lo = Math.max(lo, loB);
      else if (along > 0) blocked = true;
      // Only something ahead holds us up; alongside or behind, walking on opens the gap.
      if (along <= 0) continue;
      const stopAt = p.front + o.r + 0.38;
      const cap = Math.max(0, (along - stopAt) * 1.6);
      if (cap < vCap) {
        vCap = cap;
        blocker = o.player ? "player" : "ped";
      }
      if (!okA && !okB) blocker = o.player ? "player" : (blocker ?? "ped");
    }
    p.away += (away - p.away) * Math.min(1, dt * 3);
    // Props outrank people: out of the clear corridor, get back in before walking on.
    let target = clamp(p.off, flo, fhi);
    if (lo <= hi) target = clamp(0, lo, hi);
    else blocked = true;
    if (p.off < flo - 0.02 || p.off > fhi + 0.02) vCap = Math.min(vCap, 0.05);

    // Turn toward the way we're going before striding off.
    const yawErr = Math.abs(wrapPi(Math.atan2(hx, hz) - p.yaw));
    if (yawErr > 0.35) vDes *= clamp(Math.cos(yawErr) * 1.3, 0.08, 1);

    const vt = Math.min(vDes, vCap);
    p.v = vt < p.v ? Math.max(vt, p.v - 3.2 * dt) : Math.min(vt, p.v + 1.1 * dt);
    if (vCap < 0.05) p.v = Math.min(p.v, vCap + 0.02);
    const latMax = 0.75 * dt;
    const dOff = clamp(target - p.off, -latMax, latMax);

    // Step, then refuse any step that brings them too close to the player (or into someone).
    const oldS = p.s;
    const oldOff = p.off;
    p.s = Math.min(r.len, p.s + p.v * dt);
    p.off += dOff;
    railAt(r, p.s, RP);
    let nx = RP.x + -RP.hz * p.off;
    let nz = RP.z + RP.hx * p.off;
    const dOld = footDist(p, prevX, prevZ, prevYaw, px, pz);
    let reverted = false;
    let close = tooClose(p, nx, nz, prevX, prevZ, prevYaw, px, pz, dOld);
    if (close) blocker = close === 1 ? "player" : (blocker ?? "ped");
    if (close) {
      // Try the sidestep alone.
      p.s = oldS;
      railAt(r, p.s, RP);
      nx = RP.x + -RP.hz * p.off;
      nz = RP.z + RP.hx * p.off;
      close = tooClose(p, nx, nz, prevX, prevZ, prevYaw, px, pz, dOld);
      if (close) blocker = close === 1 ? "player" : (blocker ?? "ped");
      if (close) {
        p.off = oldOff;
        nx = prevX;
        nz = prevZ;
      }
      p.v = 0;
      reverted = true;
    }
    p.x = nx;
    p.z = nz;

    // Facing: along the motion (sidesteps included), else the rail.
    const mvx = p.x - prevX;
    const mvz = p.z - prevZ;
    const moving = Math.hypot(mvx, mvz) > 0.15 * dt;
    const railYaw = Math.atan2(hx, hz);
    faceToward(p, moving ? railYaw + clamp(wrapPi(Math.atan2(mvx, mvz) - railYaw), -0.6, 0.6) : railYaw, dt);

    // Blocked for long: turn back, or go back indoors.
    const stuck = (blocked || reverted || vCap < 0.1) && p.v < 0.05 && (p.pauseT < 0 || !pause);
    p.blockedT = stuck ? p.blockedT + dt : Math.max(0, p.blockedT - dt * 0.5);
    p.ghostT = Math.max(0, p.ghostT - dt);
    if (p.blockedT > 6) {
      p.blockedT = 0;
      if (blocker === "ped") {
        // Two people facing off in a narrow spot: one squeezes past.
        p.ghostT = 2.5;
      } else if (L.emerging > 0 && p.s < L.emerging + 0.5 && L.door) {
        const d = L.door;
        const back = leg(
          [
            [p.x, p.z],
            [d.side * 2.62, d.z],
            [d.side * 3.45, d.z],
          ],
          { door: d, arrive: true },
        );
        back.closeFrom = 0;
        back.fadeOut = back.rail.len - railS(back.rail, d.side * 2.72, d.z);
        startLeg(p, back);
      } else startLeg(p, uturn(p.x, p.z, look.bike, px, pz));
    }

    // Arrival.
    if (p.s >= r.len - 1e-3) {
      if (L.end === "wait") p.waitT = L.wait;
      else finish(p);
    }
  }

  /** Turn the body toward `yaw` at a walking turn rate. */
  function faceToward(p: Person, yaw: number, dt: number): void {
    const err = wrapPi(yaw - p.yaw);
    const rate = clamp(err * 5, -2.4, 2.4);
    const step = clamp(rate * dt, -Math.abs(err), Math.abs(err));
    p.yaw = wrapPi(p.yaw + step);
    p.yawRate = dt > 0 ? step / dt : 0;
  }

  // ---- tick ---------------------------------------------------------------
  const activeFlags = people.map(() => false);
  let shownMask = -1;
  let frameNo = 0;
  /** The far LOD is posed one frame in this many (staggered), and carried in between. */
  const FAR_EVERY = 3;
  // Each pose brings its model's matrices up to date, so the renderer's own
  // pass over the scene skips the figures (some 75 nodes a person).
  figures.updateMatrixWorld = () => {};

  function tick(t: number, dtIn: number, playerX: number, playerZ: number): void {
    const dt = Math.min(Math.max(dtIn, 0), 0.1);
    clock += dt;
    frameNo++;
    figures.updateWorldMatrix(true, false);

    for (const p of people) if (p.body && !p.active) p.body.root.visible = false;
    if (rig && clock >= nextSpawn) {
      const out = people.filter((p) => p.active).length;
      if (out < MAX_OUT && spawn(playerX, playerZ)) nextSpawn = clock + range(rng, 22, 55);
      else nextSpawn = clock + 3;
    }

    shN = 0;
    for (const p of people) {
      if (!p.active) continue;
      move(p, dt, playerX, playerZ);
      if (!p.active) continue;
      const L = p.leg!;
      // Fade in from the street or a doorway, out into one.
      const s = p.s;
      const len = L.rail.len;
      let f = 1;
      if (L.fadeIn > 0) f = Math.min(f, s / L.fadeIn);
      if (L.fadeOut > 0) f = Math.min(f, (len - s) / L.fadeOut);
      p.fade = clamp(f, 0, 1);
      if (p.fade <= 0 && s >= len - 1e-3 && L.end === "vanish") {
        finish(p);
        if (p.body) p.body.root.visible = false;
        continue;
      }
      // Gait weight with speed (and a few small steps when turning on the spot).
      const turning = Math.min(1, Math.abs(p.yawRate) * 0.35);
      const mt = Math.max(clamp(p.v / 0.6, 0, 1), turning);
      p.m += (mt - p.m) * Math.min(1, dt * 4);
      p.wheelA += (p.v * dt) / 0.33;
      // Head: a glance at the player when close and ahead.
      const dx = playerX - p.x;
      const dz = playerZ - p.z;
      const d = Math.hypot(dx, dz);
      const rel = wrapPi(Math.atan2(dx, dz) - p.yaw);
      const gaze = d < 4 && Math.abs(rel) < 1.4 ? clamp(rel, -0.6, 0.6) * smooth(4, 2.5, d) : 0;
      p.headYaw += (gaze - p.headYaw) * Math.min(1, dt * 2.5);

      const body = p.body!;
      body.pending = Math.min(body.pending + dt, 0.25);
      if (p.fade <= 0) {
        // Out of sight round the corner or behind a door: nothing to pose.
        body.root.visible = false;
        body.posed = false;
        bodyBatch.setFade(p.index, 0);
        vinylBatch.setFade(p.index, 0);
        canopyBatch.setFade(p.index, 0);
        continue;
      }

      // Bike frame placement (needed by the rider's hand IK).
      if (p.look.bike) {
        yawQ.setFromAxisAngle(UP, p.yaw);
        bikeP.set(-0.52, 0, 0).applyQuaternion(yawQ).add(v1.set(p.x, 0, p.z));
        bikeQ.copy(yawQ).multiply(rz(-0.07));
      }
      body.root.visible = true;
      body.fade.value = p.fade;
      // Level of detail: the simplified meshes past LOD_DIST, posed less often.
      const lod = d < LOD_DIST ? 0 : 1;
      if (lod !== body.lod) {
        body.lod = lod;
        for (const m of body.lods[0]) m.visible = lod === 0;
        for (const m of body.lods[1]) m.visible = lod === 1;
      }
      const full = lod === 0 || !body.posed || (frameNo + p.index) % FAR_EVERY === 0;
      if (full) {
        mats.fill(0);
        for (let b = 0; b < NB; b++) mats[b * 16] = mats[b * 16 + 5] = mats[b * 16 + 10] = mats[b * 16 + 15] = 1;
        pose(p, body, t, body.pending);
        body.pending = 0;
        body.posed = true;
        body.lastRoot.copy(body.root.matrixWorld);
        body.lastMats.set(mats);
      } else carry(p, body);
      const open = p.look.umbrella ? smooth(0, 1, p.umbOpen) : 1;
      bodyBatch.skin(p.index, mats, open, p.fade);
      vinylBatch.skin(p.index, mats, open, p.fade);
      canopyBatch.skin(p.index, mats, open, p.fade);

      // Splashes where a foot comes down.
      if (full) {
        for (let f = 0; f < 2; f++) {
          worldPos(body.bone[f ? "ball_r" : "ball_l"], v1);
          const hgt = v1.y - groundAt(v1.x, v1.z);
          if (body.feet[f] > 0.03 && hgt <= 0.03 && p.m > 0.5 && p.fade > 0.5 && rng() < 0.6) {
            for (let i = 0; i < 3; i++) spawnDrop(v1.x, 0.02, v1.z, (rng() - 0.5) * 0.7, range(rng, 0.7, 1.2), (rng() - 0.5) * 0.7, 0.35, 1);
          }
          body.feet[f] = hgt;
        }
      }

      // Drips off the rib tips of an open umbrella.
      if (p.look.umbrella && p.umbOpen > 0.9 && p.fade > 0.5 && rng() < dt * 7) {
        const a = Math.floor(rng() * 8) * (TAU / 8);
        canopyPoint(1, a, ribTip);
        ribTip.y -= 0.014;
        M.fromArray(mats, UMB * 16);
        ribTip.applyMatrix4(M);
        const vx = Math.sin(p.yaw) * p.v * 0.9;
        const vz = Math.cos(p.yaw) * p.v * 0.9;
        spawnDrop(ribTip.x, ribTip.y, ribTip.z, vx, -0.4, vz, 2, 0);
      }

      // Blob shadows.
      const hx = Math.sin(p.yaw);
      const hz = Math.cos(p.yaw);
      blob(p.x + hx * 0.03, p.z + hz * 0.03, hx, hz, 0.42 * p.k, 0.34 * p.k, 0.42 * p.fade);
      if (p.look.bike) {
        bikeSeg(p, p.x, p.z, p.yaw, segBuf);
        blob((segBuf[0] + segBuf[2]) / 2, (segBuf[1] + segBuf[3]) / 2, hx, hz, 1.05, 0.2, 0.3 * p.fade);
      }
    }

    // Which people are drawn.
    let mask = 0;
    for (let i = 0; i < people.length; i++) {
      activeFlags[i] = people[i].active;
      if (people[i].active) mask |= 1 << i;
    }
    if (mask !== shownMask) {
      shownMask = mask;
      bodyBatch.show(activeFlags);
      vinylBatch.show(activeFlags);
      canopyBatch.show(activeFlags);
    }
    bodyBatch.commit();
    vinylBatch.commit();
    canopyBatch.commit();
    shPos.fill(0, shN * 12);
    (shGeo.attributes.position as BufferAttribute).needsUpdate = true;
    (shGeo.attributes.color as BufferAttribute).needsUpdate = true;
    shGeo.setDrawRange(0, shN * 6);

    // Drips fall and splash; splashes rise and fall back.
    let n = 0;
    for (let i = 0; i < MAXP; i++) {
      if (plife[i] <= 0) continue;
      plife[i] -= dt;
      const i3 = i * 3;
      pv[i3 + 1] -= 9.8 * dt;
      pp[i3] += pv[i3] * dt;
      pp[i3 + 1] += pv[i3 + 1] * dt;
      pp[i3 + 2] += pv[i3 + 2] * dt;
      const floor = groundAt(pp[i3], pp[i3 + 2]) + 0.005;
      if (pp[i3 + 1] < floor) {
        if (pkind[i] === 0) for (let j = 0; j < 2; j++) spawnDrop(pp[i3], floor, pp[i3 + 2], (rng() - 0.5) * 0.5, range(rng, 0.4, 0.8), (rng() - 0.5) * 0.5, 0.2, 1);
        plife[i] = 0;
        continue;
      }
      if (plife[i] <= 0) continue;
      const drip = pkind[i] === 0;
      const streak = drip ? 0.035 : 0.02;
      const o6 = n * 6;
      lnPos[o6] = pp[i3];
      lnPos[o6 + 1] = pp[i3 + 1];
      lnPos[o6 + 2] = pp[i3 + 2];
      lnPos[o6 + 3] = pp[i3] - pv[i3] * streak;
      lnPos[o6 + 4] = pp[i3 + 1] - pv[i3 + 1] * streak;
      lnPos[o6 + 5] = pp[i3 + 2] - pv[i3 + 2] * streak;
      const a = drip ? 0.55 : 0.4 * Math.min(1, plife[i] / 0.15);
      const o8 = n * 8;
      lnCol[o8] = lnCol[o8 + 4] = drip ? 0.62 : 0.72;
      lnCol[o8 + 1] = lnCol[o8 + 5] = drip ? 0.68 : 0.76;
      lnCol[o8 + 2] = lnCol[o8 + 6] = drip ? 0.74 : 0.8;
      lnCol[o8 + 3] = a;
      lnCol[o8 + 7] = 0;
      n++;
    }
    lnGeo.setDrawRange(0, n * 2);
    if (n || lnGeo.userData.n) {
      (lnGeo.attributes.position as BufferAttribute).needsUpdate = true;
      (lnGeo.attributes.color as BufferAttribute).needsUpdate = true;
    }
    lnGeo.userData.n = n;
  }

  // Debug view for tests: positions, footprints and state (not part of the API).
  group.userData.lanePeople = () =>
    people.map((p) => ({
      role: p.look.role,
      active: p.active,
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      fade: p.fade,
      s: p.s,
      v: p.v,
      off: p.off,
      trip: p.lastTrip,
      waiting: p.waitT > 0,
      bike: p.look.bike ? bikeSeg(p, p.x, p.z, p.yaw, [0, 0, 0, 0]) : null,
      door: !!p.leg?.door,
      blockedT: p.blockedT,
      pauseT: p.pauseT,
      pauseIdx: p.pauseIdx,
      len: p.leg?.rail.len,
      umb: [p.umbOpen, p.umbLow],
      lod: p.body?.lod ?? -1,
      walk: p.m,
      props: [bodyBatch.slots[p.index].data.idx.length / 3, vinylBatch.slots[p.index].data.idx.length / 3, canopyBatch.slots[p.index].data.idx.length / 3],
    }));

  tick(0, 0, 0, 100);
  return { group, tick, transient: [...meshes, shadows, lines, figures] };
}
