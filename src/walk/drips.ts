/** Water dripping off the front edges of canopies, window hoods, balcony
 * slabs and entrance portals. Rain collects on the surface, runs to the lip
 * and hangs there as a bead that swells until it lets go; then it falls,
 * accelerating under gravity towards terminal speed, drawn as a short streak
 * (the distance it moves while the shutter is open), and breaks into a tiny
 * crown where it lands. Each drip point keeps its own pace, and each cycle
 * lets go at a slightly different moment, so the edges never tick in step.
 *
 * Lit exactly like the rain (rain.ts): the nearest lamps and lanterns, with
 * a forward-scattering phase so a drop glints when the light is behind it.
 * Everything moves on the GPU from per-point seeds and the time; the CPU only
 * picks the nearest lights each frame. */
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

const LIGHTS = 8;

/** A street-facing drip edge in world space. `rate` scales how fast water
 * arrives at it (a tiled canopy gathers far more than a window hood) and
 * `spacing` is the mean gap between drip points along it, in metres. */
export interface DripEdge {
  a: Vector3;
  b: Vector3;
  rate?: number;
  spacing?: number;
  /** Drip points at regular intervals (the channels of a tiled roof). */
  regular?: boolean;
}

const vertex = /* glsl */ `
  attribute vec4 origin;   // xyz: the lip, w: height of the fall to whatever catches it
  attribute vec4 seed;
  attribute float pace;    // the point's growth time for one bead, in seconds
  uniform float time;
  uniform float rate;
  uniform float gravity;
  uniform float terminal;
  uniform float shutter;
  uniform float pixelAngle;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vFade;
  varying float vSplash;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  // Distance fallen after t seconds, under gravity with a speed cap.
  float fallen(float t) {
    float tc = terminal / gravity;
    return t < tc ? 0.5 * gravity * t * t : 0.5 * terminal * tc + terminal * (t - tc);
  }

  void main() {
    vUv = position.xy + 0.5;
    float h = origin.w;
    float tc = terminal / gravity;
    float dc = 0.5 * terminal * tc;
    float tf = h < dc ? sqrt(2.0 * h / gravity) : tc + (h - dc) / terminal;
    float grow = pace / max(rate, 0.01);
    float splashT = 0.11;
    float period = grow + tf + splashT;
    float c = time / period + seed.y;
    float cell = floor(c);
    float t = fract(c) * period;
    // Each bead lets go a little earlier or later than the last.
    float release = grow * (0.7 + 0.3 * hash(seed.zw + cell));
    float rMax = 0.0019 + 0.0009 * seed.z;

    vec3 head;      // the lowest point of the drop
    float len;      // length of the streak up from the head
    float r;        // half-width
    vSplash = -1.0;
    if (t < release) {
      // A bead swelling on the lip (volume grows linearly, so r ~ t^(1/3)),
      // stretching a little just before it falls.
      float k = t / release;
      r = rMax * pow(k, 0.333);
      len = 2.0 * r * (1.0 + 0.6 * smoothstep(0.85, 1.0, k));
      head = origin.xyz - vec3(0.0, len, 0.0);
    } else if (t < release + tf) {
      float tau = t - release;
      float v = min(gravity * tau, terminal);
      r = rMax * (1.0 - 0.15 * smoothstep(0.0, 0.2, tau));
      len = max(2.0 * r, v * shutter);
      head = origin.xyz - vec3(0.0, 2.0 * rMax + fallen(tau), 0.0);
      // Never draw the tail above the lip.
      len = min(len, origin.y - head.y);
    } else if (t < release + tf + splashT) {
      // The crown where it lands.
      vSplash = (t - release - tf) / splashT;
      r = 0.022 + 0.01 * seed.w;
      len = r;
      head = origin.xyz - vec3(0.0, h - 0.004, 0.0);
    } else {
      r = 0.0;
      len = 0.0;
      head = origin.xyz;
    }

    vec3 toEye = cameraPosition - head;
    float dist = length(toEye);
    vec3 side = normalize(vec3(-toEye.z, 0.0, toEye.x));
    float minWidth = dist * pixelAngle * 1.3;
    float shown = vSplash < 0.0 ? max(r, minWidth) : r;
    float thin = vSplash < 0.0 ? r / shown : 1.0;
    vFade = thin * step(0.0001, r) * smoothstep(0.35, 1.2, dist) * (1.0 - smoothstep(16.0, 26.0, dist));

    vec3 p = head + vec3(0.0, len * vUv.y, 0.0) + side * shown * position.x * 2.0;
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
  uniform float splashBrightness;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vFade;
  varying float vSplash;

  void main() {
    if (vFade <= 0.001) discard;
    float a;
    float gain;
    if (vSplash < 0.0) {
      // A bead or a streak: a soft capsule, brightest along its core.
      float across = 1.0 - pow(abs(vUv.x * 2.0 - 1.0), 2.0);
      float along = sin(3.14159 * vUv.y);
      a = across * along;
      gain = brightness;
    } else {
      // Three droplets thrown up and out, and a flattened ring.
      float t = vSplash;
      a = 0.0;
      for (int k = 0; k < 3; k++) {
        float f = float(k) - 1.0;
        vec2 drop = vec2(0.5 + f * 0.35 * t, 3.2 * t * (1.0 - t) * (0.8 - 0.3 * abs(f)) + 0.05);
        vec2 d = (vUv - drop) * vec2(2.0, 1.0);
        a += exp(-dot(d, d) * 700.0);
      }
      a += 0.4 * exp(-pow((vUv.y - 0.04) * 25.0, 2.0)) * smoothstep(0.45 * t + 0.06, 0.45 * t, abs(vUv.x - 0.5)) * (1.0 - t);
      a *= 1.0 - 0.5 * t;
      gain = splashBrightness;
    }
    a *= vFade;
    vec3 view = normalize(vWorld - cameraPosition);
    vec3 light = ambient;
    for (int i = 0; i < LIGHTS; i++) {
      if (i >= lightCount) break;
      vec3 l = lightPosition[i] - vWorld;
      float d2 = dot(l, l);
      float forward = max(dot(view, l * inversesqrt(d2)), 0.0);
      float phase = 0.3 + 3.0 * pow(forward, 8.0);
      light += lightColor[i] * phase / (d2 + 0.25);
    }
    gl_FragColor = vec4(light * a * gain, 1.0);
  }
`;

const lightLimits = new WeakMap<Object3D, (n: number) => void>();
/** Caps how many lamps light the drips of a drips() mesh (quality knob). */
export function setDripLights(object: Object3D, n: number): void {
  lightLimits.get(object)?.(n);
}

/** `landing` gives the height a drop falling from a point lands at (a lower
 * hood, a balcony rail, the gutter); the ground (y = 0) if omitted. */
export function drips(edges: DripEdge[], halos: Light[], landing: (p: Vector3) => number = () => 0) {
  const origins: number[] = [];
  const seeds: number[] = [];
  const paces: number[] = [];
  const p = new Vector3();
  for (const edge of edges) {
    const length = edge.a.distanceTo(edge.b);
    const spacing = edge.spacing ?? 0.3;
    const rate = edge.rate ?? 1;
    const n = Math.max(1, Math.round(length / spacing));
    for (let i = 0; i < n; i++) {
      const f = edge.regular ? (i + 0.5) / n : (i + 0.5 + (Math.random() - 0.5) * 0.8) / n;
      p.lerpVectors(edge.a, edge.b, Math.min(1, Math.max(0, f)));
      const h = p.y - landing(p);
      if (h < 0.05) continue;
      origins.push(p.x, p.y, p.z, h);
      seeds.push(Math.random(), Math.random(), Math.random(), Math.random());
      // Most points drip at a lazy pace, a few (low spots on the lip) fast.
      const r = Math.random();
      paces.push((0.6 + 3.4 * r * r) / rate);
    }
  }
  const count = paces.length;

  const geometry = new InstancedBufferGeometry();
  const quad = new PlaneGeometry(1, 1);
  geometry.index = quad.index;
  geometry.setAttribute("position", quad.getAttribute("position"));
  geometry.setAttribute("origin", new InstancedBufferAttribute(new Float32Array(origins), 4));
  geometry.setAttribute("seed", new InstancedBufferAttribute(new Float32Array(seeds), 4));
  geometry.setAttribute("pace", new InstancedBufferAttribute(new Float32Array(paces), 1));
  geometry.instanceCount = count;

  const lightPosition = Array.from({ length: LIGHTS }, () => new Vector3());
  const lightColor = Array.from({ length: LIGHTS }, () => new Vector3());
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      time: { value: 0 },
      /** Global drip rate: >1 drips faster (heavier rain), <1 slower. */
      rate: { value: 1 },
      gravity: { value: 9.81 },
      /** Terminal speed of a ~4 mm drop, m/s. */
      terminal: { value: 8.8 },
      /** Exposure time that sets the streak length, as in rain.ts. */
      shutter: { value: 0.022 },
      pixelAngle: { value: 1 / 800 },
      ambient: { value: new Color(0.07, 0.08, 0.11) },
      lightCount: { value: 0 },
      lightPosition: { value: lightPosition },
      lightColor: { value: lightColor },
      brightness: { value: 0.32 },
      splashBrightness: { value: 0.35 },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    fog: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;

  let maxLights = LIGHTS;
  lightLimits.set(mesh, (n) => (maxLights = Math.max(0, Math.min(LIGHTS, Math.round(n)))));

  const eye = new Vector3();
  const nearest = new NearestLights();
  /** `px`, `pz`: the walker, for choosing the nearest lights. */
  function update(time: number, _dt: number, px = 0, pz = 0, pixelAngle?: number): void {
    const u = material.uniforms;
    u.time.value = time;
    if (pixelAngle) u.pixelAngle.value = pixelAngle;
    eye.set(px, 1.6, pz);
    const n = nearest.pick(halos, eye, maxLights);
    for (let i = 0; i < n; i++) {
      const l = nearest.lights[i];
      l.getWorldPosition(lightPosition[i]);
      lightColor[i].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity);
    }
    u.lightCount.value = n;
  }

  return { mesh, update, count };
}
