import type { GlyphMatrix } from "../glyph-matrix.svelte";
import type { Screen } from "../scene-view.svelte";
import { WGL1_DOWNSAMPLE_FRAGMENT, WGL1_GLASS_FRAGMENT, WGL1_QUAD_VERTEX } from "./webgl1-shaders";

interface CompiledProgram {
  program: WebGLProgram;
  attrs: Record<string, number>;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

interface RenderFBO {
  fbo: WebGLFramebuffer;
  texture: WebGLTexture;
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

/** Allocates a NPOT-compatible RGBA framebuffer. */
function createFBO(
  gl: WebGLRenderingContext,
  width: number,
  height: number,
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

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return { fbo, texture, width: w, height: h };
}

/** Resizes an existing FBO texture in place. */
function resizeFBO(gl: WebGLRenderingContext, target: RenderFBO, width: number, height: number): void {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  if (target.width === w && target.height === h) return;
  target.width = w;
  target.height = h;
  gl.bindTexture(gl.TEXTURE_2D, target.texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
}

/** Releases a bloom framebuffer and texture. */
function deleteFBO(gl: WebGLRenderingContext, target: RenderFBO): void {
  gl.deleteFramebuffer(target.fbo);
  gl.deleteTexture(target.texture);
}

/** WebGL 1 uses four downsampled textures for the terminal glow. */
export class WebGL1TerminalRenderer {
  private readonly gl: WebGLRenderingContext;
  private readonly downsampleProgram: CompiledProgram;
  private readonly glassProgram: CompiledProgram;
  private readonly quadBuffer: WebGLBuffer;
  private readonly uiTexture: WebGLTexture;
  private readonly bloomFBOs: RenderFBO[];
  private lastGridCanvas: HTMLCanvasElement | null = null;
  private lastPaintCount = -1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onError: (reason: string) => void,
  ) {
    const context =
      canvas.getContext("webgl", {
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        powerPreference: "high-performance",
      }) ??
      canvas.getContext("experimental-webgl", {
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        powerPreference: "high-performance",
      });

    if (!context) {
      throw new Error("WebGL 1 context unavailable");
    }

    this.gl = context as WebGLRenderingContext;

    const gl = this.gl;
    gl.clearColor(0, 0, 0, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);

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

    const texture = gl.createTexture();
    if (!texture) throw new Error("Unable to allocate WebGL 1 texture");
    this.uiTexture = texture;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.bloomFBOs = Array.from({ length: 4 }, () => createFBO(gl, 1, 1));
    canvas.addEventListener("webglcontextlost", this.handleContextLost);
  }

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.onError("WebGL 1 context lost");
  };

  private drawFullscreenQuad(posLoc: number): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disableVertexAttribArray(posLoc);
  }

  private uploadGrid(grid: GlyphMatrix): void {
    if (grid.canvas === this.lastGridCanvas && grid.paintCount === this.lastPaintCount) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.uiTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, grid.canvas);
    this.lastGridCanvas = grid.canvas;
    this.lastPaintCount = grid.paintCount;

    gl.useProgram(this.downsampleProgram.program);
    let source = { texture: this.uiTexture, width: grid.canvas.width, height: grid.canvas.height };
    for (const target of this.bloomFBOs) {
      resizeFBO(gl, target, Math.floor(source.width / 2), Math.floor(source.height / 2));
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

  draw(grid: GlyphMatrix, screen: Screen): void {
    const gl = this.gl;
    this.uploadGrid(grid);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.glassProgram.program);

    const textures = [
      this.uiTexture,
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

    const { palette, lens, glow, gain, crt, boot } = screen;
    gl.uniform3f(this.glassProgram.uniforms.uPhosphor, palette.rgb[0], palette.rgb[1], palette.rgb[2]);
    gl.uniform3f(this.glassProgram.uniforms.uBleed, palette.bleed[0], palette.bleed[1], palette.bleed[2]);
    gl.uniform3f(this.glassProgram.uniforms.uHaze, palette.haze[0], palette.haze[1], palette.haze[2]);
    gl.uniform2f(this.glassProgram.uniforms.uResolution, this.canvas.width, this.canvas.height);
    gl.uniform2f(this.glassProgram.uniforms.uTerminalSize, grid.canvas.width, grid.canvas.height);
    gl.uniform2f(this.glassProgram.uniforms.uPointer, screen.pointerX, screen.pointerY);
    gl.uniform1f(this.glassProgram.uniforms.uTime, screen.crtTime);
    gl.uniform1f(this.glassProgram.uniforms.uCurvature, lens);
    gl.uniform1f(this.glassProgram.uniforms.uGlow, glow);
    gl.uniform1f(this.glassProgram.uniforms.uGain, gain);
    gl.uniform1f(this.glassProgram.uniforms.uCRT, crt ? 1 : 0);
    gl.uniform1f(this.glassProgram.uniforms.uBoot, boot);
    this.drawFullscreenQuad(this.glassProgram.attrs.aPosition);
  }

  dispose(): void {
    this.canvas.removeEventListener("webglcontextlost", this.handleContextLost);
    const gl = this.gl;
    gl.deleteBuffer(this.quadBuffer);
    gl.deleteTexture(this.uiTexture);
    for (const fbo of this.bloomFBOs) deleteFBO(gl, fbo);
    gl.deleteProgram(this.downsampleProgram.program);
    gl.deleteProgram(this.glassProgram.program);
  }
}
