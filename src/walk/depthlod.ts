/** Depth reads that are safe inside loops, for the walk's post effects.
 *
 * postprocessing's `readDepth()` samples with `texture2D`, which takes
 * screen-space gradients. Direct3D's shader compiler (Chrome and Edge on
 * Windows run WebGL through ANGLE on D3D11) refuses gradient instructions
 * inside a loop whose flow can differ between neighbouring pixels: an exit
 * on a per-pixel test, or a loop nested under one. The effect program then
 * fails to link, and the failing draw-time recompile loses the whole
 * context. Depth is one texel per pixel with no mips, so level 0 is exactly
 * what `texture2D` would read; `textureLod` takes no gradients.
 *
 * `depthAt(name)` returns a GLSL function `float name(vec2 uv)` that mirrors
 * `readDepth()` (packing, logarithmic and reversed depth) at level 0.
 */
export const depthAt = (name: string): string => /* glsl */ `
  float ${name}(const in vec2 uv) {
  #if DEPTH_PACKING == 3201
    float depth = unpackRGBAToDepth(textureLod(depthBuffer, uv, 0.0));
  #else
    float depth = textureLod(depthBuffer, uv, 0.0).r;
  #endif
  #if defined(USE_LOGARITHMIC_DEPTH_BUFFER) || defined(LOG_DEPTH)
    float d = pow(2.0, depth * log2(cameraFar + 1.0)) - 1.0;
    float a = cameraFar / (cameraFar - cameraNear);
    float b = cameraFar * cameraNear / (cameraNear - cameraFar);
    depth = a + b / d;
  #elif defined(USE_REVERSED_DEPTH_BUFFER)
    depth = 1.0 - depth;
  #endif
    return depth;
  }
`;
