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
} from "three";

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

  let time = 0;
  const v = new Vector3();
  const eye = new Vector3();
  function update(dt: number, cx: number, cz: number, pixelAngle?: number): void {
    time += dt;
    const u = material.uniforms;
    u.time.value = time;
    (u.center.value as Vector3).set(cx, 0, cz);
    if (pixelAngle) u.pixelAngle.value = pixelAngle;
    eye.set(cx, 1.6, cz);
    const near = halos
      .filter((l) => l.visible && l.intensity > 0)
      .map((l) => ({ l, d: l.getWorldPosition(v).distanceToSquared(eye) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, LIGHTS);
    near.forEach(({ l }, i) => {
      l.getWorldPosition(lightPosition[i]);
      lightColor[i].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity);
    });
    u.lightCount.value = near.length;
  }

  return { lines, update };
}
