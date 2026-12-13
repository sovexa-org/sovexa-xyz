/** The camera's film: tone curve, grade, lens and grain in one effect, after
 * tokyo-platform's cameraFilm pass.
 *
 * - A filmic shoulder that rolls highlights off smoothly and desaturates them
 *   a little as they burn, the way neon blooms to white on a real sensor.
 * - A faint blue lift in the deepest shadows instead of crushed black.
 * - Mild barrel distortion and a radial vignette from the lens.
 * - Grain added in display space, scaled down in bright areas, so it never
 *   touches the maths of the grade (no square roots of negatives here). */
import { Effect } from "postprocessing";
import { Uniform } from "three";

const fragment = /* glsl */ `
  uniform float exposure;
  uniform float saturation;
  uniform float time;

  vec3 shoulder(vec3 x) {
    x = max(x - vec3(0.004), vec3(0.0));
    float y = dot(x, vec3(0.24, 0.68, 0.08));
    x = mix(x, vec3(y), 0.09 * smoothstep(1.0, 4.0, y));
    vec3 f = (x * (2.46 * x + 0.04)) / (x * (2.43 * x + 0.76) + 0.147);
    return clamp(f, 0.0, 1.0);
  }

  float hash(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

  vec3 toDisplay(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
  vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }

  void mainUv(inout vec2 uv) {
    vec2 lens = uv * 2.0 - 1.0;
    float r2 = dot(lens, lens);
    uv = 0.5 + 0.5 * lens * (0.955 + 0.022 * r2);
  }

  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec2 lens = uv * 2.0 - 1.0;
    float r2 = dot(lens, lens);
    vec3 c = max(inputColor.rgb, vec3(0.0)) * (1.0 - 0.2 * r2);
    vec3 film = shoulder(exposure * c);
    float luma = dot(film, vec3(0.23, 0.69, 0.08));
    film = max(mix(vec3(luma), film, saturation), vec3(0.0));
    film += vec3(0.0015, 0.004, 0.009) * (1.0 - smoothstep(0.0, 0.3, luma));
    vec3 shown = toDisplay(clamp(film, 0.0, 1.0));
    float grain = hash(gl_FragCoord.xy + fract(time * 13.0) * 243.0) - 0.5;
    shown += grain * (0.03 - 0.016 * luma);
    outputColor = vec4(toLinear(clamp(shown, 0.0, 1.0)), inputColor.a);
  }
`;

export class FilmEffect extends Effect {
  constructor({ exposure = 1.1, saturation = 1.04 } = {}) {
    super("FilmEffect", fragment, {
      uniforms: new Map<string, Uniform>([
        ["exposure", new Uniform(exposure)],
        ["saturation", new Uniform(saturation)],
        ["time", new Uniform(0)],
      ]),
    });
  }

  override update(_renderer: unknown, _input: unknown, delta?: number): void {
    const t = this.uniforms.get("time")!;
    t.value += delta ?? 0.016;
  }
}
