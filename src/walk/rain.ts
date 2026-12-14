/** Rain, drawn the way a camera sees it: each drop is a hair-thin streak as
 * long as it travels across the frame while the shutter is open, lit by the
 * lamps and lanterns around it, and brightest when the light is behind it
 * (raindrops scatter forwards, which is why rain sparkles in front of a street
 * lamp and is nearly invisible against a dark wall).
 *
 * The streak runs from where the drop is now, seen by the camera now, to where
 * it was a shutter-time ago, seen by the camera then: walking, bobbing and
 * turning all stretch it, exactly as they would on film. The drop's light is
 * spread over that length, so a long streak is a faint one.
 *
 * Two layers share one instanced draw: a dense volume around the walker with
 * the few streaks close enough to resolve, and a sparse, deep one down the
 * street whose sub-pixel streaks melt into a fine sheet of haze. Streaks
 * thinner than a pixel are widened to one pixel and faded in proportion, so
 * distant rain never aliases into dotted lines, and drops at arm's length
 * fade out before they could blot the lens.
 *
 * Everything moves on the GPU: the drops' positions come from a seed and the
 * time, wrapped into boxes that follow the walker; lighting is evaluated per
 * vertex (a streak is a pixel or two wide), so the CPU only picks the
 * nearest lights each frame. */
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  type Camera,
  type Light,
  type Object3D,
  type WebGLRenderer,
} from "three";
import { NearestLights } from "./quality";

const COUNT = 9000;
/** Half-length (along the street) of the near and the deep rain volumes. */
const NEAR = 10;
const DEEP = 34;
/** Share of the drops in the deep volume. */
const DEEP_SHARE = 0.34;
/** Share of the drops gathered around the nearest lamps (ToyShop-style): they
 * fill each lamp's cone with the dense, glittering rain a lamp reveals, and
 * vanish outside it because nothing lights them there. */
const CONE_SHARE = 0.18;
/** Radius of the rain column kept around each lamp. */
const CONE_RADIUS = 1.7;
const HEIGHT = 11;
const LIGHTS = 8;
/** Seconds the virtual shutter stays open: sets the streak length. */
const SHUTTER = 1 / 28;

const vertex = /* glsl */ `
  #define LIGHTS ${LIGHTS}
  attribute vec4 seed;
  uniform float time;
  uniform vec3 center;
  uniform float halfStreet;
  uniform vec2 wind;
  uniform float pixelAngle;
  uniform float pixelFloor;
  uniform float dropScale;
  uniform mat4 previousView;
  uniform float smear;
  uniform vec3 ambient;
  uniform int lightCount;
  uniform vec3 lightPosition[LIGHTS];
  uniform vec3 lightColor[LIGHTS];
  varying vec2 vUv;
  varying vec3 vLight;
  varying float vFade;

  void main() {
    vUv = vec2(position.x + 0.5, position.y + 0.5);
    // Bigger drops fall faster and are a little thicker.
    float size = seed.w * seed.w;
    float speed = 6.5 + 3.5 * size;
    float pick = fract(seed.w * 7.31 + seed.z * 3.17);
    float deep = step(pick, ${DEEP_SHARE.toFixed(2)});
    float cone = step(${DEEP_SHARE.toFixed(2)}, pick) * step(pick, ${(DEEP_SHARE + CONE_SHARE).toFixed(2)});
    float L = mix(${NEAR.toFixed(1)}, ${DEEP.toFixed(1)}, deep), H = ${HEIGHT.toFixed(1)};

    vec3 head;
    head.x = (seed.x * 2.0 - 1.0) * halfStreet;
    head.z = center.z + mod(seed.y * 2.0 * L - center.z, 2.0 * L) - L;
    head.y = mod(seed.z * H - time * speed, H);
    float coneFade = 1.0;
    if (cone > 0.5) {
      // A column of rain under one of the nearest lamps, from just above it
      // down to the road.
      if (lightCount == 0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); vFade = 0.0; vLight = vec3(0.0); return; }
      int li = min(int(seed.x * float(lightCount)), lightCount - 1);
      vec3 lp = lightPosition[li];
      float r = ${CONE_RADIUS.toFixed(1)} * sqrt(seed.y);
      float a = fract(seed.x * 13.7 + seed.w * 5.3) * 6.2832;
      head.xz = lp.xz + r * vec2(cos(a), sin(a));
      float top = lp.y + 0.6;
      head.y = mod(seed.z * top - time * speed, top);
      coneFade = (1.0 - smoothstep(${(CONE_RADIUS * 0.45).toFixed(2)}, ${CONE_RADIUS.toFixed(1)}, r)) * step(abs(head.x), halfStreet);
    }
    // A slow gust wanders along the street; each drop wobbles a little.
    float gust = 1.0 + 0.35 * sin(time * 0.6 + head.z * 0.15) + 0.2 * (seed.x - 0.5);
    vec3 velocity = vec3(wind.x * gust, -speed, wind.y * gust);
    vec3 tail = head - velocity * ${SHUTTER.toFixed(4)};

    // Into view space: the head as seen now, the tail as seen a shutter ago.
    vec3 hv = (viewMatrix * vec4(head, 1.0)).xyz;
    vec3 tv = (viewMatrix * vec4(tail, 1.0)).xyz;
    vec3 sweep = ((previousView * vec4(tail, 1.0)).xyz - tv) * smear;
    // A whip of the mouse would smear across the screen: cap it at ~12 deg.
    float depth = max(-hv.z, 0.05);
    sweep *= min(1.0, 0.2 * depth / max(length(sweep), 1e-5));
    tv += sweep;

    vec3 along = tv - hv;
    float len = max(length(along), 1e-4);
    float own = length(velocity) * ${SHUTTER.toFixed(4)};
    vec3 side = normalize(cross(along, hv));

    float dist = length(hv);
    float width = dropScale * (0.0007 + 0.0011 * size);
    float pixel = dist * pixelAngle;
    float shown = max(width, pixel);
    // Light is conserved: widened streaks dim by their coverage, stretched
    // ones by their length. Below a pixel ratio of 1 a pixel is bigger than
    // the display's, and a streak spread over it reads as a dim smudge; the
    // coverage is then taken against a display-sized pixel (pixelFloor is
    // the pixel ratio there, else 1), so it keeps the brightness it had.
    float energy = (width / max(width, pixel * pixelFloor)) * min(1.0, own / len);
    // Close to the lens, keep only a few drops, and fade those before they
    // could swell into blobs.
    float keep = clamp((mix(0.3, 1.05, smoothstep(1.5, 5.0, dist)) - fract(seed.y * 91.7)) * 8.0, 0.0, 1.0);
    float nearFade = smoothstep(1.0, 3.0, dist) * keep;
    float farFade = mix(1.0 - smoothstep(L * 0.7, L, abs(head.z - center.z)), coneFade, cone);
    // Fill the near volume's hole in the deep one only where it thins out.
    float layer = cone > 0.5 ? 1.0 : mix(1.0, smoothstep(${(NEAR * 0.55).toFixed(1)}, ${NEAR.toFixed(1)}, abs(head.z - center.z)) * 1.6, deep);
    // Fade before the ground and the sky, so the volume has no hard lid.
    float vertical = smoothstep(0.0, 0.25, head.y) * (1.0 - smoothstep(H - 2.5, H, head.y));
    vFade = energy * nearFade * farFade * layer * vertical;

    vec3 pv = mix(hv, tv, vUv.y) + side * shown * position.x * 2.4;
    vec3 world = transpose(mat3(viewMatrix)) * (pv - viewMatrix[3].xyz);

    vec3 view = normalize(world - cameraPosition);
    vec3 light = ambient;
    for (int i = 0; i < LIGHTS; i++) {
      if (i >= lightCount) break;
      vec3 l = lightPosition[i] - world;
      float d2 = dot(l, l);
      float forward = max(dot(view, l * inversesqrt(d2)), 0.0);
      // Mostly forward scatter, with a faint side glint off the drop.
      float phase = 0.035 + 1.1 * pow(forward, 6.0) + 5.0 * pow(forward, 40.0);
      light += lightColor[i] * phase / (d2 + 0.4);
    }
    vLight = light;
    gl_Position = projectionMatrix * vec4(pv, 1.0);
  }
`;

const fragment = /* glsl */ `
  uniform float brightness;
  varying vec2 vUv;
  varying vec3 vLight;
  varying float vFade;

  void main() {
    if (vFade <= 0.002) discard;
    // A soft Gaussian core across, feathered ends along.
    float x = vUv.x * 2.0 - 1.0;
    float across = exp(-5.0 * x * x);
    float along = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
    gl_FragColor = vec4(vLight * (across * along * vFade * brightness), 1.0);
  }
`;

const SPLASHES = 1400;
const SPLASH_BRIGHTNESS = 0.3;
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
  /** Keep streaks as bright as at a pixel ratio of 1 when rendering below it. */
  setPixelFloor(on: boolean): void;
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
  // The walker's camera a frame ago and now, for the streaks' shutter smear.
  const previousView = new Matrix4();
  const lastView = new Matrix4();
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      time: { value: 0 },
      center: { value: new Vector3() },
      halfStreet: { value: halfStreet },
      wind: { value: [0.9, 0.25] },
      pixelAngle: { value: 1 / 800 },
      pixelFloor: { value: 1 },
      dropScale: { value: 1 },
      previousView: { value: previousView },
      smear: { value: 0 },
      // No ambient: rain is only seen where a light is behind or beside it.
      ambient: { value: new Color(0, 0, 0) },
      lightCount: { value: 0 },
      lightPosition: { value: lightPosition },
      lightColor: { value: lightColor },
      brightness: { value: 0.55 },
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
  // Per render: the pixel size of whichever camera draws the rain, and the
  // shutter smear for the walker's own camera only (the mirrored reflection
  // camera and the probes see the rain unsmeared).
  let frame = 0;
  let viewFrame = -1;
  let primed = false;
  let smear = 0;
  let pixelFloor = false;
  lines.onBeforeRender = (renderer: WebGLRenderer, _scene: unknown, camera: Camera) => {
    const u = material.uniforms;
    if (camera instanceof PerspectiveCamera) {
      const target = renderer.getRenderTarget();
      const height = target ? target.height : renderer.domElement.height;
      const tan = Math.tan(((camera.fov * Math.PI) / 180) * 0.5) / camera.zoom;
      u.pixelAngle.value = (2 * tan) / Math.max(1, height);
    }
    u.pixelFloor.value = pixelFloor ? Math.min(1, renderer.getPixelRatio()) : 1;
    const e = camera.matrixWorld.elements;
    const own = e[13] > 0.3 && Math.abs(e[12] - eye.x) + Math.abs(e[14] - eye.z) < 1.5;
    if (own) {
      if (viewFrame !== frame) {
        viewFrame = frame;
        previousView.copy(primed ? lastView : camera.matrixWorldInverse);
        lastView.copy(camera.matrixWorldInverse);
        primed = true;
      }
      u.previousView.value = previousView;
      u.smear.value = smear;
    } else {
      u.previousView.value = camera.matrixWorldInverse;
      u.smear.value = 0;
    }
    material.uniformsNeedUpdate = true;
  };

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
      // Splashes keep a touch more ambient: they catch the sky in the road.
      ambient: { value: new Color(0.035, 0.04, 0.055) },
      lightCount: u0.lightCount,
      lightPosition: u0.lightPosition,
      lightColor: u0.lightColor,
      brightness: { value: SPLASH_BRIGHTNESS },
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
  let dropBudget = COUNT;
  let splashBudget = SPLASHES;
  let density = 1;
  function applyCounts(): void {
    geometry.instanceCount = Math.round(dropBudget * density);
    splashGeometry.instanceCount = Math.round(splashBudget * density);
  }
  function setIntensity(intensity: number): void {
    // Keep heavy rain within the tier's particle budget by growing the drops.
    density = Math.min(1, Math.max(0, intensity));
    lines.visible = density > 0;
    if (!lines.visible) primed = false;
    material.uniforms.dropScale.value = Math.max(1, intensity);
    splashMaterial.uniforms.brightness.value = SPLASH_BRIGHTNESS * Math.max(1, intensity);
    applyCounts();
  }
  controls.set(lines, {
    setPixelFloor(on) {
      pixelFloor = on;
    },
    setCounts(drops, splashCount) {
      dropBudget = Math.max(0, Math.min(COUNT, drops));
      splashBudget = Math.max(0, Math.min(SPLASHES, splashCount));
      applyCounts();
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
    frame++;
    // Shutter time over frame time: how much of last frame's view to blend.
    smear = Math.min(1, SHUTTER / Math.max(dt, 1 / 240));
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

  return { lines, update, setIntensity };
}
