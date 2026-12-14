/** Two camera effects learned from tokyo-platform's film pass, plus a third
 * for our wet night air.
 *
 * - MotionBlurEffect: each pixel's world position, rebuilt from depth, is
 *   projected with last frame's camera to find how far it moved on screen.
 *   The image is smeared along that path for a short shutter, with taps that
 *   land on a different depth discarded so edges don't bleed.
 * - Chromatic aberration rides along in the same pass: red and blue sampled
 *   a hair outward and inward, growing towards the frame's edge and with
 *   camera speed, like a cheap lens.
 * - HaloEffect: light scattered towards the eye by the misty air around the
 *   street lamps and lanterns. For each light, the single-scattering integral
 *   along the view ray up to the visible surface has a closed form
 *   (atan(t-b)/h + atan(b)/h) / h; spot lights also take their cone at the
 *   ray's closest approach, so the lamps throw soft beams. */
import { BlendFunction, Effect, EffectAttribute } from "postprocessing";
import { Matrix4, Uniform, Vector3, Vector4, type Camera, type Light, type PerspectiveCamera, type SpotLight } from "three";
import { NearestLights } from "./quality";
import { depthAt } from "./depthlod";

const blur = /* glsl */ `
  ${depthAt("blurDepth")}
  uniform mat4 inverseViewProjection;
  uniform mat4 previousViewProjection;
  uniform float shutter;

  vec3 worldAt(vec2 uv, float depth) {
    vec4 p = inverseViewProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }

  void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
    vec2 lens = uv * 2.0 - 1.0;
    float r2 = dot(lens, lens);

    vec4 before = previousViewProjection * vec4(worldAt(uv, depth), 1.0);
    vec2 velocity = before.w > 0.01 ? uv - (before.xy / before.w * 0.5 + 0.5) : vec2(0.0);
    vec2 smear = velocity * shutter;
    float extent = length(smear / texelSize);
    smear *= min(1.0, 14.0 / max(extent, 1e-3));

    vec2 ca = lens * r2 * (0.0011 + 0.004 * min(length(velocity) * 6.0, 1.0));
    vec3 center = vec3(texture2D(inputBuffer, uv + ca).r, inputColor.g, texture2D(inputBuffer, uv - ca).b);
    if (extent < 1.0) { outputColor = vec4(center, inputColor.a); return; }

    float z = getViewZ(depth);
    vec3 sum = vec3(0.0);
    float n = 0.0;
    for (int i = -3; i <= 3; i++) {
      vec2 q = uv + smear * (float(i) / 6.0);
      float w = 1.0 - smoothstep(0.02, 0.18, abs(getViewZ(blurDepth(q)) / z - 1.0));
      sum += textureLod(inputBuffer, q, 0.0).rgb * w;
      n += w;
    }
    vec3 moved = n > 0.0 ? sum / n : center;
    outputColor = vec4(mix(center, moved, 0.8 * smoothstep(1.0, 3.5, extent)), inputColor.a);
  }
`;

export class MotionBlurEffect extends Effect {
  private readonly camera: Camera;
  private readonly current = new Matrix4();
  private readonly previous = new Matrix4();
  private primed = false;

  constructor(camera: Camera, { exposure = 0.008 } = {}) {
    super("MotionBlurEffect", blur, {
      attributes: EffectAttribute.CONVOLUTION | EffectAttribute.DEPTH,
      uniforms: new Map<string, Uniform>([
        ["inverseViewProjection", new Uniform(new Matrix4())],
        ["previousViewProjection", new Uniform(new Matrix4())],
        ["shutter", new Uniform(0)],
      ]),
    });
    this.camera = camera;
    this.exposure = exposure;
  }

  /** Seconds the virtual shutter stays open. */
  exposure: number;

  override update(_renderer: unknown, _input: unknown, delta?: number): void {
    const dt = Math.max(delta ?? 1 / 60, 1e-3);
    this.current.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    if (!this.primed) this.previous.copy(this.current);
    this.primed = true;
    this.uniforms.get("previousViewProjection")!.value.copy(this.previous);
    (this.uniforms.get("inverseViewProjection")!.value as Matrix4).copy(this.current).invert();
    // A long frame would smear too far: cap the shutter at most of a frame.
    this.uniforms.get("shutter")!.value = Math.min(0.75, this.exposure / dt);
    this.previous.copy(this.current);
  }
}

const MAX_HALOS = 16;

const halo = /* glsl */ `
  ${depthAt("haloDepth")}
  #define MAX_HALOS ${MAX_HALOS}
  uniform mat4 inverseViewProjection;
  uniform mat4 viewProjection;
  uniform vec3 eye;
  uniform float density;
  uniform float starGain;
  uniform int haloCount;
  uniform int starTaps;    // depth taps per star test, 1..4
  uniform vec3 haloPosition[MAX_HALOS];
  uniform vec3 haloColor[MAX_HALOS];
  uniform vec4 haloCone[MAX_HALOS]; // direction xyz, cos outer (or -2 for a point light)
  uniform float haloInner[MAX_HALOS];

  void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
    vec4 p = inverseViewProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec3 surface = p.xyz / p.w - eye;
    float t = min(length(surface), 60.0);
    vec3 d = normalize(surface);
    vec3 glow = vec3(0.0);
    vec3 stars = vec3(0.0);
    for (int i = 0; i < MAX_HALOS; i++) {
      if (i >= haloCount) break;
      vec3 l = haloPosition[i] - eye;
      float b = dot(l, d);
      float h = max(length(l - b * d), 0.06);
      float s = (atan((t - b) / h) + atan(b / h)) / h;
      // Keep the glow a halo: the air within a metre or two of the lamp
      // scatters, not the whole street (no milky veil over the darks).
      s *= exp(-h * 0.6);
      vec4 cone = haloCone[i];
      if (cone.w > -1.5) {
        vec3 closest = eye + d * clamp(b, 0.0, t) - haloPosition[i];
        float c = dot(normalize(closest), cone.xyz);
        s *= smoothstep(cone.w, haloInner[i], c);
      }
      glow += haloColor[i] * s;

      // A six-bladed aperture's diffraction star on lamps in plain view,
      // hidden when something nearer covers the light (as tokyo-platform
      // tests its sun against the depth buffer).
      vec4 clip = viewProjection * vec4(haloPosition[i], 1.0);
      if (clip.w > 0.2) {
        vec2 luv = clip.xy / clip.w * 0.5 + 0.5;
        if (all(greaterThan(luv, vec2(-0.05))) && all(lessThan(luv, vec2(1.05)))) {
          float seen = 0.0;
          for (int k = 0; k < 4; k++) {
            if (k >= starTaps) break;
            vec2 o = vec2(k == 0 ? 1.0 : k == 1 ? -1.0 : 0.0, k == 2 ? 1.0 : k == 3 ? -1.0 : 0.0) * texelSize * 2.0;
            seen += step(clip.w - 0.45, -getViewZ(haloDepth(clamp(luv + o, 0.0, 1.0))));
          }
          seen *= 4.0 / float(starTaps);
          float facing = cone.w > -1.5 ? smoothstep(cone.w - 0.35, haloInner[i], dot(normalize(eye - haloPosition[i]), cone.xyz)) : 1.0;
          vec2 r = (uv - luv) * vec2(texelSize.y / texelSize.x, 1.0);
          float lr = length(r);
          float a = atan(r.y, r.x);
          float star = pow(abs(cos(a * 3.0 + 0.4)), 120.0) * exp(-45.0 * lr) + 0.6 * exp(-140.0 * lr);
          vec3 lit = haloColor[i] / (clip.w * clip.w);
          lit *= min(1.0, 2.0 / max(max(lit.r, max(lit.g, lit.b)), 1e-4));
          stars += lit * star * starGain * 0.25 * seen * facing;
        }
      }
    }
    // Isotropic phase 1/4pi, a little extra for the forward peak of droplets.
    outputColor = vec4(inputColor.rgb + glow * density * 0.0796 * exp(-0.02 * t) + stars, inputColor.a);
  }
`;

export class HaloEffect extends Effect {
  private readonly camera: PerspectiveCamera;
  private readonly lights: Light[];
  private readonly matrix = new Matrix4();
  private readonly w = new Vector3();
  private readonly nearest = new NearestLights();
  /** How many of the nearest lights get a halo, up to 16 (quality knob). */
  maxHalos = MAX_HALOS;

  /** Depth taps testing whether each lamp's star is covered, 1..4 (quality knob). */
  get starTaps(): number {
    return this.uniforms.get("starTaps")!.value as number;
  }
  set starTaps(v: number) {
    this.uniforms.get("starTaps")!.value = Math.max(1, Math.min(4, Math.round(v)));
  }

  constructor(camera: PerspectiveCamera, lights: Light[], { density = 0.009 } = {}) {
    super("HaloEffect", halo, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, Uniform>([
        ["inverseViewProjection", new Uniform(new Matrix4())],
        ["viewProjection", new Uniform(new Matrix4())],
        ["eye", new Uniform(new Vector3())],
        ["density", new Uniform(density)],
        ["starGain", new Uniform(2.5)],
        ["haloCount", new Uniform(0)],
        ["starTaps", new Uniform(4)],
        ["haloPosition", new Uniform(Array.from({ length: MAX_HALOS }, () => new Vector3()))],
        ["haloColor", new Uniform(Array.from({ length: MAX_HALOS }, () => new Vector3()))],
        ["haloCone", new Uniform(Array.from({ length: MAX_HALOS }, () => new Vector4(0, -1, 0, -2)))],
        ["haloInner", new Uniform(Array.from({ length: MAX_HALOS }, () => 0))],
      ]),
    });
    this.camera = camera;
    this.lights = lights;
  }

  override update(): void {
    const cam = this.camera;
    this.matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.uniforms.get("viewProjection")!.value.copy(this.matrix);
    this.matrix.invert();
    this.uniforms.get("inverseViewProjection")!.value.copy(this.matrix);
    this.uniforms.get("eye")!.value.copy(cam.position);

    // The nearest lights matter most; far ones are a dim haze anyway.
    const n = this.nearest.pick(this.lights, cam.position, Math.min(MAX_HALOS, this.maxHalos));
    const pos = this.uniforms.get("haloPosition")!.value as Vector3[];
    const col = this.uniforms.get("haloColor")!.value as Vector3[];
    const cone = this.uniforms.get("haloCone")!.value as Vector4[];
    const inner = this.uniforms.get("haloInner")!.value as number[];
    for (let i = 0; i < n; i++) {
      const l = this.nearest.lights[i];
      l.getWorldPosition(pos[i]);
      col[i].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity);
      const spot = l as SpotLight;
      if (spot.isSpotLight) {
        spot.target.getWorldPosition(this.w);
        this.w.sub(pos[i]).normalize();
        const outer = Math.cos(spot.angle);
        cone[i].set(this.w.x, this.w.y, this.w.z, outer);
        inner[i] = Math.cos(spot.angle * (1 - spot.penumbra));
      } else {
        cone[i].set(0, -1, 0, -2);
        inner[i] = 0;
      }
    }
    this.uniforms.get("haloCount")!.value = n;
  }
}
