import {
  Matrix3,
  Matrix4,
  PerspectiveCamera,
  Quaternion,
  Vector3,
  type BufferGeometry,
} from "three";
import type { ModeId, Phosphor } from "../content.svelte";
import type { GlyphMatrix } from "../glyph-matrix.svelte";
import { buildDensityAtlas, CELL_HEIGHT, CELL_WIDTH } from "../glyphs.svelte";
import type { SceneView } from "../scene-view.svelte";
import type { WorldRect } from "../stations";
import { WORLD_GRAPHS, type GraphVariant } from "../world/control-flow-graph";
import {
  buildWorldGraph,
  type BuiltWorldGraph,
  WORLD_ROOT_OFFSET_Y,
  WORLD_ROOT_SCALE,
} from "../world/graph-geometry";
import {
  baseDistanceForRect,
  cameraPositionFor,
  clampZoomDistance,
  lookHeightForMode,
  SPIN_RATE,
  stepEase,
  WORLD_CAMERA_SPEC,
  WORLD_LIGHT_DIR,
} from "../world/stage-math";

/** Live mutable props forwarded from Svelte into the 2D Canvas CRT loop. */
export interface Canvas2DFrameState {
  grid: GlyphMatrix;
  mode: ModeId;
  palette: Phosphor;
  auto: boolean;
  reduced: boolean;
  rotation: number;
  curvature: number;
  glow: number;
  gain: number;
  crt: boolean;
  boot: number;
  worldVisibility: number;
  mosaic: number;
  scan: number;
  worldRect: WorldRect;
}

interface ProjectedTriangle {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  depth: number;
  light: number;
}

const WORLD_SAMPLE_SCALE = 2;

/** Converts normalized `[r, g, b]` tuple scaled by gain into clamped CSS `rgb(...)`. */
function rgbCss(channels: readonly [number, number, number], gain = 1): string {
  const r = Math.max(0, Math.min(255, Math.round(channels[0] * gain * 255)));
  const g = Math.max(0, Math.min(255, Math.round(channels[1] * gain * 255)));
  const b = Math.max(0, Math.min(255, Math.round(channels[2] * gain * 255)));
  return `rgb(${r},${g},${b})`;
}

/** 2D Canvas CRT renderer with software-projected 3D world and GPU-composited phosphor passes. */
export class Canvas2DTerminalRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  private readonly worldCanvas: HTMLCanvasElement;
  private readonly worldCtx: CanvasRenderingContext2D;
  private readonly terminalCanvas: HTMLCanvasElement;
  private readonly terminalCtx: CanvasRenderingContext2D;
  private readonly tintCanvas: HTMLCanvasElement;
  private readonly tintCtx: CanvasRenderingContext2D;
  private readonly bloomCanvas: HTMLCanvasElement;
  private readonly bloomCtx: CanvasRenderingContext2D;
  private readonly densityAtlas: HTMLCanvasElement;

  private readonly camera = new PerspectiveCamera(
    WORLD_CAMERA_SPEC.fov,
    2,
    WORLD_CAMERA_SPEC.near,
    WORLD_CAMERA_SPEC.far,
  );
  private readonly cameraPos = new Vector3();
  private readonly rootQuat = new Quaternion();
  private readonly rootScale = new Vector3(WORLD_ROOT_SCALE, WORLD_ROOT_SCALE, WORLD_ROOT_SCALE);
  private readonly rootPos = new Vector3(0, WORLD_ROOT_OFFSET_Y, 0);
  private readonly rootMatrix = new Matrix4();
  private readonly modelMatrix = new Matrix4();
  private readonly mvpMatrix = new Matrix4();
  private readonly normalMatrix = new Matrix3();
  private readonly viewProjMatrix = new Matrix4();
  private readonly packetMatrix = new Matrix4();
  private readonly packetPos = new Vector3();
  private readonly packetQuat = new Quaternion();
  private readonly unitScale = new Vector3(1, 1, 1);
  private readonly yAxis = new Vector3(0, 1, 0);

  private readonly p0 = new Vector3();
  private readonly p1 = new Vector3();
  private readonly p2 = new Vector3();
  private readonly n0 = new Vector3();
  private readonly n1 = new Vector3();
  private readonly n2 = new Vector3();
  private readonly wPos = new Vector3();

  private variant: GraphVariant;
  private builtGraph: BuiltWorldGraph;
  private state: Canvas2DFrameState;

  private zoomTarget = 13.2;
  private baseDistanceValue = 13.2;
  private easedZoom = 13.2;
  private hasZoomed = false;
  private easedVisibility = 0;
  private easedMosaic = 0;
  private groupSpin = 0;
  private packetElapsed = 0;
  private worldScanY = -1;

  private rafId = 0;
  private lastTick = performance.now();
  private disposed = false;

  readonly view: SceneView;

  constructor(canvas: HTMLCanvasElement, initialState: Canvas2DFrameState) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("2D canvas context unavailable");

    this.canvas = canvas;
    this.ctx = ctx;
    this.state = { ...initialState };

    this.worldCanvas = document.createElement("canvas");
    const wCtx = this.worldCanvas.getContext("2d", { willReadFrequently: true });
    this.terminalCanvas = document.createElement("canvas");
    const termCtx = this.terminalCanvas.getContext("2d", { alpha: false });
    this.tintCanvas = document.createElement("canvas");
    const tintCtx = this.tintCanvas.getContext("2d", { alpha: false });
    this.bloomCanvas = document.createElement("canvas");
    const bloomCtx = this.bloomCanvas.getContext("2d", { alpha: false });

    if (!wCtx || !termCtx || !tintCtx || !bloomCtx) {
      throw new Error("Offscreen 2D canvas context allocation failed");
    }

    this.worldCtx = wCtx;
    this.terminalCtx = termCtx;
    this.tintCtx = tintCtx;
    this.bloomCtx = bloomCtx;
    this.densityAtlas = buildDensityAtlas("Terminal, monospace");

    this.variant = WORLD_GRAPHS[initialState.mode];
    this.builtGraph = buildWorldGraph(this.variant);
    this.baseDistanceValue = baseDistanceForRect(initialState.worldRect.w);
    this.zoomTarget = this.baseDistanceValue;
    this.easedZoom = this.baseDistanceValue;

    this.resizeTargets(initialState.grid.cols, initialState.grid.rows, initialState.worldRect);

    this.view = {
      setPointer: () => {
        // 2D backend keeps crisp hit-testing aligned without shader lens tilt.
      },
      zoom: (direction: number) => {
        this.zoomTarget = clampZoomDistance(this.zoomTarget + direction * WORLD_CAMERA_SPEC.zoomStep);
        this.hasZoomed = true;
      },
      zoomPercent: () => Math.round((this.baseDistanceValue / this.zoomTarget) * 100),
      resetView: () => {
        this.zoomTarget = this.baseDistanceValue;
        this.hasZoomed = false;
      },
      reflow: (cols: number, rows: number, rect: WorldRect) => {
        this.resizeTargets(cols, rows, rect);
      },
      setScan: (y: number) => {
        this.worldScanY = y;
      },
    };

    this.scheduleLoop();
  }

  /** Updates reactive props pushed from Svelte.
   * @param next Canvas2DFrameState latest prop values
   * @returns void
   */
  update(next: Canvas2DFrameState): void {
    const nextVariant = WORLD_GRAPHS[next.mode];
    if (nextVariant !== this.variant) {
      this.variant = nextVariant;
      this.builtGraph.dispose();
      this.builtGraph = buildWorldGraph(nextVariant);
    }
    this.state = { ...next };
  }

  private resizeTargets(cols: number, rows: number, rect: WorldRect): void {
    this.worldCanvas.width = Math.max(1, rect.w * WORLD_SAMPLE_SCALE);
    this.worldCanvas.height = Math.max(1, rect.h * WORLD_SAMPLE_SCALE);

    const termW = Math.max(1, cols * CELL_WIDTH);
    const termH = Math.max(1, rows * CELL_HEIGHT);
    this.terminalCanvas.width = termW;
    this.terminalCanvas.height = termH;
    this.tintCanvas.width = termW;
    this.tintCanvas.height = termH;
    this.bloomCanvas.width = Math.max(1, Math.floor(termW / 4));
    this.bloomCanvas.height = Math.max(1, Math.floor(termH / 4));

    this.camera.aspect = (rect.w * CELL_WIDTH) / Math.max(1, rect.h * CELL_HEIGHT);
    this.camera.updateProjectionMatrix();
    this.baseDistanceValue = baseDistanceForRect(rect.w);
    if (!this.hasZoomed) this.zoomTarget = this.baseDistanceValue;
  }

  private syncCanvasSize(): void {
    const dpr = Math.max(0.7, Math.min(1.6, window.devicePixelRatio || 1));
    const width = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  private appendGeometryTriangles(
    geometry: BufferGeometry,
    modelMatrix: Matrix4,
    tone: number,
    unlit: boolean,
    out: ProjectedTriangle[],
  ): void {
    const posAttr = geometry.getAttribute("position");
    const normAttr = geometry.getAttribute("normal");
    const indexAttr = geometry.getIndex();
    const w = this.worldCanvas.width;
    const h = this.worldCanvas.height;

    this.mvpMatrix.multiplyMatrices(this.viewProjMatrix, modelMatrix);
    this.normalMatrix.getNormalMatrix(modelMatrix);

    const triCount = indexAttr ? indexAttr.count / 3 : posAttr.count / 3;
    for (let i = 0; i < triCount; i += 1) {
      const i0 = indexAttr ? indexAttr.getX(i * 3) : i * 3;
      const i1 = indexAttr ? indexAttr.getX(i * 3 + 1) : i * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(i * 3 + 2) : i * 3 + 2;

      this.p0.fromBufferAttribute(posAttr, i0);
      this.p1.fromBufferAttribute(posAttr, i1);
      this.p2.fromBufferAttribute(posAttr, i2);

      let worldY = 0;
      if (!unlit && this.worldScanY >= 0) {
        this.wPos.copy(this.p0).add(this.p1).add(this.p2).multiplyScalar(1 / 3).applyMatrix4(modelMatrix);
        worldY = this.wPos.y;
      }

      this.p0.applyMatrix4(this.mvpMatrix);
      this.p1.applyMatrix4(this.mvpMatrix);
      this.p2.applyMatrix4(this.mvpMatrix);

      if (this.p0.z > 1 || this.p1.z > 1 || this.p2.z > 1) continue;

      const x0 = (this.p0.x * 0.5 + 0.5) * w;
      const y0 = (0.5 - this.p0.y * 0.5) * h;
      const x1 = (this.p1.x * 0.5 + 0.5) * w;
      const y1 = (0.5 - this.p1.y * 0.5) * h;
      const x2 = (this.p2.x * 0.5 + 0.5) * w;
      const y2 = (0.5 - this.p2.y * 0.5) * h;

      // Screen-space Y is inverted relative to NDC, so front-facing winding has negative 2D cross product.
      const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
      if (area >= 0) continue;

      let light = tone;
      if (!unlit && normAttr) {
        this.n0.fromBufferAttribute(normAttr, i0);
        this.n1.fromBufferAttribute(normAttr, i1);
        this.n2.fromBufferAttribute(normAttr, i2);
        this.n0.add(this.n1).add(this.n2).normalize().applyMatrix3(this.normalMatrix).normalize();
        const diffuse = Math.max(0, this.n0.dot(WORLD_LIGHT_DIR));
        light = tone * (0.35 + 0.65 * diffuse);
        if (this.worldScanY >= 0) {
          const dist = Math.abs(worldY - this.worldScanY);
          const t = Math.max(0, Math.min(1, (dist - 0.015) / (0.22 - 0.015)));
          const smooth = t * t * (3 - 2 * t);
          light += 0.45 * (1 - smooth);
        }
      }

      out.push({
        x0,
        y0,
        x1,
        y1,
        x2,
        y2,
        depth: (this.p0.z + this.p1.z + this.p2.z) / 3,
        light: Math.max(0, Math.min(1, light)),
      });
    }
  }

  private renderWorldBuffer(): Uint8ClampedArray {
    const ctx = this.worldCtx;
    const w = this.worldCanvas.width;
    const h = this.worldCanvas.height;
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, w, h);

    const look = lookHeightForMode(this.state.mode);
    cameraPositionFor(this.state.rotation, this.easedZoom, look, this.cameraPos);
    this.camera.position.copy(this.cameraPos);
    this.camera.lookAt(0, look, WORLD_CAMERA_SPEC.lookAtZ);
    this.camera.updateMatrixWorld();
    this.viewProjMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);

    this.rootQuat.setFromAxisAngle(this.yAxis, this.groupSpin);
    this.rootMatrix.compose(this.rootPos, this.rootQuat, this.rootScale);

    const triangles: ProjectedTriangle[] = [];
    for (const part of this.builtGraph.solids) {
      this.modelMatrix.multiplyMatrices(this.rootMatrix, part.matrix);
      this.appendGeometryTriangles(part.geometry, this.modelMatrix, part.tone, part.unlit, triangles);
    }

    for (const track of this.builtGraph.packets) {
      const t = (this.packetElapsed * 0.19 + track.phase) % 1;
      track.curve.getPoint(t, this.packetPos);
      this.packetQuat.setFromAxisAngle(this.yAxis, this.packetElapsed);
      this.packetMatrix.compose(this.packetPos, this.packetQuat, this.unitScale);
      this.modelMatrix.multiplyMatrices(this.rootMatrix, this.packetMatrix);
      this.appendGeometryTriangles(this.builtGraph.packetGeometry, this.modelMatrix, 0.95, false, triangles);
    }

    triangles.sort((a, b) => b.depth - a.depth);
    for (const tri of triangles) {
      const shade = Math.round(tri.light * 255);
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.beginPath();
      ctx.moveTo(tri.x0, tri.y0);
      ctx.lineTo(tri.x1, tri.y1);
      ctx.lineTo(tri.x2, tri.y2);
      ctx.closePath();
      ctx.fill();
    }

    ctx.lineWidth = 1;
    for (const line of this.builtGraph.lines) {
      this.modelMatrix.multiplyMatrices(this.rootMatrix, line.matrix);
      this.mvpMatrix.multiplyMatrices(this.viewProjMatrix, this.modelMatrix);
      const posAttr = line.geometry.getAttribute("position");
      const shade = Math.round(Math.max(0, Math.min(1, line.tone)) * 255);
      ctx.strokeStyle = `rgb(${shade},${shade},${shade})`;
      ctx.beginPath();
      if (line.segments) {
        for (let i = 0; i + 1 < posAttr.count; i += 2) {
          this.p0.fromBufferAttribute(posAttr, i).applyMatrix4(this.mvpMatrix);
          this.p1.fromBufferAttribute(posAttr, i + 1).applyMatrix4(this.mvpMatrix);
          ctx.moveTo((this.p0.x * 0.5 + 0.5) * w, (0.5 - this.p0.y * 0.5) * h);
          ctx.lineTo((this.p1.x * 0.5 + 0.5) * w, (0.5 - this.p1.y * 0.5) * h);
        }
      } else {
        for (let i = 0; i < posAttr.count; i += 1) {
          this.p0.fromBufferAttribute(posAttr, i).applyMatrix4(this.mvpMatrix);
          const x = (this.p0.x * 0.5 + 0.5) * w;
          const y = (0.5 - this.p0.y * 0.5) * h;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }

    return ctx.getImageData(0, 0, w, h).data;
  }

  private renderCompositeBuffer(): void {
    const termCtx = this.terminalCtx;
    const { grid, worldRect, scan } = this.state;
    termCtx.globalCompositeOperation = "source-over";
    termCtx.globalAlpha = 1;
    termCtx.drawImage(grid.canvas, 0, 0);

    if (this.easedVisibility <= 0.001) return;

    const pixels = this.renderWorldBuffer();
    const stride = this.worldCanvas.width;
    const maxY = this.worldCanvas.height - 1;

    termCtx.globalCompositeOperation = "lighter";
    for (let row = 0; row < worldRect.h; row += 1) {
      const sy = Math.min(maxY, row * WORLD_SAMPLE_SCALE);
      const syUp = Math.max(0, sy - 1);
      const syDn = Math.min(maxY, sy + 1);
      for (let col = 0; col < worldRect.w; col += 1) {
        const sx = Math.min(stride - 1, col * WORLD_SAMPLE_SCALE);
        const sxL = Math.max(0, sx - 1);
        const sxR = Math.min(stride - 1, sx + 1);
        const peak = Math.max(
          pixels[(sy * stride + sx) * 4],
          pixels[(sy * stride + sxL) * 4],
          pixels[(sy * stride + sxR) * 4],
          pixels[(syUp * stride + sx) * 4],
          pixels[(syDn * stride + sx) * 4],
        );
        const raw = peak / 255;
        if (raw <= 0.004) continue;

        let lum = Math.min(1, Math.pow(raw * 2.25, 0.7));
        if (scan >= 0 && raw > 0.008) {
          const dist = Math.abs(worldRect.y + row - (worldRect.y + scan * worldRect.w));
          const t = Math.max(0, Math.min(1, dist / 1.3));
          const smooth = t * t * (3 - 2 * t);
          lum = Math.min(1, lum + 0.45 * (1 - smooth));
        }

        const dx = (worldRect.x + col) * CELL_WIDTH;
        const dy = (worldRect.y + row) * CELL_HEIGHT;
        const alpha = (0.28 + lum * 0.85) * 0.91 * this.easedVisibility;
        termCtx.globalAlpha = Math.min(1, alpha);

        if (this.easedMosaic >= 0.5) {
          const level = lum >= 0.5 ? 1 : lum >= 0.1 ? 0.35 : 0;
          if (level > 0) {
            const shade = Math.round(level * 255);
            termCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
            termCtx.fillRect(dx + 1, dy + 1, CELL_WIDTH - 2, CELL_HEIGHT - 2);
          }
        } else {
          const glyphIndex = Math.floor(lum * 15.99);
          termCtx.drawImage(
            this.densityAtlas,
            glyphIndex * CELL_WIDTH,
            0,
            CELL_WIDTH,
            CELL_HEIGHT,
            dx,
            dy,
            CELL_WIDTH,
            CELL_HEIGHT,
          );
        }
      }
    }
    termCtx.globalAlpha = 1;
    termCtx.globalCompositeOperation = "source-over";
  }

  private renderDisplayPass(): void {
    this.syncCanvasSize();
    const { palette, glow, gain, crt, boot } = this.state;
    const width = this.canvas.width;
    const height = this.canvas.height;

    // Tint the greyscale terminal framebuffer by phosphor RGB using GPU-composited multiply
    const tCtx = this.tintCtx;
    tCtx.globalCompositeOperation = "source-over";
    tCtx.drawImage(this.terminalCanvas, 0, 0);
    tCtx.globalCompositeOperation = "multiply";
    tCtx.fillStyle = rgbCss(palette.rgb, gain);
    tCtx.fillRect(0, 0, this.tintCanvas.width, this.tintCanvas.height);
    tCtx.globalCompositeOperation = "source-over";

    const ctx = this.ctx;
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, width, height);

    if (boot <= 0.001) return;

    const apertureHalf = Math.min(0.5, boot * 0.5);
    const clipTop = Math.floor((0.5 - apertureHalf) * height);
    const clipHeight = Math.max(1, Math.ceil(apertureHalf * 2 * height));

    ctx.save();
    if (boot < 0.999) {
      ctx.beginPath();
      ctx.rect(0, clipTop, width, clipHeight);
      ctx.clip();
    }

    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.tintCanvas, 0, 0, width, height);

    if (glow > 0.02) {
      const bCtx = this.bloomCtx;
      bCtx.globalCompositeOperation = "source-over";
      bCtx.drawImage(this.terminalCanvas, 0, 0, this.bloomCanvas.width, this.bloomCanvas.height);
      bCtx.globalCompositeOperation = "multiply";
      bCtx.fillStyle = rgbCss(palette.bleed, gain);
      bCtx.fillRect(0, 0, this.bloomCanvas.width, this.bloomCanvas.height);
      bCtx.globalCompositeOperation = "source-over";

      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = Math.min(0.45, glow * 0.28);
      ctx.drawImage(this.bloomCanvas, 0, 0, width, height);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }

    if (crt) {
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      const pitch = Math.max(2, Math.round(height / Math.max(1, this.terminalCanvas.height / 3)));
      for (let y = 0; y < height; y += pitch) {
        ctx.fillRect(0, y, width, 1);
      }
    }

    const vignette = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(width, height) * 0.35,
      width * 0.5,
      height * 0.5,
      Math.hypot(width, height) * 0.56,
    );
    vignette.addColorStop(0, "rgba(0,0,0,0)");
    vignette.addColorStop(1, "rgba(0,0,0,0.34)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  private scheduleLoop(): void {
    const tick = (now: number): void => {
      if (this.disposed) return;
      const delta = Math.min(0.1, Math.max(0, (now - this.lastTick) / 1000));
      this.lastTick = now;

      const { auto, reduced, worldVisibility, mosaic } = this.state;
      if (!reduced) {
        this.packetElapsed += delta;
        if (auto) this.groupSpin += delta * SPIN_RATE;
      }

      this.easedZoom = stepEase(this.easedZoom, this.zoomTarget, 9, delta, reduced);
      this.easedVisibility = stepEase(this.easedVisibility, worldVisibility, 12, delta, reduced);
      this.easedMosaic = stepEase(this.easedMosaic, mosaic, 7, delta, reduced);

      this.renderCompositeBuffer();
      this.renderDisplayPass();

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  /** Stops the render loop and releases owned 3D graph geometries.
   * @returns void
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.builtGraph.dispose();
  }
}
