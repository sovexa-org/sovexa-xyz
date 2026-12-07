import { WorldScene } from "./world-scene";
import {
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  SRGBColorSpace,
  ShaderMaterial,
  Texture,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import {
  COMPOSITE_FRAGMENT_SHADER,
  GLASS_FRAGMENT_SHADER,
  GLASS_VERTEX_SHADER,
} from "./crt-shaders";
import { GlyphMatrix } from "./glyph-matrix";
import { buildDensityAtlas, CELL_HEIGHT, CELL_WIDTH } from "./glyphs";

export interface CrtPalette {
  rgb: [number, number, number];
  bleed: [number, number, number];
  haze: [number, number, number];
}

export interface LocateResult {
  x: number;
  y: number;
  u: number;
  v: number;
}

export interface CrtScreenOptions {
  cols: number;
  rows: number;
  worldRect: { x: number; y: number; w: number; h: number };
  palette: CrtPalette;
  reducedMotion: boolean;
  onError?: (error: unknown) => void;
}

const FALLBACK_PALETTE: CrtPalette = {
  rgb: [1, 0.55, 0.2],
  bleed: [1, 0.12, 0.11],
  haze: [0.21, 0.085, 0.7],
};

/** Renders the terminal as a character matrix lit by a phosphor CRT shader.
 * The grid is painted into a texture, projected through an ASCII compositor,
 * then finished with bloom, interlaced scanlines, vignette and boot aperture.
 */
export class CrtScreen {
  readonly canvas: HTMLCanvasElement;
  grid: GlyphMatrix;
  rect: { x: number; y: number; w: number; h: number };
  worldVisibility = 0;
  visibility = 0;
  curvature = 0.11;
  glow = 0.9;
  gain = 1;
  crt = 1;
  boot = 0;
  mosaic = 0;
  targetMosaic = 0;
  started = performance.now();
  readonly reduced: boolean;
  readonly renderer: WebGLRenderer;
  private readonly target: WebGLRenderTarget;
  private readonly compositeScene = new Mesh();
  private readonly glassScene = new Mesh();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly compositeMaterial: ShaderMaterial;
  private readonly glassMaterial: ShaderMaterial;
  private readonly color = new Vector3();
  private readonly targetColor = new Vector3();
  private readonly bleed = new Vector3();
  private readonly targetBleed = new Vector3();
  private readonly haze = new Vector3();
  private readonly targetHaze = new Vector3();
  private readonly pointer = new Vector2();
  private readonly targetPointer = new Vector2();
  private displayWidth = 0;
  private displayHeight = 0;
  private scanValue = -1;
  private scanStartedAt = 0;
  private alive = true;
  readonly world: WorldScene;
  private readonly worldCamera: PerspectiveCamera;

  /** Creates the WebGL renderer, render targets and both shader passes.
   * @param options CrtScreenOptions grid size, world rect and palette
   */
  constructor(options: CrtScreenOptions) {
    this.reduced = options.reducedMotion;
    this.rect = { ...options.worldRect };
    this.canvas = document.createElement("canvas");
    this.canvas.className = "crt-canvas";
    this.grid = new GlyphMatrix(options.cols, options.rows);
    const palette = options.palette ?? FALLBACK_PALETTE;
    this.color.set(...palette.rgb);
    this.targetColor.set(...palette.rgb);
    this.bleed.set(...palette.bleed);
    this.targetBleed.set(...palette.bleed);
    this.haze.set(...palette.haze);
    this.targetHaze.set(...palette.haze);

    this.renderer = new WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = SRGBColorSpace;

    this.target = new WebGLRenderTarget(options.cols * CELL_WIDTH, options.rows * CELL_HEIGHT, {
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
      depthBuffer: false,
    });

    const densityTexture = new Texture(buildDensityAtlas("Terminal, monospace"));
    densityTexture.minFilter = LinearFilter;
    densityTexture.magFilter = LinearFilter;
    densityTexture.generateMipmaps = false;
    densityTexture.needsUpdate = true;

    this.world = new WorldScene(
      Math.round(this.rect.w * CELL_WIDTH),
      Math.round(this.rect.h * CELL_HEIGHT),
      this.reduced,
    );
    this.worldCamera = new PerspectiveCamera(35, this.rect.w / this.rect.h, 0.1, 100);
    this.worldCamera.position.set(0, 0, 13.2);

    const gridTexture = new Texture(this.grid.canvas);
    gridTexture.minFilter = LinearFilter;
    gridTexture.magFilter = NearestFilter;
    gridTexture.generateMipmaps = false;

    this.compositeMaterial = new ShaderMaterial({
      vertexShader: GLASS_VERTEX_SHADER,
      fragmentShader: COMPOSITE_FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uUI: { value: gridTexture },
        uWorld: { value: this.world.target.texture },
        uGlyphs: { value: densityTexture },
        uIntroLogo: { value: null },
        uIntro: { value: new Vector3() },
        uGrid: { value: new Vector2(options.cols, options.rows) },
        uSourceSize: {
          value: new Vector2(this.rect.w * CELL_WIDTH, this.rect.h * CELL_HEIGHT),
        },
        uRect: { value: new Vector4(this.rect.x, this.rect.y, this.rect.w, this.rect.h) },
        uVisibility: { value: 1 },
        uMosaic: { value: 0 },
        uScan: { value: 0 },
      },
    });
    this.compositeScene.geometry = new PlaneGeometry(2, 2);
    this.compositeScene.material = this.compositeMaterial;

    this.glassMaterial = new ShaderMaterial({
      vertexShader: GLASS_VERTEX_SHADER,
      fragmentShader: GLASS_FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTerminal: { value: this.target.texture },
        uPhosphor: { value: this.color },
        uBleed: { value: this.bleed },
        uHaze: { value: this.haze },
        uResolution: { value: new Vector2(1, 1) },
        uPointer: { value: this.pointer },
        uTime: { value: 0 },
        uCurvature: { value: this.curvature },
        uGlow: { value: this.glow },
        uGain: { value: 1 },
        uCRT: { value: 1 },
        uBoot: { value: 0 },
      },
    });
    this.glassScene.geometry = new PlaneGeometry(2, 2);
    this.glassScene.material = this.glassMaterial;

    this.resizeCanvas();
    (globalThis as unknown as { __ardor?: CrtScreen }).__ardor = this;
  }

  /** Exposes the painted grid as plain text rows for probes and tests.
   * @returns string[] one string per terminal row
   */
  dumpRows(): string[] {
    return Array.from({ length: this.grid.rows }, (_, row) => this.grid.rowText(row));
  }

  /** Applies the 10x7 intro mark texture used during the boot sequence.
   * @param texture Texture intro logo glyph texture
   * @returns void
   */
  setIntroTexture(texture: Texture): void {
    this.compositeMaterial.uniforms.uIntroLogo.value = texture;
  }

  /** Places the intro mark in grid space and its opacity.
   * @param mark {x,y,opacity} grid position and reveal opacity
   * @returns void
   */
  setIntro(mark: { x: number; y: number; opacity: number } | null): void {
    (this.compositeMaterial.uniforms.uIntro.value as Vector3).set(
      mark?.x ?? 0,
      mark?.y ?? 0,
      mark?.opacity ?? 0,
    );
  }

  /** Recomputes the CSS size and device pixel ratio of the canvas.
   * @returns void
   */
  resizeCanvas(): void {
    const margin = innerWidth < 650 ? 8 : 30;
    const scale = Math.min(
      (innerWidth - margin) / (this.grid.cols * CELL_WIDTH),
      (innerHeight - margin) / (this.grid.rows * CELL_HEIGHT),
      1.72,
    );
    this.displayWidth = Math.floor(this.grid.cols * CELL_WIDTH * scale);
    this.displayHeight = Math.floor(this.grid.rows * CELL_HEIGHT * scale);
    this.canvas.style.width = `${this.displayWidth}px`;
    this.canvas.style.height = `${this.displayHeight}px`;
    const ratio = Math.min(devicePixelRatio || 1, 1.6);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.displayWidth, this.displayHeight, false);
    (this.glassMaterial.uniforms.uResolution.value as Vector2).set(
      this.displayWidth * ratio,
      this.displayHeight * ratio,
    );
  }

  /** Rebuilds the grid texture after a breakpoint change.
   * @param cols number new column count
   * @param rows number new row count
   * @param rect {x,y,w,h} new world viewport in grid cells
   * @returns void
   */
  reflow(cols: number, rows: number, rect: { x: number; y: number; w: number; h: number }): void {
    this.rect = { ...rect };
    this.grid = new GlyphMatrix(cols, rows);
    const texture = new Texture(this.grid.canvas);
    texture.minFilter = LinearFilter;
    texture.magFilter = NearestFilter;
    texture.generateMipmaps = false;
    this.compositeMaterial.uniforms.uUI.value = texture;
    (this.compositeMaterial.uniforms.uGrid.value as Vector2).set(cols, rows);
    (this.compositeMaterial.uniforms.uRect.value as Vector4).set(rect.x, rect.y, rect.w, rect.h);
    (this.compositeMaterial.uniforms.uSourceSize.value as Vector2).set(
      rect.w * CELL_WIDTH,
      rect.h * CELL_HEIGHT,
    );
    this.target.setSize(cols * CELL_WIDTH, rows * CELL_HEIGHT);
    this.world.resize(rect.w * CELL_WIDTH, rect.h * CELL_HEIGHT);
    this.worldCamera.aspect = rect.w / rect.h;
    this.worldCamera.updateProjectionMatrix();
    this.resizeCanvas();
  }

  /** Switches the phosphor palette, optionally without interpolating.
   * @param palette CrtPalette rgb, bleed and haze triplets
   * @param immediate boolean snap instead of easing the colour
   * @returns void
   */
  setColor(palette: CrtPalette, immediate = false): void {
    this.targetColor.set(...palette.rgb);
    this.targetBleed.set(...palette.bleed);
    this.targetHaze.set(...palette.haze);
    if (immediate || this.reduced) {
      this.color.copy(this.targetColor);
      this.bleed.copy(this.targetBleed);
      this.haze.copy(this.targetHaze);
    }
  }

  /** Converts a pointer position into barrel-distorted grid coordinates.
   * @param clientX number pointer x in client space
   * @param clientY number pointer y in client space
   * @returns {x,y,u,v} grid cell position plus normalised device coordinates
   */
  locate(clientX: number, clientY: number): LocateResult {
    const bounds = this.canvas.getBoundingClientRect();
    const s = (clientX - bounds.left) / bounds.width;
    const r = 1 - (clientY - bounds.top) / bounds.height;
    const a = s * 2 - 1;
    const o = r * 2 - 1;
    const l = a * (1 + o * o * this.curvature);
    const c = o * (1 + a * a * this.curvature * 0.72);
    const u = 1 - Math.min((a * a + o * o) * 0.45, 1);
    return {
      x: ((l + this.pointer.x * 0.009 * u) * 0.5 + 0.5) * this.grid.cols,
      y: (1 - ((c + this.pointer.y * 0.009 * u) * 0.5 + 0.5)) * this.grid.rows,
      u: s * 2 - 1,
      v: r * 2 - 1,
    };
  }

  /** Sets the pointer-driven glass distortion target.
   * @param u number normalised x in device space
   * @param v number normalised y in device space
   * @returns void
   */
  setPointer(u: number, v: number): void {
    this.targetPointer.set(this.reduced ? 0 : u, this.reduced ? 0 : v);
  }

  /** Enables or disables the world's continuous Y rotation.
   * The world scene reads this flag each frame.
   * @param enabled boolean whether auto rotation should run
   * @returns void
   */
  set autoRotate(enabled: boolean) {
    this.auto = enabled;
  }

  /** Reports whether continuous Y rotation is running.
   * @returns boolean auto rotation flag
   */
  get autoRotate(): boolean {
    return this.auto;
  }

  private auto = true;
  private dragLastX = 0;
  private dragDistance = 0;

  /** Returns the camera back to its default projection.
   * @returns void
   */
  resetView(): void {
    this.targetDistance = this.baseDistance;
    this.auto = !this.reduced;
  }

  /** Starts a pointer drag so the world camera can orbit.
   * @returns void
   */
  beginDrag(): this {
    return this;
  }

  /** Records drag travel so click and drag gestures can be told apart.
   * @param clientX number pointer x in client space
   * @returns void
   */
  trackDrag(clientX: number): void {
    this.dragDistance += Math.abs(clientX - this.dragLastX);
    this.dragLastX = clientX;
  }

  /** Ends a drag gesture and reports whether it was a click.
   * @param clientX number pointer x at release
   * @returns boolean whether the gesture travelled far enough to be a drag
   */
  endDrag(clientX: number): boolean {
    this.dragDistance += Math.abs(clientX - this.dragLastX);
    const dragged = this.dragDistance > 5;
    this.dragDistance = 0;
    return dragged;
  }

  /** Adjusts the world camera distance by one zoom step.
   * @param direction number negative to zoom in, positive to zoom out
   * @returns void
   */
  zoom(direction: number): void {
    this.targetDistance = Math.max(8, Math.min(23, this.targetDistance + direction * 0.65));
  }

  private targetDistance = 13.2;
  private baseDistance = 13.2;

  /** Begins the visual field sweep at a known timestamp.
   * @param now number animation-frame timestamp
   * @returns void
   */
  beginScan(now: number): void {
    this.scanStartedAt = now;
  }

  /** Advances the sweep and reports its progress.
   * @param now number animation-frame timestamp
   * @returns number 0-1 progress, or -1 once the sweep has ended
   */
  tickScan(now: number): number {
    if (this.scanStartedAt <= 0) return -1;
    const progress = Math.min(1, (now - this.scanStartedAt) / 3000);
    if (progress >= 1) {
      this.scanStartedAt = 0;
      this.scanValue = -1;
      return -1;
    }
    this.scanValue = -1.8 + progress * 7;
    return progress;
  }

  /** Flushes the grid and renders both passes for one frame.
   * @param now number animation-frame timestamp
   * @param delta number seconds elapsed since the previous frame
   * @param reveal number 0-1 radial reveal progress
   * @returns void
   */
  draw(now: number, delta: number, reveal = 1): void {
    if (!this.alive) return;
    this.pointer.lerp(this.targetPointer, 1 - Math.exp(-delta * 4));
    this.visibility += (this.worldVisibility - this.visibility) * (1 - Math.exp(-delta * 12));
    this.mosaic += (this.targetMosaic - this.mosaic) * (1 - Math.exp(-delta * 7));
    this.color.lerp(this.targetColor, 1 - Math.exp(-delta * 8));
    this.bleed.lerp(this.targetBleed, 1 - Math.exp(-delta * 8));
    this.haze.lerp(this.targetHaze, 1 - Math.exp(-delta * 8));

    const changed = this.grid.flush(reveal, reveal < 1);
    if (changed) {
      const texture = this.compositeMaterial.uniforms.uUI.value as Texture;
      texture.needsUpdate = true;
    }

    const composite = this.compositeMaterial.uniforms;
    composite.uVisibility.value = this.visibility;
    composite.uMosaic.value = this.mosaic;
    if (this.scanValue >= 0) composite.uScan.value = this.scanValue;

    const glass = this.glassMaterial.uniforms;
    glass.uTime.value = this.reduced ? 0 : now * 0.001;
    glass.uCurvature.value = this.curvature;
    glass.uGlow.value = this.glow;
    glass.uGain.value = this.gain;
    glass.uCRT.value = this.crt;
    glass.uBoot.value = this.boot;

    this.world.draw(this.renderer, this.worldCamera, now, delta);
    composite.uVisibility.value = this.visibility * (1 - this.world.fadeLevel);
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.compositeScene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.glassScene, this.camera);
  }

  /** Releases GPU resources and stops further rendering.
   * @returns void
   */
  dispose(): void {
    this.alive = false;
    this.target.dispose();
    this.compositeMaterial.dispose();
    this.glassMaterial.dispose();
    (this.compositeScene.geometry as PlaneGeometry).dispose();
    (this.glassScene.geometry as PlaneGeometry).dispose();
    this.renderer.dispose();
    this.world.dispose();
  }
}
