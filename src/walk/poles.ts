/** The lane's 電柱: tapered concrete utility poles and the overhead wiring
 * strung between them, built in code after the poles of Tokyo backstreets.
 *
 * Each pole carries, from the top down: a pin insulator on its crown and a
 * galvanised cross-arm of high-voltage insulators, a second arm of
 * low-voltage spools, on some a transformer can hung beside the shaft, the
 * telecom bundle on a short bracket (with its spare-cable coil and a black
 * closure out in the span), the street-lamp bracket, a junction box with its
 * riser conduit, the spiral of step bolts from two metres up, a number plate,
 * and on some a striped guard sleeve at the foot or a wrapped advert.
 *
 * Everything is built in world space and merged per material, so the whole
 * run of poles and wires costs one draw call per material. */
import {
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  BoxGeometry,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Texture,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LOTS, POLES, STREET } from "./layout";

/** Height of the poles, and their radius at foot and crown. */
const H = 8.4;
const R_FOOT = 0.165;
const R_TOP = 0.1;
const radiusAt = (y: number) => R_FOOT + (R_TOP - R_FOOT) * (y / H);

const HV_Y = 7.9;
const LV_Y = 7.15;
const TEL_Y = 5.3;
/** The street lamp's arm, which street.ts hangs at this height. */
export const LAMP_Y = 4.1;
const FLOOR = 3;

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
}

// ---- textures ---------------------------------------------------------------

/** Concrete shaft: pale grey with grime run down from the crown and every
 * fitting, darker and soaked at the foot. Height maps to v, the
 * circumference to u. Returns colour and roughness maps. */
function poleTextures(): { map: Texture; roughnessMap: Texture } {
  const W = 128, Hpx = 1024;
  const rand = rng(771);
  const col = document.createElement("canvas");
  col.width = W;
  col.height = Hpx;
  const rough = document.createElement("canvas");
  rough.width = W;
  rough.height = Hpx;
  const c = col.getContext("2d")!;
  const r = rough.getContext("2d")!;
  const img = c.createImageData(W, Hpx);
  const rimg = r.createImageData(W, Hpx);
  // Per-column streak strength, smeared downward.
  const streak = Float32Array.from({ length: W }, () => 0);
  for (let i = 0; i < 26; i++) {
    const x0 = Math.floor(rand() * W), w = 1 + Math.floor(rand() * 4), k = 0.3 + rand() * 0.7;
    for (let x = x0; x < x0 + w; x++) streak[x % W] = Math.max(streak[x % W], k);
  }
  const starts = Float32Array.from({ length: W }, () => rand() * 0.3);
  for (let y = 0; y < Hpx; y++) {
    const fromTop = y / Hpx; // 0 at the crown, 1 at the foot
    const height = (1 - fromTop) * H;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const n = rand();
      // Streaks fade as they run down, each from its own start.
      const run = fromTop > starts[x] ? streak[x] * Math.exp(-(fromTop - starts[x]) * 2.2) : 0;
      // Soot and splash at the foot, with a ragged edge.
      const foot = 1 - Math.min(1, Math.max(0, (height - 0.15 - n * 0.25) / 0.9));
      const tone = 168 - 14 * n - 70 * run - 60 * foot + 8 * Math.sin(y * 0.031 + x * 0.2);
      img.data[i] = tone;
      img.data[i + 1] = tone - 1;
      img.data[i + 2] = tone - 4 - 8 * foot;
      img.data[i + 3] = 255;
      // Wet concrete: the soaked foot and the fresh runs are glossy.
      const rv = 150 - 90 * foot - 60 * run + 30 * n;
      rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = Math.max(30, Math.min(255, rv));
      rimg.data[i + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  r.putImageData(rimg, 0, 0);
  // Rust weeping from under the fittings and bolts.
  c.globalAlpha = 0.18;
  for (let i = 0; i < 40; i++) {
    const x = rand() * W, y = rand() * Hpx * 0.75, len = 20 + rand() * 90;
    const g = c.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, "#5a3a22");
    g.addColorStop(1, "rgba(90,58,34,0)");
    c.fillStyle = g;
    c.fillRect(x, y, 1 + rand() * 2, len);
  }
  const map = new CanvasTexture(col);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = RepeatWrapping;
  map.anisotropy = 4;
  const roughnessMap = new CanvasTexture(rough);
  roughnessMap.wrapS = RepeatWrapping;
  return { map, roughnessMap };
}

/** トラ巻き: the yellow and black guard sleeve, scuffed and grimy at the bottom. */
function tigerTexture(): Texture {
  const W = 256, Hpx = 432;
  const rand = rng(313);
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = Hpx;
  const c = cv.getContext("2d")!;
  const img = c.createImageData(W, Hpx);
  for (let y = 0; y < Hpx; y++) {
    const foot = Math.max(0, (y - Hpx * 0.72) / (Hpx * 0.28));
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const yellow = Math.floor((x + y) / 32) % 2 === 0;
      const n = rand();
      const dirt = 1 - 0.45 * foot * foot - 0.08 * n;
      img.data[i] = (yellow ? 222 : 22) * dirt;
      img.data[i + 1] = (yellow ? 176 : 21) * dirt;
      img.data[i + 2] = (yellow ? 22 : 20) * dirt;
      img.data[i + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  // Scuffs from bicycles and bags.
  c.globalAlpha = 0.35;
  c.strokeStyle = "#8f8a7c";
  for (let i = 0; i < 30; i++) {
    const x = rand() * W, y = Hpx * (0.45 + rand() * 0.5);
    c.lineWidth = 1 + rand() * 2;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + 10 + rand() * 30, y + (rand() - 0.5) * 6);
    c.stroke();
  }
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Pixel rectangles in the plate atlas. */
const ATLAS = 1024;
type Rect = [number, number, number, number];
const PLATE_RECTS: Rect[] = [0, 1, 2, 3, 4].map((i) => [8 + i * 136, 8, 128, 320] as Rect);
const AD_RECTS: Rect[] = [
  [8, 352, 240, 600],
  [264, 352, 240, 600],
];
const YELLOW_RECT: Rect = [700, 8, 64, 64];

/** Original plate and advert artwork, laid out in one atlas so they share a material. */
function plateAtlas(): Texture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = ATLAS;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#777";
  c.fillRect(0, 0, ATLAS, ATLAS);
  const vertical = (text: string, x: number, y: number, size: number, color: string, font = "sans-serif") => {
    c.fillStyle = color;
    c.font = `bold ${size}px ${font}`;
    c.textAlign = "center";
    c.textBaseline = "top";
    [...text].forEach((ch, i) => c.fillText(ch, x, y + i * size * 1.05));
  };
  // Number plates: white enamel, a district name and a pole number.
  const names = ["柳町", "柳町", "鍛冶", "鍛冶", "白鷺"];
  PLATE_RECTS.forEach(([x, y, w, h], i) => {
    c.fillStyle = "#e9e8e1";
    c.fillRect(x, y, w, h);
    c.strokeStyle = "#2b3a6a";
    c.lineWidth = 5;
    c.strokeRect(x + 6, y + 6, w - 12, h - 12);
    vertical(names[i], x + w / 2, y + 22, 40, "#1d2a55");
    c.fillStyle = "#1d2a55";
    c.font = "bold 46px sans-serif";
    c.textAlign = "center";
    c.fillText(`${12 + i * 3}`, x + w / 2, y + 148);
    c.font = "bold 26px sans-serif";
    c.fillText(i % 2 ? "L2" : "R1", x + w / 2, y + 210);
    // Grime weeping down the enamel.
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, "rgba(60,55,45,0.05)");
    g.addColorStop(1, "rgba(60,55,45,0.35)");
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
  });
  // Wrapped adverts: a clinic and a pawnshop, with directions.
  const ads: [string, string, string, string, string][] = [
    ["#f4f2ea", "#1f5a3a", "内科小児科", "森川医院", "この先右へ８０ｍ"],
    ["#1f3b78", "#f4f2ea", "質", "丸二質店", "角を左へ"],
  ];
  AD_RECTS.forEach(([x, y, w, h], i) => {
    const [bg, ink, head, name, dir] = ads[i];
    c.fillStyle = bg;
    c.fillRect(x, y, w, h);
    c.fillStyle = ink;
    c.fillRect(x, y, w, 70);
    c.fillStyle = bg;
    c.font = "bold 40px sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(head.length > 2 ? head.slice(0, 2) : head, x + w / 2, y + 36);
    vertical(name, x + w / 2 + 34, y + 96, 72, ink, "serif");
    vertical(head.length > 2 ? head : "営業中", x + w / 2 - 66, y + 104, 30, ink);
    c.fillStyle = ink;
    c.fillRect(x, y + h - 120, w, 120);
    vertical("→", x + w / 2, y + h - 110, 42, bg);
    c.fillStyle = bg;
    c.font = "bold 22px sans-serif";
    c.textBaseline = "middle";
    c.fillText(dir, x + w / 2, y + h - 30);
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, "rgba(40,36,30,0.1)");
    g.addColorStop(1, "rgba(40,36,30,0.4)");
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
  });
  // Solid yellow for the guy-wire guard.
  c.fillStyle = "#d9b21c";
  c.fillRect(...YELLOW_RECT);
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Squeeze a geometry's 0..1 UVs into one rectangle of the atlas. */
function toAtlas(g: BufferGeometry, [x, y, w, h]: Rect): BufferGeometry {
  const uv = g.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (x + uv.getX(i) * w) / ATLAS, 1 - (y + h - uv.getY(i) * h) / ATLAS);
  }
  return g;
}

// ---- geometry helpers --------------------------------------------------------

const UP = new Vector3(0, 1, 0);

/** A cylinder from a to b. */
function rod(a: Vector3, b: Vector3, r: number, sides = 6): BufferGeometry {
  const d = new Vector3().subVectors(b, a);
  const g = new CylinderGeometry(r, r, d.length(), sides, 1);
  const q = new Quaternion().setFromUnitVectors(UP, d.clone().normalize());
  g.applyMatrix4(new Matrix4().compose(a.clone().addScaledVector(d, 0.5), q, new Vector3(1, 1, 1)));
  return g;
}

function box(w: number, h: number, d: number, at: Vector3, rotY = 0): BufferGeometry {
  const g = new BoxGeometry(w, h, d);
  g.rotateY(rotY);
  return g.translate(at.x, at.y, at.z);
}

/** A ring band hugging the shaft at height y. */
function band(x: number, y: number, z: number, h = 0.05, extra = 0.012): BufferGeometry {
  const r = radiusAt(y) + extra;
  return new CylinderGeometry(r, r, h, 16, 1).translate(x, y, z);
}

/** Pin insulator: a stack of porcelain skirts. */
const insulatorShape = (scale: number) =>
  new LatheGeometry(
    [
      [0.001, 0], [0.018, 0], [0.05, 0.022], [0.026, 0.036], [0.044, 0.06], [0.022, 0.072],
      [0.034, 0.094], [0.016, 0.11], [0.012, 0.125], [0.001, 0.127],
    ].map(([r, y]) => new Vector2(r * scale, y * scale)),
    10,
  );

/** Points of a sagging span: a parabola close enough to a catenary at these sags. */
function sagCurve(a: Vector3, b: Vector3, sag: number, sway = 0, steps = 16): CatmullRomCurve3 {
  const pts: Vector3[] = [];
  const across = new Vector3().subVectors(b, a).cross(UP);
  if (across.lengthSq() > 1e-8) across.normalize();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const bow = 4 * t * (1 - t);
    pts.push(new Vector3().lerpVectors(a, b, t).add(new Vector3(0, -sag * bow, 0)).addScaledVector(across, sway * bow));
  }
  return new CatmullRomCurve3(pts);
}

// ---- the poles and wires ------------------------------------------------------

interface PoleRig {
  x: number;
  z: number;
  /** +1 if the pole stands by the right-hand wall, -1 by the left. */
  side: number;
  hv: Vector3[];
  lv: Vector3[];
  tel: Vector3[];
}

export interface PoleOptions {
  /** A tiling concrete normal map for the shafts. */
  normalMap?: Texture;
}

export function utilityPoles(opts: PoleOptions = {}): Group {
  const group = new Group();
  group.name = "utility-poles";
  const rand = rng(8128);

  const parts = {
    concrete: [] as BufferGeometry[],
    steel: [] as BufferGeometry[],
    porcelain: [] as BufferGeometry[],
    can: [] as BufferGeometry[],
    black: [] as BufferGeometry[],
    tiger: [] as BufferGeometry[],
    plates: [] as BufferGeometry[],
    beads: [] as BufferGeometry[],
  };

  // Wet materials: rain leaves metal, porcelain and cable glossy.
  const { map, roughnessMap } = poleTextures();
  const concreteMat = new MeshStandardMaterial({ map, roughnessMap, color: "#d4d2cc", roughness: 0.85 });
  if (opts.normalMap) {
    const n = opts.normalMap.clone();
    n.wrapS = n.wrapT = RepeatWrapping;
    n.repeat.set(1, 8);
    n.needsUpdate = true;
    concreteMat.normalMap = n;
    concreteMat.normalScale.set(0.5, 0.5);
  }
  const steelMat = new MeshStandardMaterial({ color: "#7d8184", metalness: 0.75, roughness: 0.3 });
  const porcelainMat = new MeshStandardMaterial({ color: "#b9bcbb", roughness: 0.12 });
  const canMat = new MeshStandardMaterial({ color: "#8c9396", metalness: 0.35, roughness: 0.3 });
  const blackMat = new MeshStandardMaterial({ color: "#0b0b0c", roughness: 0.28 });
  const tigerMat = new MeshStandardMaterial({ map: tigerTexture(), roughness: 0.32 });
  const plateMat = new MeshStandardMaterial({ map: plateAtlas(), roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -1 });
  const beadMat = new MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.02,
    emissive: new Color("#9fb6d8"),
    emissiveIntensity: 0.6,
  });

  const rigs: PoleRig[] = [];
  POLES.forEach(([x, z], index) => {
    const side = Math.sign(x) || 1;
    const lane = -side; // the direction across the lane, toward its middle
    /** Angle around the shaft of a direction, matching CylinderGeometry's theta. */
    const laneAngle = Math.atan2(lane, 0);
    const keepOut: [number, number, number, number][] = []; // angle, half-width, y0, y1

    // Shaft and crown cap; each pole's grime starts at its own place round the shaft.
    const shaft = new CylinderGeometry(R_TOP, R_FOOT, H, 20, 1, false);
    const uv = shaft.getAttribute("uv");
    const turn = rand();
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) + turn);
    parts.concrete.push(shaft.translate(x, H / 2, z));
    parts.concrete.push(new CylinderGeometry(R_TOP * 0.55, R_TOP, 0.06, 20).translate(x, H + 0.03, z));

    // Crown pin insulator for the third high-voltage phase.
    parts.steel.push(rod(new Vector3(x, H, z), new Vector3(x, H + 0.1, z), 0.012));
    parts.porcelain.push(insulatorShape(1.1).translate(x, H + 0.06, z));
    const hv = [new Vector3(x, H + 0.2, z)];

    // High-voltage cross-arm across the lane, short on the wall side.
    const arm = (y: number, reach: number, back: number) => {
      const len = reach + back;
      parts.steel.push(box(len, 0.07, 0.07, new Vector3(x + lane * (reach - back) / 2, y, z)));
      parts.steel.push(box(0.09, 0.012, 0.09, new Vector3(x + lane * reach, y, z))); // end cap
      parts.steel.push(band(x, y, z, 0.1));
      // Diagonal braces from the shaft below up to the arm.
      for (const dz of [-0.035, 0.035]) {
        parts.steel.push(rod(new Vector3(x + lane * radiusAt(y - 0.5), y - 0.5, z + dz), new Vector3(x + lane * reach * 0.55, y - 0.03, z + dz), 0.009, 5));
      }
      parts.steel.push(band(x, y - 0.5, z, 0.05));
    };
    arm(HV_Y, 1.1, 0.24);
    for (const d of [1.0, 0.5]) {
      const px = x + lane * d;
      parts.steel.push(rod(new Vector3(px, HV_Y, z), new Vector3(px, HV_Y + 0.1, z), 0.011));
      parts.porcelain.push(insulatorShape(1).translate(px, HV_Y + 0.05, z));
      hv.push(new Vector3(px, HV_Y + 0.17, z));
    }

    // Low-voltage arm with three smaller spools.
    arm(LV_Y, 0.95, 0.2);
    const lv: Vector3[] = [];
    for (const d of [0.88, 0.58, 0.28]) {
      const px = x + lane * d;
      parts.steel.push(rod(new Vector3(px, LV_Y, z), new Vector3(px, LV_Y + 0.07, z), 0.009));
      parts.porcelain.push(insulatorShape(0.7).translate(px, LV_Y + 0.035, z));
      lv.push(new Vector3(px, LV_Y + 0.11, z));
    }

    // Telecom bundle on a short bracket toward the lane.
    const telX = x + lane * 0.3;
    parts.steel.push(band(x, TEL_Y, z, 0.06));
    parts.steel.push(box(0.3, 0.04, 0.05, new Vector3(x + lane * 0.17, TEL_Y, z)));
    parts.steel.push(rod(new Vector3(telX, TEL_Y + 0.04, z), new Vector3(telX, TEL_Y - 0.28, z), 0.012));
    const tel = [new Vector3(telX, TEL_Y, z), new Vector3(telX + lane * 0.02, TEL_Y - 0.12, z), new Vector3(telX - lane * 0.02, TEL_Y - 0.22, z)];
    keepOut.push([laneAngle, 0.5, TEL_Y - 0.35, TEL_Y + 0.1]);

    // Spare telecom cable coiled on the shaft, on alternate poles.
    if (index % 2 === 0) {
      const coilY = TEL_Y - 0.75;
      const awayAngle = laneAngle + Math.PI / 2;
      const ox = Math.sin(awayAngle), oz = Math.cos(awayAngle);
      for (let k = 0; k < 4; k++) {
        const ring = new TorusGeometry(0.24 + k * 0.012, 0.011, 5, 28);
        ring.rotateY(awayAngle);
        const off = radiusAt(coilY) + 0.04 + k * 0.022;
        parts.black.push(ring.translate(x + ox * off, coilY - k * 0.01, z + oz * off));
      }
      parts.steel.push(band(x, coilY + 0.22, z, 0.04));
      keepOut.push([awayAngle, 0.9, coilY - 0.3, coilY + 0.3]);
      // Feed of the coil up to the bracket.
      parts.black.push(rod(new Vector3(x + ox * 0.15, coilY + 0.2, z + oz * 0.15), new Vector3(telX, TEL_Y - 0.2, z), 0.01, 5));
    }

    // Transformer can on two of the poles, hung beside the shaft along the street.
    if (index === 1 || index === 3) {
      const dz = index === 1 ? 0.42 : -0.42;
      const cy = 6.15;
      const cz = z + dz;
      parts.can.push(new CylinderGeometry(0.22, 0.22, 0.72, 20).translate(x, cy, cz));
      parts.can.push(new CylinderGeometry(0.235, 0.235, 0.04, 20).translate(x, cy + 0.36, cz));
      parts.can.push(new SphereGeometry(0.235, 20, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.25, 1).translate(x, cy + 0.38, cz));
      parts.can.push(new CylinderGeometry(0.2, 0.18, 0.05, 20).translate(x, cy - 0.38, cz));
      // Cooling ribs.
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.3;
        parts.can.push(box(0.035, 0.5, 0.02, new Vector3(x + Math.sin(a) * 0.23, cy, cz + Math.cos(a) * 0.23), a));
      }
      // Hanger: two clamps and a channel from the shaft.
      for (const y of [cy + 0.22, cy - 0.22]) {
        parts.steel.push(band(x, y, z, 0.06));
        parts.steel.push(box(0.12, 0.06, Math.abs(dz) - 0.18, new Vector3(x, y, z + dz * 0.5)));
      }
      // Bushings on the lid with leads up to the high-voltage arm, and
      // the secondary leads to the low-voltage spools.
      [-0.09, 0.09].forEach((bx, k) => {
        const top = new Vector3(x + bx, cy + 0.6, cz);
        parts.porcelain.push(insulatorShape(0.9).translate(x + bx, cy + 0.44, cz));
        const a = hv[1 + k];
        parts.black.push(new TubeGeometry(sagCurve(top, new Vector3(a.x, a.y - 0.02, a.z + 0.03), -0.12), 12, 0.006, 4));
      });
      const side0 = new Vector3(x + lane * 0.2, cy + 0.15, cz);
      parts.black.push(new TubeGeometry(sagCurve(side0, lv[2].clone().add(new Vector3(0, -0.02, 0.02)), 0.08), 10, 0.008, 4));
      parts.black.push(new TubeGeometry(sagCurve(side0.clone().add(new Vector3(0, -0.06, 0)), lv[1].clone().add(new Vector3(0, -0.02, -0.02)), 0.12), 10, 0.008, 4));
      keepOut.push([dz > 0 ? 0 : Math.PI, 0.9, cy - 0.5, cy + 0.6]);
    }

    // Street-lamp bracket: a clamp and a curved brace under the arm street.ts hangs.
    parts.steel.push(band(x, LAMP_Y, z, 0.09, 0.016));
    parts.steel.push(band(x, LAMP_Y - 0.42, z, 0.05, 0.016));
    parts.steel.push(new TubeGeometry(sagCurve(new Vector3(x + lane * radiusAt(LAMP_Y - 0.42), LAMP_Y - 0.42, z), new Vector3(x + lane * 0.7, LAMP_Y - 0.03, z), -0.12, 0, 8), 10, 0.012, 5));
    keepOut.push([laneAngle, 0.45, LAMP_Y - 0.5, LAMP_Y + 0.15]);

    // Junction box with its riser conduit down to the ground box beside the pole.
    {
      const jy = 2.85;
      const a = Math.PI; // facing -z, toward the ground box street.ts sets there
      const off = radiusAt(jy) + 0.07;
      const jx = x + Math.sin(a) * off, jz = z + Math.cos(a) * off;
      parts.can.push(box(0.26, 0.36, 0.12, new Vector3(jx, jy, jz)));
      parts.can.push(box(0.29, 0.03, 0.15, new Vector3(jx, jy + 0.19, jz))); // drip hood
      parts.steel.push(band(x, jy + 0.12, z, 0.03));
      parts.steel.push(band(x, jy - 0.12, z, 0.03));
      const pipeX = x + Math.sin(a + 0.5) * (radiusAt(1.2) + 0.03), pipeZ = z + Math.cos(a + 0.5) * (radiusAt(1.2) + 0.03);
      parts.black.push(rod(new Vector3(jx + 0.06, jy - 0.18, jz), new Vector3(pipeX, 1.9, pipeZ), 0.022, 8));
      parts.black.push(rod(new Vector3(pipeX, 1.9, pipeZ), new Vector3(pipeX, 0, pipeZ), 0.022, 8));
      for (const y of [0.6, 1.5]) parts.steel.push(band(x, y, z, 0.03, 0.05));
      // Its cable up to the telecom bracket, taped to the shaft.
      parts.black.push(rod(new Vector3(jx - 0.06, jy + 0.18, jz), new Vector3(x + Math.sin(a - 0.4) * (radiusAt(TEL_Y) + 0.015), TEL_Y - 0.1, z + Math.cos(a - 0.4) * (radiusAt(TEL_Y) + 0.015)), 0.009, 5));
      keepOut.push([a, 0.8, jy - 0.3, jy + 0.3]);
    }

    // Number plate facing the lane, at eye level above the sleeve.
    {
      const py = 2.05;
      const plate = new PlaneGeometry(0.1, 0.25);
      toAtlas(plate, PLATE_RECTS[index % PLATE_RECTS.length]);
      plate.rotateY(Math.atan2(lane, 0));
      parts.plates.push(plate.translate(x + lane * (radiusAt(py) + 0.012), py, z));
      parts.steel.push(band(x, py + 0.1, z, 0.015, 0.006));
      parts.steel.push(band(x, py - 0.1, z, 0.015, 0.006));
    }

    // Wrapped advert on two poles, above the plate.
    if (index === 1 || index === 4) {
      const y0 = 2.35, y1 = 3.4;
      const len = Math.PI * 0.95;
      const ad = new CylinderGeometry(radiusAt(y1) + 0.006, radiusAt(y0) + 0.006, y1 - y0, 16, 1, true, laneAngle - len / 2, len);
      toAtlas(ad, AD_RECTS[index === 1 ? 0 : 1]);
      parts.plates.push(ad.translate(x, (y0 + y1) / 2, z));
      for (const y of [y0 + 0.02, y1 - 0.02]) parts.steel.push(band(x, y, z, 0.02, 0.01));
      keepOut.push([laneAngle, 1.6, y0 - 0.05, y1 + 0.05]);
    }

    // トラ巻き at the foot of the poles nearest the traffic.
    if (index !== 1) {
      const y0 = 0.04, y1 = 1.82;
      const sleeve = new CylinderGeometry(radiusAt(y1) + 0.005, radiusAt(y0) + 0.005, y1 - y0, 24, 1, true);
      parts.tiger.push(sleeve.translate(x, (y0 + y1) / 2, z));
    }

    // Step bolts (足場ボルト): a spiral from 2.2 m to the low-voltage arm.
    let angle = laneAngle + 0.9 + rand();
    for (let y = 2.2; y < LV_Y - 0.25; y += 0.42) {
      angle += Math.PI / 2 + 0.25;
      const blocked = keepOut.some(([a, w, y0, y1]) => {
        const d = Math.atan2(Math.sin(angle - a), Math.cos(angle - a));
        return y > y0 && y < y1 && Math.abs(d) < w;
      });
      if (blocked) continue;
      const dir = new Vector3(Math.sin(angle), 0, Math.cos(angle));
      const r = radiusAt(y);
      const base = new Vector3(x, y, z).addScaledVector(dir, r - 0.02);
      parts.steel.push(rod(base, base.clone().addScaledVector(dir, 0.21), 0.011, 6));
      parts.steel.push(rod(base.clone().addScaledVector(dir, 0.015), base.clone().addScaledVector(dir, 0.045), 0.022, 6)); // nut
      parts.steel.push(rod(base.clone().addScaledVector(dir, 0.2), base.clone().addScaledVector(dir, 0.215), 0.017, 6)); // head
    }

    rigs.push({ x, z, side, hv, lv, tel });
  });

  // ---- spans between poles --------------------------------------------------
  const beadsOn = (curve: CatmullRomCurve3, r: number, count: number) => {
    for (let k = 0; k < count; k++) {
      const t = 0.06 + rand() * 0.88;
      const p = curve.getPoint(t);
      const s = 0.0045 + rand() * 0.0035;
      parts.beads.push(new SphereGeometry(s, 5, 4).scale(1, 1.25, 1).translate(p.x, p.y - r - s * 0.9, p.z));
    }
  };
  const span = (a: Vector3, b: Vector3, sag: number, r: number, segments = 28, beads = 0) => {
    const curve = sagCurve(a, b, sag, (rand() - 0.5) * 0.06);
    parts.black.push(new TubeGeometry(curve, segments, r, 4));
    if (beads) beadsOn(curve, r, beads);
    return curve;
  };
  for (let p = 0; p + 1 < rigs.length; p++) {
    const A = rigs[p], B = rigs[p + 1];
    const len = Math.hypot(B.x - A.x, B.z - A.z);
    const base = len * 0.028;
    A.hv.forEach((a, i) => span(a, B.hv[i], base * (0.9 + rand() * 0.2), 0.0065));
    A.lv.forEach((a, i) => span(a, B.lv[i], base * (1.1 + rand() * 0.2) + i * 0.03, 0.008));
    // The telecom bundle hangs heaviest, its bottom cable beaded with rain.
    const radii = [0.02, 0.013, 0.011];
    A.tel.forEach((a, i) => {
      const curve = span(a, B.tel[i], base * 1.45 + i * 0.05 + rand() * 0.06, radii[i], 32, i === 2 ? 22 : i === 1 ? 8 : 0);
      // A black cable closure on the main cable in alternate spans.
      if (i === 0 && p % 2 === 1) {
        const t = 0.22 + rand() * 0.1;
        const at = curve.getPoint(t);
        const dir = curve.getTangent(t);
        const q = new Quaternion().setFromUnitVectors(UP, dir);
        const shell = new LatheGeometry(
          [[0.001, -0.3], [0.025, -0.3], [0.07, -0.2], [0.075, 0], [0.07, 0.2], [0.025, 0.3], [0.001, 0.3]].map(([rr, y]) => new Vector2(rr, y)),
          12,
        );
        shell.applyMatrix4(new Matrix4().compose(at.clone().add(new Vector3(0, -0.04, 0)), q, new Vector3(1, 1, 1)));
        parts.black.push(shell);
        for (const s of [-0.12, 0.12]) {
          const ringAt = at.clone().addScaledVector(dir, s).add(new Vector3(0, -0.04, 0));
          const ring = new TorusGeometry(0.076, 0.008, 4, 14);
          ring.applyMatrix4(new Matrix4().compose(ringAt, new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), dir), new Vector3(1, 1, 1)));
          parts.steel.push(ring);
        }
      }
    });
  }

  // The first pole ends the line: a guy wire to the ground behind it, sleeved yellow.
  {
    const A = rigs[0];
    const top = new Vector3(A.x, LV_Y + 0.3, A.z);
    const foot = new Vector3(A.side * (STREET.half - 0.12), 0, A.z + 3);
    parts.steel.push(band(A.x, top.y, A.z, 0.05));
    parts.steel.push(rod(top, foot, 0.007, 5));
    const guardTop = new Vector3().lerpVectors(foot, top, 1.9 / top.y);
    const guard = rod(foot, guardTop, 0.03, 10);
    toAtlas(guard, YELLOW_RECT);
    parts.plates.push(guard);
    parts.concrete.push(new CylinderGeometry(0.08, 0.1, 0.06, 10).translate(foot.x, 0.03, foot.z));
  }

  // ---- service drops to every building ---------------------------------------
  const hook = (p: Vector3, side: number) => {
    parts.steel.push(box(0.03, 0.05, 0.06, new Vector3(p.x + side * 0.012, p.y, p.z)));
    parts.porcelain.push(new SphereGeometry(0.022, 8, 6).translate(p.x - side * 0.02, p.y - 0.01, p.z));
  };
  for (const lot of LOTS) {
    const zMid = (lot.from + lot.to) / 2;
    const nearest = rigs.reduce((best, r) => (Math.abs(r.z - zMid) < Math.abs(best.z - zMid) ? r : best));
    const wallX = lot.side * (STREET.half - 0.02);
    const roof = lot.floors * FLOOR;
    const drops = 1 + (rand() < 0.6 ? 1 : 0);
    for (let k = 0; k < drops; k++) {
      const power = k === 0;
      const from = power ? nearest.lv[Math.floor(rand() * 3)] : nearest.tel[0].clone().add(new Vector3(0, -0.05, 0));
      const lo = 3.1, hi = Math.min(roof - 0.5, power ? 6.6 : 5.2);
      const y = lo + rand() * Math.max(0.2, hi - lo);
      const z = Math.min(lot.from, lot.to) + 0.6 + rand() * (Math.abs(lot.from - lot.to) - 1.2);
      const end = new Vector3(wallX, y, z);
      const len = from.distanceTo(end);
      span(from, end, len * (0.03 + rand() * 0.03), power ? 0.006 : 0.0055, 18, rand() < 0.5 ? 3 : 0);
      hook(end, lot.side);
      // Power drops run down the wall to a meter; a short tail is enough.
      if (power) parts.black.push(rod(end, end.clone().add(new Vector3(0, -0.6 - rand() * 0.5, 0)), 0.006, 4));
    }
  }

  // ---- merge ------------------------------------------------------------------
  const add = (list: BufferGeometry[], mat: MeshStandardMaterial, cast = true, receive = true) => {
    if (!list.length) return;
    // Every part is an indexed three.js primitive, so they merge as they are.
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    if (!merged) return;
    const mesh = new Mesh(merged, mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    group.add(mesh);
  };
  add(parts.concrete, concreteMat);
  add(parts.steel, steelMat);
  add(parts.porcelain, porcelainMat);
  add(parts.can, canMat);
  add(parts.black, blackMat, true, false);
  add(parts.tiger, tigerMat);
  add(parts.plates, plateMat, false);
  add(parts.beads, beadMat, false, false);
  return group;
}
