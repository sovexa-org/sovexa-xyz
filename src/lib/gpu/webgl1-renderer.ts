import {
  type BufferGeometry,
  Color,
  Matrix4,
  PerspectiveCamera,
  Quaternion,
  Vector3,
} from "three";
import type { ModeId, Phosphor } from "../content.svelte";
import type { GlyphMatrix } from "../glyph-matrix.svelte";
import { buildDensityAtlas, CELL_HEIGHT, CELL_WIDTH } from "../glyphs.svelte";
import type { SceneView } from "../scene-view.svelte";
import type { WorldRect } from "../stations";
import { WORLD_GRAPHS, type GraphVariant } from "../world/control-flow-graph";
import { buildWorldGraph, type BuiltWorldGraph, WORLD_ROOT_OFFSET_Y, WORLD_ROOT_SCALE } from "../world/graph-geometry";
import {
  baseDistanceForRect,
  cameraPositionFor,
  clampZoomDistance,
  lookHeightForMode,
  SPIN_RATE,
  stepEase,
  WORLD_CAMERA_SPEC,
} from "../world/stage-math";
import { greyTone } from "../world/wire-geometry.svelte";
import {
  WGL1_COMPOSITE_FRAGMENT,
  WGL1_DOWNSAMPLE_FRAGMENT,
  WGL1_FLAT_FRAGMENT,
  WGL1_FLAT_VERTEX,
  WGL1_GLASS_FRAGMENT,
  WGL1_QUAD_VERTEX,
  WGL1_TONE_FRAGMENT,
  WGL1_TONE_VERTEX,
} from "./webgl1-shaders";

/** Live mutable state snapshot pushed from Svelte props into the WebGL 1 frame loop. */
export interface WebGL1FrameState {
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

interface CompiledProgram {
  program: WebGLProgram;
  attrs: Record<string, number>;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

interface UploadedMesh {
  positionBuffer: WebGLBuffer;
  normalBuffer: WebGLBuffer | null;
  indexBuffer: WebGLBuffer | null;
  count: number;
  drawMode: number;
}

interface RenderFBO {
  fbo: WebGLFramebuffer;
  texture: WebGLTexture;
  depth: WebGLRenderbuffer | null;
  width: number;
  height: number;
}

/** Compiles and links one GLSL ES 1.00 shader program, throwing noisily with driver diagnostics on error. */
function compileProgram(
  gl: WebGLRenderingContext,
  vertexSource: string,
  fragmentSource: string,
  attrNames: readonly string[],
  uniformNames: readonly string[],
): CompiledProgram {
  const compile = (type: number, source: string): WebGLShader => {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("Unable to allocate WebGL 1 shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || "unknown compile error";
      gl.deleteShader(shader);
      throw new Error(`WebGL 1 shader compile failed: ${log}`);
    }
    return shader;
  };

  const vs = compile(gl.VERTEX_SHADER, vertexSource);
  const fs = compile(gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error("Unable to allocate WebGL 1 program");
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || "unknown link error";
    gl.deleteProgram(program);
    throw new Error(`WebGL 1 program link failed: ${log}`);
  }

  const attrs: Record<string, number> = {};
  for (const name of attrNames) attrs[name] = gl.getAttribLocation(program, name);
  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  for (const name of uniformNames) uniforms[name] = gl.getUniformLocation(program, name);

  return { program, attrs, uniforms };
}

/** Allocates a NPOT-compatible RGBA framebuffer with optional 16-bit depth renderbuffer. */
function createFBO(
  gl: WebGLRenderingContext,
  width: number,
  height: number,
  withDepth: boolean,
): RenderFBO {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const texture = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!texture || !fbo) throw new Error("Unable to allocate WebGL 1 framebuffer");

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);

  let depth: WebGLRenderbuffer | null = null;
  if (withDepth) {
    depth = gl.createRenderbuffer();
    if (!depth) throw new Error("Unable to allocate WebGL 1 depth renderbuffer");
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return { fbo, texture, depth, width: w, height: h };
}

/** Resizes an existing FBO texture and depth renderbuffer in place. */
function resizeFBO(gl: WebGLRenderingContext, target: RenderFBO, width: number, height: number): void {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  if (target.width === w && target.height === h) return;
  target.width = w;
  target.height = h;
  gl.bindTexture(gl.TEXTURE_2D, target.texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  if (target.depth) {
    gl.bindRenderbuffer(gl.RENDERBUFFER, target.depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
  }
}

/** Releases an FBO, its texture and optional depth renderbuffer. */
function deleteFBO(gl: WebGLRenderingContext, target: RenderFBO): void {
  gl.deleteFramebuffer(target.fbo);
  gl.deleteTexture(target.texture);
  if (target.depth) gl.deleteRenderbuffer(target.depth);
}

/** Hardware WebGL 1 GPU renderer reproducing all three passes via GLSL ES 1.00 and an FBO bloom pyramid. */
export class WebGL1TerminalRenderer {
  private readonly gl: WebGLRenderingContext;
  private readonly canvas: HTMLCanvasElement;
  private readonly onError: (reason?: string) => void;

  private readonly toneProgram: CompiledProgram;
  private readonly flatProgram: CompiledProgram;
  private readonly compositeProgram: CompiledProgram;
  private readonly downsampleProgram: CompiledProgram;
  private readonly glassProgram: CompiledProgram;

  private readonly quadBuffer: WebGLBuffer;
  private readonly uiTexture: WebGLTexture;
  private readonly glyphsTexture: WebGLTexture;

  private worldFBO: RenderFBO;
  private terminalFBO: RenderFBO;
  private bloomFBOs: RenderFBO[];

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
  private readonly viewProjMatrix = new Matrix4();
  private readonly packetMatrix = new Matrix4();
  private readonly packetPos = new Vector3();
  private readonly packetQuat = new Quaternion();
  private readonly unitScale = new Vector3(1, 1, 1);
  private readonly yAxis = new Vector3(0, 1, 0);
  private readonly colorScratch = new Color();

  private readonly meshCache = new Map<BufferGeometry, UploadedMesh>();
  private variant: GraphVariant;
  private builtGraph: BuiltWorldGraph;

  private state: WebGL1FrameState;
  private lastGridCanvas: HTMLCanvasElement | null = null;
  private lastPaintCount = -1;

  private zoomTarget = 13.2;
  private baseDistanceValue = 13.2;
  private easedZoom = 13.2;
  private hasZoomed = false;
  private easedVisibility = 0;
  private easedMosaic = 0;
  private groupSpin = 0;
  private packetElapsed = 0;
  private glassElapsed = 0;
  private pointerU = 0;
  private pointerV = 0;
  private worldScanY = -1;

  private rafId = 0;
  private lastTick = performance.now();
  private disposed = false;

  readonly view: SceneView;

  constructor(
    canvas: HTMLCanvasElement,
    initialState: WebGL1FrameState,
    onError: (reason?: string) => void,
  ) {
    const context =
      canvas.getContext("webgl", {
        antialias: false,
        alpha: false,
        depth: true,
        stencil: false,
        powerPreference: "high-performance",
      }) ??
      canvas.getContext("experimental-webgl", {
        antialias: false,
        alpha: false,
        depth: true,
        stencil: false,
        powerPreference: "high-performance",
      });

    if (!context) {
      throw new Error("WebGL 1 context unavailable");
    }

    this.gl = context as WebGLRenderingContext;
    this.canvas = canvas;
    this.state = { ...initialState };
    this.onError = onError;

    const gl = this.gl;
    gl.clearColor(0, 0, 0, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);

    this.toneProgram = compileProgram(
      gl,
      WGL1_TONE_VERTEX,
      WGL1_TONE_FRAGMENT,
      ["aPosition", "aNormal"],
      ["uModel", "uViewProj", "uTone", "uScan"],
    );
    this.flatProgram = compileProgram(
      gl,
      WGL1_FLAT_VERTEX,
      WGL1_FLAT_FRAGMENT,
      ["aPosition"],
      ["uMvp", "uColor"],
    );
    this.compositeProgram = compileProgram(
      gl,
      WGL1_QUAD_VERTEX,
      WGL1_COMPOSITE_FRAGMENT,
      ["aPosition"],
      ["uUI", "uWorld", "uGlyphs", "uGrid", "uSourceSize", "uRect", "uVisibility", "uMosaic", "uScan"],
    );
    this.downsampleProgram = compileProgram(
      gl,
      WGL1_QUAD_VERTEX,
      WGL1_DOWNSAMPLE_FRAGMENT,
      ["aPosition"],
      ["uSource", "uTexel"],
    );
    this.glassProgram = compileProgram(
      gl,
      WGL1_QUAD_VERTEX,
      WGL1_GLASS_FRAGMENT,
      ["aPosition"],
      [
        "uTerminal",
        "uBloom1",
        "uBloom2",
        "uBloom3",
        "uBloom4",
        "uPhosphor",
        "uBleed",
        "uHaze",
        "uResolution",
        "uTerminalSize",
        "uPointer",
        "uTime",
        "uCurvature",
        "uGlow",
        "uGain",
        "uCRT",
        "uBoot",
      ],
    );

    const qb = gl.createBuffer();
    if (!qb) throw new Error("Unable to allocate WebGL 1 quad vertex buffer");
    this.quadBuffer = qb;
    gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );

    this.uiTexture = this.createCanvasTexture(initialState.grid.canvas, gl.NEAREST);
    this.glyphsTexture = this.createCanvasTexture(buildDensityAtlas("Terminal, monospace"), gl.LINEAR);

    this.worldFBO = createFBO(
      gl,
      initialState.worldRect.w * CELL_WIDTH,
      initialState.worldRect.h * CELL_HEIGHT,
      true,
    );
    const termW = initialState.grid.cols * CELL_WIDTH;
    const termH = initialState.grid.rows * CELL_HEIGHT;
    this.terminalFBO = createFBO(gl, termW, termH, false);
    this.bloomFBOs = [1, 2, 3, 4].map((step) => {
      const divisor = 1 << step;
      return createFBO(
        gl,
        Math.max(1, Math.floor(termW / divisor)),
        Math.max(1, Math.floor(termH / divisor)),
        false,
      );
    });

    this.variant = WORLD_GRAPHS[initialState.mode];
    this.builtGraph = buildWorldGraph(this.variant);
    this.baseDistanceValue = baseDistanceForRect(initialState.worldRect.w);
    this.zoomTarget = this.baseDistanceValue;
    this.easedZoom = this.baseDistanceValue;

    canvas.addEventListener("webglcontextlost", this.handleContextLost);
    canvas.addEventListener("webglcontextrestored", this.handleContextRestored);

    this.view = {
      setPointer: (u: number, v: number) => {
        this.pointerU = u;
        this.pointerV = v;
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

    this.syncDrawingBufferSize();
    this.scheduleLoop();
  }

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    if (!this.disposed) this.onError("WebGL 1 context lost");
  };

  private readonly handleContextRestored = (): void => {
    location.reload();
  };

  /** Syncs reactive props from Svelte into the render loop.
   * @param next WebGL1FrameState latest prop values
   * @returns void
   */
  update(next: WebGL1FrameState): void {
    const nextVariant = WORLD_GRAPHS[next.mode];
    if (nextVariant !== this.variant) {
      this.variant = nextVariant;
      this.clearMeshCache();
      this.builtGraph.dispose();
      this.builtGraph = buildWorldGraph(nextVariant);
    }
    this.state = { ...next };
  }

  /** Resizes the backing canvas pixels cleanly for layout changes and DPR.
   * @returns void
   */
  syncDrawingBufferSize(): void {
    const dpr = Math.max(0.7, Math.min(1.6, window.devicePixelRatio || 1));
    const width = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  private resizeTargets(cols: number, rows: number, rect: WorldRect): void {
    const gl = this.gl;
    resizeFBO(gl, this.worldFBO, rect.w * CELL_WIDTH, rect.h * CELL_HEIGHT);
    const termW = cols * CELL_WIDTH;
    const termH = rows * CELL_HEIGHT;
    resizeFBO(gl, this.terminalFBO, termW, termH);
    this.bloomFBOs.forEach((fbo, index) => {
      const divisor = 1 << (index + 1);
      resizeFBO(gl, fbo, Math.max(1, Math.floor(termW / divisor)), Math.max(1, Math.floor(termH / divisor)));
    });
    this.camera.aspect = (rect.w * CELL_WIDTH) / (rect.h * CELL_HEIGHT);
    this.camera.updateProjectionMatrix();
    this.baseDistanceValue = baseDistanceForRect(rect.w);
    if (!this.hasZoomed) this.zoomTarget = this.baseDistanceValue;
  }

  private createCanvasTexture(source: HTMLCanvasElement, magFilter: number): WebGLTexture {
    const gl = this.gl;
    const texture = gl.createTexture();
    if (!texture) throw new Error("Unable to allocate WebGL 1 texture");
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, magFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return texture;
  }

  private getUploadedMesh(geometry: BufferGeometry, mode: number, needNormals: boolean): UploadedMesh {
    const cached = this.meshCache.get(geometry);
    if (cached) return cached;

    const gl = this.gl;
    const posAttr = geometry.getAttribute("position");
    const posBuffer = gl.createBuffer();
    if (!posBuffer) throw new Error("Unable to allocate WebGL 1 position VBO");
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, posAttr.array as Float32Array, gl.STATIC_DRAW);

    let normalBuffer: WebGLBuffer | null = null;
    if (needNormals) {
      const normAttr = geometry.getAttribute("normal");
      if (normAttr) {
        normalBuffer = gl.createBuffer();
        if (!normalBuffer) throw new Error("Unable to allocate WebGL 1 normal VBO");
        gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, normAttr.array as Float32Array, gl.STATIC_DRAW);
      }
    }

    let indexBuffer: WebGLBuffer | null = null;
    let count = posAttr.count;
    const indexAttr = geometry.getIndex();
    if (indexAttr) {
      indexBuffer = gl.createBuffer();
      if (!indexBuffer) throw new Error("Unable to allocate WebGL 1 index buffer");
      const raw = indexAttr.array;
      const u16 = raw instanceof Uint16Array ? raw : Uint16Array.from(raw);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, u16, gl.STATIC_DRAW);
      count = u16.length;
    }

    const uploaded: UploadedMesh = {
      positionBuffer: posBuffer,
      normalBuffer,
      indexBuffer,
      count,
      drawMode: mode,
    };
    this.meshCache.set(geometry, uploaded);
    return uploaded;
  }

  private clearMeshCache(): void {
    const gl = this.gl;
    for (const mesh of this.meshCache.values()) {
      gl.deleteBuffer(mesh.positionBuffer);
      if (mesh.normalBuffer) gl.deleteBuffer(mesh.normalBuffer);
      if (mesh.indexBuffer) gl.deleteBuffer(mesh.indexBuffer);
    }
    this.meshCache.clear();
  }

  private uploadGridIfDirty(): void {
    const grid = this.state.grid;
    if (grid.canvas === this.lastGridCanvas && grid.paintCount === this.lastPaintCount) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.uiTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, grid.canvas);
    this.lastGridCanvas = grid.canvas;
    this.lastPaintCount = grid.paintCount;
  }

  private drawMesh(mesh: UploadedMesh, posLoc: number, normLoc: number): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.positionBuffer);
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
    if (normLoc >= 0 && mesh.normalBuffer) {
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.normalBuffer);
      gl.enableVertexAttribArray(normLoc);
      gl.vertexAttribPointer(normLoc, 3, gl.FLOAT, false, 0, 0);
    }
    if (mesh.indexBuffer) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.indexBuffer);
      gl.drawElements(mesh.drawMode, mesh.count, gl.UNSIGNED_SHORT, 0);
    } else {
      gl.drawArrays(mesh.drawMode, 0, mesh.count);
    }
    gl.disableVertexAttribArray(posLoc);
    if (normLoc >= 0 && mesh.normalBuffer) gl.disableVertexAttribArray(normLoc);
  }

  private drawFullscreenQuad(posLoc: number): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disableVertexAttribArray(posLoc);
  }

  private renderWorldPass(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.worldFBO.fbo);
    gl.viewport(0, 0, this.worldFBO.width, this.worldFBO.height);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    this.camera.aspect = this.worldFBO.width / Math.max(1, this.worldFBO.height);
    this.camera.updateProjectionMatrix();
    const look = lookHeightForMode(this.state.mode);
    cameraPositionFor(this.state.rotation, this.easedZoom, look, this.cameraPos);
    this.camera.position.copy(this.cameraPos);
    this.camera.lookAt(0, look, WORLD_CAMERA_SPEC.lookAtZ);
    this.camera.updateMatrixWorld();
    this.viewProjMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);

    this.rootQuat.setFromAxisAngle(this.yAxis, this.groupSpin);
    this.rootMatrix.compose(this.rootPos, this.rootQuat, this.rootScale);

    // Draw lit control-flow solids
    gl.useProgram(this.toneProgram.program);
    gl.uniformMatrix4fv(this.toneProgram.uniforms.uViewProj, false, this.viewProjMatrix.elements);
    gl.uniform1f(this.toneProgram.uniforms.uScan, this.worldScanY);

    for (const part of this.builtGraph.solids) {
      if (part.unlit) continue;
      this.modelMatrix.multiplyMatrices(this.rootMatrix, part.matrix);
      gl.uniformMatrix4fv(this.toneProgram.uniforms.uModel, false, this.modelMatrix.elements);
      gl.uniform1f(this.toneProgram.uniforms.uTone, part.tone);
      this.drawMesh(
        this.getUploadedMesh(part.geometry, gl.TRIANGLES, true),
        this.toneProgram.attrs.aPosition,
        this.toneProgram.attrs.aNormal,
      );
    }

    // Draw edge packets
    const packetMesh = this.getUploadedMesh(this.builtGraph.packetGeometry, gl.TRIANGLES, true);
    gl.uniform1f(this.toneProgram.uniforms.uTone, 0.95);
    for (const track of this.builtGraph.packets) {
      const t = (this.packetElapsed * 0.19 + track.phase) % 1;
      track.curve.getPoint(t, this.packetPos);
      this.packetQuat.setFromAxisAngle(this.yAxis, this.packetElapsed);
      this.packetMatrix.compose(this.packetPos, this.packetQuat, this.unitScale);
      this.modelMatrix.multiplyMatrices(this.rootMatrix, this.packetMatrix);
      gl.uniformMatrix4fv(this.toneProgram.uniforms.uModel, false, this.modelMatrix.elements);
      this.drawMesh(packetMesh, this.toneProgram.attrs.aPosition, this.toneProgram.attrs.aNormal);
    }

    // Draw unlit arrowheads and polylines/edges
    gl.useProgram(this.flatProgram.program);
    for (const part of this.builtGraph.solids) {
      if (!part.unlit) continue;
      this.modelMatrix.multiplyMatrices(this.rootMatrix, part.matrix);
      this.mvpMatrix.multiplyMatrices(this.viewProjMatrix, this.modelMatrix);
      gl.uniformMatrix4fv(this.flatProgram.uniforms.uMvp, false, this.mvpMatrix.elements);
      this.colorScratch.setHex(0xffffff);
      gl.uniform3f(this.flatProgram.uniforms.uColor, this.colorScratch.r, this.colorScratch.g, this.colorScratch.b);
      this.drawMesh(
        this.getUploadedMesh(part.geometry, gl.TRIANGLES, false),
        this.flatProgram.attrs.aPosition,
        -1,
      );
    }

    for (const line of this.builtGraph.lines) {
      this.modelMatrix.multiplyMatrices(this.rootMatrix, line.matrix);
      this.mvpMatrix.multiplyMatrices(this.viewProjMatrix, this.modelMatrix);
      gl.uniformMatrix4fv(this.flatProgram.uniforms.uMvp, false, this.mvpMatrix.elements);
      this.colorScratch.setHex(greyTone(line.tone));
      gl.uniform3f(this.flatProgram.uniforms.uColor, this.colorScratch.r, this.colorScratch.g, this.colorScratch.b);
      this.drawMesh(
        this.getUploadedMesh(line.geometry, line.segments ? gl.LINES : gl.LINE_STRIP, false),
        this.flatProgram.attrs.aPosition,
        -1,
      );
    }

    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
  }

  private renderCompositeAndBloomPasses(): void {
    const gl = this.gl;
    this.uploadGridIfDirty();

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.terminalFBO.fbo);
    gl.viewport(0, 0, this.terminalFBO.width, this.terminalFBO.height);
    gl.useProgram(this.compositeProgram.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.uiTexture);
    gl.uniform1i(this.compositeProgram.uniforms.uUI, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.worldFBO.texture);
    gl.uniform1i(this.compositeProgram.uniforms.uWorld, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.glyphsTexture);
    gl.uniform1i(this.compositeProgram.uniforms.uGlyphs, 2);

    const { grid, worldRect, scan } = this.state;
    gl.uniform2f(this.compositeProgram.uniforms.uGrid, grid.cols, grid.rows);
    gl.uniform2f(this.compositeProgram.uniforms.uSourceSize, worldRect.w * CELL_WIDTH, worldRect.h * CELL_HEIGHT);
    gl.uniform4f(this.compositeProgram.uniforms.uRect, worldRect.x, worldRect.y, worldRect.w, worldRect.h);
    gl.uniform1f(this.compositeProgram.uniforms.uVisibility, this.easedVisibility);
    gl.uniform1f(this.compositeProgram.uniforms.uMosaic, this.easedMosaic);
    gl.uniform1f(this.compositeProgram.uniforms.uScan, scan);
    this.drawFullscreenQuad(this.compositeProgram.attrs.aPosition);

    // Downsample pyramid replaces WebGL 2 hardware NPOT mipmaps for bloom/haze
    gl.useProgram(this.downsampleProgram.program);
    let source = this.terminalFBO;
    for (const target of this.bloomFBOs) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, target.width, target.height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, source.texture);
      gl.uniform1i(this.downsampleProgram.uniforms.uSource, 0);
      gl.uniform2f(this.downsampleProgram.uniforms.uTexel, 1 / source.width, 1 / source.height);
      this.drawFullscreenQuad(this.downsampleProgram.attrs.aPosition);
      source = target;
    }
  }

  private renderGlassPass(): void {
    const gl = this.gl;
    this.syncDrawingBufferSize();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.glassProgram.program);

    const textures = [
      this.terminalFBO.texture,
      this.bloomFBOs[0].texture,
      this.bloomFBOs[1].texture,
      this.bloomFBOs[2].texture,
      this.bloomFBOs[3].texture,
    ];
    const samplerNames = ["uTerminal", "uBloom1", "uBloom2", "uBloom3", "uBloom4"];
    textures.forEach((tex, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(this.glassProgram.uniforms[samplerNames[unit]], unit);
    });

    const { palette, curvature, glow, gain, crt, boot } = this.state;
    gl.uniform3f(this.glassProgram.uniforms.uPhosphor, palette.rgb[0], palette.rgb[1], palette.rgb[2]);
    gl.uniform3f(this.glassProgram.uniforms.uBleed, palette.bleed[0], palette.bleed[1], palette.bleed[2]);
    gl.uniform3f(this.glassProgram.uniforms.uHaze, palette.haze[0], palette.haze[1], palette.haze[2]);
    gl.uniform2f(this.glassProgram.uniforms.uResolution, this.canvas.width, this.canvas.height);
    gl.uniform2f(this.glassProgram.uniforms.uTerminalSize, this.terminalFBO.width, this.terminalFBO.height);
    gl.uniform2f(this.glassProgram.uniforms.uPointer, this.pointerU, this.pointerV);
    gl.uniform1f(this.glassProgram.uniforms.uTime, this.glassElapsed);
    gl.uniform1f(this.glassProgram.uniforms.uCurvature, curvature);
    gl.uniform1f(this.glassProgram.uniforms.uGlow, glow);
    gl.uniform1f(this.glassProgram.uniforms.uGain, gain);
    gl.uniform1f(this.glassProgram.uniforms.uCRT, crt ? 1 : 0);
    gl.uniform1f(this.glassProgram.uniforms.uBoot, boot);
    this.drawFullscreenQuad(this.glassProgram.attrs.aPosition);
  }

  private scheduleLoop(): void {
    const tick = (now: number): void => {
      if (this.disposed) return;
      const delta = Math.min(0.1, Math.max(0, (now - this.lastTick) / 1000));
      this.lastTick = now;

      const { auto, reduced, worldVisibility, mosaic } = this.state;
      if (!reduced) {
        this.glassElapsed += delta;
        this.packetElapsed += delta;
        if (auto) this.groupSpin += delta * SPIN_RATE;
      }

      this.easedZoom = stepEase(this.easedZoom, this.zoomTarget, 9, delta, reduced);
      this.easedVisibility = stepEase(this.easedVisibility, worldVisibility, 12, delta, reduced);
      this.easedMosaic = stepEase(this.easedMosaic, mosaic, 7, delta, reduced);

      if (this.easedVisibility > 0.001) this.renderWorldPass();
      this.renderCompositeAndBloomPasses();
      this.renderGlassPass();

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  /** Stops the animation loop and deletes all allocated WebGL 1 GPU objects.
   * @returns void
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.canvas.removeEventListener("webglcontextlost", this.handleContextLost);
    this.canvas.removeEventListener("webglcontextrestored", this.handleContextRestored);

    const gl = this.gl;
    this.clearMeshCache();
    this.builtGraph.dispose();
    gl.deleteBuffer(this.quadBuffer);
    gl.deleteTexture(this.uiTexture);
    gl.deleteTexture(this.glyphsTexture);
    deleteFBO(gl, this.worldFBO);
    deleteFBO(gl, this.terminalFBO);
    for (const fbo of this.bloomFBOs) deleteFBO(gl, fbo);

    gl.deleteProgram(this.toneProgram.program);
    gl.deleteProgram(this.flatProgram.program);
    gl.deleteProgram(this.compositeProgram.program);
    gl.deleteProgram(this.downsampleProgram.program);
    gl.deleteProgram(this.glassProgram.program);
  }
}
