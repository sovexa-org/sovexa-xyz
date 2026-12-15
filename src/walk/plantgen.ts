/** Potted plants grown in code: the ferns in the planter boxes, the big
 * broadleaf pots by the doors (rubber plant, aspidistra, pothos) and the small
 * succulents along the front, all wet from the rain.
 *
 * Geometry: every leaf is a real silhouette. A blade is a grid laid out by an
 * outline function along a centreline that starts in the petiole's direction
 * and bends under gravity (more toward the tip, more when wet), folded along
 * the midrib and curled at the edges. Leaves sit on their stems by
 * phyllotaxis (the golden angle). Fern fronds are parametric curves that arch
 * and curl at the tip, with alternating pinnae on the rachis; young fronds
 * are still fiddleheads. Each spot is two draws: all its foliage, and all
 * its pots and soil.
 *
 * Material: one procedural leaf atlas (venation, colour variation, edge
 * browning, rain beads) drawn once with Canvas 2D: albedo with alpha for the
 * notches and pinnae, bump, and roughness. The foliage shader adds
 * translucency, a back-lit wrapped-diffuse term for point, spot and area
 * lights and for the indirect light arriving at the leaf's back (the probe
 * volume, or the environment and sky fill without it), so a lamp or a lit
 * wall behind a leaf makes it glow yellow-green, and sways the
 * leaves in the lane's shared gusts plus small rain-hit bounces, all in the
 * vertex shader. Pots get a small procedural shader: wicking and salt on
 * terracotta, glaze, plastic, wet soil and pebbles. */
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Matrix3,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  Vector3,
} from "three";
import { wind } from "./noren";

type Rng = () => number;

function mulberry(seed: number): Rng {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const UP = new Vector3(0, 1, 0);
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---- the leaf atlas ---------------------------------------------------------

/** Atlas tiles, 4 x 2, each 256 x 512 px: a leaf's base is at the bottom of its
 * tile, its tip at the top, its midrib down the middle. */
const enum Tile {
  Rubber,
  Aspidistra,
  Pothos,
  Pinna,
  Succulent,
  Stem,
  Wood,
  YoungRubber,
}
const TW = 256, TH = 512, COLS = 4;
/** Margin (fraction of the tile) around a leaf's box. */
const MU = 0.04, MV = 0.03;

/** Half width (0..1 of the leaf's widest) along the blade, t from base (0) to tip (1). */
const OUTLINE: Record<number, (t: number) => number> = {
  // Elliptic with a short drip tip.
  [Tile.Rubber]: (t) => Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.92))), 0.62) * (1 - 0.45 * smooth(0.78, 1, t)),
  [Tile.YoungRubber]: (t) => Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.92))), 0.62) * (1 - 0.45 * smooth(0.78, 1, t)),
  // Lanceolate, narrowing into the petiole, a long fine tip.
  [Tile.Aspidistra]: (t) => Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.72))), 1.15),
  // Cordate: broad lobes at the base (the sinus is cut by alpha), pointed tip.
  [Tile.Pothos]: (t) => Math.pow(Math.max(0, Math.sin(Math.PI * (0.2 + 0.8 * t))), 0.62) * (1 - 0.3 * t) * 1.12,
  // Thick, triangular, pointed.
  [Tile.Succulent]: (t) => Math.pow(1 - t, 0.85) * Math.min(1, 0.55 + t * 5),
};
/** A fern pinna's geometry is a padded six-triangle kite: base, shoulders at
 * PINNA_T1 (half width PINNA_W1) and PINNA_T2 (full width), tip. Its true,
 * lanceolate outline is cut inside that by alpha. */
const PINNA_T1 = 0.12, PINNA_W1 = 0.75, PINNA_T2 = 0.5;
const pinnaKite = (t: number) =>
  t < PINNA_T1 ? (PINNA_W1 * t) / PINNA_T1 : t < PINNA_T2 ? PINNA_W1 + ((1 - PINNA_W1) * (t - PINNA_T1)) / (PINNA_T2 - PINNA_T1) : (1 - t) / (1 - PINNA_T2);
const pinnaShape = (t: number) => Math.min(0.94 * pinnaKite(t), 0.82 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.85))), 0.55) * (1 - 0.4 * t));

function tileUV(tile: Tile, x: number, t: number): [number, number] {
  const c = tile % COLS, r = Math.floor(tile / COLS);
  const u = (c + MU + (1 - 2 * MU) * (0.5 + 0.5 * x)) / COLS;
  const v = 1 - (r + 1) / 2 + (MV + (1 - 2 * MV) * t) / 2;
  return [u, v];
}

interface Atlas {
  map: CanvasTexture;
  bump: CanvasTexture;
  rough: CanvasTexture;
}

let atlas: Atlas | null = null;

function makeAtlas(): Atlas {
  const W = TW * COLS, H = TH * 2;
  const mk = () => {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    return c;
  };
  const cA = mk(), cB = mk(), cR = mk();
  const A = cA.getContext("2d")!, B = cB.getContext("2d")!, R = cR.getContext("2d")!;
  B.fillStyle = "rgb(128,128,128)";
  B.fillRect(0, 0, W, H);
  R.fillStyle = "rgb(110,110,110)";
  R.fillRect(0, 0, W, H);

  // A tileable value-noise texture for mottling.
  const N = 128;
  const noise = document.createElement("canvas");
  noise.width = noise.height = N;
  {
    const nctx = noise.getContext("2d")!;
    const img = nctx.createImageData(N, N);
    const rnd = mulberry(77);
    const g = (s: number) => {
      const grid = new Float32Array(s * s);
      for (let i = 0; i < grid.length; i++) grid[i] = rnd();
      return (x: number, y: number) => {
        const fx = (x / N) * s, fy = (y / N) * s;
        const ix = Math.floor(fx), iy = Math.floor(fy);
        const ux = fx - ix, uy = fy - iy;
        const sx = ux * ux * (3 - 2 * ux), sy = uy * uy * (3 - 2 * uy);
        const at = (a: number, b: number) => grid[((b % s) * s + (a % s)) | 0];
        const a0 = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sx;
        const a1 = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sx;
        return a0 + (a1 - a0) * sy;
      };
    };
    const o1 = g(4), o2 = g(8), o3 = g(32);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const v = 0.5 * o1(x, y) + 0.3 * o2(x, y) + 0.2 * o3(x, y);
        const k = (y * N + x) * 4;
        img.data[k] = img.data[k + 1] = img.data[k + 2] = Math.round(v * 255);
        img.data[k + 3] = 255;
      }
    nctx.putImageData(img, 0, 0);
  }
  const rnd = mulberry(4242);

  /** Pixel position of leaf point (x across -1..1, t along 0..1) in a tile. */
  const px = (tile: Tile, x: number, t: number): [number, number] => {
    const [u, v] = tileUV(tile, x, t);
    return [u * W, (1 - v) * H];
  };
  const outlinePath = (ctx: CanvasRenderingContext2D, tile: Tile, shape: (t: number) => number, steps = 64) => {
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const [x, y] = px(tile, shape(t), t);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = steps; i >= 0; i--) {
      const t = i / steps;
      const [x, y] = px(tile, -shape(t), t);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
  };
  const tileRect = (tile: Tile): [number, number] => [(tile % COLS) * TW, Math.floor(tile / COLS) * TH];
  const polyline = (ctx: CanvasRenderingContext2D, tile: Tile, pts: [number, number][]) => {
    ctx.beginPath();
    pts.forEach(([x, t], i) => {
      const [a, b] = px(tile, x, t);
      if (i === 0) ctx.moveTo(a, b);
      else ctx.lineTo(a, b);
    });
  };

  /** A broadleaf tile: fill, mottle, veins, a browned rim, rain beads. */
  interface LeafLook {
    tile: Tile;
    shape: (t: number) => number;
    base: string;
    light: string;
    rim: string;
    vein: string;
    roughness: number;
    /** Venation: "pinnate" side veins at an angle, or "parallel" along the blade. */
    venation: "pinnate" | "parallel";
    veins: number;
    veinAngle: number;
    drops: number;
    brown: number;
    extra?: (ctx: CanvasRenderingContext2D) => void;
  }
  const leafTile = (L: LeafLook) => {
    const [x0, y0] = tileRect(L.tile);
    // Outside the silhouette: the rim colour, opaque, so mips don't bleed.
    A.fillStyle = L.rim;
    A.fillRect(x0, y0, TW, TH);
    A.save();
    outlinePath(A, L.tile, L.shape);
    A.clip();
    // Body: a gradient from base to tip, light toward the midrib.
    const grad = A.createLinearGradient(0, y0 + TH, 0, y0);
    grad.addColorStop(0, L.light);
    grad.addColorStop(0.5, L.base);
    grad.addColorStop(1, L.base);
    A.fillStyle = grad;
    A.fillRect(x0, y0, TW, TH);
    // Mottle.
    A.globalCompositeOperation = "overlay";
    A.globalAlpha = 0.35;
    A.drawImage(noise, x0, y0, TW, TH);
    A.globalAlpha = 0.18;
    A.drawImage(noise, 0, 0, N / 2, N / 2, x0, y0, TW, TH);
    A.globalCompositeOperation = "source-over";
    A.globalAlpha = 1;
    L.extra?.(A);
    // Veins, in albedo and bump.
    for (const [ctx, col, w] of [
      [A, L.vein, 1],
      [B, "rgba(200,200,200,0.9)", 1],
    ] as [CanvasRenderingContext2D, string, number][]) {
      ctx.save();
      outlinePath(ctx, L.tile, L.shape);
      ctx.clip();
      ctx.strokeStyle = col;
      ctx.lineCap = "round";
      // Midrib, tapering.
      for (let i = 0; i < 12; i++) {
        const t0 = i / 12, t1 = (i + 1) / 12;
        ctx.lineWidth = (L.venation === "parallel" ? 3.2 : 5) * (1 - t0 * 0.85) * w;
        ctx.globalAlpha = 0.85;
        polyline(ctx, L.tile, [[0, t0], [0, t1]]);
        ctx.stroke();
      }
      if (L.venation === "pinnate") {
        for (let i = 1; i < L.veins; i++) {
          const t = (i / L.veins) * 0.92;
          for (const s of [-1, 1]) {
            const pts: [number, number][] = [];
            for (let k = 0; k <= 8; k++) {
              const f = k / 8;
              // Side veins curve toward the tip as they near the margin.
              const tt = t + f * L.veinAngle * (0.6 + f * 0.8) * 0.18;
              pts.push([s * f * L.shape(Math.min(1, tt)) * 0.93, Math.min(1, tt)]);
            }
            ctx.lineWidth = 1.3 * w;
            ctx.globalAlpha = 0.16 + 0.12 * rnd();
            polyline(ctx, L.tile, pts);
            ctx.stroke();
          }
        }
      } else {
        for (let i = 1; i < L.veins; i++) {
          const x = (i / L.veins) * 2 - 1;
          const pts: [number, number][] = [];
          for (let k = 0; k <= 24; k++) {
            const t = k / 24;
            pts.push([x * L.shape(t) * 0.94, t]);
          }
          ctx.lineWidth = 1.1 * w;
          ctx.globalAlpha = i % 3 === 0 ? 0.4 : 0.18;
          polyline(ctx, L.tile, pts);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    // Browning: a dry margin, wider toward the tip, with a few scorched spots.
    A.lineJoin = "round";
    for (const [w, a] of [
      [9, 0.12],
      [5, 0.25],
      [2.2, 0.55],
    ]) {
      A.strokeStyle = `rgba(120,92,40,${a * L.brown})`;
      A.lineWidth = w;
      outlinePath(A, L.tile, L.shape);
      A.stroke();
    }
    for (let i = 0; i < 6 * L.brown; i++) {
      const t = 0.55 + rnd() * 0.45;
      const s = rnd() < 0.5 ? -1 : 1;
      const [cx, cy] = px(L.tile, s * L.shape(t), t);
      const r = 4 + rnd() * 10;
      const g = A.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, "rgba(96,70,34,0.85)");
      g.addColorStop(0.6, "rgba(120,96,48,0.35)");
      g.addColorStop(1, "rgba(120,96,48,0)");
      A.fillStyle = g;
      A.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    }
    A.restore();
    // Roughness: the leaf's own gloss, a dull dry margin, glassy beads.
    R.save();
    outlinePath(R, L.tile, L.shape);
    R.clip();
    const rv = Math.round(L.roughness * 255);
    R.fillStyle = `rgb(${rv},${rv},${rv})`;
    R.fillRect(x0, y0, TW, TH);
    R.globalCompositeOperation = "overlay";
    R.globalAlpha = 0.3;
    R.drawImage(noise, x0, y0, TW, TH);
    R.globalCompositeOperation = "source-over";
    R.globalAlpha = 1;
    R.strokeStyle = "rgba(220,220,220,0.6)";
    R.lineWidth = 4;
    outlinePath(R, L.tile, L.shape);
    R.stroke();
    R.restore();
    // Rain beads: domes in the bump map, near-mirror in roughness.
    for (let i = 0; i < L.drops; i++) {
      const t = 0.05 + rnd() * 0.9;
      const x = (rnd() * 2 - 1) * L.shape(t) * 0.85;
      const [cx, cy] = px(L.tile, x, t);
      const r = 1.6 + Math.pow(rnd(), 3) * 5;
      const gb = B.createRadialGradient(cx, cy, 0, cx, cy, r);
      gb.addColorStop(0, "rgba(255,255,255,1)");
      gb.addColorStop(0.7, "rgba(200,200,200,0.6)");
      gb.addColorStop(1, "rgba(128,128,128,0)");
      B.fillStyle = gb;
      B.fillRect(cx - r, cy - r, 2 * r, 2 * r);
      R.fillStyle = "rgb(12,12,12)";
      R.beginPath();
      R.arc(cx, cy, r * 0.85, 0, Math.PI * 2);
      R.fill();
    }
  };

  leafTile({
    tile: Tile.Rubber, shape: OUTLINE[Tile.Rubber], base: "#264622", light: "#34572b", rim: "#4f5a2c", vein: "#9da66a",
    roughness: 0.3, venation: "pinnate", veins: 30, veinAngle: 0.25, drops: 90, brown: 0.5,
  });
  leafTile({
    tile: Tile.YoungRubber, shape: OUTLINE[Tile.YoungRubber], base: "#3a2a1c", light: "#55361f", rim: "#6a4426", vein: "#a8704a",
    roughness: 0.28, venation: "pinnate", veins: 26, veinAngle: 0.25, drops: 50, brown: 0,
  });
  leafTile({
    tile: Tile.Aspidistra, shape: OUTLINE[Tile.Aspidistra], base: "#254822", light: "#335a28", rim: "#5c5a2e", vein: "#3b5a30",
    roughness: 0.36, venation: "parallel", veins: 22, veinAngle: 0, drops: 110, brown: 1,
  });
  leafTile({
    tile: Tile.Pothos, shape: OUTLINE[Tile.Pothos], base: "#2f5226", light: "#3d6229", rim: "#5d6a2c", vein: "#6f8a45",
    roughness: 0.32, venation: "pinnate", veins: 9, veinAngle: 0.9, drops: 60, brown: 0.6,
    // Golden pothos: cream-yellow streaks that follow the side veins.
    extra: (ctx) => {
      ctx.lineCap = "round";
      for (let i = 0; i < 26; i++) {
        const t = 0.1 + rnd() * 0.8;
        const s = rnd() < 0.5 ? -1 : 1;
        const pts: [number, number][] = [];
        const f0 = rnd() * 0.4, f1 = f0 + 0.2 + rnd() * 0.5;
        for (let k = 0; k <= 6; k++) {
          const f = f0 + ((f1 - f0) * k) / 6;
          const tt = Math.min(1, t + f * 0.9 * 0.18 * (0.6 + f * 0.8));
          pts.push([s * f * OUTLINE[Tile.Pothos](tt), tt]);
        }
        ctx.strokeStyle = `rgba(214,196,104,${0.25 + rnd() * 0.45})`;
        ctx.lineWidth = 2 + rnd() * 7;
        polyline(ctx, Tile.Pothos, pts);
        ctx.stroke();
      }
    },
  });
  // The pothos' sinus: a notch at the base where the petiole joins.
  A.save();
  A.globalCompositeOperation = "destination-out";
  polyline(A, Tile.Pothos, [[-0.34, -0.02], [0, 0.17], [0.34, -0.02]]);
  A.closePath();
  A.fill();
  A.restore();
  leafTile({
    tile: Tile.Succulent, shape: OUTLINE[Tile.Succulent], base: "#3d5a37", light: "#4c6a40", rim: "#5d6a43", vein: "#506a46",
    roughness: 0.3, venation: "parallel", veins: 3, veinAngle: 0, drops: 20, brown: 0.4,
    // Haworthia-like white tubercles in bands across the leaf.
    extra: (ctx) => {
      for (let i = 0; i < 160; i++) {
        const t = rnd() * 0.95;
        const x = (rnd() * 2 - 1) * OUTLINE[Tile.Succulent](t) * 0.9;
        const [cx, cy] = px(Tile.Succulent, x, t);
        ctx.fillStyle = `rgba(222,226,206,${0.5 + rnd() * 0.4})`;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 3 + rnd() * 4, 1.5 + rnd() * 1.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  });

  // Fern pinna: transparent outside its own outline (the geometry is a padded
  // diamond), a midvein and fine forked veins, lighter young tissue at the tip.
  {
    const tile = Tile.Pinna;
    const [x0, y0] = tileRect(tile);
    A.clearRect(x0, y0, TW, TH);
    A.save();
    outlinePath(A, tile, pinnaShape);
    A.fillStyle = "#3e5f26";
    A.fill();
    A.clip();
    const g = A.createLinearGradient(0, y0 + TH, 0, y0);
    g.addColorStop(0, "#36552a");
    g.addColorStop(0.7, "#46682c");
    g.addColorStop(1, "#5d7a33");
    A.fillStyle = g;
    A.fillRect(x0, y0, TW, TH);
    A.globalCompositeOperation = "overlay";
    A.globalAlpha = 0.35;
    A.drawImage(noise, x0, y0, TW, TH);
    A.globalCompositeOperation = "source-over";
    A.globalAlpha = 1;
    for (const [ctx, col] of [
      [A, "rgba(150,170,90,0.6)"],
      [B, "rgba(200,200,200,0.8)"],
    ] as [CanvasRenderingContext2D, string][]) {
      ctx.save();
      outlinePath(ctx, tile, pinnaShape);
      ctx.clip();
      ctx.strokeStyle = col;
      ctx.lineWidth = 6;
      polyline(ctx, tile, [[0, 0], [0, 1]]);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.6;
      for (let i = 1; i < 14; i++) {
        const t = i / 14;
        for (const s of [-1, 1]) {
          polyline(ctx, tile, [[0, t], [s * pinnaShape(t) * 0.9, Math.min(1, t + 0.06)]]);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    // Rim: dry, slightly rolled under.
    A.strokeStyle = "rgba(104,96,44,0.6)";
    A.lineWidth = 7;
    outlinePath(A, tile, pinnaShape);
    A.stroke();
    A.restore();
    R.save();
    outlinePath(R, tile, pinnaShape);
    R.fillStyle = "rgb(115,115,115)";
    R.fill();
    R.restore();
    for (let i = 0; i < 12; i++) {
      const t = 0.15 + rnd() * 0.7;
      const [cx, cy] = px(tile, (rnd() * 2 - 1) * pinnaShape(t) * 0.6, t);
      const r = 5 + rnd() * 8;
      const gb = B.createRadialGradient(cx, cy, 0, cx, cy, r);
      gb.addColorStop(0, "rgba(255,255,255,1)");
      gb.addColorStop(1, "rgba(128,128,128,0)");
      B.fillStyle = gb;
      B.fillRect(cx - r, cy - r, 2 * r, 2 * r);
      R.fillStyle = "rgb(14,14,14)";
      R.beginPath();
      R.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
      R.fill();
    }
  }

  // Stems: green streaked bark; woody brown with leaf scars.
  const barkTile = (tile: Tile, a: string, b: string, scar: string, rough: number) => {
    const [x0, y0] = tileRect(tile);
    const g = A.createLinearGradient(x0, 0, x0 + TW, 0);
    g.addColorStop(0, b);
    g.addColorStop(0.5, a);
    g.addColorStop(1, b);
    A.fillStyle = g;
    A.fillRect(x0, y0, TW, TH);
    A.globalCompositeOperation = "overlay";
    A.globalAlpha = 0.4;
    A.drawImage(noise, 0, 0, 16, N, x0, y0, TW, TH);
    A.globalCompositeOperation = "source-over";
    A.globalAlpha = 1;
    for (let i = 0; i < 9; i++) {
      const y = y0 + ((i + rnd() * 0.3) / 9) * TH;
      A.fillStyle = scar;
      A.fillRect(x0, y, TW, 3 + rnd() * 3);
    }
    const rv = Math.round(rough * 255);
    R.fillStyle = `rgb(${rv},${rv},${rv})`;
    R.fillRect(x0, y0, TW, TH);
  };
  barkTile(Tile.Stem, "#4d6b2e", "#2f4a1f", "rgba(110,120,60,0.5)", 0.38);
  barkTile(Tile.Wood, "#5a4a36", "#3a3026", "rgba(40,32,24,0.6)", 0.55);

  const tex = (c: HTMLCanvasElement, color: boolean) => {
    const t = new CanvasTexture(c);
    if (color) t.colorSpace = SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return { map: tex(cA, true), bump: tex(cB, false), rough: tex(cR, false) };
}

// ---- materials --------------------------------------------------------------

const WIND = /* glsl */ `
uniform float swayTime;
attribute vec2 aSway;
// The lane's gusts (noren.ts windGust): a slow breeze, puffs travelling toward -z.
float plantGust(float t, vec3 p) {
  float x = t * 0.31 + p.z * 0.045 + p.x * 0.012;
  float n = 0.5 * sin(x) + 0.3 * sin(x * 2.13 + 1.7) + 0.2 * sin(x * 4.37 + 0.6);
  float g = smoothstep(-0.25, 0.85, n);
  return g * g * (0.75 + 0.25 * sin(t * 1.9 + p.z * 0.3));
}
`;

const TRANSLUCENCY = /* glsl */ `
#define STREET_TRANSMISSION
vec3 leafTransmit = vec3(0.0);
// Light through the leaf: a wrapped diffuse lobe from behind (the normal is
// already flipped toward the eye), stronger when the light is right behind it.
float leafBack(vec3 n, vec3 l, vec3 v) {
  float back = clamp((dot(-n, l) + 0.35) / 1.35, 0.0, 1.0);
  float through = pow(clamp(dot(-v, l), 0.0, 1.0), 6.0);
  return back * (0.6 + 1.4 * through);
}
void RE_Direct_Leaf(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  reflectedLight.directDiffuse += directLight.color * leafTransmit * leafBack(geometryNormal, directLight.direction, geometryViewDir) * RECIPROCAL_PI;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Leaf
#if NUM_RECT_AREA_LIGHTS > 0
void RE_Direct_RectArea_Leaf(const in RectAreaLight rectAreaLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  RE_Direct_RectArea_Physical(rectAreaLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  // The panel as a point: its area, its cosine toward us, front side only.
  vec3 toLight = rectAreaLight.position - geometryPosition;
  float d2 = max(dot(toLight, toLight), 0.09);
  vec3 l = toLight * inversesqrt(d2);
  vec3 pn = cross(rectAreaLight.halfWidth, rectAreaLight.halfHeight);
  float area = 4.0 * length(pn);
  float facing = max(dot(normalize(pn), l), 0.0);
  reflectedLight.directDiffuse += rectAreaLight.color * leafTransmit * (area * facing / d2) * leafBack(geometryNormal, l, geometryViewDir) * RECIPROCAL_PI;
}
#undef RE_Direct_RectArea
#define RE_Direct_RectArea RE_Direct_RectArea_Leaf
#endif
`;

// The same through the leaf for the bounce light: what arrives at its back
// face, from the probe volume (probes.ts, installed after this material is
// built, so its functions exist by the time this chunk compiles) or, without
// traced light, from the reflection capture's irradiance and the sky fill. For light from the whole
// back hemisphere, leafBack averages to about 0.75 (the wrap integrates to
// one; the narrow through-lobe adds a little).
const TRANSLUCENCY_INDIRECT = /* glsl */ `
{
  vec3 backE = vec3(0.0);
  #ifdef PROBE_FIELD
  if (probeOn > 0.5) {
    backE = probeIrradiance(vProbePos, inverseTransformDirection(-geometryNormal, viewMatrix)) * probeGain;
  } else
  #endif
  {
    #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
    backE = getIBLIrradiance(-geometryNormal);
    #endif
  }
  // The flat sky fill, where it stands in for the traced light (zero once
  // the probes have light).
  #if NUM_HEMI_LIGHTS > 0
  for (int i = 0; i < NUM_HEMI_LIGHTS; i++) backE += getHemisphereLightIrradiance(hemisphereLights[i], -geometryNormal);
  #endif
  reflectedLight.indirectDiffuse += backE * leafTransmit * (0.75 * RECIPROCAL_PI);
}
`;

let foliageMat: MeshStandardMaterial | null = null;

function foliageMaterial(): MeshStandardMaterial {
  if (foliageMat) return foliageMat;
  atlas ??= makeAtlas();
  const m = new MeshStandardMaterial({
    map: atlas.map,
    bumpMap: atlas.bump,
    bumpScale: 0.6,
    roughnessMap: atlas.rough,
    roughness: 1,
    metalness: 0,
    vertexColors: true,
    side: DoubleSide,
    alphaTest: 0.5,
    alphaToCoverage: true,
  });
  m.name = "plantFoliage";
  m.onBeforeCompile = (shader) => {
    shader.uniforms.swayTime = wind;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${WIND}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        {
          // aSway.x: metres of lever above the anchor; aSway.y: the leaf's phase.
          float lever = aSway.x, ph = aSway.y;
          vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
          float g = plantGust(swayTime, wp);
          vec3 lean = vec3(0.35, 0.0, -0.94) * (g * 0.06 + 0.008 * sin(swayTime * 1.3 + ph * 6.3));
          float flutter = sin(swayTime * (4.0 + 2.0 * fract(ph * 3.7)) + ph * 40.0) * (0.004 + 0.02 * g);
          // A raindrop hits each leaf every few seconds: a sharp dip, a damped bounce.
          float h = fract(swayTime * (0.21 + 0.1 * fract(ph * 5.3)) + ph * 7.1);
          float hit = exp(-h * 28.0) * cos(h * 150.0) * 0.025;
          transformed += (lean + vec3(flutter * 0.5, flutter - hit, flutter * 0.3)) * lever;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <lights_physical_pars_fragment>", `#include <lights_physical_pars_fragment>\n${TRANSLUCENCY}`)
      .replace(
        "#include <alphatest_fragment>",
        `#include <alphatest_fragment>
        // Thin blade tissue passes yellow-green light; veins and stems less.
        leafTransmit = pow(max(diffuseColor.rgb, 0.0), vec3(0.85)) * vec3(1.7, 2.1, 0.75);`,
      )
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${TRANSLUCENCY_INDIRECT}`);
  };
  m.customProgramCacheKey = () => "plant-foliage";
  foliageMat = m;
  return m;
}

const POT = /* glsl */ `
varying vec3 vPotP;
varying vec3 vPot;
float potRough = 0.6;
float potHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float potNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(potHash(i), potHash(i + vec3(1, 0, 0)), u.x), mix(potHash(i + vec3(0, 1, 0)), potHash(i + vec3(1, 1, 0)), u.x), u.y),
             mix(mix(potHash(i + vec3(0, 0, 1)), potHash(i + vec3(1, 0, 1)), u.x), mix(potHash(i + vec3(0, 1, 1)), potHash(i + vec3(1, 1, 1)), u.x), u.y), u.z);
}
`;

let potMat: MeshStandardMaterial | null = null;

function potMaterial(): MeshStandardMaterial {
  if (potMat) return potMat;
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  m.name = "plantPots";
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aPot;\nvarying vec3 vPotP;\nvarying vec3 vPot;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPotP = transformed;\nvPot = aPot;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${POT}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          // vPot: x kind (0 terracotta, 1 glaze, 2 plastic, 3 soil, 4 pebbles),
          // y height up the pot 0..1, z angle round it 0..1.
          float k = vPot.x, hf = vPot.y;
          float n1 = potNoise(vPotP * 30.0), n2 = potNoise(vPotP * 110.0 + 5.0);
          vec3 c = diffuseColor.rgb;
          if (k < 0.5) {
            c *= 0.78 + 0.32 * n1 + 0.14 * n2;
            // Salt bloom on the dry upper wall.
            float salt = smoothstep(0.62, 0.8, potNoise(vPotP * 12.0 + 3.0)) * smoothstep(0.35, 0.85, hf);
            c = mix(c, vec3(0.26, 0.24, 0.21), salt * 0.4);
            c *= 0.9 + 0.2 * potNoise(vPotP * 400.0);
            // Water wicked up from the ground, and runs down from the rim.
            float runs = smoothstep(0.55, 0.85, potNoise(vec3(vPot.z * 40.0, hf * 2.5, 0.0)));
            float wet = max(max(1.0 - smoothstep(0.12, 0.38 + 0.2 * n1, hf), runs * 0.8), 0.3);
            c *= mix(1.0, 0.52, wet);
            potRough = mix(0.88, 0.32, wet);
          } else if (k < 1.5) {
            c *= 0.88 + 0.22 * n1;
            // Glaze pools darker low down; the foot is bare stoneware.
            c *= mix(0.75, 1.0, smoothstep(0.1, 0.5, hf));
            float foot = 1.0 - smoothstep(0.05, 0.07, hf);
            c = mix(c, vec3(0.16, 0.13, 0.1), foot);
            potRough = mix(0.2 + 0.1 * n2, 0.8, foot);
          } else if (k < 2.5) {
            c *= 0.9 + 0.2 * n2;
            float dust = smoothstep(0.55, 0.8, n1) * 0.6;
            c = mix(c, vec3(0.12, 0.11, 0.1), dust);
            potRough = mix(0.3, 0.6, dust);
          } else if (k < 3.5) {
            float grit = n2 * n1;
            c *= 0.45 + 1.2 * grit;
            float pool = smoothstep(0.62, 0.75, potNoise(vPotP * 18.0));
            c *= mix(1.0, 0.7, pool);
            potRough = mix(0.75, 0.12, pool);
          } else {
            // Pebbles: Voronoi cells across the top.
            vec2 p = vPotP.xz * 75.0 + vec2(potNoise(vPotP * 40.0), potNoise(vPotP * 40.0 + 9.0)) * 1.2;
            vec2 ip = floor(p);
            float d1 = 9.0, d2 = 9.0, id = 0.0;
            for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
              vec2 cell = ip + vec2(float(i), float(j));
              vec2 o = vec2(potHash(vec3(cell, 1.0)), potHash(vec3(cell, 2.0)));
              float d = length(p - cell - o);
              if (d < d1) { d2 = d1; d1 = d; id = potHash(vec3(cell, 3.0)); }
              else if (d < d2) d2 = d;
            }
            float gap = smoothstep(0.04, 0.22, d2 - d1);
            float dome = sqrt(max(0.0, 1.0 - d1 * d1 * 1.6));
            vec3 stone = mix(vec3(0.44, 0.42, 0.38), vec3(0.1, 0.095, 0.09), id * id) * (0.45 + 0.55 * dome) * (0.8 + 0.4 * n2);
            c = mix(vec3(0.05, 0.04, 0.03), stone, gap);
            potRough = mix(0.6, 0.15, gap * dome);
          }
          diffuseColor.rgb = c;
        }`,
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = potRough;");
  };
  m.customProgramCacheKey = () => "plant-pots";
  potMat = m;
  return m;
}

// ---- geometry --------------------------------------------------------------

const enum Pot {
  Terracotta,
  Glaze,
  Plastic,
  Soil,
  Pebbles,
}

/** A growable float array. */
class Floats {
  data = new Float32Array(4096);
  length = 0;
  push3(a: number, b: number, c: number): void {
    if (this.length + 3 > this.data.length) this.grow();
    const d = this.data, n = this.length;
    d[n] = a;
    d[n + 1] = b;
    d[n + 2] = c;
    this.length = n + 3;
  }
  push2(a: number, b: number): void {
    if (this.length + 2 > this.data.length) this.grow();
    this.data[this.length] = a;
    this.data[this.length + 1] = b;
    this.length += 2;
  }
  private grow(): void {
    const d = new Float32Array(this.data.length * 2);
    d.set(this.data);
    this.data = d;
  }
  array(): Float32Array {
    return this.data.slice(0, this.length);
  }
}

/** Growing vertex arrays with a current placement transform. */
class Buf {
  readonly pos = new Floats();
  readonly nor = new Floats();
  readonly uv = new Floats();
  readonly col = new Floats();
  readonly ext = new Floats();
  idx: number[] = [];
  readonly m = new Matrix4();
  readonly nm = new Matrix3();
  scale = 1;
  private n = 0;
  private readonly t = new Vector3();
  private readonly s = new Vector3();

  constructor(private readonly extSize: 2 | 3) {}

  place(x: number, y: number, z: number, scale: number, ry: number): void {
    this.m.makeRotationY(ry).scale(this.s.set(scale, scale, scale)).setPosition(x, y, z);
    this.nm.getNormalMatrix(this.m);
    this.scale = scale;
  }
  get count(): number {
    return this.n;
  }
  vert(p: Vector3, n: Vector3 | null, u: number, v: number, c: Color, e0: number, e1: number, e2 = 0): number {
    const t = this.t.copy(p).applyMatrix4(this.m);
    this.pos.push3(t.x, t.y, t.z);
    if (n) {
      t.copy(n).applyMatrix3(this.nm).normalize();
      this.nor.push3(t.x, t.y, t.z);
    }
    this.uv.push2(u, v);
    this.col.push3(c.r, c.g, c.b);
    if (this.extSize === 3) this.ext.push3(e0, e1, e2);
    else this.ext.push2(e0, e1);
    return this.n++;
  }
  /** Area-weighted vertex normals from the triangles (three's
   * computeVertexNormals, on raw arrays: several times faster). */
  private smoothNormals(): Float32Array {
    const p = this.pos.data, idx = this.idx, n = new Float32Array(this.n * 3);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      n[a] += nx; n[a + 1] += ny; n[a + 2] += nz;
      n[b] += nx; n[b + 1] += ny; n[b + 2] += nz;
      n[c] += nx; n[c + 1] += ny; n[c + 2] += nz;
    }
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
    }
    return n;
  }
  geometry(extName: string, normals: boolean): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos.array(), 3));
    g.setAttribute("uv", new Float32BufferAttribute(this.uv.array(), 2));
    g.setAttribute("color", new Float32BufferAttribute(this.col.array(), 3));
    g.setAttribute(extName, new Float32BufferAttribute(this.ext.array(), this.extSize));
    g.setIndex(this.idx);
    g.setAttribute("normal", new Float32BufferAttribute(normals ? this.nor.array() : this.smoothNormals(), 3));
    g.computeBoundingSphere();
    return g;
  }
}

interface BladeOpts {
  tile: Tile;
  base: Vector3;
  /** Initial direction of the blade (from the petiole). */
  dir: Vector3;
  /** Roughly the blade's upper side at the base. */
  up?: Vector3;
  length: number;
  width: number;
  /** Gravity bend, radians per metre at the tip. */
  droop: number;
  /** Lift of the margins (fold along the midrib), as a slope; negative arches the blade. */
  fold: number;
  /** Margins rolling down, fraction of width. */
  curl?: number;
  /** Tip curl (fern crozier), radians over the blade. */
  roll?: number;
  /** Twist about the midrib over the blade, radians. */
  twist?: number;
  nT: number;
  nU: number;
  tint: Color;
  /** Sway lever at the base, metres. */
  lever: number;
  phase: number;
  /** Envelope used for geometry (defaults to the tile's outline). */
  shape?: (t: number) => number;
}

interface Frames {
  P: Vector3[];
  T: Vector3[];
  S: Vector3[];
  N: Vector3[];
}

/** A centreline from `base` along `dir` that gravity bends down, more toward
 * the tip; `roll` coils the last 40% about the side axis (a fiddlehead) and
 * `twist` turns the blade about its midrib. Frames: point, tangent, side,
 * upper-side normal. */
function centreline(base: Vector3, dir: Vector3, up: Vector3, length: number, nT: number, droop: number, roll = 0, twist = 0): Frames {
  const P: Vector3[] = [], T: Vector3[] = [], S: Vector3[] = [], N: Vector3[] = [];
  const tan = dir.clone().normalize();
  const s = new Vector3().crossVectors(tan, up);
  if (s.lengthSq() < 1e-6) s.set(1, 0, 0);
  s.normalize();
  const p = base.clone();
  const ds = length / nT;
  const down = new Vector3(0, -1, 0);
  const g = new Vector3();
  for (let i = 0; i <= nT; i++) {
    const t = i / nT;
    P.push(p.clone());
    T.push(tan.clone());
    S.push(s.clone());
    N.push(new Vector3().crossVectors(s, tan).normalize());
    g.copy(down).addScaledVector(tan, -down.dot(tan));
    tan.addScaledVector(g, droop * ds * (0.25 + 1.5 * t));
    if (roll && t > 0.6) tan.applyAxisAngle(s, (-roll / nT) * 2.5 * ((t - 0.6) / 0.4));
    if (twist) s.applyAxisAngle(tan, twist / nT);
    tan.normalize();
    s.addScaledVector(tan, -s.dot(tan)).normalize();
    p.addScaledVector(T[i], ds * 0.5).addScaledVector(tan, ds * 0.5);
  }
  return { P, T, S, N };
}

/** A leaf blade: a grid laid out by the outline across a bent centreline,
 * folded up along the midrib and rolled down at the margins. */
function blade(b: Buf, o: BladeOpts): void {
  const shape = o.shape ?? OUTLINE[o.tile];
  const { P, S, N } = centreline(o.base, o.dir, o.up ?? UP, o.length, o.nT, o.droop, o.roll, o.twist);
  const first = b.count;
  const v = new Vector3();
  for (let i = 0; i <= o.nT; i++) {
    const t = i / o.nT;
    const w = o.width * shape(t);
    for (let j = 0; j <= o.nU; j++) {
      const x = -1 + (2 * j) / o.nU;
      const lift = o.fold * Math.abs(x) * w - (o.curl ?? 0) * Math.pow(Math.abs(x), 4) * w;
      v.copy(P[i]).addScaledVector(S[i], x * w).addScaledVector(N[i], lift);
      const [u, vv] = tileUV(o.tile, x * shape(t), t);
      b.vert(v, null, u, vv, o.tint, (o.lever + t * t * o.length * 1.4) * b.scale, o.phase);
    }
  }
  const row = o.nU + 1;
  for (let i = 0; i < o.nT; i++)
    for (let j = 0; j < o.nU; j++) {
      const a = first + i * row + j, c = a + row;
      b.idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
}

/** A tapered tube along points (stems, petioles, rachises): `sides` around. */
function tube(b: Buf, pts: Vector3[], r0: number, r1: number, tile: Tile, tint: Color, lever0: number, lever1: number, phase: number, sides = 4): void {
  const first = b.count;
  const n = pts.length;
  let side = new Vector3(1, 0, 0);
  const v = new Vector3(), t = new Vector3(), bi = new Vector3();
  for (let i = 0; i < n; i++) {
    t.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
    if (i === 0) {
      side = new Vector3().crossVectors(t, Math.abs(t.y) > 0.9 ? new Vector3(1, 0, 0) : UP).normalize();
    }
    side.addScaledVector(t, -side.dot(t)).normalize();
    bi.crossVectors(t, side);
    const f = i / (n - 1);
    const r = r0 + (r1 - r0) * f;
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      v.copy(pts[i]).addScaledVector(side, Math.cos(a) * r).addScaledVector(bi, Math.sin(a) * r);
      const [u, vv] = tileUV(tile, -1 + (2 * k) / sides, f);
      b.vert(v, null, u, vv, tint, (lever0 + (lever1 - lever0) * f * f) * b.scale, phase);
    }
  }
  const row = sides + 1;
  for (let i = 0; i < n - 1; i++)
    for (let k = 0; k < sides; k++) {
      const a = first + i * row + k, c = a + row;
      b.idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
}

/** A fern pinna: a kite of seven vertices, its vein folded down a little so
 * the halves rise in a shallow V, the tip dipping. */
const PINNA: [number, number, number][] = [
  [0, 0, 0],
  [-PINNA_W1, PINNA_T1, 0.04],
  [-1, PINNA_T2, 0.05],
  [PINNA_W1, PINNA_T1, 0.04],
  [1, PINNA_T2, 0.05],
  [0, PINNA_T2, -0.02],
  [0, 1, -0.12],
];
const PINNA_UV = PINNA.map(([x, t]) => [Tile.Pinna, x, t]).map(([tile, x, t]) => tileUV(tile as Tile, x, t));
const PINNA_TRIS = [0, 5, 1, 1, 5, 2, 2, 5, 6, 0, 3, 5, 3, 4, 5, 4, 6, 5];
const ps = new Vector3(), pn = new Vector3(), pv = new Vector3();
function pinna(b: Buf, base: Vector3, dir: Vector3, n: Vector3, len: number, wid: number, tint: Color, lever: number, phase: number): void {
  ps.crossVectors(dir, n).normalize();
  pn.crossVectors(ps, dir).normalize();
  const first = b.count;
  for (let k = 0; k < 7; k++) {
    const [x, t, lift] = PINNA[k];
    pv.copy(base).addScaledVector(dir, len * t).addScaledVector(ps, x * wid).addScaledVector(pn, lift * len);
    b.vert(pv, null, PINNA_UV[k][0], PINNA_UV[k][1], tint, (lever + t * len * 0.5) * b.scale, phase);
  }
  for (const k of PINNA_TRIS) b.idx.push(first + k);
}

/** A revolved pot wall from a (radius, height) profile with smooth normals. */
function lathe(b: Buf, profile: [number, number][], kind: Pot, color: Color, segs: number, hMax: number): void {
  const first = b.count;
  const n = profile.length;
  const pn = profile.map((_, i) => {
    const a = profile[Math.max(0, i - 1)], c = profile[Math.min(n - 1, i + 1)];
    const dr = c[0] - a[0], dy = c[1] - a[1];
    const l = Math.hypot(dr, dy) || 1;
    return [dy / l, -dr / l];
  });
  const p = new Vector3(), nv = new Vector3();
  for (let i = 0; i < n; i++) {
    const [r, y] = profile[i];
    for (let k = 0; k <= segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      p.set(r * ca, y, r * sa);
      nv.set(pn[i][0] * ca, pn[i][1], pn[i][0] * sa);
      b.vert(p, nv, 0, 0, color, kind, y / hMax, k / segs);
    }
  }
  const row = segs + 1;
  for (let i = 0; i < n - 1; i++)
    for (let k = 0; k < segs; k++) {
      const a = first + i * row + k, c = a + row;
      b.idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
}

/** A flat disc (soil, pebbles), facing up. */
function disc(b: Buf, r: number, y: number, kind: Pot, color: Color, segs: number): void {
  const first = b.count;
  const up = UP;
  b.vert(new Vector3(0, y, 0), up, 0, 0, color, kind, 1, 0);
  for (let k = 0; k <= segs; k++) {
    const a = (k / segs) * Math.PI * 2;
    b.vert(new Vector3(r * Math.cos(a), y, r * Math.sin(a)), up, 0, 0, color, kind, 1, k / segs);
  }
  for (let k = 0; k < segs; k++) b.idx.push(first, first + 2 + k, first + 1 + k);
}

/** Pot profiles, scaled to radius R and height H: outer wall up, rim, inner wall down. */
function potProfile(style: "terracotta" | "bulb" | "nursery" | "cylinder", R: number, H: number): [number, number][] {
  switch (style) {
    case "terracotta":
      return [[R * 0.7, 0], [R * 0.72, 0.01 * H], [R * 0.93, H * 0.78], [R * 1.04, H * 0.79], [R * 1.06, H * 0.82], [R * 1.06, H * 0.98], [R * 1.02, H], [R * 0.96, H], [R * 0.92, H * 0.9]];
    case "bulb":
      return [[R * 0.6, 0], [R * 0.62, 0.02 * H], [R * 0.9, H * 0.25], [R * 1.0, H * 0.55], [R * 0.95, H * 0.85], [R * 0.86, H * 0.95], [R * 0.88, H], [R * 0.82, H], [R * 0.8, H * 0.9]];
    case "nursery":
      return [[R * 0.74, 0], [R * 0.76, 0.01 * H], [R * 0.96, H * 0.9], [R * 1.03, H * 0.91], [R * 1.04, H], [R * 0.98, H], [R * 0.95, H * 0.9]];
    case "cylinder":
      return [[R * 0.86, 0], [R * 0.9, 0.02 * H], [R * 0.98, H * 0.92], [R, H], [R * 0.9, H], [R * 0.86, H * 0.9]];
  }
}

const fP = new Vector3(), fT = new Vector3(), fS = new Vector3(), fN = new Vector3(), fD = new Vector3();

export type Broadleaf = "rubber" | "aspidistra" | "pothos";

const tintOf = (rng: Rng, base: Color, spread: number, yellow = 0) =>
  new Color(
    base.r * (1 - spread / 2 + rng() * spread) * (1 + yellow * 0.3),
    base.g * (1 - spread / 2 + rng() * spread) * (1 + yellow * 0.1),
    base.b * (1 - spread / 2 + rng() * spread) * (1 - yellow * 0.3),
  );
const WHITE = new Color(1, 1, 1);

/** The plants of one spot: two meshes once built. Positions are in the
 * caller's group space, as for the scanned models they replace. */
export class PlantBatch {
  private readonly leaves = new Buf(2);
  private readonly pots = new Buf(3);
  private readonly rng: Rng;
  private readonly t0 = performance.now();

  constructor(seed: number) {
    this.rng = mulberry(seed * 2654435761);
    foliageMaterial();
    potMaterial();
  }

  /** A Boston-type fern sitting in a box: crown at (x, y, z). At scale 1 its
   * fronds reach about 0.5 m from the crown. */
  fern(x: number, y: number, z: number, scale: number, ry: number): void {
    const b = this.leaves, rng = this.rng;
    b.place(x, y, z, scale, ry);
    const fronds = 18 + Math.floor(rng() * 6);
    const az0 = rng() * Math.PI * 2;
    for (let f = 0; f < fronds; f++) {
      const young = f < 2;
      const az = az0 + f * GOLDEN + (rng() - 0.5) * 0.3;
      const elev = young ? 1.35 + rng() * 0.15 : 0.9 + rng() * 0.5;
      const dir = new Vector3(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev));
      const len = young ? 0.2 + rng() * 0.08 : 0.52 + rng() * 0.3;
      const nT = young ? 8 : 14;
      const tint = tintOf(rng, young ? new Color(1.1, 1.18, 0.82) : WHITE, 0.2, rng() * (1 - elev) * 0.6);
      const phase = rng();
      const frame = centreline(
        new Vector3(Math.cos(az) * 0.02, 0, Math.sin(az) * 0.02), dir, UP, len, nT,
        young ? 1 : 1.5 + rng() * 1.3, young ? 5.5 : 0.8 + rng() * 0.8, (rng() - 0.5) * 0.6,
      );
      tube(b, frame.P, 0.0035, 0.0012, Tile.Stem, tint, 0, len * len * 1.4, phase, 3);
      // Alternating pinnae, short at the base, longest a third along, tapering.
      // Small ferns get fewer, relatively larger pinnae: the same look for fewer triangles.
      const pairs = young ? 9 : Math.round(12 + 8 * Math.min(1, scale / 0.5));
      const pmax = len * (young ? 0.12 : 0.16);
      for (let k = 1; k < pairs * 2; k++) {
        const t = 0.06 + (k / (pairs * 2)) * 0.92;
        const side = k % 2 ? 1 : -1;
        const fi = t * nT;
        const i0 = Math.min(nT - 1, Math.floor(fi)), a = fi - i0;
        const P = fP.lerpVectors(frame.P[i0], frame.P[i0 + 1], a);
        const T = fT.lerpVectors(frame.T[i0], frame.T[i0 + 1], a).normalize();
        const S = fS.lerpVectors(frame.S[i0], frame.S[i0 + 1], a).normalize();
        const N = fN.lerpVectors(frame.N[i0], frame.N[i0 + 1], a).normalize();
        const profile = (0.35 + 0.65 * smooth(0, 0.3, t)) * Math.pow(1 - t, 0.55);
        const L = pmax * profile * (0.9 + rng() * 0.2);
        if (L < 0.004) continue;
        // Pinnae sweep forward ~60 degrees from the rachis and rise a little.
        const dirP = fD.copy(S).multiplyScalar(side * 0.82).addScaledVector(T, 0.5).addScaledVector(N, 0.18).normalize();
        pinna(b, P, dirP, N, L, L * 0.2, tint, len * t * t * 1.4, phase);
      }
    }
  }

  /** A broadleaf plant in its own pot, standing on the ground at (x, y, z). At
   * scale 1 the pot is ~0.47 m across and the plant ~0.85 m tall. */
  potted(kind: Broadleaf, x: number, y: number, z: number, scale: number, ry: number): void {
    const rng = this.rng;
    const R = 0.22, H = 0.33;
    const p = this.pots;
    p.place(x, y, z, scale, ry);
    const style = kind === "rubber" ? "bulb" : kind === "aspidistra" ? "terracotta" : "nursery";
    const potKind = style === "terracotta" ? Pot.Terracotta : style === "bulb" ? Pot.Glaze : Pot.Plastic;
    const potColor = style === "terracotta" ? new Color("#9a5636") : style === "bulb" ? new Color(rng() < 0.5 ? "#2c3d5c" : "#5a3a26") : new Color("#191919");
    lathe(p, potProfile(style, R, H), potKind, potColor, 28, H);
    const soilY = H * 0.9;
    disc(p, R * (style === "bulb" ? 0.8 : 0.94), soilY, Pot.Soil, new Color("#3a2a1e"), 28);

    const b = this.leaves;
    b.place(x, y, z, scale, ry);
    if (kind === "rubber") this.rubber(soilY, R);
    else if (kind === "aspidistra") this.aspidistra(soilY, R);
    else this.pothos(soilY, R);
  }

  private rubber(soilY: number, R: number): void {
    const b = this.leaves, rng = this.rng;
    const stems = 2 + Math.floor(rng() * 2);
    for (let s = 0; s < stems; s++) {
      const a = rng() * Math.PI * 2;
      const height = 0.3 + rng() * 0.18 + (s === 0 ? 0.14 : 0);
      const lean = new Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.12 + rng() * 0.1);
      const base = new Vector3(Math.cos(a) * R * 0.25, soilY, Math.sin(a) * R * 0.25);
      const pts: Vector3[] = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        pts.push(base.clone().add(new Vector3(lean.x * t * t, height * t, lean.z * t * t)));
      }
      const stemPhase = rng();
      tube(b, pts, 0.011, 0.006, Tile.Wood, WHITE, 0, height * 0.25, stemPhase, 5);
      const nodes = 10 + Math.floor(rng() * 4);
      const az0 = rng() * Math.PI * 2;
      for (let n = 0; n < nodes; n++) {
        const t = 0.12 + (n / (nodes - 1)) * 0.88;
        const fi = t * 8, i0 = Math.min(7, Math.floor(fi));
        const at = pts[i0].clone().lerp(pts[i0 + 1], fi - i0);
        const az = az0 + n * GOLDEN;
        const top = n === nodes - 1;
        // Younger leaves near the tip stand up; older ones spread and droop.
        const age = 1 - n / nodes;
        const elev = top ? 1.3 : 0.15 + (1 - age) * 0.9 + (rng() - 0.5) * 0.2;
        const out = new Vector3(Math.cos(az), 0, Math.sin(az));
        const petDir = out.clone().multiplyScalar(Math.cos(elev + 0.3)).add(new Vector3(0, Math.sin(elev + 0.3), 0)).normalize();
        const petLen = top ? 0.015 : 0.035 + rng() * 0.02;
        const petEnd = at.clone().addScaledVector(petDir, petLen);
        const phase = rng();
        tube(b, [at, at.clone().lerp(petEnd, 0.5).add(new Vector3(0, 0.004, 0)), petEnd], 0.004, 0.003, Tile.Stem, WHITE, height * t * 0.25, height * t * 0.25 + 0.02, phase, 3);
        const size = top ? 0.45 : 0.8 + age * 0.3 + rng() * 0.15;
        const bladeDir = out.clone().multiplyScalar(Math.cos(elev)).add(new Vector3(0, Math.sin(elev), 0));
        const yellow = n === 0 && rng() < 0.4 ? 1 : 0;
        blade(b, {
          tile: top ? Tile.YoungRubber : Tile.Rubber, base: petEnd, dir: bladeDir, length: 0.29 * size, width: 0.09 * size,
          droop: 1.2 + age * 1.8, fold: top ? 0.5 : 0.12, curl: 0.1, twist: (rng() - 0.5) * 0.5,
          nT: 9, nU: 6, tint: tintOf(rng, WHITE, 0.16, yellow), lever: height * t * 0.25 + 0.02, phase,
        });
      }
      // The red sheath over the growing tip.
      const tip = pts[8];
      tube(b, [tip, tip.clone().add(new Vector3(0.003, 0.035, 0))], 0.0055, 0.001, Tile.YoungRubber, new Color(1.25, 0.7, 0.6), height * 0.25, height * 0.25 + 0.03, stemPhase, 5);
    }
  }

  private aspidistra(soilY: number, R: number): void {
    const b = this.leaves, rng = this.rng;
    const count = 15 + Math.floor(rng() * 6);
    const az0 = rng() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const az = az0 + i * GOLDEN + (rng() - 0.5) * 0.4;
      const out = new Vector3(Math.cos(az), 0, Math.sin(az));
      const r0 = R * (0.1 + rng() * 0.4);
      const base = new Vector3(out.x * r0, soilY, out.z * r0);
      // Long upright petioles, splaying out from the rhizome.
      const splay = 0.15 + rng() * 0.3;
      const petLen = 0.08 + rng() * 0.1;
      const petDir = out.clone().multiplyScalar(Math.sin(splay)).add(new Vector3(0, Math.cos(splay), 0));
      const petEnd = base.clone().addScaledVector(petDir, petLen);
      const phase = rng();
      tube(b, [base, base.clone().lerp(petEnd, 0.5), petEnd], 0.004, 0.003, Tile.Stem, WHITE, 0, petLen * 0.3, phase, 3);
      const elev = 0.5 + rng() * 0.6;
      const dir = out.clone().multiplyScalar(Math.cos(elev)).add(new Vector3(0, Math.sin(elev), 0));
      const size = 0.8 + rng() * 0.4;
      const old = rng() < 0.2;
      blade(b, {
        tile: Tile.Aspidistra, base: petEnd, dir, length: 0.46 * size, width: 0.055 * size,
        droop: 3 + rng() * 2 + (old ? 1.5 : 0), fold: 0.22, curl: 0.05, twist: (rng() - 0.5) * 1.2,
        nT: 12, nU: 4, tint: tintOf(rng, WHITE, 0.18, old ? 0.8 : 0), lever: petLen * 0.3, phase,
      });
    }
  }

  private pothos(soilY: number, R: number): void {
    const b = this.leaves, rng = this.rng;
    const vines = 8 + Math.floor(rng() * 3);
    const az0 = rng() * Math.PI * 2;
    for (let v = 0; v < vines; v++) {
      const az = az0 + v * GOLDEN * 2.0 + (rng() - 0.5) * 0.5;
      const out = new Vector3(Math.cos(az), 0, Math.sin(az));
      const trailing = v >= 4;
      const pts: Vector3[] = [];
      const seg = 12;
      const reach = 0.3 + rng() * 0.05;
      const hang = 0.1 + (v % 3) * 0.08 + rng() * 0.06;
      const rise = 0.18 + v * 0.06 + rng() * 0.08;
      for (let i = 0; i <= seg; i++) {
        const t = i / seg;
        let r: number, y: number;
        if (trailing) {
          // Up out of the soil, over the rim, then down the pot's side, close to it.
          const a = Math.min(1, t / reach), d = Math.max(0, (t - reach) / (1 - reach));
          r = R * (0.3 + 0.8 * Math.sin(a * Math.PI * 0.5)) + d * 0.025;
          y = soilY + Math.sin(a * Math.PI) * 0.05 + (a >= 1 ? 0.012 : 0) - d * (0.04 + hang);
        } else {
          r = R * 0.15 + t * R * 0.55;
          y = soilY + t * rise;
        }
        const wob = Math.sin(t * 7 + v) * 0.1;
        pts.push(new Vector3(Math.cos(az + wob) * r, y, Math.sin(az + wob) * r));
      }
      const phase = rng();
      tube(b, pts, 0.004, 0.003, Tile.Stem, WHITE, 0, trailing ? 0.12 : 0.08, phase, 3);
      const leaves = trailing ? 9 : 7;
      for (let k = 0; k < leaves; k++) {
        const t = 0.15 + (k / leaves) * 0.85;
        const fi = t * seg, i0 = Math.min(seg - 1, Math.floor(fi));
        const at = pts[i0].clone().lerp(pts[i0 + 1], fi - i0);
        const side = k % 2 ? 1 : -1;
        const tangent = pts[i0 + 1].clone().sub(pts[i0]).normalize();
        const lateral = new Vector3().crossVectors(tangent, UP).normalize().multiplyScalar(side);
        // Petioles hold the blade out and up, toward the light.
        const petDir = lateral.clone().addScaledVector(out, 0.6).add(new Vector3(0, 0.9, 0)).normalize();
        const petLen = 0.04 + rng() * 0.03;
        const petEnd = at.clone().addScaledVector(petDir, petLen);
        tube(b, [at, petEnd], 0.0025, 0.002, Tile.Stem, WHITE, t * 0.1, t * 0.1 + 0.02, phase, 3);
        const size = (trailing ? 0.75 + (1 - t) * 0.3 : 1.0) * (0.85 + rng() * 0.3);
        const elev = 0.1 + rng() * 0.5;
        const dir = lateral.clone().addScaledVector(out, 1).normalize().multiplyScalar(Math.cos(elev)).add(new Vector3(0, Math.sin(elev), 0));
        blade(b, {
          tile: Tile.Pothos, base: petEnd.clone().addScaledVector(dir, -0.02 * size), dir, length: 0.17 * size, width: 0.068 * size,
          droop: 2.5, fold: 0.18, curl: 0.04, twist: (rng() - 0.5) * 0.6,
          nT: 8, nU: 6, tint: tintOf(rng, WHITE, 0.15), lever: t * 0.1 + 0.02, phase: rng(),
        });
      }
    }
  }

  /** A small succulent in a little pot on the ground (pot ~0.17 m across at scale 1). */
  succulent(x: number, y: number, z: number, scale: number, ry: number): void {
    const rng = this.rng;
    const R = 0.082, H = 0.155;
    const p = this.pots;
    p.place(x, y, z, scale, ry);
    const white = rng() < 0.6;
    lathe(p, potProfile(white ? "cylinder" : "terracotta", R, H), white ? Pot.Glaze : Pot.Terracotta, new Color(white ? "#cfcac0" : "#a35c3a"), 20, H);
    const topY = H * 0.88;
    disc(p, R * 0.9, topY, Pot.Pebbles, WHITE, 20);

    const b = this.leaves;
    b.place(x, y, z, scale, ry);
    const count = 16 + Math.floor(rng() * 8);
    const az0 = rng() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const f = i / count;
      const az = az0 + i * GOLDEN;
      // Inner leaves upright and small, outer ones spreading.
      const elev = 1.35 - f * 0.9;
      const out = new Vector3(Math.cos(az), 0, Math.sin(az));
      const dir = out.clone().multiplyScalar(Math.cos(elev)).add(new Vector3(0, Math.sin(elev), 0));
      const size = 0.55 + f * 0.6;
      blade(b, {
        tile: Tile.Succulent, base: new Vector3(out.x * 0.006, topY, out.z * 0.006), dir, length: 0.1 * size, width: 0.02 * size,
        droop: 1.5, fold: 0.9, curl: 0, twist: 0, nT: 3, nU: 2, tint: tintOf(rng, WHITE, 0.12, f > 0.9 ? 0.6 : 0), lever: 0, phase: rng(),
      });
    }
  }

  /** The foliage and pot meshes for this batch, casting and taking shadows. */
  build(): Mesh[] {
    const out: Mesh[] = [];
    if (this.leaves.count) out.push(new Mesh(this.leaves.geometry("aSway", false), foliageMaterial()));
    if (this.pots.count) out.push(new Mesh(this.pots.geometry("aPot", true), potMaterial()));
    for (const m of out) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.name = m.material === foliageMat ? "plantFoliage" : "plantPots";
    }
    performance.measure("walk:plants", { start: this.t0, end: performance.now() });
    return out;
  }
}
