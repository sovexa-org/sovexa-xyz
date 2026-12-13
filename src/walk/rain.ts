/** Rain, drawn the way a camera sees it: each drop is a thin, tapered streak
 * as long as it falls during the shutter, lit by the lamps and lanterns
 * around it, and brightest when the light is behind it (raindrops scatter
 * forwards, which is why rain sparkles in front of a street lamp and is
 * nearly invisible against a dark wall).
 *
 * Everything moves on the GPU: the drops' positions come from a seed and the
 * time, wrapped into a box that follows the walker, so the CPU only picks the
 * nearest lights each frame. Streaks thinner than a pixel are widened to one
 * pixel and faded in proportion, so distant rain dissolves into a fine haze
 * instead of aliasing into dotted lines. */
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  type Light,
  type Object3D,
} from "three";
import { NearestLights } from "./quality";

const COUNT = 9000;
const RADIUS = 10;
const HEIGHT = 11;
const LIGHTS = 8;

const vertex = /* glsl */ `
  #define LIGHTS ${LIGHTS}
  attribute vec4 seed;
  uniform float time;
  uniform vec3 center;
  uniform float halfStreet;
  uniform vec2 wind;
  uniform float pixelAngle;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vFade;

  void main() {
    vUv = vec2(position.x + 0.5, position.y + 0.5);
    float speed = 8.5 + 2.0 * seed.w;
    float R = ${RADIUS.toFixed(1)}, H = ${HEIGHT.toFixed(1)};
    vec3 base;
    base.x = center.x + mod(seed.x * 2.0 * R - center.x, 2.0 * R) - R;
    base.z = center.z + mod(seed.y * 2.0 * R - center.z, 2.0 * R) - R;
    base.y = mod(seed.z * H - time * speed, H);
    vec3 dir = normalize(vec3(wind.x, -speed, wind.y));
    float len = speed * 0.022;

    vec3 toEye = cameraPosition - base;
    float dist = length(toEye);
    vec3 side = normalize(cross(dir, toEye));
    float width = 0.0016 + 0.0008 * seed.w;
    float minWidth = dist * pixelAngle * 1.3;
    float shown = max(width, minWidth);
    // Thin rain dims as it is widened, and hides inside the buildings.
    vFade = (width / shown) * step(abs(base.x), halfStreet) * smoothstep(0.8, 2.6, dist) * (1.0 - smoothstep(R * 0.6, R, dist));

    vec3 p = base - dir * len * vUv.y + side * shown * position.x * 2.0;
    vWorld = p;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const fragment = /* glsl */ `
  #define LIGHTS ${LIGHTS}
  uniform vec3 ambient;
  uniform int lightCount;
  uniform vec3 lightPosition[LIGHTS];
  uniform vec3 lightColor[LIGHTS];
  uniform float brightness;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vFade;

  void main() {
    if (vFade <= 0.001) discard;
    float across = 1.0 - pow(abs(vUv.x * 2.0 - 1.0), 2.0);
    float along = sin(3.14159 * vUv.y);
    float a = across * along * vFade;
    vec3 view = normalize(vWorld - cameraPosition);
    vec3 light = ambient;
    for (int i = 0; i < LIGHTS; i++) {
      if (i >= lightCount) break;
      vec3 l = lightPosition[i] - vWorld;
      float d2 = dot(l, l);
      float forward = max(dot(view, l * inversesqrt(d2)), 0.0);
      float phase = 0.25 + 3.0 * pow(forward, 8.0);
      light += lightColor[i] * phase / (d2 + 0.25);
    }
    gl_FragColor = vec4(light * a * brightness, 1.0);
  }
`;

const SPLASHES = 1400;
const SPLASH_RADIUS = 8;

// Where a drop lands, a crown of droplets jumps up and falls back within a
// tenth of a second. Each splash reappears somewhere new every cycle.
const splashVertex = /* glsl */ `
  attribute vec4 seed;
  uniform float time;
  uniform vec3 center;
  uniform float halfStreet;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vLife;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  void main() {
    float cycles = time * (1.2 + 1.6 * seed.w) + seed.z;
    float cell = floor(cycles);
    vLife = fract(cycles) / 0.16;
    float R = ${SPLASH_RADIUS.toFixed(1)};
    vec2 jitter = vec2(hash(seed.xy + cell), hash(seed.yx - cell * 1.7));
    vec3 base = vec3(center.x + (jitter.x * 2.0 - 1.0) * R, 0.012, center.z + (jitter.y * 2.0 - 1.0) * R);
    float inside = step(abs(base.x), halfStreet) * step(vLife, 1.0);
    float size = (0.05 + 0.04 * seed.w) * inside;
    vUv = position.xy + 0.5;
    vec3 toEye = cameraPosition - base;
    vec3 side = normalize(vec3(-toEye.z, 0.0, toEye.x));
    vec3 p = base + side * position.x * size * 2.0 + vec3(0.0, 1.0, 0.0) * vUv.y * size;
    vWorld = p;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const splashFragment = /* glsl */ `
  #define LIGHTS ${LIGHTS}
  uniform vec3 ambient;
  uniform int lightCount;
  uniform vec3 lightPosition[LIGHTS];
  uniform vec3 lightColor[LIGHTS];
  uniform float brightness;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vLife;

  void main() {
    if (vLife > 1.0) discard;
    float t = vLife;
    float a = 0.0;
    for (int k = 0; k < 5; k++) {
      float f = float(k) / 4.0 - 0.5;
      vec2 drop = vec2(0.5 + f * 0.9 * t, 4.0 * t * (1.0 - t) * (0.75 - abs(f)) * 1.2 + 0.04);
      vec2 d = (vUv - drop) * vec2(2.0, 1.0);
      a += exp(-dot(d, d) * 900.0);
    }
    // The flattened ring at the foot of the crown.
    a += 0.5 * exp(-pow((vUv.y - 0.03) * 30.0, 2.0)) * smoothstep(0.5 * t + 0.05, 0.5 * t, abs(vUv.x - 0.5)) * (1.0 - t);
    vec3 light = ambient;
    vec3 view = normalize(vWorld - cameraPosition);
    for (int i = 0; i < LIGHTS; i++) {
      if (i >= lightCount) break;
      vec3 l = lightPosition[i] - vWorld;
      float d2 = dot(l, l);
      float forward = max(dot(view, l * inversesqrt(d2)), 0.0);
      light += lightColor[i] * (0.4 + 2.0 * pow(forward, 6.0)) / (d2 + 0.25);
    }
    gl_FragColor = vec4(light * a * brightness * (1.0 - t * 0.5), 1.0);
  }
`;

/** Quality knobs for a drizzle(): how many streaks and splashes are drawn
 * (instance counts, no reallocation) and how many lamps light them. */
export interface RainControl {
  setCounts(drops: number, splashes: number): void;
  setMaxLights(n: number): void;
}
const controls = new WeakMap<Object3D, RainControl>();
/** The quality knobs of a drizzle()'s `lines`, if it is one. */
export function rainControl(object: Object3D): RainControl | undefined {
  return controls.get(object);
}

export function drizzle(halos: Light[], halfStreet: number) {
  const geometry = new InstancedBufferGeometry();
  const quad = new PlaneGeometry(1, 1);
  geometry.index = quad.index;
  geometry.setAttribute("position", quad.getAttribute("position"));
  const seeds = new Float32Array(COUNT * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geometry.setAttribute("seed", new InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = COUNT;

  const lightPosition = Array.from({ length: LIGHTS }, () => new Vector3());
  const lightColor = Array.from({ length: LIGHTS }, () => new Vector3());
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      time: { value: 0 },
      center: { value: new Vector3() },
      halfStreet: { value: halfStreet },
      wind: { value: [0.9, 0.25] },
      pixelAngle: { value: 1 / 800 },
      ambient: { value: new Color(0.07, 0.08, 0.11) },
      lightCount: { value: 0 },
      lightPosition: { value: lightPosition },
      lightColor: { value: lightColor },
      brightness: { value: 0.28 },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    fog: false,
  });
  const lines = new Mesh(geometry, material);
  lines.frustumCulled = false;
  lines.renderOrder = 10;

  const splashGeometry = new InstancedBufferGeometry();
  splashGeometry.index = quad.index;
  splashGeometry.setAttribute("position", quad.getAttribute("position"));
  const splashSeeds = new Float32Array(SPLASHES * 4);
  for (let i = 0; i < splashSeeds.length; i++) splashSeeds[i] = Math.random();
  splashGeometry.setAttribute("seed", new InstancedBufferAttribute(splashSeeds, 4));
  splashGeometry.instanceCount = SPLASHES;
  const u0 = material.uniforms;
  const splashMaterial = new ShaderMaterial({
    vertexShader: splashVertex,
    fragmentShader: splashFragment,
    // Shared uniform objects: the splashes follow the same clock and lights.
    uniforms: {
      time: u0.time,
      center: u0.center,
      halfStreet: u0.halfStreet,
      ambient: u0.ambient,
      lightCount: u0.lightCount,
      lightPosition: u0.lightPosition,
      lightColor: u0.lightColor,
      brightness: { value: 0.3 },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    fog: false,
  });
  const splashes = new Mesh(splashGeometry, splashMaterial);
  splashes.frustumCulled = false;
  splashes.renderOrder = 10;
  lines.add(splashes);

  let maxLights = LIGHTS;
  controls.set(lines, {
    setCounts(drops, splashCount) {
      geometry.instanceCount = Math.max(0, Math.min(COUNT, Math.round(drops)));
      splashGeometry.instanceCount = Math.max(0, Math.min(SPLASHES, Math.round(splashCount)));
    },
    setMaxLights(n) {
      maxLights = Math.max(0, Math.min(LIGHTS, Math.round(n)));
    },
  });

  let time = 0;
  const eye = new Vector3();
  const nearest = new NearestLights();
  function update(dt: number, cx: number, cz: number, pixelAngle?: number): void {
    time += dt;
    const u = material.uniforms;
    u.time.value = time;
    (u.center.value as Vector3).set(cx, 0, cz);
    if (pixelAngle) u.pixelAngle.value = pixelAngle;
    eye.set(cx, 1.6, cz);
    const n = nearest.pick(halos, eye, maxLights);
    for (let i = 0; i < n; i++) {
      const l = nearest.lights[i];
      l.getWorldPosition(lightPosition[i]);
      lightColor[i].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity);
    }
    u.lightCount.value = n;
  }

  return { lines, update };
}
