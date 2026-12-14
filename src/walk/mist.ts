/** Drifting rain mist in the air of the street.
 *
 * The scene's FogExp2 is the same everywhere, so on its own the air reads as
 * a flat tint. This pass marches each view ray from the eye to the visible
 * surface (at most `MAX_DISTANCE` metres) through an animated fbm density:
 * thick near the wet ground, thinning above head height, confined between the
 * buildings and slowly rolling down the street with a gentle swirl. Every
 * step scatters a very faint blue-grey ambient (dark enough not to fill the
 * shadows) plus the nearest lamps (1/d², spot
 * cones as in HaloEffect) towards the eye, and the surface behind is dimmed
 * by the transmittance: out = in * T + scatter.
 *
 * The step offsets are jittered per pixel and per frame, so the few steps
 * blur into smooth banks under the later grain and motion blur. */
import { BlendFunction, Effect, EffectAttribute } from "postprocessing";
import { Color, Matrix4, Uniform, Vector3, Vector4, type Light, type PerspectiveCamera, type SpotLight } from "three";
import { NearestLights } from "./quality";

const MAX_MIST_LIGHTS = 4;
const STEPS = 7;
const MAX_DISTANCE = 35;

const shader = /* glsl */ `
  #define MIST_LIGHTS ${MAX_MIST_LIGHTS}
  #define MIST_STEPS ${STEPS}
  #define MIST_MAX_DISTANCE ${MAX_DISTANCE.toFixed(1)}
  uniform mat4 mistInverseViewProjection;
  uniform vec3 mistEye;
  uniform float mistTime;
  uniform float mistFrame;
  uniform float mistDensity;
  uniform vec3 mistAmbient;
  uniform float mistLightGain;
  uniform float mistHalfWidth;
  uniform int mistLightCount;
  uniform int mistSteps;     // <= MIST_STEPS
  uniform int mistOctaves;   // 2 or 3
  uniform vec3 mistLightPosition[MIST_LIGHTS];
  uniform vec3 mistLightColor[MIST_LIGHTS];
  uniform vec4 mistLightCone[MIST_LIGHTS]; // direction xyz, cos outer (or -2 for a point light)
  uniform float mistLightInner[MIST_LIGHTS];

  float mistHash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float mistNoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(mistHash(i), mistHash(i + vec3(1, 0, 0)), f.x),
          mix(mistHash(i + vec3(0, 1, 0)), mistHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(mistHash(i + vec3(0, 0, 1)), mistHash(i + vec3(1, 0, 1)), f.x),
          mix(mistHash(i + vec3(0, 1, 1)), mistHash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }

  // Mist extinction per metre at a world position.
  float mistAt(vec3 p) {
    float t = mistTime;
    // Rolling down the street, rising a little, and swaying side to side.
    vec3 q = p * vec3(0.42, 0.7, 0.3);
    q += vec3(0.35 * sin(t * 0.05 + p.z * 0.08), -0.045 * t, 0.09 * t);
    float n = 0.57 * mistNoise(q);
    q = q * 2.03 + vec3(0.0, -0.03 * t, 0.05 * t) + 0.4 * sin(vec3(t * 0.07, t * 0.05, t * 0.06));
    n += 0.29 * mistNoise(q);
    if (mistOctaves > 2) {
      q = q * 2.11 + vec3(0.03 * t, 0.0, -0.02 * t);
      n += 0.14 * mistNoise(q);
    } else {
      n += 0.07; // the finest octave's mean
    }
    // Clear gaps between thicker banks.
    float banks = smoothstep(0.38, 0.78, n);
    float height = exp(-max(p.y, 0.0) * 0.55) * (1.0 - smoothstep(2.5, 6.5, p.y));
    float street = 1.0 - smoothstep(mistHalfWidth - 0.6, mistHalfWidth + 0.4, abs(p.x));
    return mistDensity * (0.15 + banks) * height * street;
  }

  void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
    vec4 h = mistInverseViewProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec3 surface = h.xyz / (abs(h.w) > 1e-6 ? h.w : 1e-6) - mistEye;
    float len = length(surface);
    if (!(len > 1e-4) || mistDensity <= 0.0) { outputColor = inputColor; return; }
    vec3 dir = surface / len;
    float t = min(len, MIST_MAX_DISTANCE);
    float dt = t / float(mistSteps);

    // Interleaved gradient noise, shifted each frame.
    vec2 fc = gl_FragCoord.xy + 5.588238 * mod(mistFrame, 64.0);
    float jitter = fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715))));

    float T = 1.0;
    vec3 scatter = vec3(0.0);
    for (int s = 0; s < MIST_STEPS; s++) {
      if (s >= mistSteps) break;
      vec3 p = mistEye + dir * ((float(s) + jitter) * dt);
      float sigma = mistAt(p);
      if (sigma <= 1e-5) continue;
      vec3 light = mistAmbient;
      for (int i = 0; i < MIST_LIGHTS; i++) {
        if (i >= mistLightCount) break;
        vec3 l = mistLightPosition[i] - p;
        float d2 = max(dot(l, l), 0.35);
        float k = 1.0 / d2;
        vec4 cone = mistLightCone[i];
        if (cone.w > -1.5) k *= smoothstep(cone.w, mistLightInner[i], dot(-l * inversesqrt(d2), cone.xyz));
        light += mistLightColor[i] * (k * mistLightGain * 0.0796);
      }
      // Exact integral over the step of the in-scattering with constant sigma.
      float stepT = exp(-sigma * dt);
      scatter += T * (1.0 - stepT) * light;
      T *= stepT;
    }
    vec3 rgb = inputColor.rgb * T + min(scatter, vec3(4.0));
    outputColor = vec4(clamp(rgb, 0.0, 65000.0), inputColor.a);
  }
`;

export interface MistOptions {
  /** Peak extinction per metre in the thickest banks near the ground. */
  density?: number;
  /** Light the mist scatters with no lamp nearby (linear after conversion). */
  ambient?: Color | string | number;
  /** Multiplier on the lamps' contribution. */
  lightGain?: number;
  /** Multiplier on how fast the mist drifts. */
  speed?: number;
  /** Half width of the street volume the mist is held to (metres). */
  halfWidth?: number;
}

export class MistEffect extends Effect {
  private readonly camera: PerspectiveCamera;
  private readonly lights: Light[];
  private readonly matrix = new Matrix4();
  private readonly w = new Vector3();
  private readonly nearest = new NearestLights();
  private time = 0;
  private frame = 0;

  /** Multiplier on how fast the mist drifts. */
  speed: number;

  constructor(
    camera: PerspectiveCamera,
    lights: Light[],
    { density = 0.028, ambient = "#07090d", lightGain = 0.8, speed = 1, halfWidth = 3 }: MistOptions = {},
  ) {
    super("MistEffect", shader, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, Uniform>([
        ["mistInverseViewProjection", new Uniform(new Matrix4())],
        ["mistEye", new Uniform(new Vector3())],
        ["mistTime", new Uniform(0)],
        ["mistFrame", new Uniform(0)],
        ["mistDensity", new Uniform(density)],
        ["mistAmbient", new Uniform(new Color(ambient))],
        ["mistLightGain", new Uniform(lightGain)],
        ["mistHalfWidth", new Uniform(halfWidth)],
        ["mistLightCount", new Uniform(0)],
        ["mistSteps", new Uniform(STEPS)],
        ["mistOctaves", new Uniform(3)],
        ["mistLightPosition", new Uniform(Array.from({ length: MAX_MIST_LIGHTS }, () => new Vector3()))],
        ["mistLightColor", new Uniform(Array.from({ length: MAX_MIST_LIGHTS }, () => new Vector3()))],
        ["mistLightCone", new Uniform(Array.from({ length: MAX_MIST_LIGHTS }, () => new Vector4(0, -1, 0, -2)))],
        ["mistLightInner", new Uniform(Array.from({ length: MAX_MIST_LIGHTS }, () => 0))],
      ]),
    });
    this.camera = camera;
    this.lights = lights;
    this.speed = speed;
  }

  get density(): number {
    return this.uniforms.get("mistDensity")!.value as number;
  }
  set density(v: number) {
    this.uniforms.get("mistDensity")!.value = Math.max(0, v);
  }

  /** The ambient scatter colour; mutate it in place or assign a new one. */
  get ambient(): Color {
    return this.uniforms.get("mistAmbient")!.value as Color;
  }
  set ambient(v: Color) {
    (this.uniforms.get("mistAmbient")!.value as Color).copy(v);
  }

  get lightGain(): number {
    return this.uniforms.get("mistLightGain")!.value as number;
  }
  set lightGain(v: number) {
    this.uniforms.get("mistLightGain")!.value = Math.max(0, v);
  }

  /** Ray-march steps per pixel, 1..7 (quality knob; a uniform, no recompile). */
  get steps(): number {
    return this.uniforms.get("mistSteps")!.value as number;
  }
  set steps(v: number) {
    this.uniforms.get("mistSteps")!.value = Math.max(1, Math.min(STEPS, Math.round(v)));
  }

  /** Noise octaves in the density, 2 or 3 (quality knob). */
  get octaves(): number {
    return this.uniforms.get("mistOctaves")!.value as number;
  }
  set octaves(v: number) {
    this.uniforms.get("mistOctaves")!.value = v >= 3 ? 3 : 2;
  }

  get halfWidth(): number {
    return this.uniforms.get("mistHalfWidth")!.value as number;
  }
  set halfWidth(v: number) {
    this.uniforms.get("mistHalfWidth")!.value = v;
  }

  override update(_renderer: unknown, _input: unknown, delta?: number): void {
    if (this.density === 0) return;
    const dt = Math.min(Math.max(delta ?? 1 / 60, 0), 0.25);
    // Wrap well before float precision in the noise suffers.
    this.time = (this.time + dt * this.speed) % 4096;
    this.frame = (this.frame + 1) % 64;
    this.uniforms.get("mistTime")!.value = this.time;
    this.uniforms.get("mistFrame")!.value = this.frame;

    const cam = this.camera;
    this.matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert();
    this.uniforms.get("mistInverseViewProjection")!.value.copy(this.matrix);
    this.uniforms.get("mistEye")!.value.copy(cam.position);

    // As HaloEffect: the nearest lights matter most.
    const n = this.nearest.pick(this.lights, cam.position, MAX_MIST_LIGHTS);
    const pos = this.uniforms.get("mistLightPosition")!.value as Vector3[];
    const col = this.uniforms.get("mistLightColor")!.value as Vector3[];
    const cone = this.uniforms.get("mistLightCone")!.value as Vector4[];
    const inner = this.uniforms.get("mistLightInner")!.value as number[];
    for (let i = 0; i < n; i++) {
      const l = this.nearest.lights[i];
      l.getWorldPosition(pos[i]);
      col[i].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity);
      const spot = l as SpotLight;
      if (spot.isSpotLight) {
        spot.target.getWorldPosition(this.w);
        this.w.sub(pos[i]).normalize();
        cone[i].set(this.w.x, this.w.y, this.w.z, Math.cos(spot.angle));
        inner[i] = Math.cos(spot.angle * (1 - spot.penumbra));
      } else {
        cone[i].set(0, -1, 0, -2);
        inner[i] = 0;
      }
    }
    this.uniforms.get("mistLightCount")!.value = n;
  }
}
