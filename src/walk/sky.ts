/** The night sky over the lane: a low rain-cloud deck lit from below by the
 * city, computed from first principles in one shader and used three ways.
 *
 * Radiance model (linear, untonemapped, roughly 0.004-0.06):
 *
 * - Cloud deck. A horizontal plane `altitude` metres up carries a
 *   domain-warped fbm cover. Where it is cloud, its column optical depth
 *   tau (thicker in the billows) sets a two-stream diffuse reflectance
 *   R = (1-g)tau / (2 + (1-g)tau) and transmittance T = 1 - R (conservative
 *   scattering). The underside then shows the city's upward light reflected,
 *   `cityGlow * R`, plus the last late-dusk twilight from above diffused
 *   through it, `twilight * T`. In the gaps (tau = 0) that twilight shows
 *   unscattered: a deep blue-black.
 * - Lit drizzle haze. Between eye and deck the air scatters with extinction
 *   sigma. It is lit by the city from below, so its own radiance falls off
 *   with height, L(z) = hazeGlow * exp(-z / hazeHeight). Along a ray of
 *   elevation sine mu to the deck at distance s, the in-scattered light has
 *   the closed form
 *     hazeGlow * sigma / k * (1 - exp(-k s)),   k = sigma + mu / hazeHeight,
 *   and the deck behind it is dimmed by exp(-sigma s). Overhead the path is
 *   short and climbs out of the lit layer at once (a dark zenith); towards
 *   the horizon it is long and stays in the bright low air (a faint warm
 *   band), and the far deck dissolves into it with no fade hack.
 * - Below the horizon the ray ends a short way off on the dark, wet city
 *   floor: the horizon haze, falling within ~9 degrees to `groundShade`.
 *
 * Uses:
 * 1. `mesh`: the live, drifting sky. An inverted sphere that follows the
 *    camera on the GPU (rotation-only view, depth pinned to the far plane).
 * 2. `renderCube()`: the same shader rendered once into a cube map at load,
 *    for PMREM: the scene's environment light and reflections.
 * 3. `renderEquirect()`: the same shader into an equirect DataTexture, for
 *    the offline path bake, so the bake and the page see one sky.
 *
 * The noise is band-limited by the screen footprint (fwidth), so the cube
 * and equirect renders come out prefiltered for their resolution. */
import {
  BackSide,
  Color,
  CubeCamera,
  DataTexture,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Uniform,
  Vector2,
  WebGLCubeRenderTarget,
  WebGLRenderTarget,
  type Vector3,
  type WebGLRenderer,
} from "three";

export interface CloudSkyOptions {
  /** Sphere radius in metres (only matters for picking/bounds). */
  radius?: number;
  /** Height of the cloud base above the eye, metres. */
  altitude?: number;
  /** Overall brightness multiplier. */
  intensity?: number;
  /** 0..1: fraction of the sky covered by cloud. Higher = fewer gaps. */
  coverage?: number;
  /** Width of the cloud-to-gap transition (fbm units). Lower = crisper gaps. */
  softness?: number;
  /** Spatial frequency of the cloud features, 1/metres on the cloud plane. */
  scale?: number;
  /** Drift velocity on the cloud plane, metres/second (x, z). */
  wind?: [number, number];
  /** How much the billow relief darkens the underside (0..1). */
  billowShade?: number;
  /** Column optical depth of the thickest cloud. */
  cloudTau?: number;
  /** City light reaching the cloud base from below, as radiance a perfect
   * white reflector there would show (sodium and LED sky glow). */
  cityGlow?: Color;
  /** Late-dusk sky radiance above the deck, overhead and at the horizon. */
  twilight?: Color;
  twilightHorizon?: Color;
  /** Radiance of the lit drizzle haze at eye level. */
  hazeGlow?: Color;
  /** Extinction of the drizzle haze, 1/metres. */
  hazeDensity?: number;
  /** Scale height of the haze's city lighting, metres. */
  hazeHeight?: number;
  /** Below the horizon (the dark street and city floor), relative to the
   * horizon haze; reached about 9 degrees down. */
  groundShade?: number;
}

export interface CloudSky {
  mesh: Mesh;
  material: ShaderMaterial;
  /** Advance the drift; pass elapsed seconds. */
  update(time: number): void;
  /** Optional: centre the sphere on a position (the shader already follows the camera). */
  follow(position: Vector3): void;
  /** Render the sky as it is now into a new half-float cube map (dispose it
   * when done). Feed it to PMREMGenerator.fromCubemap for the environment. */
  renderCube(renderer: WebGLRenderer, size?: number): WebGLCubeRenderTarget;
  /** Render the sky into an equirect DataTexture (three's equirect layout,
   * no flip), read back to the CPU, for the path bake. */
  renderEquirect(renderer: WebGLRenderer, width?: number, height?: number): DataTexture;
  dispose(): void;
}

/** Uniforms, noise and `skyRadiance(dir)`, shared by every use. */
const skyChunk = /* glsl */ `
  uniform float time;
  uniform float altitude;
  uniform float intensity;
  uniform float coverage;
  uniform float softness;
  uniform float scale;
  uniform vec2 drift;
  uniform float billowShade;
  uniform float cloudTau;
  uniform vec3 cityGlow;
  uniform vec3 twilight;
  uniform vec3 twilightHorizon;
  uniform vec3 hazeGlow;
  uniform float hazeDensity;
  uniform float hazeHeight;
  uniform float groundShade;

  // Lattice period of the value noise, in cells. Every octave's lattice is
  // wrapped to it before hashing, so the hash always sees small exact
  // integers however far the plane coordinates and the drift run.
  const float SKY_PERIOD = 1024.0;

  // Sine-free hash (Hoskins), fed only wrapped integer lattice points.
  float skyHash(vec2 p) {
    p = mod(p, SKY_PERIOD);
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float skyNoise(vec2 x) {
    vec2 i = floor(x);
    vec2 f = x - i;
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = skyHash(i);
    float b = skyHash(i + vec2(1.0, 0.0));
    float c = skyHash(i + vec2(0.0, 1.0));
    float d = skyHash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  const mat2 skyRot = mat2(0.80, 0.60, -0.60, 0.80);

  // Band-limited fbm. w is the footprint of one pixel in units of p
  // (lattice cells per pixel at the first octave). Each octave fades to its
  // mean (0.5) as its cells approach pixel size, instead of being point
  // sampled below Nyquist (that aliasing showed as diagonal moire).
  float skyFbm(vec2 p, float w, int octaves) {
    float sum = 0.0;
    float amp = 0.5;
    float norm = 0.0;
    for (int i = 0; i < 6; i++) {
      if (i >= octaves) break;
      float keep = 1.0 - smoothstep(0.12, 0.4, w);
      if (keep <= 0.0) {
        // This and all finer octaves would only alias: use their mean.
        float rest = amp * 2.0 * (1.0 - pow(0.5, float(octaves - i)));
        sum += 0.5 * rest;
        norm += rest;
        break;
      }
      sum += amp * mix(0.5, skyNoise(p), keep);
      norm += amp;
      p = skyRot * p * 2.03 + vec2(17.1, 9.2);
      w *= 2.03;
      amp *= 0.5;
    }
    return sum / max(norm, 1e-4);
  }

  vec3 skyRadiance(vec3 dir) {
    float up = dir.y;

    // Ray / cloud-base intersection. Shallow rays use a smooth, strictly
    // increasing stand-in for max(up, 0.02), so the plane keeps moving (and
    // its footprint keeps growing) down through the horizon rather than
    // freezing into azimuthal streaks.
    const float k = 0.02;
    float dy = 0.5 * (up + sqrt(up * up + 4.0 * k * k));
    float dist = altitude / dy;
    vec2 plane = dir.xz / dy * altitude;

    // drift is wrapped on the CPU (double precision) so it stays small.
    vec2 p = (plane + drift) * scale;
    // Pixel footprint on the plane, in noise cells.
    vec2 fw = fwidth(plane) * scale;
    float w = max(fw.x, fw.y);

    // Domain warp gives the rolling, torn look of a rain deck.
    vec2 warp = vec2(
      skyFbm(p * 0.5 + vec2(3.1, 1.7) + 0.013 * time, w * 0.5, 3),
      skyFbm(p * 0.5 + vec2(8.3, 2.9) - 0.011 * time, w * 0.5, 3)
    );
    float base = skyFbm(p + 1.6 * (warp - 0.5), w, 6);
    // Second, slower layer evolves the shapes so they are not a rigid slide.
    float evolve = skyFbm(p * 0.37 - drift * scale * 0.4 + vec2(5.0, 11.0), w * 0.37, 3);
    float n = mix(base, evolve, 0.3);

    // Cover: gaps where the noise is low; thickness above the threshold.
    float threshold = 1.0 - coverage;
    float cover = smoothstep(threshold - softness, threshold + softness, n);
    float thick = clamp((n - threshold) / max(1.0 - threshold, 1e-3), 0.0, 1.0);
    float billow = skyFbm(p * 2.7 + warp * 2.0 + vec2(1.3, 7.7), w * 2.7, 4);
    // Relief of the base: the oblique city light leaves the folds darker.
    float shade = 1.0 - billowShade * clamp(thick * (0.55 + 0.9 * billow) - 0.15, 0.0, 1.0);

    // Two-stream reflectance and transmittance of the cloud column
    // (asymmetry g = 0.85, conservative scattering).
    float tau = cloudTau * cover * (0.35 + 0.65 * thick);
    float R = 0.15 * tau / (2.0 + 0.15 * tau);
    vec3 above = mix(twilight, twilightHorizon, pow(1.0 - clamp(up, 0.0, 1.0), 3.0));
    vec3 deck = cityGlow * R * shade + above * (1.0 - R);

    // Lit drizzle haze between the eye and the deck (closed-form integral of
    // an exponentially height-lit layer). Below the horizon the ray never
    // reaches the deck: horizon haze, then the dark floor a short way off.
    float s = up > 0.0 ? dist : 1e5;
    float mu = max(up, 0.0);
    float kh = hazeDensity + mu / hazeHeight;
    vec3 inscatter = hazeGlow * (hazeDensity / kh) * (1.0 - exp(-kh * s));
    vec3 col = deck * exp(-hazeDensity * s) + inscatter;
    if (up < 0.0) col *= mix(1.0, groundShade, smoothstep(0.0, -0.15, up));

    col *= intensity;
    col = clamp(col, 0.0, 4.0);
    // Guard against any NaN from extreme inputs.
    if (!(col.r == col.r) || !(col.g == col.g) || !(col.b == col.b)) col = vec3(0.0);
    return col;
  }
`;

const domeVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    // Rotation-only view: the dome is always centred on the eye.
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    // Pin to the far plane so the camera's far distance never clips it.
    gl_Position = clip.xyww;
  }
`;

const domeFragment = /* glsl */ `
  ${skyChunk}
  varying vec3 vDir;
  void main() {
    gl_FragColor = vec4(skyRadiance(normalize(vDir)), 1.0);
  }
`;

const equirectVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Inverse of three's equirectUv (u = atan(z, x) / 2pi + 0.5,
// v = asin(y) / pi + 0.5), so row 0 of the read-back is the nadir.
const equirectFragment = /* glsl */ `
  ${skyChunk}
  varying vec2 vUv;
  void main() {
    float phi = (vUv.x - 0.5) * 6.283185307;
    float theta = (vUv.y - 0.5) * 3.141592654;
    vec3 dir = vec3(cos(phi) * cos(theta), sin(theta), sin(phi) * cos(theta));
    gl_FragColor = vec4(skyRadiance(dir), 1.0);
  }
`;

/** Drift wrap period in noise cells: a multiple of the shader's
 * SKY_PERIOD (and of the warp's half-frequency lattice). */
const DRIFT_PERIOD = 2048;

const wrap = (v: number, span: number) => v - Math.floor(v / span) * span;

/** Build the cloud sky. Add `mesh` to the scene and call `update(t)` each frame. */
export function cloudSky(options: CloudSkyOptions = {}): CloudSky {
  const radius = options.radius ?? 200;
  const wind = options.wind ?? [3.2, -1.4];
  const scale = options.scale ?? 1 / 900;
  const drift = new Vector2();

  const uniforms = {
    time: new Uniform(0),
    altitude: new Uniform(options.altitude ?? 600),
    intensity: new Uniform(options.intensity ?? 1),
    coverage: new Uniform(options.coverage ?? 0.6),
    softness: new Uniform(options.softness ?? 0.12),
    scale: new Uniform(scale),
    drift: new Uniform(drift),
    billowShade: new Uniform(options.billowShade ?? 0.55),
    cloudTau: new Uniform(options.cloudTau ?? 24),
    cityGlow: new Uniform(options.cityGlow ?? new Color(0.026, 0.025, 0.029)),
    twilight: new Uniform(options.twilight ?? new Color(0.003, 0.0056, 0.0145)),
    twilightHorizon: new Uniform(options.twilightHorizon ?? new Color(0.0075, 0.0095, 0.0195)),
    hazeGlow: new Uniform(options.hazeGlow ?? new Color(0.05, 0.04, 0.036)),
    hazeDensity: new Uniform(options.hazeDensity ?? 1 / 2000),
    hazeHeight: new Uniform(options.hazeHeight ?? 150),
    groundShade: new Uniform(options.groundShade ?? 0.12),
  };
  const shared = {
    depthWrite: false,
    depthTest: false,
    fog: false,
    toneMapped: false,
    // The noise needs full float precision even on mediump-default GPUs.
    precision: "highp" as const,
  };
  const material = new ShaderMaterial({ name: "CloudSky", vertexShader: domeVertex, fragmentShader: domeFragment, uniforms, side: BackSide, ...shared });

  const geometry = new SphereGeometry(radius, 48, 24);
  const mesh = new Mesh(geometry, material);
  mesh.name = "cloud-sky";
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = true;
  // Never cast or receive: it is a backdrop.
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  // Not a solid: keep it out of the player's ground/wall raycasts.
  mesh.raycast = () => {};

  return {
    mesh,
    material,
    update(time: number) {
      uniforms.time.value = time;
      // Wrap the drift (in double precision, here) to a whole number of
      // noise periods so the shader's plane coordinates never grow large.
      // The wrap lands roughly once every few days of continuous running.
      const span = DRIFT_PERIOD / scale;
      drift.set(wrap(wind[0] * time, span), wrap(wind[1] * time, span));
    },
    follow(position: Vector3) {
      mesh.position.copy(position);
    },
    renderCube(renderer: WebGLRenderer, size = 256) {
      const target = new WebGLCubeRenderTarget(size, { type: HalfFloatType, generateMipmaps: false, minFilter: LinearFilter });
      const scene = new Scene();
      scene.add(new Mesh(geometry, material));
      const eye = new CubeCamera(0.1, 10, target);
      const autoClear = renderer.autoClear;
      renderer.autoClear = true;
      eye.update(renderer, scene);
      renderer.autoClear = autoClear;
      return target;
    },
    renderEquirect(renderer: WebGLRenderer, width = 512, height = 256) {
      const target = new WebGLRenderTarget(width, height, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false });
      const quadMaterial = new ShaderMaterial({ name: "CloudSkyEquirect", vertexShader: equirectVertex, fragmentShader: equirectFragment, uniforms, ...shared });
      const quad = new Mesh(new PlaneGeometry(2, 2), quadMaterial);
      quad.frustumCulled = false;
      const scene = new Scene().add(quad);
      const bound = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.render(scene, new OrthographicCamera());
      const data = new Uint16Array(width * height * 4);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, data);
      renderer.setRenderTarget(bound);
      target.dispose();
      quad.geometry.dispose();
      quadMaterial.dispose();
      const texture = new DataTexture(data, width, height, RGBAFormat, HalfFloatType);
      texture.mapping = EquirectangularReflectionMapping;
      texture.needsUpdate = true;
      return texture;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
