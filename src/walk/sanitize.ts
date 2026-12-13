/** Keep NaN and out-of-range values out of the post-processing chain.
 *
 * One pass runs right after the scene render as a safeguard: the composer
 * renders into a half-float buffer, which overflows to infinity above 65504,
 * and a blur (bloom, AO) would spread a single bad pixel into a block. It caps
 * every pixel and zeroes any NaN.
 *
 * A second one sits just before the film grain: contrast and saturation can
 * push the darkest pixels a hair below zero, and the grain's soft-light blend
 * takes a square root, which turns those into NaN (black, with the edges of
 * whatever texture was darkest). Clamping there keeps the grade honest. */
import { Effect } from "postprocessing";

const fragment = /* glsl */ `
  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec3 c = inputColor.rgb;
    if (any(isnan(c))) c = vec3(0.0);
    outputColor = vec4(clamp(c, 0.0, 64.0), inputColor.a);
  }
`;

export class SanitizeEffect extends Effect {
  constructor(name = "SanitizeEffect") {
    super(name, fragment);
  }
}
