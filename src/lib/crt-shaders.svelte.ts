/** TSL fullscreen composite and CRT glass materials for WebGPU (WGSL) and WebGL 2 (GLSL).
 *
 * All texture sampling uses explicit mip level reads (`level(...)`) and `select()`
 * masks rather than early returns or non-uniform control flow branches, keeping the
 * generated WGSL valid under WebGPU's strict uniform control-flow rules across
 * Chrome, Edge, Firefox and Safari.
 */

import { type Texture, Vector2, Vector3, Vector4 } from "three";
import {
  abs,
  clamp,
  dot,
  exp,
  exp2,
  float,
  floor,
  fract,
  int,
  max,
  min,
  mix,
  mod,
  positionGeometry,
  pow,
  screenUV,
  select,
  sin,
  smoothstep,
  step,
  texture,
  textureSize,
  uniform,
  uniformTexture,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import {
  NodeMaterial,
  type Node,
  type TextureNode,
  type UniformNode,
} from "three/webgpu";

/** Mutable uniforms driving the ASCII/world compositing pass. */
export interface CompositeMaterialHandle {
  material: NodeMaterial;
  uUI: TextureNode;
  uWorld: TextureNode;
  uGlyphs: TextureNode;
  uGrid: UniformNode<"vec2">;
  uSourceSize: UniformNode<"vec2">;
  uRect: UniformNode<"vec4">;
  uVisibility: UniformNode<"float">;
  uMosaic: UniformNode<"float">;
  uScan: UniformNode<"float">;
}

/** Mutable uniforms driving the CRT phosphor, curvature and scanline pass. */
export interface GlassMaterialHandle {
  material: NodeMaterial;
  uTerminal: TextureNode;
  uPhosphor: UniformNode<"vec3">;
  uBleed: UniformNode<"vec3">;
  uHaze: UniformNode<"vec3">;
  uResolution: UniformNode<"vec2">;
  uPointer: UniformNode<"vec2">;
  uTime: UniformNode<"float">;
  uCurvature: UniformNode<"float">;
  uGlow: UniformNode<"float">;
  uGain: UniformNode<"float">;
  uCRT: UniformNode<"float">;
  uBoot: UniformNode<"float">;
}

/** Builds the fullscreen ASCII + world compositing pass material in TSL.
 * Canvas-backed textures (`uUI` and `uGlyphs`) must set `flipY = false` so top-down
 * `screenUV` coordinates agree identically across both WebGPU and WebGL 2 backends.
 * @param ui Texture initial glyph-grid canvas texture
 * @param world Texture world render-target color texture
 * @param glyphs Texture 16-glyph density ramp texture
 * @returns CompositeMaterialHandle material and live uniform handles
 */
export function createCompositeMaterial(
  ui: Texture,
  world: Texture,
  glyphs: Texture,
): CompositeMaterialHandle {
  const uUI = uniformTexture(ui);
  const uWorld = uniformTexture(world);
  const uGlyphs = uniformTexture(glyphs);
  const uGrid = uniform(new Vector2(1, 1));
  const uSourceSize = uniform(new Vector2(1, 1));
  const uRect = uniform(new Vector4());
  const uVisibility = uniform(1);
  const uMosaic = uniform(0);
  const uScan = uniform(0);

  const cell = screenUV.mul(uGrid);
  const uiColor = texture(uUI, screenUV, 0).rgb;

  const index = floor(cell).sub(uRect.xy);
  const sampleUv = index.add(0.5).div(max(uRect.zw, vec2(1.0)));
  const d = vec2(1.0).div(max(uSourceSize, vec2(1.0)));

  const s0 = texture(uWorld, sampleUv, 0).rgb;
  const s1 = texture(uWorld, sampleUv.add(vec2(d.x.mul(3.0), 0.0)), 0).rgb;
  const s2 = texture(uWorld, sampleUv.sub(vec2(d.x.mul(3.0), 0.0)), 0).rgb;
  const s3 = texture(uWorld, sampleUv.add(vec2(0.0, d.y.mul(4.0))), 0).rgb;
  const s4 = texture(uWorld, sampleUv.sub(vec2(0.0, d.y.mul(4.0))), 0).rgb;
  const dilated = max(max(max(s0, s1), max(s2, s3)), s4);

  const rawIntensity = dot(dilated, vec3(0.299, 0.587, 0.114));
  const scaled = rawIntensity.mul(2.25);
  // Guard pow(0, 0.7) because strict WGSL implementations can produce NaN at zero.
  const baseLuminance = select(
    scaled.greaterThan(1e-5),
    clamp(pow(max(scaled, 1e-5), 0.7), 0.0, 1.0),
    0.0,
  );
  const scanBoost = float(0.45).mul(
    float(1.0).sub(smoothstep(0.0, 1.3, abs(cell.y.sub(uRect.y.add(uScan.mul(uRect.w)))))),
  );
  const scanActive = uScan.greaterThanEqual(0.0).and(rawIntensity.greaterThan(0.008));
  const luminance = select(scanActive, min(1.0, baseLuminance.add(scanBoost)), baseLuminance);

  const glyphIndex = floor(luminance.mul(15.99));
  const within = fract(cell);
  const glyph = texture(uGlyphs, vec2(glyphIndex.add(within.x).div(16.0), within.y), 0).r;

  const mosaicLevel = step(0.1, luminance).mul(float(0.35).add(step(0.5, luminance).mul(0.65)));
  const mosaicCellMask = step(0.1, within.x)
    .mul(step(within.x, 0.9))
    .mul(step(0.05, within.y))
    .mul(step(within.y, 0.95));
  const mosaic = mosaicLevel.mul(mosaicCellMask);
  const ink = mix(glyph, mosaic, uMosaic);
  const projected = vec3(0.91).mul(ink).mul(float(0.28).add(luminance.mul(0.85)));

  const inWorld = uVisibility
    .greaterThan(0.001)
    .and(cell.x.greaterThanEqual(uRect.x))
    .and(cell.x.lessThan(uRect.x.add(uRect.z)))
    .and(cell.y.greaterThanEqual(uRect.y))
    .and(cell.y.lessThan(uRect.y.add(uRect.w)));

  const outputColor = select(inWorld, max(uiColor, projected.mul(uVisibility)), uiColor);

  const material = new NodeMaterial();
  material.depthTest = false;
  material.depthWrite = false;
  material.vertexNode = vec4(positionGeometry.xy, 0.0, 1.0);
  material.fragmentNode = vec4(outputColor, 1.0);

  return {
    material,
    uUI,
    uWorld,
    uGlyphs,
    uGrid,
    uSourceSize,
    uRect,
    uVisibility,
    uMosaic,
    uScan,
  };
}

/** Multi-tap mip bloom helper over the offscreen composited terminal buffer.
 * @param tex TextureNode source terminal buffer with mipmaps enabled
 * @param sampleUv Node<"vec2"> normalized top-down UV coordinates
 * @param lod number fractional mipmap level to sample
 * @param texel Node<"vec2"> inverse mip-0 texture size
 * @returns Node<"float"> scalar blurred intensity
 */
function sampleBloomLod(
  tex: TextureNode,
  sampleUv: Node<"vec2">,
  lod: number,
  texel: Node<"vec2">,
): Node<"float"> {
  const offset = texel.mul(exp2(lod)).mul(0.8);
  const diagA = sampleUv.add(offset);
  const diagB = sampleUv.sub(offset);
  const diagC = sampleUv.add(vec2(offset.x, offset.y.negate()));
  const diagD = sampleUv.add(vec2(offset.x.negate(), offset.y));
  return texture(tex, sampleUv, lod)
    .r.mul(0.4)
    .add(texture(tex, diagA, lod).r.mul(0.15))
    .add(texture(tex, diagB, lod).r.mul(0.15))
    .add(texture(tex, diagC, lod).r.mul(0.15))
    .add(texture(tex, diagD, lod).r.mul(0.15));
}

/** Builds the fullscreen CRT glass pass material in TSL (lens, phosphor, bloom, scanlines).
 * @param terminal Texture mipmapped composited terminal texture
 * @returns GlassMaterialHandle material and live uniform handles
 */
export function createGlassMaterial(terminal: Texture): GlassMaterialHandle {
  const uTerminal = uniformTexture(terminal);
  const uPhosphor = uniform(new Vector3(1, 1, 1));
  const uBleed = uniform(new Vector3(1, 1, 1));
  const uHaze = uniform(new Vector3(1, 1, 1));
  const uResolution = uniform(new Vector2(1, 1));
  const uPointer = uniform(new Vector2());
  const uTime = uniform(0);
  const uCurvature = uniform(0.085);
  const uGlow = uniform(0.9);
  const uGain = uniform(1);
  const uCRT = uniform(1);
  const uBoot = uniform(0);

  // Express lens warp using bottom-up p.y matching the reference's barrel & pointer math,
  // then map back to top-down sample coordinates for TSL TextureNode parity.
  const p = vec2(screenUV.x.mul(2.0).sub(1.0), float(1.0).sub(screenUV.y.mul(2.0)));
  const warped = vec2(
    p.x.mul(float(1.0).add(p.y.mul(p.y).mul(uCurvature))),
    p.y.mul(float(1.0).add(p.x.mul(p.x).mul(uCurvature).mul(0.72))),
  );
  const pointerTilt = uPointer.mul(0.009).mul(float(1.0).sub(min(dot(p, p).mul(0.45), 1.0)));
  const lens = warped.add(pointerTilt);
  const uv = vec2(lens.x.mul(0.5).add(0.5), float(0.5).sub(lens.y.mul(0.5)));

  const texDimensions = textureSize(uTerminal, int(0)) as unknown as Node<"uvec2">;
  const texel = vec2(1.0).div(max(vec2(texDimensions), vec2(1.0)));
  const inBounds = uv.x
    .greaterThanEqual(0.0)
    .and(uv.x.lessThanEqual(1.0))
    .and(uv.y.greaterThanEqual(0.0))
    .and(uv.y.lessThanEqual(1.0));

  const sampledCore = select(inBounds, texture(uTerminal, uv, 0.0).rgb, vec3(0.0));
  const bleedShift = vec2(texel.x.mul(5.0), 0.0);
  const hazeShift = vec2(texel.x.mul(44.0), 0.0);

  const soft = texture(uTerminal, uv, 1.0).r;
  const near = sampleBloomLod(uTerminal, uv.sub(bleedShift), 2.0, texel);
  const mid = sampleBloomLod(uTerminal, uv.sub(bleedShift), 3.5, texel);
  const far = sampleBloomLod(uTerminal, uv.add(hazeShift), 5.0, texel);

  const core = mix(sampledCore.r, soft, float(0.2).mul(min(uGlow, 1.0)));
  const bleed = near
    .mul(mix(uPhosphor, uBleed, 0.5))
    .mul(0.38)
    .add(mid.mul(uBleed).mul(0.72));
  const haze = far.mul(uHaze).mul(0.6);

  // Keep the ink's chroma through the monochrome bloom pass.
  const primary = sampledCore.sub(sampledCore.r).add(core).mul(uPhosphor).mul(float(1.0).add(uGlow.mul(0.3)));
  const bleedAdded = primary.add(
    bleed.mul(uGlow).mul(float(1.0).sub(smoothstep(0.0, 0.8, core).mul(0.2))),
  );
  const hazeAdded = bleedAdded.add(
    haze.mul(uGlow).mul(float(1.0).sub(smoothstep(0.0, 0.8, core).mul(0.9))),
  );
  const shouldered = mix(
    hazeAdded,
    vec3(0.8).add(vec3(0.2).mul(vec3(1.0).sub(exp(hazeAdded.sub(0.8).negate().div(0.2))))),
    step(0.8, hazeAdded),
  );

  const lineY = uv.y.mul(min(float(0.5).div(texel.y), uResolution.y.div(2.6)));
  const field = mod(floor(uTime.mul(30.0)), 2.0);
  const stale = mod(floor(lineY).add(field), 2.0);
  const beam = sin(fract(lineY).mul(Math.PI));
  const scanFactor = float(1.0)
    .sub(uCRT.mul(float(0.16).mul(float(1.0).sub(beam)).add(stale.mul(0.08))))
    .mul(float(1.0).add(uCRT.mul(0.12)));

  const grainSeed = dot(floor(uv.mul(uResolution)), vec2(12.9898, 78.233)).add(
    floor(uTime.mul(12.0)),
  );
  const grain = fract(sin(grainSeed).mul(43758.5453));
  const grainFactor = float(1.0).add(grain.sub(0.5).mul(0.04).mul(uCRT));

  const edge = clamp(
    float(1.0)
      .sub(pow(max(abs(lens.x), 1e-6), 7.0))
      .mul(float(1.0).sub(pow(max(abs(lens.y), 1e-6), 7.0))),
    0.0,
    1.0,
  );
  const vignette = pow(max(edge, 1e-6), 0.27);
  const aperture = smoothstep(0.0, 0.035, uBoot.sub(abs(screenUV.y.sub(0.5)).mul(2.0)));

  const shaded = shouldered
    .mul(scanFactor)
    .mul(grainFactor)
    .mul(vignette)
    .mul(uGain)
    .mul(aperture);
  const finalColor = select(inBounds, shaded, vec3(0.0));

  const material = new NodeMaterial();
  material.depthTest = false;
  material.depthWrite = false;
  material.vertexNode = vec4(positionGeometry.xy, 0.0, 1.0);
  material.fragmentNode = vec4(finalColor, 1.0);

  return {
    material,
    uTerminal,
    uPhosphor,
    uBleed,
    uHaze,
    uResolution,
    uPointer,
    uTime,
    uCurvature,
    uGlow,
    uGain,
    uCRT,
    uBoot,
  };
}
