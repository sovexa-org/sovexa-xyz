/** Short-range contact occlusion, after the 18-tap `contact()` in
 * tokyo-platform's film pass.
 *
 * N8AO works at a ~1 m radius and half resolution, so it shades rooms and
 * alleys but leaves the last few centimetres where a bin, a vending machine,
 * a bicycle tyre or a kerb meets the ground looking pasted on. This effect
 * adds that fine crease at full resolution:
 *
 * - each pixel's view-space position is rebuilt from depth (getViewZ plus the
 *   projection's scale and off-centre terms, so jittered or shifted frusta
 *   still line up);
 * - a normal comes from the four neighbouring depth taps, taking the smaller
 *   step on each axis so silhouettes don't tilt it (no normal buffer needed);
 * - ~16 taps on a golden-angle spiral within a disc whose world radius is
 *   `radius` (5–25 cm), rotated per pixel by interleaved gradient noise that
 *   shifts every frame (TAA-free, it reads as fine grain under the film pass);
 * - each tap counts by how far above the tangent plane it rises (a horizon
 *   term), times a range falloff that drops to zero at `radius`, so a pole in
 *   front of a far wall does not throw a halo on it;
 * - the result is faded out between `fadeStart` and `fadeEnd` metres (pixels
 *   beyond it return before any taps), held to [minimum, 1], and eased off on
 *   bright pixels so lamps and neon are never dimmed. It only ever darkens.
 *
 * Attributes: EffectAttribute.DEPTH only. It samples the depth buffer at
 * neighbouring pixels but never reads inputBuffer away from the current
 * pixel, so it does NOT need EffectAttribute.CONVOLUTION and may share an
 * EffectPass with other non-convolution effects (e.g. Mist/Halo). Place it
 * before bloom/film so the crease sits under the glow, not on top of it. */
import { BlendFunction, Effect, EffectAttribute } from "postprocessing";
import { Uniform, Vector4, type PerspectiveCamera } from "three";
import { depthAt } from "./depthlod";

const TAPS = 16;

const contact = /* glsl */ `
  ${depthAt("contactDepth")}
  #define CONTACT_TAPS ${TAPS}
  uniform vec4 projInfo;   // 1/P00, 1/P11, P20, P21
  uniform float radius;     // world metres
  uniform float intensity;
  uniform float minimum;
  uniform float fadeStart;
  uniform float fadeEnd;
  uniform float frame;
  uniform int taps;         // <= CONTACT_TAPS

  vec3 contactView(vec2 uv, float z) {
    // clip.x = P00 x + P20 z, clip.w = -z  =>  x = -z (ndc.x + P20) / P00
    return vec3(-z * (uv * 2.0 - 1.0 + projInfo.zw) * projInfo.xy, z);
  }

  vec3 contactAt(vec2 uv) {
    return contactView(uv, getViewZ(contactDepth(uv)));
  }

  void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
    outputColor = inputColor;
    float z = getViewZ(depth);
    float dist = -z;
    if (depth >= 0.99999 || dist >= fadeEnd || dist <= 0.0 || radius <= 0.0 || intensity <= 0.0) return;

    vec3 p = contactView(uv, z);

    // Normal from the smaller of the forward/backward steps on each axis.
    vec2 tx = vec2(texelSize.x, 0.0);
    vec2 ty = vec2(0.0, texelSize.y);
    vec3 a = contactAt(uv + tx) - p;
    vec3 b = p - contactAt(uv - tx);
    vec3 c = contactAt(uv + ty) - p;
    vec3 d = p - contactAt(uv - ty);
    vec3 cr = cross(abs(a.z) < abs(b.z) ? a : b, abs(c.z) < abs(d.z) ? c : d);
    float cl = length(cr);
    if (!(cl > 1e-10)) return;
    vec3 n = cr / cl;
    if (dot(n, p) > 0.0) n = -n;

    // World radius to pixels; tiny or huge discs are clamped.
    float rpx = clamp(radius * 0.5 / (dist * projInfo.y * texelSize.y), 0.0, 64.0);
    if (rpx < 1.5) return;

    // Interleaved gradient noise, shifted each frame.
    vec2 fc = gl_FragCoord.xy + 5.588238 * mod(frame, 64.0);
    float ign = fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715))));
    float ang = 6.2831853 * ign;
    vec2 dir = vec2(cos(ang), sin(ang));
    const mat2 golden = mat2(-0.7373688, 0.6754903, -0.6754903, -0.7373688);

    float r2 = radius * radius;
    float occ = 0.0;
    for (int i = 0; i < CONTACT_TAPS; i++) {
      if (i >= taps) break;
      float t = (float(i) + ign) / float(taps);
      vec2 q = uv + floor(dir * (1.0 + rpx * t * t) + 0.5) * texelSize;
      q = clamp(q, vec2(0.0), vec2(1.0));
      vec3 v = contactAt(q) - p;
      float vv = dot(v, v);
      float horizon = max(0.0, dot(n, v) * inversesqrt(max(vv, 1e-8)) - 0.1);
      occ += horizon * max(0.0, 1.0 - vv / r2);
      dir = golden * dir;
    }
    occ /= float(taps);

    float fade = 1.0 - smoothstep(fadeStart, fadeEnd, dist);
    float luma = dot(inputColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    float lit = smoothstep(0.6, 2.0, luma);
    float ao = clamp(1.0 - occ * intensity * 2.0 * fade * (1.0 - lit), minimum, 1.0);
    if (!(ao >= minimum)) ao = 1.0; // NaN guard
    outputColor = vec4(inputColor.rgb * ao, inputColor.a);
  }
`;

export interface ContactShadowOptions {
  /** World-space reach of the crease in metres (0.05–0.25). */
  radius?: number;
  /** Strength; 1 is a subtle default, 2 is heavy. */
  intensity?: number;
  /** Darkest multiplier the effect may apply (0.6 = at most 40% darker). */
  minimum?: number;
  /** Distance in metres where the effect starts to fade. */
  fadeStart?: number;
  /** Distance in metres beyond which it is fully off (and skips its taps). */
  fadeEnd?: number;
}

export class ContactShadowEffect extends Effect {
  private readonly camera: PerspectiveCamera;
  private frame = 0;

  constructor(
    camera: PerspectiveCamera,
    { radius = 0.15, intensity = 1, minimum = 0.6, fadeStart = 8, fadeEnd = 22 }: ContactShadowOptions = {},
  ) {
    super("ContactShadowEffect", contact, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, Uniform>([
        ["projInfo", new Uniform(new Vector4(1, 1, 0, 0))],
        ["radius", new Uniform(radius)],
        ["intensity", new Uniform(intensity)],
        ["minimum", new Uniform(minimum)],
        ["fadeStart", new Uniform(fadeStart)],
        ["fadeEnd", new Uniform(fadeEnd)],
        ["frame", new Uniform(0)],
        ["taps", new Uniform(TAPS)],
      ]),
    });
    this.camera = camera;
  }

  private setU(name: string, v: number): void {
    this.uniforms.get(name)!.value = v;
  }
  private getU(name: string): number {
    return this.uniforms.get(name)!.value as number;
  }

  /** World-space reach in metres. */
  get radius(): number {
    return this.getU("radius");
  }
  set radius(v: number) {
    this.setU("radius", Math.max(0, v));
  }
  /** Strength multiplier (1 = subtle default). */
  get intensity(): number {
    return this.getU("intensity");
  }
  set intensity(v: number) {
    this.setU("intensity", Math.max(0, v));
  }
  /** Darkest multiplier allowed, in [0, 1]. */
  get minimum(): number {
    return this.getU("minimum");
  }
  set minimum(v: number) {
    this.setU("minimum", Math.min(1, Math.max(0, v)));
  }
  /** Taps per pixel, 1..16 (quality knob; a uniform, no recompile). */
  get taps(): number {
    return this.getU("taps");
  }
  set taps(v: number) {
    this.setU("taps", Math.max(1, Math.min(TAPS, Math.round(v))));
  }
  /** Distance (m) where fading begins. */
  get fadeStart(): number {
    return this.getU("fadeStart");
  }
  set fadeStart(v: number) {
    this.setU("fadeStart", Math.max(0, v));
  }
  /** Distance (m) beyond which the effect is off. */
  get fadeEnd(): number {
    return this.getU("fadeEnd");
  }
  set fadeEnd(v: number) {
    this.setU("fadeEnd", Math.max(0, v));
  }

  override update(): void {
    const e = this.camera.projectionMatrix.elements;
    // Column-major: P00 = e[0], P11 = e[5], P20 = e[8], P21 = e[9].
    (this.uniforms.get("projInfo")!.value as Vector4).set(1 / e[0], 1 / e[5], e[8], e[9]);
    // fadeEnd must sit past fadeStart for smoothstep to be defined.
    if (this.fadeEnd <= this.fadeStart) this.setU("fadeEnd", this.fadeStart + 0.01);
    this.frame = (this.frame + 1) % 64;
    this.setU("frame", this.frame);
  }
}
