/** Steam from the kitchens: soft puffs that leave a vent, rise, swell, drift
 * with the breeze and thin out. Each puff is a camera-facing quad with a
 * noisy, round falloff, and is tinted by the shop's own warm light from
 * below, so the plume glows over the door like it does on a cold wet night.
 * All motion is computed on the GPU from a seed and the time. */
import {
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NormalBlending,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from "three";

const PER_VENT = 26;

const vertex = /* glsl */ `
  attribute vec4 seed;
  attribute vec3 origin;
  uniform float time;
  varying vec2 vUv;
  varying float vAge;
  varying float vSeed;

  void main() {
    float life = 3.6 + 1.6 * seed.x;
    float age = fract(time / life + seed.y);
    vAge = age;
    vSeed = seed.z;
    float rise = age * (1.6 + 0.6 * seed.w);
    vec3 drift = vec3(0.35 * age + 0.12 * sin(time * 0.7 + seed.z * 6.0) * age, rise, 0.18 * sin(time * 0.5 + seed.w * 6.0) * age);
    vec3 centre = origin + drift;
    float size = 0.18 + 0.75 * age;
    vUv = position.xy + 0.5;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float a = seed.z * 6.283 + time * 0.2 * (seed.w - 0.5);
    vec2 r = mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy;
    vec3 p = centre + (right * r.x + up * r.y) * size;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const fragment = /* glsl */ `
  uniform vec3 tint;
  uniform float opacity;
  varying vec2 vUv;
  varying float vAge;
  varying float vSeed;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }

  void main() {
    vec2 c = vUv - 0.5;
    float r = length(c) * 2.0;
    float n = noise(vUv * 4.0 + vSeed * 17.0) * 0.6 + noise(vUv * 9.0 - vSeed * 5.0) * 0.4;
    float shape = smoothstep(1.0, 0.2, r + (n - 0.5) * 0.7);
    float fade = smoothstep(0.0, 0.12, vAge) * (1.0 - smoothstep(0.45, 1.0, vAge));
    float a = shape * fade * opacity;
    if (a < 0.003) discard;
    // Lit from below by the doorway: warmer and brighter at the base.
    vec3 col = tint * (1.2 - 0.7 * vAge) * (0.8 + 0.4 * (1.0 - vUv.y));
    gl_FragColor = vec4(col, a);
  }
`;

/** Steam rising from each vent. Returns the mesh and a clock to advance. */
export function steam(vents: Vector3[]) {
  const quad = new PlaneGeometry(1, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute("position", quad.getAttribute("position"));
  const n = vents.length * PER_VENT;
  const seeds = new Float32Array(n * 4);
  const origins = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 4; k++) seeds[i * 4 + k] = Math.random();
    const v = vents[Math.floor(i / PER_VENT)];
    origins.set([v.x + (Math.random() - 0.5) * 0.12, v.y, v.z + (Math.random() - 0.5) * 0.12], i * 3);
  }
  geometry.setAttribute("seed", new InstancedBufferAttribute(seeds, 4));
  geometry.setAttribute("origin", new InstancedBufferAttribute(origins, 3));
  geometry.instanceCount = n;
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      time: { value: 0 },
      tint: { value: new Color(0.62, 0.58, 0.54) },
      opacity: { value: 0.16 },
    },
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
    fog: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  return {
    mesh,
    update(time: number) {
      material.uniforms.time.value = time;
    },
  };
}
