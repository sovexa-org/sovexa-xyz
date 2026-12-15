/** The small stuff on the ground that makes a backstreet read as used: iron
 * gutter grates, manhole and valve covers, patched asphalt, worn paint, grime
 * along the kerb, wet litter, leaves and the weeds and moss that grow where
 * the gutter meets the wall.
 *
 * Everything is cheap: merged meshes or instanced ones, canvas textures drawn
 * here, MeshStandardMaterial throughout so it takes the street's lights and
 * probe GI. Placement is deterministic from the seed.
 *
 * Assumes the gutter of street.ts: a 0.32 m wide strip against each facade,
 * its top at y = 0.04, from |x| = 2.68 to the wall at |x| = 3. */
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  type Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BLOCKS, LOTS, PLANT_SPOTS, POLES, STREET } from "./layout";

/** Top of the gutter strip, and where it starts across the lane. */
const GUT_Y = 0.04;
const GUT_IN = STREET.half - 0.32;
/** The furthest anything may sit from the centre line. */
const X_MAX = 2.95;
const Z_MIN = -44;
const Z_MAX = 5.5;
/** The painted run to the shop: keep road-centre fixtures off it. */
const SHOP_Z = -34;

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
const pick = <T>(rng: Rng, list: T[]): T => list[Math.floor(rng() * list.length)];

// ---- canvas helpers ------------------------------------------------------

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function texture(c: HTMLCanvasElement, srgb = true): CanvasTexture {
  const t = new CanvasTexture(c);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Soft round blotches, for rust, dirt and wet stains. */
function blotches(ctx: CanvasRenderingContext2D, rng: Rng, w: number, h: number, n: number, rgb: string, alpha: number, rMin: number, rMax: number) {
  for (let i = 0; i < n; i++) {
    const x = rng() * w, y = rng() * h, r = range(rng, rMin, rMax);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${alpha * range(rng, 0.5, 1)})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/** Single-pixel speckle, for grain. */
function speckle(ctx: CanvasRenderingContext2D, rng: Rng, w: number, h: number, n: number, rgb: string, alpha: number) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = `rgba(${rgb},${alpha * rng()})`;
    const s = 1 + Math.floor(rng() * 2);
    ctx.fillRect(Math.floor(rng() * w), Math.floor(rng() * h), s, s);
  }
}

/** Dark cast iron, rust blooming in patches. */
function rustTexture(rng: Rng): CanvasTexture {
  const [c, ctx] = canvas(128, 128);
  ctx.fillStyle = "#3a3936";
  ctx.fillRect(0, 0, 128, 128);
  blotches(ctx, rng, 128, 128, 26, "122,62,30", 0.55, 6, 22);
  blotches(ctx, rng, 128, 128, 14, "150,84,40", 0.35, 3, 10);
  blotches(ctx, rng, 128, 128, 10, "18,17,16", 0.5, 8, 24);
  speckle(ctx, rng, 128, 128, 500, "0,0,0", 0.5);
  speckle(ctx, rng, 128, 128, 200, "170,100,60", 0.4);
  const t = texture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** Alpha that is solid in the middle and feathers out over the last few
 * percent of a disc (round) or square, so a cover blends into the road. */
function edgeFade(round: boolean): CanvasTexture {
  const S = 128;
  const [c, ctx] = canvas(S, S);
  if (round) {
    const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.43, S / 2, S / 2, S / 2);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(1, "#000000");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
  } else {
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, S, S);
    ctx.filter = "blur(3px)";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(7, 7, S - 14, S - 14);
    ctx.filter = "none";
  }
  return texture(c, false);
}

/** A round cover's cast relief, drawn once as colour and once as height. */
function manholeTextures(rng: Rng): { map: CanvasTexture; bump: CanvasTexture } {
  const S = 512, C = S / 2;
  const draw = (ctx: CanvasRenderingContext2D, base: string, raised: string, gap: string, frame: string) => {
    ctx.fillStyle = frame;
    ctx.fillRect(0, 0, S, S);
    const disc = (r: number, fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(C, C, r, 0, Math.PI * 2);
      ctx.fill();
    };
    const ring = (r: number, width: number) => {
      ctx.strokeStyle = raised;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(C, C, r, 0, Math.PI * 2);
      ctx.stroke();
    };
    // Frame, the seam round the lid, then the lid.
    disc(C * 0.935, gap);
    disc(C * 0.91, base);
    ring(C * 0.87, 9);
    ring(C * 0.6, 7);
    // Radial ribs in the outer band.
    ctx.fillStyle = raised;
    for (let i = 0; i < 40; i++) {
      ctx.save();
      ctx.translate(C, C);
      ctx.rotate((i / 40) * Math.PI * 2);
      ctx.fillRect(C * 0.65, -4, C * 0.17, 8);
      ctx.restore();
    }
    // A field of raised hexagonal studs in the middle, the anti-slip pattern.
    ctx.save();
    ctx.beginPath();
    ctx.arc(C, C, C * 0.56, 0, Math.PI * 2);
    ctx.clip();
    const hex = 15, dx = hex * 1.9, dy = hex * 1.65;
    for (let row = -12; row <= 12; row++) {
      for (let col = -12; col <= 12; col++) {
        const x = C + col * dx + (row & 1 ? dx / 2 : 0), y = C + row * dy;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
          ctx[k ? "lineTo" : "moveTo"](x + Math.cos(a) * hex * 0.72, y + Math.sin(a) * hex * 0.72);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
    // Centre boss and the two pick holes.
    disc(C * 0.16, gap);
    disc(C * 0.13, raised);
    ctx.fillStyle = gap;
    for (const s of [-1, 1]) ctx.fillRect(C + s * C * 0.36 - 14, C - 6, 28, 12);
  };
  const [hc, h] = canvas(S, S);
  // The frame sits at road level: no raised lip, the cover is flush.
  draw(h, "#707070", "#ffffff", "#000000", "#707070");
  const [cc, k] = canvas(S, S);
  draw(k, "#2c2b28", "#55524c", "#0a0a09", "#2a2a2b");
  // Traffic polishes the studs; rust and road dirt gather everywhere else.
  blotches(k, rng, S, S, 40, "118,60,28", 0.35, 14, 60);
  blotches(k, rng, S, S, 30, "20,19,17", 0.45, 20, 70);
  speckle(k, rng, S, S, 4000, "0,0,0", 0.35);
  return { map: texture(cc), bump: texture(hc, false) };
}

/** A small square valve lid with a chequer of raised bars. */
function lidTextures(rng: Rng): { map: CanvasTexture; bump: CanvasTexture } {
  const S = 256;
  const draw = (ctx: CanvasRenderingContext2D, base: string, raised: string, gap: string, frame: string) => {
    ctx.fillStyle = frame;
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = gap;
    ctx.fillRect(16, 16, S - 32, S - 32);
    ctx.fillStyle = base;
    ctx.fillRect(22, 22, S - 44, S - 44);
    ctx.fillStyle = raised;
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) {
        const x = 34 + i * 24, y = 34 + j * 24;
        if ((i + j) & 1) ctx.fillRect(x, y + 8, 18, 5);
        else ctx.fillRect(x + 7, y, 5, 18);
      }
    }
    ctx.fillStyle = gap;
    ctx.fillRect(S / 2 - 20, S / 2 - 5, 40, 10);
  };
  const [hc, h] = canvas(S, S);
  draw(h, "#707070", "#ffffff", "#000000", "#a0a0a0");
  const [cc, k] = canvas(S, S);
  draw(k, "#3b3a36", "#66635c", "#0b0b0a", "#4c4a45");
  blotches(k, rng, S, S, 18, "120,62,30", 0.4, 8, 34);
  speckle(k, rng, S, S, 1500, "0,0,0", 0.35);
  return { map: texture(cc), bump: texture(hc, false) };
}

/** Newer asphalt: darker, finer, a tar seam round the edge. Alpha lets the
 * road's wet reflections show through the middle. */
function patchTexture(rng: Rng): CanvasTexture {
  const S = 256;
  const [c, ctx] = canvas(S, S);
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.fillRect(0, 0, S, S);
  speckle(ctx, rng, S, S, 6000, "40,40,42", 0.9);
  speckle(ctx, rng, S, S, 2000, "255,255,255", 0.6);
  blotches(ctx, rng, S, S, 12, "30,30,32", 0.3, 20, 60);
  ctx.strokeStyle = "rgba(12,12,13,0.95)";
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, S - 10, S - 10);
  // Chipped corners so it doesn't look ruled.
  ctx.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 14; i++) {
    const edge = Math.floor(rng() * 4), t = rng() * S, r = range(rng, 2, 6);
    const x = edge === 0 ? 0 : edge === 1 ? S : t, y = edge === 2 ? 0 : edge === 3 ? S : t;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";
  return texture(c);
}

/** Bare asphalt showing through worn white paint. */
function wearTexture(rng: Rng): CanvasTexture {
  const [c, ctx] = canvas(64, 512);
  blotches(ctx, rng, 64, 512, 70, "58,58,61", 0.95, 4, 18);
  speckle(ctx, rng, 64, 512, 2500, "52,52,55", 1);
  return texture(c);
}

/** Dirt banked against the gutter, strongest at the kerb; tiles along v. */
function grimeTexture(rng: Rng): CanvasTexture {
  const [c, ctx] = canvas(64, 512);
  const g = ctx.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, "rgba(24,21,17,0)");
  g.addColorStop(0.6, "rgba(24,21,17,0.35)");
  g.addColorStop(1, "rgba(18,16,13,0.85)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 512);
  ctx.globalCompositeOperation = "destination-out";
  blotches(ctx, rng, 64, 512, 40, "0,0,0", 0.7, 6, 26);
  ctx.globalCompositeOperation = "source-over";
  blotches(ctx, rng, 64, 512, 30, "40,32,22", 0.4, 4, 14);
  const t = texture(c);
  t.wrapT = RepeatWrapping;
  return t;
}

/** A leaf silhouette, pale so instance colours tint it. */
function leafTexture(): CanvasTexture {
  const [c, ctx] = canvas(64, 128);
  ctx.fillStyle = "#e6e2d8";
  ctx.beginPath();
  ctx.moveTo(32, 4);
  ctx.bezierCurveTo(62, 30, 60, 92, 32, 116);
  ctx.bezierCurveTo(4, 92, 2, 30, 32, 4);
  ctx.fill();
  ctx.fillRect(30, 114, 4, 12);
  ctx.strokeStyle = "rgba(90,80,60,0.6)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(32, 8);
  ctx.lineTo(32, 116);
  for (let i = 0; i < 6; i++) {
    const y = 28 + i * 14;
    ctx.moveTo(32, y);
    ctx.lineTo(14, y - 12);
    ctx.moveTo(32, y);
    ctx.lineTo(50, y - 12);
  }
  ctx.stroke();
  return texture(c);
}

/** Soaked paper: faint print, darker where the water has got in. */
function paperTexture(rng: Rng): CanvasTexture {
  const [c, ctx] = canvas(128, 128);
  ctx.fillStyle = "#efece4";
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = "rgba(60,60,64,0.35)";
  for (let y = 14; y < 118; y += 8) {
    let x = 12;
    while (x < 112) {
      const w = range(rng, 6, 22);
      if (rng() > 0.15) ctx.fillRect(x, y, Math.min(w, 116 - x), 3);
      x += w + 3;
    }
  }
  blotches(ctx, rng, 128, 128, 10, "90,86,76", 0.35, 10, 40);
  speckle(ctx, rng, 128, 128, 400, "40,36,30", 0.3);
  return texture(c);
}

/** A drink can's printed sleeve. */
function canTexture(rng: Rng): CanvasTexture {
  const [c, ctx] = canvas(128, 64);
  ctx.fillStyle = "#c9ccd0";
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = "#b3202a";
  ctx.fillRect(0, 8, 128, 48);
  ctx.fillStyle = "#f2efe8";
  ctx.beginPath();
  ctx.moveTo(0, 30);
  for (let x = 0; x <= 128; x += 8) ctx.lineTo(x, 30 + Math.sin(x / 10) * 6);
  ctx.lineTo(128, 40);
  for (let x = 128; x >= 0; x -= 8) ctx.lineTo(x, 40 + Math.sin(x / 10) * 6);
  ctx.fill();
  ctx.fillStyle = "#1e1e22";
  ctx.fillRect(70, 14, 30, 8);
  ctx.fillRect(74, 46, 22, 4);
  speckle(ctx, rng, 128, 64, 300, "80,80,80", 0.5);
  return texture(c);
}

/** Mottled moss with a ragged edge. */
function mossTexture(rng: Rng): CanvasTexture {
  const [c, ctx] = canvas(64, 128);
  blotches(ctx, rng, 64, 128, 40, "58,78,30", 0.9, 6, 16);
  blotches(ctx, rng, 64, 128, 25, "34,48,20", 0.8, 4, 12);
  speckle(ctx, rng, 64, 128, 400, "110,130,60", 0.6);
  // Fade out toward the patch's border so instances don't show squares.
  ctx.globalCompositeOperation = "destination-in";
  const g = ctx.createRadialGradient(32, 64, 10, 32, 64, 64);
  g.addColorStop(0, "rgba(0,0,0,1)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.save();
  ctx.scale(1, 2);
  ctx.translate(0, -32);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 128);
  ctx.restore();
  ctx.globalCompositeOperation = "source-over";
  return texture(c);
}

// ---- geometry helpers ----------------------------------------------------

function painted(geo: BufferGeometry, color: Color): BufferGeometry {
  const n = geo.attributes.position.count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(data, i * 3);
  geo.setAttribute("color", new Float32BufferAttribute(data, 3));
  return geo;
}

/** A flat plane facing up, centred on its origin. */
const flatPlane = (w: number, d: number, sw = 1, sd = 1) => new PlaneGeometry(w, d, sw, sd).rotateX(-Math.PI / 2);

interface Placement {
  x: number;
  y: number;
  z: number;
  ry: number;
  rx?: number;
  rz?: number;
  s: number;
  sx?: number;
  sz?: number;
  color?: Color;
}

const dummy = new Object3D();

function instanced(name: string, geo: BufferGeometry, mat: Material, list: Placement[], cast = false): InstancedMesh {
  const m = new InstancedMesh(geo, mat, Math.max(1, list.length));
  m.name = name;
  m.count = list.length;
  const white = new Color(1, 1, 1);
  list.forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(p.rx ?? 0, p.ry, p.rz ?? 0, "YXZ");
    dummy.scale.set(p.s * (p.sx ?? 1), p.s, p.s * (p.sz ?? 1));
    dummy.updateMatrix();
    m.setMatrixAt(i, dummy.matrix);
    m.setColorAt(i, p.color ?? white);
  });
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
}

const decal = (params: ConstructorParameters<typeof MeshStandardMaterial>[0], offset: number) =>
  new MeshStandardMaterial({
    ...params,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: offset,
    polygonOffsetUnits: offset,
  });

// ---- the street ----------------------------------------------------------

/** Small, believable ground-level detail for the whole lane, deterministic
 * from `seed`. Add the returned group to the street root; it needs no update. */
export function groundClutter(seed = 1): Group {
  const rng = mulberry(seed * 7919 + 17);
  const group = new Group();
  group.name = "groundClutter";

  // Wall-foot spots already taken by poles, plants and vending machines.
  const vending = LOTS.filter((l) => l.kind === "vending").map((l) => ({ side: l.side, z: (l.from + l.to) / 2 }));
  const wallTaken = (side: number, z: number, pad = 0) =>
    POLES.some(([px, pz]) => Math.sign(px) === side && Math.abs(pz - z) < 0.35 + pad) ||
    PLANT_SPOTS.some(([px, pz]) => Math.sign(px) === side && Math.abs(pz - z) < 1.0 + pad) ||
    vending.some((v) => v.side === side && Math.abs(v.z - z) < 1.8 + pad);
  // Road paint the fixtures in the lane must leave alone.
  const onPaint = (x: number, z: number, hw: number, hd: number) =>
    z - hd < SHOP_Z ||
    Math.abs(x) - hw < 0.25 ||
    Math.abs(Math.abs(x) - 2.45) < hw + 0.08 ||
    BLOCKS.some((b) => Math.abs(b.z - z) < 0.45 + hd && Math.abs(b.x - x) < 1.1 + hw) ||
    (Math.abs(x - 1.25) < 0.45 + hw && Math.abs(z + 28) < 1.35 + hd);

  // ---- gutter grates ---------------------------------------------------
  const ironMat = new MeshStandardMaterial({ map: rustTexture(rng), metalness: 0.55, roughness: 0.42 });
  const pitMat = new MeshStandardMaterial({
    color: "#060606",
    roughness: 0.22,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const GW = 0.22, GL = 0.5, GX = STREET.half - 0.16 - 0.005;
  const grates: { side: number; z: number }[] = [];
  const gratePieces: BufferGeometry[] = [];
  const pits: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    for (let z = Z_MAX - range(rng, 0.8, 2.5); z > Z_MIN + 0.4; z -= range(rng, 4.2, 6.4)) {
      if (POLES.some(([px, pz]) => Math.sign(px) === side && Math.abs(pz - z) < 0.5)) continue;
      grates.push({ side, z });
      const x = side * GX;
      pits.push(flatPlane(GW - 0.02, GL - 0.02).translate(x, GUT_Y + 0.0008, z));
      const box = (w: number, h: number, d: number, bx: number, by: number, bz: number) =>
        gratePieces.push(new BoxGeometry(w, h, d).translate(x + bx, GUT_Y + by, z + bz));
      // Frame.
      for (const s of [-1, 1]) {
        box(0.012, 0.008, GL, s * (GW / 2 - 0.006), 0.004, 0);
        box(GW, 0.008, 0.012, 0, 0.004, s * (GL / 2 - 0.006));
      }
      // Bearing bars across the channel, and one tie rod along it.
      const bars = 15;
      for (let i = 0; i < bars; i++) box(GW - 0.024, 0.006, 0.006, 0, 0.004, -GL / 2 + 0.03 + (i * (GL - 0.06)) / (bars - 1));
      box(0.005, 0.004, GL - 0.024, 0, 0.003, 0);
    }
  }
  if (gratePieces.length) {
    const g = new Mesh(mergeGeometries(gratePieces), ironMat);
    g.name = "grates";
    g.receiveShadow = true;
    group.add(g);
    const p = new Mesh(mergeGeometries(pits), pitMat);
    p.name = "gratePits";
    p.receiveShadow = true;
    group.add(p);
  }
  gratePieces.forEach((g) => g.dispose());
  pits.forEach((g) => g.dispose());
  const overGrate = (x: number, z: number) =>
    grates.some((g) => Math.abs(Math.abs(x) - GX) < GW / 2 && Math.sign(x) === g.side && Math.abs(z - g.z) < GL / 2);
  /** Height of the gutter surface (top of a grate where there is one). */
  const gutterY = (x: number, z: number) => (overGrate(x, z) ? GUT_Y + 0.009 : GUT_Y + 0.002);

  // ---- manholes and valve lids -----------------------------------------
  const covers: { x: number; z: number; r: number }[] = [];
  {
    const tex = manholeTextures(rng);
    // Flush with the asphalt and wet like it: shallow relief, glossy, and the
    // rim feathered into the road so it reads as set in, not laid on.
    const mat = new MeshStandardMaterial({
      map: tex.map,
      bumpMap: tex.bump,
      bumpScale: 0.8,
      metalness: 0.35,
      roughness: 0.2,
      alphaMap: edgeFade(true),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const R = 0.33;
    const geo = new CircleGeometry(R, 40).rotateX(-Math.PI / 2);
    for (const [cx, cz] of [[-1.3, -7.4], [1.3, -14.6], [-1.2, -24.8], [1.2, -31.6]] as const) {
      const x = cx + range(rng, -0.15, 0.15), z = cz + range(rng, -0.6, 0.6);
      if (onPaint(x, z, R, R)) continue;
      const m = new Mesh(geo, mat);
      m.name = "manhole";
      m.position.set(x, 0.003, z);
      m.rotation.y = rng() * Math.PI * 2;
      m.receiveShadow = true;
      group.add(m);
      covers.push({ x, z, r: R + 0.25 });
    }
  }
  {
    const tex = lidTextures(rng);
    const mat = new MeshStandardMaterial({
      map: tex.map,
      bumpMap: tex.bump,
      bumpScale: 0.7,
      metalness: 0.35,
      roughness: 0.22,
      alphaMap: edgeFade(false),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const geo = flatPlane(0.26, 0.26);
    for (const [cx, cz] of [[-2.1, -11.6], [2.1, -26.4], [-2.05, 2.3]] as const) {
      const z = cz + range(rng, -0.5, 0.5);
      const m = new Mesh(geo, mat);
      m.name = "valveLid";
      m.position.set(cx, 0.003, z);
      m.rotation.y = range(rng, -0.06, 0.06);
      m.receiveShadow = true;
      group.add(m);
      covers.push({ x: cx, z, r: 0.35 });
    }
  }

  // ---- asphalt patches -------------------------------------------------
  {
    const mat = decal({ map: patchTexture(rng), vertexColors: true, roughness: 0.22 }, -1);
    const pieces: BufferGeometry[] = [];
    const tones = ["#2c2c2f", "#252528", "#323133", "#202023", "#353331"];
    // A square of fresh tarmac round the first manhole, the way they're relaid.
    if (covers.length && covers[0].r > 0.5) {
      const c = covers[0];
      pieces.push(painted(flatPlane(0.95, 0.95).rotateY(range(rng, -0.1, 0.1)).translate(c.x, 0.002, c.z), new Color("#38383c")));
    }
    let placed = 0;
    for (let tries = 0; tries < 200 && placed < 9; tries++) {
      const w = range(rng, 0.35, 1.5), d = range(rng, 0.5, 2.6);
      const side = rng() < 0.5 ? -1 : 1;
      const x = side * range(rng, 0.25 + w / 2, 2.38 - w / 2);
      const z = range(rng, SHOP_Z + d / 2, Z_MAX - d / 2);
      if (Math.abs(x) - w / 2 < 0.25 || Math.abs(x) + w / 2 > 2.38) continue;
      if (onPaint(x, z, w / 2, d / 2)) continue;
      if (covers.some((c) => Math.abs(c.x - x) < c.r + w / 2 && Math.abs(c.z - z) < c.r + d / 2)) continue;
      pieces.push(painted(flatPlane(w, d).translate(x, 0.002 + placed * 0.00005, z), new Color(pick(rng, tones))));
      placed++;
    }
    if (pieces.length) {
      const m = new Mesh(mergeGeometries(pieces), mat);
      m.name = "asphaltPatches";
      m.receiveShadow = true;
      m.renderOrder = 1;
      group.add(m);
    }
    pieces.forEach((g) => g.dispose());
  }

  // ---- worn edge-line paint and kerb grime ------------------------------
  {
    const mat = decal({ map: wearTexture(rng), roughness: 0.45 }, -4);
    const pieces: BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      for (let z = Z_MAX - range(rng, 0, 3); z > Z_MIN + 1; z -= range(rng, 2.5, 7)) {
        const len = Math.min(range(rng, 0.4, 2.2), z - Z_MIN);
        pieces.push(flatPlane(0.15, len).translate(side * 2.45 + range(rng, -0.01, 0.01), 0.003, z - len / 2));
      }
    }
    const m = new Mesh(mergeGeometries(pieces), mat);
    m.name = "lineWear";
    m.receiveShadow = true;
    m.renderOrder = 3;
    group.add(m);
    pieces.forEach((g) => g.dispose());
  }
  {
    const len = Z_MAX - Z_MIN, w = 0.16;
    const tex = grimeTexture(rng);
    tex.repeat.set(1, len / 3);
    const mat = decal({ map: tex, roughness: 0.28 }, -2);
    for (const side of [-1, 1]) {
      const m = new Mesh(new PlaneGeometry(w, len), mat);
      m.name = "kerbGrime";
      m.rotation.set(-Math.PI / 2, 0, side < 0 ? Math.PI : 0);
      m.position.set(side * (GUT_IN - w / 2), 0.0025, (Z_MAX + Z_MIN) / 2);
      m.receiveShadow = true;
      m.renderOrder = 2;
      group.add(m);
    }
    // The same grime along the wall foot, on top of the gutter.
    for (const side of [-1, 1]) {
      const m = new Mesh(new PlaneGeometry(0.1, len), mat);
      m.name = "wallGrime";
      m.rotation.set(-Math.PI / 2, 0, side < 0 ? Math.PI : 0);
      m.position.set(side * (X_MAX - 0.05), GUT_Y + 0.0012, (Z_MAX + Z_MIN) / 2);
      m.receiveShadow = true;
      m.renderOrder = 2;
      group.add(m);
    }
  }

  // ---- rain on the gutter strip -------------------------------------------
  // The strip is porous concrete (street.ts gives it a plain matte material).
  // Lagarde's wet model as an overlay: an alpha-blended film darkens what is
  // under it to ~0.6 and puts a glossy surface on top, in world-space patches:
  // soaked and dull on the high spots, sheet water against the wall and in
  // the low hollows, where it goes near-mirror.
  {
    const len = Z_MAX - Z_MIN;
    const mat = decal({ color: "#2e2f31", roughness: 0.22, metalness: 0 }, -1);
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vFilmXZ;")
        .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvFilmXZ = (modelMatrix * vec4(transformed, 1.0)).xz;");
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          varying vec2 vFilmXZ;
          float filmWater = 0.0;
          float joint = 0.0;
          float aggregate = 0.0;
          float filmHash(vec2 p) {
            vec3 p3 = fract(vec3(p.xyx) * 0.1031);
            p3 += dot(p3, p3.yzx + 33.33);
            return fract((p3.x + p3.y) * p3.z);
          }
          float filmNoise(vec2 p) {
            vec2 c = floor(p), f = p - c, u = f * f * (3.0 - 2.0 * f);
            return mix(mix(filmHash(c), filmHash(c + vec2(1.0, 0.0)), u.x), mix(filmHash(c + vec2(0.0, 1.0)), filmHash(c + 1.0), u.x), u.y);
          }`,
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          {
            aggregate = filmNoise(vFilmXZ * vec2(23.0, 5.0) + 7.0);
            float n = 0.6 * filmNoise(vFilmXZ * vec2(9.0, 1.6)) + 0.4 * aggregate;
            // Precast channel covers. Fade the narrow joints before they alias.
            float slab = vFilmXZ.y / 0.6;
            float footprint = fwidth(slab);
            float gap = abs(fract(slab + 0.5) - 0.5);
            joint = (1.0 - smoothstep(0.003, 0.012 + footprint, gap)) * (1.0 - smoothstep(0.02, 0.12, footprint));
            float slabTone = filmHash(vec2(sign(vFilmXZ.x), floor(slab)));
            diffuseColor.rgb *= (0.72 + 0.4 * slabTone + 0.16 * aggregate) * (1.0 - 0.72 * joint);
            // Water stands against the wall foot (the strip falls toward it).
            float atWall = smoothstep(${(STREET.half - 0.12).toFixed(2)}, ${(STREET.half - 0.02).toFixed(2)}, abs(vFilmXZ.x));
            filmWater = clamp(smoothstep(0.55, 0.75, n) + atWall * 0.6, 0.0, 1.0);
            diffuseColor.a = mix(0.7, 0.9, filmWater);
          }`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor + 0.18 * aggregate + 0.38 * joint, 0.07, filmWater);`,
        );
    };
    mat.customProgramCacheKey = () => "gutter-wet-film";
    for (const side of [-1, 1]) {
      const m = new Mesh(new PlaneGeometry(0.32, len), mat);
      m.name = "gutterWet";
      m.rotation.set(-Math.PI / 2, 0, 0);
      m.position.set(side * (STREET.half - 0.16), GUT_Y + 0.0005, (Z_MAX + Z_MIN) / 2);
      m.receiveShadow = true;
      m.renderOrder = 1;
      group.add(m);
    }
  }

  // ---- moss and weeds where the gutter meets the wall --------------------
  const mossList: Placement[] = [];
  const tuftList: Placement[] = [];
  const greens = ["#7d8f55", "#6a7d45", "#8e9a5c", "#5d6e3c", "#9a9467"];
  for (const side of [-1, 1]) {
    for (let z = Z_MAX - range(rng, 0, 1); z > Z_MIN + 0.3; z -= range(rng, 0.35, 1.6)) {
      if (wallTaken(side, z)) continue;
      const atWall = rng() < 0.65;
      if (rng() < 0.6) {
        const w = range(rng, 0.04, 0.09), l = range(rng, 0.12, 0.4);
        const x = atWall ? side * (X_MAX - w / 2) : side * (GUT_IN + w / 2 + 0.002);
        if (!overGrate(x, z)) mossList.push({ x, y: GUT_Y + 0.0018, z, ry: 0, s: 1, sx: w, sz: l, color: new Color(pick(rng, greens)) });
      }
      if (rng() < 0.75) {
        const n = 1 + Math.floor(rng() * 3);
        for (let i = 0; i < n; i++) {
          const s = range(rng, 0.45, 1.15), tz = z + range(rng, -0.12, 0.12);
          // Wall-foot tufts grow from the gutter top; joint tufts from the crack at the road.
          const x = atWall ? side * (X_MAX - 0.08 * s) : side * (GUT_IN - 0.005);
          const y = atWall ? GUT_Y : 0;
          if (overGrate(x, tz)) continue;
          tuftList.push({ x, y, z: tz, ry: rng() * Math.PI * 2, s, color: new Color(pick(rng, greens)).multiplyScalar(range(rng, 0.8, 1.15)) });
        }
      }
    }
  }
  // A few in cracks along the edge lines too.
  for (let i = 0; i < 8; i++) {
    const side = rng() < 0.5 ? -1 : 1;
    const z = range(rng, Z_MIN + 1, Z_MAX - 0.5);
    tuftList.push({ x: side * range(rng, 2.25, 2.36), y: 0, z, ry: rng() * Math.PI * 2, s: range(rng, 0.35, 0.6), color: new Color(pick(rng, greens)) });
  }
  {
    const mat = decal({ map: mossTexture(rng), roughness: 0.55 }, -3);
    const m = instanced("moss", flatPlane(1, 1), mat, mossList);
    m.renderOrder = 2;
    group.add(m);
  }
  {
    const pos: number[] = [], col: number[] = [], nor: number[] = [];
    const base = new Color("#3a4826"), tip = new Color("#b7c48a");
    for (let i = 0; i < 9; i++) {
      const a = rng() * Math.PI * 2, r = range(rng, 0.004, 0.022);
      const h = range(rng, 0.035, 0.1), lean = range(rng, 0.15, 0.5), w = range(rng, 0.003, 0.006);
      const ca = Math.cos(a), sa = Math.sin(a);
      const bx = ca * r, bz = sa * r, px = -sa * w, pz = ca * w;
      const tx = ca * (r + h * lean), tz = sa * (r + h * lean);
      pos.push(bx + px, 0, bz + pz, bx - px, 0, bz - pz, tx, h, tz);
      const t = tip.clone().multiplyScalar(range(rng, 0.7, 1));
      col.push(base.r, base.g, base.b, base.r, base.g, base.b, t.r, t.g, t.b);
      // Normals tipped up so the blades shade softly from either side.
      const nl = Math.hypot(ca * 0.35, 1, sa * 0.35);
      for (let k = 0; k < 3; k++) nor.push((ca * 0.35) / nl, 1 / nl, (sa * 0.35) / nl);
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
    geo.setAttribute("normal", new Float32BufferAttribute(nor, 3));
    geo.setAttribute("color", new Float32BufferAttribute(col, 3));
    const mat = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.5 });
    group.add(instanced("weeds", geo, mat, tuftList, true));
  }

  // ---- wet leaves --------------------------------------------------------
  {
    const geo = flatPlane(0.045, 0.08, 2, 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < 1e-4) p.setY(i, 0.0025);
    geo.computeVertexNormals();
    const mat = new MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.5, side: DoubleSide, roughness: 0.22 });
    const browns = ["#4a3320", "#3a2a1a", "#5a4a22", "#6b4a1e", "#2e2418", "#545a2a"];
    const list: Placement[] = [];
    const leafColor = () => new Color(pick(rng, browns)).multiplyScalar(range(rng, 0.6, 1));
    // Drifts: clusters along each gutter.
    for (let c = 0; c < 16; c++) {
      const side = rng() < 0.5 ? -1 : 1;
      const cz = range(rng, Z_MIN + 0.5, Z_MAX - 0.5);
      const n = 2 + Math.floor(rng() * 5);
      for (let i = 0; i < n; i++) {
        const z = cz + range(rng, -0.35, 0.35), s = range(rng, 0.7, 1.3);
        const where = rng();
        if (where < 0.55) {
          const x = side * range(rng, GUT_IN + 0.03, X_MAX - 0.04 * s);
          list.push({ x, y: gutterY(x, z) + i * 0.0002, z, ry: rng() * Math.PI * 2, rx: range(rng, -0.08, 0.08), s, color: leafColor() });
        } else if (where < 0.85) {
          const x = side * range(rng, 2.3, GUT_IN - 0.04 * s);
          list.push({ x, y: 0.0025 + i * 0.0002, z, ry: rng() * Math.PI * 2, rx: range(rng, -0.05, 0.05), s, color: leafColor() });
        } else if (!wallTaken(side, z)) {
          // Plastered against the wall foot by the rain.
          list.push({ x: side * 2.946, y: GUT_Y + 0.045 * s + rng() * 0.08, z, ry: 0, rx: rng() * Math.PI * 2, rz: side * Math.PI / 2, s, color: leafColor() });
        }
      }
    }
    // Strays out in the lane.
    for (let i = 0; i < 10; i++) {
      const x = range(rng, -2.3, 2.3), z = range(rng, Z_MIN + 0.5, Z_MAX - 0.5);
      list.push({ x, y: 0.0028, z, ry: rng() * Math.PI * 2, s: range(rng, 0.6, 1.1), color: leafColor() });
    }
    group.add(instanced("leaves", geo, mat, list));
  }

  // ---- litter ------------------------------------------------------------
  // Paper scraps, crumpled a little and soaked flat.
  {
    const geo = flatPlane(1, 1, 4, 4);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const e = Math.max(Math.abs(p.getX(i)), Math.abs(p.getZ(i))) * 2;
      p.setY(i, 0.0012 + rng() * 0.0025 + e * e * e * rng() * 0.004);
    }
    geo.computeVertexNormals();
    const mat = new MeshStandardMaterial({ map: paperTexture(rng), roughness: 0.3, side: DoubleSide });
    const tints = ["#ffffff", "#e8e0cc", "#d8e0ea", "#f0d8d0", "#c8c4b8"];
    const list: Placement[] = [];
    for (let i = 0; i < 14; i++) {
      const side = rng() < 0.5 ? -1 : 1;
      const edge = rng() < 0.75;
      const s = range(rng, 0.06, 0.15);
      const x = edge ? side * range(rng, 2.1, GUT_IN - s) : range(rng, -2.1, 2.1);
      const z = range(rng, Z_MIN + 0.5, Z_MAX - 0.5);
      list.push({ x, y: 0.0012, z, ry: rng() * Math.PI * 2, s, sx: range(rng, 0.6, 1.4), sz: range(rng, 0.6, 1.4), color: new Color(pick(rng, tints)) });
    }
    group.add(instanced("paper", geo, mat, list));
  }
  // Crushed cans.
  {
    const R = 0.033, H = 0.115;
    const geo = new CylinderGeometry(R, R, H, 14, 6);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const t = y / (H / 2), a = Math.atan2(z, x);
      const pinch = 1 - 0.38 * (1 - t * t) * (0.6 + 0.4 * Math.sin(a * 3 + 1.3));
      p.setXYZ(i, x * pinch * 0.62, y * (0.84 + 0.06 * Math.cos(a * 2)), z * pinch);
    }
    geo.computeVertexNormals();
    geo.rotateZ(Math.PI / 2);
    geo.computeBoundingBox();
    geo.translate(0, 0.002 - geo.boundingBox!.min.y, 0);
    const mat = new MeshStandardMaterial({ map: canTexture(rng), metalness: 0.75, roughness: 0.28 });
    const spots: [number, number][] = [[1.98, -1.2], [-2.5, -16.9], [2.48, -30.4]];
    const tints = ["#ffffff", "#bcd0f0", "#d0f0c8"];
    const list = spots.map(([x, z], i) => ({ x, y: 0, z: z + range(rng, -0.4, 0.4), ry: rng() * Math.PI * 2, s: 1, color: new Color(tints[i % tints.length]) }));
    group.add(instanced("cans", geo, mat, list, true));
  }
  // Cigarette butts, gathered where people stand: by the vending machines,
  // outside the izakaya, ramen and yakitori, and round the poles.
  {
    const r = 0.0038;
    const filter = painted(new CylinderGeometry(r, r, 0.012, 6, 1).translate(0, -0.011, 0), new Color("#c48a52"));
    const paper = painted(new CylinderGeometry(r, r, 0.018, 6, 1).translate(0, 0.004, 0), new Color("#e9e6dc"));
    const ash = painted(new CylinderGeometry(r * 0.9, r, 0.003, 6, 1).translate(0, 0.0145, 0), new Color("#2a2622"));
    const geo = mergeGeometries([filter, paper, ash]).rotateZ(Math.PI / 2).translate(0, r + 0.002, 0);
    [filter, paper, ash].forEach((g) => g.dispose());
    const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
    const haunts: [number, number, number][] = [
      [1.95, -2, 1.4],
      [-2.3, -2.2, 1.2],
      [-2.3, -19.5, 1.0],
      [2.3, -20, 1.2],
      [1.9, -42, 1.2],
      ...POLES.map(([px, pz]): [number, number, number] => [px * 0.88, pz, 0.5]),
    ];
    const list: Placement[] = [];
    for (const [hx, hz, spread] of haunts) {
      const n = 3 + Math.floor(rng() * 4);
      for (let i = 0; i < n; i++) {
        const z = Math.max(Z_MIN, Math.min(Z_MAX, hz + range(rng, -spread, spread)));
        let x = hx + range(rng, -0.35, 0.35);
        x = Math.sign(x) * Math.min(Math.abs(x), X_MAX - 0.02);
        const y = Math.abs(x) > GUT_IN + 0.01 ? gutterY(x, z) - 0.002 : 0;
        list.push({ x, y, z, ry: rng() * Math.PI * 2, s: range(rng, 0.85, 1.1), color: new Color(1, 1, 1).multiplyScalar(range(rng, 0.7, 1)) });
      }
    }
    group.add(instanced("butts", geo, mat, list));
  }

  return group;
}
