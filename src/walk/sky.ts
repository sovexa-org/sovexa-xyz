/** Low rain-cloud deck over the night street.
 *
 * Replaces the flat HDR gradient with a procedural overcast: an inverted
 * sphere whose fragment shader casts each view ray onto a horizontal cloud
 * plane `altitude` metres above the eye, samples a domain-warped fbm there
 * and lights the result like a city night. The underside of the deck glows
 * a warm sodium / orange-pink from light pollution, much stronger towards the
 * horizon, darker where the billows are thick; through the thin gaps a dim
 * blue-violet dusk shows. Towards the horizon the deck dissolves into a faint
 * warm drizzle haze.
 *
 * The sphere follows the camera on the GPU: the vertex shader uses only the
 * rotation of the view matrix and pins the depth to the far plane, so it is
 * never clipped by the camera's `far` (120 m in World.svelte) and needs no
 * per-frame position update. `follow()` exists for callers that prefer to
 * move it explicitly; it is harmless but not required.
 *
 * Output is linear HDR (roughly 0.01-0.15), untonemapped; the composer's
 * filmic curve and sRGB encode handle the rest. */
import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Uniform, Vector2, type Vector3 } from "three";

export interface CloudSkyOptions {
  /** Sphere radius in metres (only matters for picking/bounds). */
  radius?: number;
  /** Height of the cloud plane above the eye, metres. */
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
  /** How much the thick billows darken (0..1). */
  billowShade?: number;
  /** City light-pollution glow on the cloud underside, overhead and at the horizon. */
  glowZenith?: Color;
  glowHorizon?: Color;
  /** Dusk sky seen through the gaps, overhead and at the horizon. */
  gapZenith?: Color;
  gapHorizon?: Color;
  /** Drizzle haze colour at and below the horizon. */
  haze?: Color;
  /** Exponent of the horizon haze falloff; higher = haze hugs the horizon. */
  hazeFalloff?: number;
  /** Distance on the cloud plane (metres) over which detail fades into haze. */
  fadeDistance?: number;
}

export interface CloudSky {
  mesh: Mesh;
  material: ShaderMaterial;
  /** Advance the drift; pass elapsed seconds. */
  update(time: number): void;
  /** Optional: centre the sphere on a position (the shader already follows the camera). */
  follow(position: Vector3): void;
  dispose(): void;
}

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    // Rotation-only view: the dome is always centred on the eye.
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    // Pin to the far plane so the camera's far distance never clips it.
    gl_Position = clip.xyww;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float time;
  uniform float altitude;
  uniform float intensity;
  uniform float coverage;
  uniform float softness;
  uniform float scale;
  uniform vec2 wind;
  uniform float billowShade;
  uniform vec3 glowZenith;
  uniform vec3 glowHorizon;
  uniform vec3 gapZenith;
  uniform vec3 gapHorizon;
  uniform vec3 haze;
  uniform float hazeFalloff;
  uniform float fadeDistance;
  varying vec3 vDir;

  float skyHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float skyNoise(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = skyHash(i);
    float b = skyHash(i + vec2(1.0, 0.0));
    float c = skyHash(i + vec2(0.0, 1.0));
    float d = skyHash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  const mat2 skyRot = mat2(0.80, 0.60, -0.60, 0.80);

  float skyFbm(vec2 p, int octaves) {
    float sum = 0.0;
    float amp = 0.5;
    float norm = 0.0;
    for (int i = 0; i < 6; i++) {
      if (i >= octaves) break;
      sum += amp * skyNoise(p);
      norm += amp;
      p = skyRot * p * 2.03 + vec2(17.1, 9.2);
      amp *= 0.5;
    }
    return sum / max(norm, 1e-4);
  }

  void main() {
    vec3 dir = normalize(vDir);
    float up = dir.y;
    // 0 overhead, 1 at the horizon and below.
    float h = 1.0 - clamp(up, 0.0, 1.0);

    // Ray / cloud-plane intersection; shallow rays are clamped so the
    // distance stays finite, then faded out into haze.
    float dy = max(up, 0.02);
    float dist = altitude / dy;
    vec2 plane = dir.xz / dy * altitude;

    vec2 drift = wind * time;
    vec2 p = (plane + drift) * scale;

    // Fewer octaves far away, where they would only alias.
    int oct = dist > 6000.0 ? 3 : (dist > 2500.0 ? 4 : 6);

    // Domain warp gives the rolling, torn look of a rain deck.
    vec2 warp = vec2(
      skyFbm(p * 0.5 + vec2(3.1, 1.7) + 0.013 * time, 3),
      skyFbm(p * 0.5 + vec2(8.3, 2.9) - 0.011 * time, 3)
    );
    float base = skyFbm(p + 1.6 * (warp - 0.5), oct);
    // Second, slower layer evolves the shapes so they are not a rigid slide.
    float evolve = skyFbm(p * 0.37 - drift * scale * 0.4 + vec2(5.0, 11.0), 3);
    float n = mix(base, evolve, 0.3);

    // Cover: gaps where the noise is low.
    float threshold = 1.0 - coverage;
    float cover = smoothstep(threshold - softness, threshold + softness, n);
    // Thickness above the threshold drives the darker billows.
    float thick = clamp((n - threshold) / max(1.0 - threshold, 1e-3), 0.0, 1.0);
    float billow = skyFbm(p * 2.7 + warp * 2.0 + vec2(1.3, 7.7), max(oct - 2, 2));
    float shade = 1.0 - billowShade * clamp(thick * (0.55 + 0.9 * billow) - 0.15, 0.0, 1.0);

    // Detail fades with distance on the plane: far cloud is a uniform glow.
    float far = 1.0 - exp(-dist / max(fadeDistance, 1.0));
    cover = mix(cover, 0.92, far);
    shade = mix(shade, 0.9, far);

    // City glow on the underside: warm, strongest near the horizon.
    float glowW = pow(h, 3.0);
    vec3 glow = mix(glowZenith, glowHorizon, glowW);
    // Thin cloud passes less of the bounce light back down.
    vec3 cloud = glow * shade * (0.55 + 0.45 * cover);

    // Dusk sky through the gaps.
    vec3 gap = mix(gapZenith, gapHorizon, pow(h, 2.0));
    vec3 col = mix(gap, cloud, cover);

    // Drizzle haze towards (and below) the horizon.
    float hazeW = pow(h, hazeFalloff);
    if (up < 0.0) hazeW = 1.0;
    col = mix(col, haze, clamp(hazeW * 0.85 + far * 0.15, 0.0, 1.0));

    col *= intensity;
    col = clamp(col, 0.0, 4.0);
    // Guard against any NaN from extreme inputs.
    if (!(col.r == col.r) || !(col.g == col.g) || !(col.b == col.b)) col = vec3(0.0);
    gl_FragColor = vec4(col, 1.0);
  }
`;

/** Build the cloud dome. Add `mesh` to the scene and call `update(t)` each frame. */
export function cloudSky(options: CloudSkyOptions = {}): CloudSky {
  const radius = options.radius ?? 200;
  const wind = options.wind ?? [3.2, -1.4];

  const material = new ShaderMaterial({
    name: "CloudSky",
    vertexShader,
    fragmentShader,
    uniforms: {
      time: new Uniform(0),
      altitude: new Uniform(options.altitude ?? 600),
      intensity: new Uniform(options.intensity ?? 1),
      coverage: new Uniform(options.coverage ?? 0.72),
      softness: new Uniform(options.softness ?? 0.08),
      scale: new Uniform(options.scale ?? 1 / 900),
      wind: new Uniform(new Vector2(wind[0], wind[1])),
      billowShade: new Uniform(options.billowShade ?? 0.55),
      glowZenith: new Uniform(options.glowZenith ?? new Color(0.045, 0.028, 0.03)),
      glowHorizon: new Uniform(options.glowHorizon ?? new Color(0.15, 0.075, 0.05)),
      gapZenith: new Uniform(options.gapZenith ?? new Color(0.008, 0.01, 0.028)),
      gapHorizon: new Uniform(options.gapHorizon ?? new Color(0.025, 0.022, 0.05)),
      haze: new Uniform(options.haze ?? new Color(0.1, 0.07, 0.065)),
      hazeFalloff: new Uniform(options.hazeFalloff ?? 9),
      fadeDistance: new Uniform(options.fadeDistance ?? 9000),
    },
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    toneMapped: false,
  });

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
      material.uniforms.time.value = time;
    },
    follow(position: Vector3) {
      mesh.position.copy(position);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
