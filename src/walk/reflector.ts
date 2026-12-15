/** Wet asphalt: blurred planar reflections plus a puddle mask.
 *
 * three's Reflector already renders the mirrored view into a target each frame.
 * Here it draws nothing itself: it only drives that render, and the road's own
 * MeshStandardMaterial samples the target, picking a mip level from its
 * roughness so the reflection is sharp in puddles and smeared on damp tarmac.
 * The road and the reflector share one transform: the reflector's texture
 * matrix maps its own local coordinates, so the road feeds it local positions.
 *
 * On top of that: puddle margins frayed by the asphalt's own relief (stones poke
 * through shallow water), a dark soaked rim and a bright meniscus at the
 * waterline, Schlick fresnel for water, reflection blur growing with distance
 * (mostly on damp tarmac), a faint oil film on a few puddles, and run-off
 * streaming along the foot of each wall. Knobs are the constants below.
 *
 * The asphalt underneath is procedural detail on the photo texture: coarse
 * tonal blotches, an oil-drip strip and polished wheel tracks, pale aggregate
 * that glints, longitudinal, transverse and alligator cracks (open, or sealed
 * with glossy tar), a crown that sheds water toward the gutters, and a water
 * film that fills only the valleys between stones. Reflections on the damp
 * tarmac are stretched into vertical streaks the way real wet roads smear
 * lights; puddles stay a near mirror.
 *
 * Streaks (Lagarde, ToyShop): the damp-tarmac reflection is a string of thin,
 * clamped taps down screen-vertical rather than one wide mip footprint, so a
 * lamp becomes a narrow coloured streak instead of a white sheet; the image is
 * pushed slightly more saturated; and the lights' own round glossy lobe on the
 * road is mostly handed over to those streaks (the lamps are in the mirror).
 */
import {
  LinearMipmapLinearFilter,
  NoColorSpace,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type Object3D,
  Vector4,
  Matrix4,
  type MeshStandardMaterial,
  type CanvasTexture,
  type Texture,
} from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";

/* Rain on the water. Tune here.
 *
 * Puddles: every cell of a jittered grid drops one raindrop per RING_PERIOD
 * seconds at a random moment, at a random spot, unless the per-drop dice skip
 * it. Three such grids at different sizes, offsets and rotations overlap so no
 * lattice shows. Impact rate per square metre per second is roughly
 * RING_KEEP * sum(1 / (cell^2 * RING_PERIOD)), about 10 with these numbers.
 */
/** Grid cell size of each ring layer, metres. Smaller = denser rain. */
const RING_CELLS = [0.42, 0.5, 0.58];
/** Seconds between drops in one cell (drop moment is random within it). */
const RING_PERIOD = 0.9;
/** Fraction of cell-cycles that actually get a drop, 0..1. Density knob. */
const RING_KEEP = 0.75;
/** Seconds a ring stays visible. Must stay <= RING_PERIOD. */
const RING_LIFE = 0.75;
/** Wavefront speed, metres per second. RING_SPEED * RING_LIFE plus a few cm
 * must stay under 0.65 * the smallest cell (2x2 neighbourhood lookup). */
const RING_SPEED = 0.3;
/** Distance between successive crests, metres. */
const RING_WAVELENGTH = 0.045;
/** Peak surface slope of a fresh ring. Main strength knob. */
const RING_SLOPE = 0.2;
/** Gaussian widths (metres) of the wave packet ahead of and behind the front;
 * the trailing width sets how many inner rings follow the leading one. */
const RING_LEAD = 0.012;
const RING_TRAIL = 0.05;
/** Slope of the little crater/crown left right at the impact point. */
const SPLASH_SLOPE = 0.35;

/* Damp tarmac: finer, fainter, short-lived pits, one per cell, no neighbours. */
const PIT_CELLS = [0.15, 0.19];
const PIT_PERIOD = 0.5;
const PIT_KEEP = 0.8;
const PIT_LIFE = 0.28;
const PIT_SPEED = 0.12;
const PIT_WAVELENGTH = 0.028;
/** Peak slope of a pit, scaled further by the `damp` value. */
const PIT_SLOPE = 0.07;
/** How much of the pitting also lands on puddles (they have the rings). */
const PIT_IN_PUDDLE = 0.35;

/** Extra reflection-UV shift per unit of ripple normal tilt. */
const REFLECTION_WARP = 0.1;
/** Brightening of the reflection on ring slopes. */
const RING_GLINT = 1.5;
/** Ripples fade out as a pixel's footprint (fwidth of world XZ) grows from
 * FADE[0] to FADE[1] wavelengths: lower values fade nearer, less sparkle. */
const FADE = [0.3, 0.8];
/** Extra puddle roughness where rings are too small on screen to draw. */
const FAR_ROUGHEN = 0.05;

/* Puddle margins. */
/** High-pass luminance of the albedo minus that of the roughness map (stone tops
 * are lighter and smoother) is the height proxy; this scales it to about -1..1. */
const HEIGHT_GAIN = 6;
/** Puddle-mask units a fully raised (or sunk) texel shifts the waterline by, in
 * shallow water only: stones poke through margins, crevices hold water outside. */
const MARGIN_POKE = 0.17;
/** Mask value where the soaked rim outside a puddle starts (puddle edge is ~0.35). */
const RIM_START = 0.13;
/** Rim albedo darkening, extra saturation and roughness multiplier. */
const RIM_DARKEN = 0.35;
const RIM_SATURATE = 0.6;
const RIM_ROUGH = 0.6;
/** Bright meniscus line where water meets asphalt, scaled by grazing angle. */
const MENISCUS = 1.4;

/* Reflection. */
/** Normal-incidence reflectance of water. */
const WATER_F0 = 0.02;
/** Overall gain on the Schlick fresnel term (result capped at 1). */
const REFL_GAIN = 2.2;
/** Extra reflection mip levels on damp tarmac / in water, ramped in over
 * DIST_BLUR_RANGE metres of view distance; damp tarmac also gets DAMP_LOD_BIAS. */
const DAMP_DIST_LOD = 2.0;
const WATER_DIST_LOD = 0.5;
const DIST_BLUR_RANGE = [4, 30];
const DAMP_LOD_BIAS = 0.5;

/* Oil sheen. */
/** Roughly the share of the street (noise threshold) with a film on its water. */
const OIL_SHARE = 0.28;
/** Noise frequency of the oil patches, per metre. */
const OIL_SCALE = 0.55;
/** Film thickness range, micrometres. */
const OIL_THICK = [0.28, 0.55];
/** Strength of the interference tint, and its share away from the gutters. */
const OIL_STRENGTH = 0.35;
const OIL_CENTRE = 0.25;

/* Run-off along the foot of each wall. */
const GUTTER_X = 2.68;
/** Strip half-width, metres (soft edge out to twice that). */
const GUTTER_W = 0.09;
/** Flow speed toward -z, metres per second, and noise frequency (across, along). */
const FLOW_SPEED = 0.45;
const FLOW_SCALE = [14, 4];
/** Surface slope of the streaming ripples, and how wet (puddle-like) the strip is. */
const FLOW_SLOPE = 0.06;
const GUTTER_WET = 0.7;
const GUTTER_DARKEN = 0.25;

/* The asphalt itself. All procedural: hashes and value noise, no extra texture
 * fetches. x runs across the lane, z along it. */
/** Crown: the centre line stands this much (metres) above the edges at
 * |x| = CROWN_HALF. Tilts the shading normal; water creeps toward the gutters. */
const CROWN = 0.035;
const CROWN_HALF = 2.7;
/** Puddle-mask gain on the crown and near the gutters. */
const CROWN_WATER = [0.82, 1.1];
const CROWN_RANGE = [0.6, 2.4];
const POOL_RANGE = [0.35, 0.6];
const STEP_LIFE = 1.1;
/** Wheel tracks: |x| of their centre and their Gaussian half-width, metres. */
const TRACK_X = 0.78;
const TRACK_W = 0.24;
/** Roughness multiplier on the polished tracks, how much lighter and flatter
 * their tone is, and their lift of the puddle mask (shallow ruts hold water). */
const TRACK_SMOOTH = 0.8;
const TRACK_LIGHTEN = 0.28;
const TRACK_RUT = 0.06;
/** Coarse tonal variation: albedo multiplier range over a three-octave noise. */
const TONE = [0.8, 1.18];
/** Darkening of the oil-drip strip down the middle of the lane. */
const DRIP = 0.3;
/** Aggregate: two layers of pale stones. Cell size (m), share of cells holding a
 * stone (more in the worn tracks), linear albedo range, wet roughness. */
const AGG_CELLS = [0.007, 0.013];
const AGG_SHARE = [0.09, 0.05];
const AGG_ALBEDO = [0.14, 0.3];
const AGG_ROUGH = 0.2;
/** Brightness of a stone's glint, as a multiple of the reflection behind it. */
const AGG_GLINT = 2.5;
/** Water film filling the texture valleys of damp tarmac (stone tops stay rough):
 * its roughness, albedo darkening, and the height level it fills to at damp 0
 * plus per unit of damp, extra on the low gutter side and in the ruts. */
const FILM_ROUGH = 0.13;
const FILM_DARKEN = 0.14;
const FILM_LEVEL = [0.18, 0.36];
const FILM_EDGE = 0.15;
const FILM_TRACK = 0.12;
/** Roughness lost by wet but unfilmed tarmac, per unit of damp. */
const WET_TARMAC = 0.3;
/** Longitudinal cracks (a construction joint beside the centre line and one
 * outside each wheel path), at these x. */
const CRACK_X = [-1.22, 0.13, 1.52];
/** Transverse (thermal) cracks: spacing in z, and share of spacings that crack. */
const XCRACK_STEP = 5.5;
const XCRACK_SHARE = 0.45;
/** Half-widths (m) of an open crack and of a tar overband sealing one. */
const CRACK_HW = 0.0025;
const SEAL_HW = 0.02;
/** Alligator (fatigue) cracking in patches of the wheel paths: polygon size (m). */
const GATOR_CELL = 0.16;
/** Tar sealant: linear albedo and roughness (fresh, glossy, darker than the road). */
const TAR_ALBEDO = 0.016;
const TAR_ROUGH = 0.12;
/** Reflection streaks: wet tarmac smears a light's image into a vertical streak
 * toward the viewer, longest at grazing angles. Max length/width ratio of the
 * filter footprint, the weight of the two extra tail taps, and the reflection
 * target's anisotropic filtering (the hardware does the stretching). */
const STREAK = 9;
const REFL_ANISO = 8;
/** The streak is gathered from STREAK_TAPS samples strung along screen-vertical,
 * reaching STREAK_REACH times the filter's own height either side; across, the
 * filter is narrowed by stretch^STREAK_NARROW (0.5 would keep its area). */
const STREAK_TAPS = 4;
const STREAK_REACH = 2;
const STREAK_NARROW = 0.85;
/** Each tap is clamped to this brightness (largest channel, hue kept) before
 * it is averaged, so lamp cores print as streaks instead of flooding the mip
 * footprint with a white sheet. */
const REFL_CLAMP = 4;
/** Saturation of the reflected image: wet ground reads by the dominant colour
 * of what it mirrors (ToyShop), so the neon is pushed a little. */
const REFL_SAT = 1.2;
/** Share of the lights' direct glossy lobe kept on damp tarmac and in water.
 * That lobe is round and broad on rough tarmac; the lamps and lit windows are
 * in the reflection target already, which smears them into streaks. */
const DIRECT_SPEC = [0.25, 0.25];
/** Albedo multiplier of fully damp tarmac (Lagarde: porous asphalt darkens
 * to roughly half when soaked). Standing water goes to WATER_DARK. */
const DAMP_DARK = 0.68;
const WATER_DARK = 0.38;

const glsl = (x: number): string => (Number.isInteger(x) ? x.toFixed(1) : String(x));

const RAIN_GLSL = /* glsl */ `
        vec3 rainHash(vec3 p) {
          p = fract(p * vec3(0.1031, 0.1030, 0.0973));
          p += dot(p, p.yxz + 33.33);
          return fract((p.xxy + p.yxx) * p.zyx);
        }
        // Slope of one expanding ring: height h = a / k * env(u) * cos(k u) with
        // u = r - speed * age, differentiated analytically along r.
        vec2 rainRing(vec2 d, float age, float life, float speed, float k, float slope, float lead, float trail, float splash) {
          float r = length(d);
          float u = r - speed * age;
          float s = u > 0.0 ? lead : trail;
          float env = exp(-u * u * s);
          float x = age / life;
          float a = slope * (1.0 - x) * (1.0 - x) * smoothstep(0.0, 0.03, age);
          float ku = k * u;
          float dhdr = a * env * (-sin(ku) - 2.0 * s * u / k * cos(ku));
          // Crater at the impact point, gone within a tenth of a second.
          float sr = r * 90.0;
          dhdr += splash * exp(-age * 30.0) * sr * exp(-sr * sr);
          return dhdr * d / max(r, 1e-4);
        }
        // Raindrops in standing water: three jittered, rotated grids, 2x2 cells each.
        vec2 rainRings(vec2 p) {
          vec2 grad = vec2(0.0);
          const float K = ${glsl((2 * Math.PI) / RING_WAVELENGTH)};
          const float LEAD = ${glsl(1 / (RING_LEAD * RING_LEAD))};
          const float TRAIL = ${glsl(1 / (RING_TRAIL * RING_TRAIL))};
          for (int layer = 0; layer < ${RING_CELLS.length}; layer++) {
            float fl = float(layer);
            float size = ${RING_CELLS.map((c, i) => `layer == ${i} ? ${glsl(c)} : `).join("")}1.0;
            float ang = 0.6 + fl * 1.13;
            mat2 rot = mat2(cos(ang), sin(ang), -sin(ang), cos(ang));
            vec2 q = rot * p / size + fl * vec2(0.37, 0.71);
            vec2 base = floor(q - 0.5);
            for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
              vec2 c = base + vec2(i, j);
              float phase = rainHash(vec3(c, fl * 17.0 + 3.0)).x;
              float tt = rainTime / ${glsl(RING_PERIOD)} + phase;
              float cycle = floor(tt);
              vec3 h = rainHash(vec3(c, cycle * 1.618 + fl * 57.0));
              vec3 h2 = rainHash(h * 91.7 + c.xyx);
              if (h2.x > ${glsl(RING_KEEP)}) continue;
              float age = fract(tt) * ${glsl(RING_PERIOD)} - h.z * ${glsl(RING_PERIOD - RING_LIFE)};
              if (age < 0.0 || age > ${glsl(RING_LIFE)}) continue;
              vec2 centre = c + 0.15 + 0.7 * h.xy;
              vec2 d = ((q - centre) * size) * rot;
              grad += rainRing(d, age, ${glsl(RING_LIFE)}, ${glsl(RING_SPEED)}, K, ${glsl(RING_SLOPE)} * (0.55 + 0.45 * h2.y), LEAD, TRAIL, ${glsl(SPLASH_SLOPE)});
            }
          }
          return grad;
        }
        // Value noise with its analytic gradient: (n, dn/dx, dn/dy), n in 0..1.
        vec3 wetNoise(vec2 p) {
          vec2 c = floor(p);
          vec2 f = p - c;
          vec2 u = f * f * (3.0 - 2.0 * f);
          vec2 du = 6.0 * f * (1.0 - f);
          float a = rainHash(vec3(c, 5.0)).x;
          float b = rainHash(vec3(c + vec2(1.0, 0.0), 5.0)).x;
          float d = rainHash(vec3(c + vec2(0.0, 1.0), 5.0)).x;
          float e = rainHash(vec3(c + vec2(1.0, 1.0), 5.0)).x;
          float k = a - b - d + e;
          return vec3(mix(mix(a, b, u.x), mix(d, e, u.x), u.y),
                      du.x * ((b - a) + k * u.y),
                      du.y * ((d - a) + k * u.x));
        }
        // Rain on damp tarmac: tiny short-lived pits, each contained in its own cell.
        vec2 rainPits(vec2 p) {
          vec2 grad = vec2(0.0);
          const float K = ${glsl((2 * Math.PI) / PIT_WAVELENGTH)};
          const float LEAD = ${glsl(1 / (0.006 * 0.006))};
          const float TRAIL = ${glsl(1 / (0.012 * 0.012))};
          for (int layer = 0; layer < ${PIT_CELLS.length}; layer++) {
            float fl = float(layer);
            float size = ${PIT_CELLS.map((c, i) => `layer == ${i} ? ${glsl(c)} : `).join("")}1.0;
            float ang = 0.3 + fl * 2.1;
            mat2 rot = mat2(cos(ang), sin(ang), -sin(ang), cos(ang));
            vec2 q = rot * p / size + fl * vec2(0.53, 0.19);
            vec2 c = floor(q);
            float tt = rainTime / ${glsl(PIT_PERIOD)} + rainHash(vec3(c, fl * 13.0 + 7.0)).x;
            float cycle = floor(tt);
            vec3 h = rainHash(vec3(c, cycle * 1.618 + fl * 41.0 + 200.0));
            if (fract(h.x * 7.31 + h.y * 3.17) > ${glsl(PIT_KEEP)}) continue;
            float age = fract(tt) * ${glsl(PIT_PERIOD)} - h.z * ${glsl(PIT_PERIOD - PIT_LIFE)};
            if (age < 0.0 || age > ${glsl(PIT_LIFE)}) continue;
            vec2 centre = c + 0.3 + 0.4 * h.xy;
            vec2 d = ((q - centre) * size) * rot;
            grad += rainRing(d, age, ${glsl(PIT_LIFE)}, ${glsl(PIT_SPEED)}, K, ${glsl(PIT_SLOPE)}, LEAD, TRAIL, ${glsl(PIT_SLOPE * 1.5)});
          }
          return grad;
        }`;

const ROAD_GLSL = /* glsl */ `
        // Plain value noise, 0..1.
        float roadNoise(vec2 p) {
          vec2 c = floor(p);
          vec2 f = p - c;
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = rainHash(vec3(c, 9.0)).x;
          float b = rainHash(vec3(c + vec2(1.0, 0.0), 9.0)).x;
          float d = rainHash(vec3(c + vec2(0.0, 1.0), 9.0)).x;
          float e = rainHash(vec3(c + vec2(1.0, 1.0), 9.0)).x;
          return mix(mix(a, b, u.x), mix(d, e, u.x), u.y);
        }
        // Coverage of a line of half-width hw at distance d, box-filtered over the
        // pixel footprint: lines thinner than a pixel fade instead of aliasing.
        float roadLine(float d, float hw, float foot) {
          float w = max(hw, foot * 0.5);
          return (1.0 - smoothstep(w - foot * 0.5, w + foot * 0.5, d)) * min(hw / w, 1.0);
        }
        // Distance to the nearest Voronoi border, in cell units (F2 - F1 estimate).
        float roadCells(vec2 p) {
          vec2 c = floor(p);
          vec2 f = p - c;
          float d1 = 8.0;
          float d2 = 8.0;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 o = vec2(i, j);
            vec2 r = o + 0.1 + 0.8 * rainHash(vec3(c + o, 23.0)).xy - f;
            float d = dot(r, r);
            if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
          }
          return 0.5 * (sqrt(d2) - sqrt(d1));
        }`;

/** Quality and render-time knobs of a floorReflection(). */
export interface ReflectionControl {
  /** Resize the reflection target (square). The texture object is kept, so
   * materials sampling it need no update and nothing recompiles. */
  setResolution(size: number): void;
  /** Render the reflection on one frame in `n` and reuse it in between
   * (its texture matrix is kept with it, so it stays aligned, just late). */
  setInterval(n: number): void;
  /** Objects hidden while the reflection renders: rain, drips and steam are
   * not visibly mirrored by the blurred wet road but cost a full draw each. */
  hideInReflection(objects: Object3D[]): void;
  /** Call once per frame before rendering (after the camera has moved): drives
   * the interval and draws the main view's reflection ahead of the main render. */
  tick(delta: number): void;
}

const reflectionControls = new WeakMap<Reflector, ReflectionControl>();

/** The knobs of a reflector made by floorReflection(), if it is one. */
export function reflectionControl(object: Object3D): ReflectionControl | undefined {
  return (object as Reflector).isReflector ? reflectionControls.get(object as Reflector) : undefined;
}

export function floorReflection(width: number, depth: number, resolution: number): Reflector {
  const reflector = new Reflector(new PlaneGeometry(width, depth), {
    textureWidth: resolution,
    textureHeight: resolution,
    clipBias: 0.002,
    // The road reads it through a blurred mip footprint; MSAA buys nothing.
    multisample: 0,
  });
  const target = reflector.getRenderTarget();
  target.texture.generateMipmaps = true;
  target.texture.minFilter = LinearMipmapLinearFilter;
  // The road samples it with a tall, thin footprint (light streaks); anisotropic
  // filtering takes that many taps along it in hardware.
  target.texture.anisotropy = REFL_ANISO;
  const material = reflector.material as unknown as { colorWrite: boolean; depthWrite: boolean };
  material.colorWrite = false;
  material.depthWrite = false;

  // Wrap three's render-time hook: skip frames when throttled, and hide the
  // particle effects while the mirrored view is drawn.
  //
  // For the walker's own view the mirrored scene is drawn from tick(), before
  // the frame's main render, not from inside it. A render nested in another
  // gets the renderer's second render state, whose light state carries a
  // different version, so every lit material drawn in both passes would
  // re-resolve its program twice a frame (getParameters and the cache key, a
  // few MB of garbage per frame). Drawn first, at the top level, both passes
  // share one light state. It is the same image: the camera has already moved
  // for the frame, and shadow maps were frozen during the mirrored render
  // anyway. Other cameras (the street's cube captures) and the first frame,
  // before the main view is known, still render nested, as three does.
  const render = reflector.onBeforeRender;
  type Args = Parameters<Reflector["onBeforeRender"]>;
  let hidden: Object3D[] = [];
  const shown: boolean[] = [];
  let every = 1;
  let frame = 0;
  let rendered = -1;
  /** The main view's arguments, from the first render that drew the reflector. */
  let view: Args | null = null;
  /** Frame on which the main view last drew the reflector (so it is in view). */
  let seen = -1;
  /** Frame on which tick() already drew the mirror or chose to reuse it. */
  let early = -1;
  let direct = false;
  const lastEye = new Vector3();
  const lastRotation = new Quaternion();
  const lastProjection = new Matrix4();
  let elapsed = 0;
  // The old texture and its projection stay paired. Refresh animated lights
  // at rest, but don't let a fast turn expose the edge of the old view.
  function throttled(camera: Args[2]): boolean {
    if (rendered < 0 || reflector.forceUpdate || !lastProjection.equals(camera.projectionMatrix)) return false;
    const distanceSq = lastEye.distanceToSquared(camera.position);
    const alignment = Math.abs(lastRotation.dot(camera.quaternion));
    if (distanceSq > 0.15 ** 2 || alignment < Math.cos(0.05 / 2)) return false;
    if (frame - rendered < every) return true;
    const moving = distanceSq > 0.005 ** 2 || alignment < Math.cos(0.002 / 2);
    return elapsed < 1 / (moving ? 30 : 12) - 0.001;
  }
  const draw = (self: Reflector, args: Args) => {
    elapsed = 0;
    lastEye.copy(args[2].position);
    lastRotation.copy(args[2].quaternion);
    lastProjection.copy(args[2].projectionMatrix);
    for (let i = 0; i < hidden.length; i++) {
      shown[i] = hidden[i].visible;
      hidden[i].visible = false;
    }
    try {
      render.apply(self, args);
    } finally {
      for (let i = 0; i < hidden.length; i++) hidden[i].visible = shown[i];
    }
  };
  reflector.onBeforeRender = function (this: Reflector, ...args: Args) {
    if (direct) return draw(this, args);
    const camera = args[2];
    const cube = camera.parent?.type === "CubeCamera";
    if (!view && !cube) view = args;
    if (view && camera === view[2]) {
      seen = frame;
      if (early === frame) return;
    }
    rendered = frame;
    draw(this, args);
  };
  reflectionControls.set(reflector, {
    setResolution(size) {
      const n = Math.max(16, Math.round(size));
      if (target.width !== n || target.height !== n) {
        target.setSize(n, n);
        rendered = -1;
      }
    },
    setInterval(n) {
      every = Math.max(1, Math.round(n));
    },
    hideInReflection(objects) {
      hidden = objects.filter((o) => o !== reflector);
    },
    tick(delta) {
      frame++;
      elapsed += delta;
      // Only while the reflector was in the main view last frame; if it comes
      // back into view, the main render draws it nested for that one frame.
      if (!view || seen !== frame - 1) return;
      early = frame;
      if (throttled(view[2])) return;
      rendered = frame;
      direct = true;
      try {
        reflector.onBeforeRender(...view);
      } finally {
        direct = false;
      }
    },
  });
  return reflector;
}

export interface Wetness {
  /** Mask over the whole road, white where water stands. */
  puddles: CanvasTexture;
  /** World rectangle the mask covers: minX, minZ, sizeX, sizeZ. */
  rect: Vector4;
  /** How damp the dry parts are, 0..1. */
  damp: number;
  /** Seconds, advanced by the caller each frame so raindrops ring the puddles. */
  time: { value: number };
  intensity: { value: number };
}

/** Sample the same road mask as the shader, without reading pixels during play.
 * The sole spans several stones, so ignore the fragment-scale height variation. */
function waterUnderfoot({ puddles, rect }: Wetness) {
  const canvas = puddles.image as HTMLCanvasElement;
  const { width, height } = canvas;
  const pixels = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
  function smooth(value: number, range: number[]) {
    const t = Math.max(0, Math.min(1, (value - range[0]) / (range[1] - range[0])));
    return t * t * (3 - 2 * t);
  }
  return (x: number, z: number) => {
    const u = (x - rect.x) / rect.z;
    const v = (z - rect.y) / rect.w;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return 0;
    const row = puddles.flipY ? height - 1 - Math.floor(v * height) : Math.floor(v * height);
    const mask = pixels[4 * (row * width + Math.floor(u * width))] / 255;
    const edge = smooth(Math.abs(x), CROWN_RANGE);
    return smooth(mask * (CROWN_WATER[0] + edge * (CROWN_WATER[1] - CROWN_WATER[0])), POOL_RANGE);
  };
}

/** Install the road shader and return the footfall handler for this surface. */
export function reflective(material: MeshStandardMaterial, reflector: Reflector, strength: number, wet: Wetness) {
  const depth = waterUnderfoot(wet);
  // World XZ, impact time and strength. Reuse slots even at running pace.
  const steps = Array.from({ length: 4 }, () => new Vector4(0, 0, -STEP_LIFE, 0));
  const uniforms = (reflector.material as unknown as { uniforms: { textureMatrix: { value: Matrix4 } } }).uniforms;
  const texture: Texture = reflector.getRenderTarget().texture;
  wet.puddles.colorSpace = NoColorSpace;
  // The road lies in the mirror plane and samples the reflection, so drawing
  // it into that same reflection is a framebuffer feedback loop the browser
  // rejects every frame. Leave it out of the mirrored view.
  const mirror = reflector.onBeforeRender;
  reflector.onBeforeRender = function (this: Reflector, ...args: Parameters<Reflector["onBeforeRender"]>) {
    const was = material.visible;
    material.visible = false;
    try {
      mirror.apply(this, args);
    } finally {
      material.visible = was;
    }
  };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.reflMatrix = uniforms.textureMatrix;
    shader.uniforms.reflMap = { value: texture };
    shader.uniforms.reflStrength = { value: strength };
    shader.uniforms.puddleMap = { value: wet.puddles };
    shader.uniforms.puddleRect = { value: wet.rect };
    shader.uniforms.damp = { value: wet.damp };
    shader.uniforms.rainTime = wet.time;
    shader.uniforms.rainIntensity = wet.intensity;
    shader.uniforms.footfalls = { value: steps };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform mat4 reflMatrix;\nvarying vec4 vReflUv;\nvarying vec2 vWorldXZ;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vReflUv = reflMatrix * vec4(transformed, 1.0);
        vWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D reflMap;
        uniform float reflStrength;
        uniform sampler2D puddleMap;
        uniform vec4 puddleRect;
        uniform float damp;
        uniform float rainTime;
        uniform float rainIntensity;
        uniform vec4 footfalls[${steps.length}];
        varying vec4 vReflUv;
        ${RAIN_GLSL}
        ${ROAD_GLSL}
        varying vec2 vWorldXZ;`,
      )
      .replace(
        "#include <map_fragment>",
        `float wetMask = texture2D(puddleMap, (vWorldXZ - puddleRect.xy) / puddleRect.zw).r;
        // ---- the asphalt: shape, wear, stones and cracks ----------------------
        // Pixel footprint in metres, for filtering everything procedural below.
        float roadFoot = length(fwidth(vWorldXZ));
        float roadX = abs(vWorldXZ.x);
        // 0 on the crown, 1 down by the gutters.
        float crownEdge = smoothstep(${glsl(CROWN_RANGE[0])}, ${glsl(CROWN_RANGE[1])}, roadX);
        float track = (roadX - ${glsl(TRACK_X)}) / ${glsl(TRACK_W)};
        track = exp(-track * track);
        // Water runs off the crown and gathers low; the ruts hold a little too.
        wetMask = wetMask * mix(${glsl(CROWN_WATER[0])}, ${glsl(CROWN_WATER[1])}, crownEdge)
          + ${glsl(TRACK_RUT)} * track * roadNoise(vWorldXZ * vec2(2.0, 0.45) + 11.0);
        // Coarse tone: resurfacing, sun and traffic leave the tarmac blotchy.
        vec2 toneP = vWorldXZ * vec2(0.9, 0.55);
        float tone = 0.5 * roadNoise(toneP) + 0.3 * roadNoise(toneP * 2.7 + 5.1) + 0.2 * roadNoise(vWorldXZ * 7.3 + 2.3);
        // Oil drips down the middle of the lane, between the wheels.
        float drip = (1.0 - smoothstep(0.12, 0.42, roadX + 0.1 * roadNoise(vWorldXZ * 4.0)))
          * smoothstep(0.45, 0.75, roadNoise(vWorldXZ * vec2(5.0, 1.6) + 31.0));
        // Aggregate: pale stones in the binder, denser where tyres wore it away.
        // Each has a random facet that flashes as the viewer moves. Stones too
        // small for the pixel are replaced by their mean brightening.
        float stone = 0.0;
        float stoneTint = 0.0;
        float aggGlint = 0.0;
        float aggMean = 0.0;
        vec3 roadView = normalize(cameraPosition - vec3(vWorldXZ.x, 0.0, vWorldXZ.y));
        for (int l = 0; l < 2; l++) {
          float cell = l == 0 ? ${glsl(AGG_CELLS[0])} : ${glsl(AGG_CELLS[1])};
          float share = (l == 0 ? ${glsl(AGG_SHARE[0])} : ${glsl(AGG_SHARE[1])}) * (1.0 + 0.8 * track);
          float fade = 1.0 - smoothstep(0.35, 0.9, roadFoot / cell);
          vec2 q = vWorldXZ / cell + float(l) * 17.3;
          vec2 c = floor(q);
          vec3 h = rainHash(vec3(c, 61.0 + float(l)));
          float cov = step(h.x, share) * (1.0 - smoothstep(0.18, 0.34, length(q - c - 0.3 - 0.4 * h.yz))) * fade;
          stone = max(stone, cov);
          stoneTint = mix(stoneTint, h.y, cov);
          float facet = saturate(cos(dot(roadView, h.zxy * 2.0 - 1.0) * 37.0 + h.y * 50.0));
          facet *= facet;
          facet *= facet;
          aggGlint += cov * facet * facet;
          aggMean += share * 0.2 * (1.0 - fade);
        }
        // Cracks: open ones are thin dark lines holding water; sealed ones are
        // covered by a wider, glossy band of tar.
        float crack = 0.0;
        float seal = 0.0;
        for (int i = 0; i < ${CRACK_X.length}; i++) {
          float fi = float(i);
          float z = vWorldXZ.y;
          float xc = ${CRACK_X.map((x, i) => `i == ${i} ? ${glsl(x)} : `).join("")}0.0;
          xc += 0.09 * (roadNoise(vec2(z * 0.35, fi * 7.0)) - 0.5) + 0.018 * (roadNoise(vec2(z * 4.0, fi * 7.0 + 3.0)) - 0.5);
          float d = abs(vWorldXZ.x - xc);
          if (d > 0.05 + roadFoot) continue;
          float present = smoothstep(0.42, 0.5, roadNoise(vec2(z * 0.22, fi * 5.0 + 20.0)));
          float sealed = step(0.5, roadNoise(vec2(z * 0.12, fi * 5.0 + 40.0)));
          float shw = ${glsl(SEAL_HW)} * (0.75 + 0.5 * roadNoise(vec2(z * 9.0, fi + 50.0)));
          seal = max(seal, present * sealed * roadLine(d, shw, roadFoot));
          float chw = ${glsl(CRACK_HW)} * (0.5 + roadNoise(vec2(z * 6.0, fi + 60.0)));
          crack = max(crack, present * (1.0 - sealed) * roadLine(d, chw, roadFoot));
        }
        {
          float cz = floor(vWorldXZ.y / ${glsl(XCRACK_STEP)});
          vec3 h = rainHash(vec3(cz, 3.0, 77.0));
          if (h.x < ${glsl(XCRACK_SHARE)}) {
            float x = vWorldXZ.x;
            float zc = (cz + 0.15 + 0.7 * h.y) * ${glsl(XCRACK_STEP)}
              + 0.06 * (roadNoise(vec2(x * 0.8, cz)) - 0.5) + 0.012 * (roadNoise(vec2(x * 5.0, cz + 9.0)) - 0.5);
            float xa = -2.45 + 2.0 * h.z;
            float xb = xa + 1.2 + 3.0 * fract(h.x * 31.7);
            float span = smoothstep(xa, xa + 0.1, x) * (1.0 - smoothstep(xb - 0.1, xb, x));
            float d = abs(vWorldXZ.y - zc);
            float sealed = step(0.45, fract(h.y * 13.1));
            float shw = ${glsl(SEAL_HW)} * (0.75 + 0.5 * roadNoise(vec2(x * 9.0, cz + 5.0)));
            seal = max(seal, span * sealed * roadLine(d, shw, roadFoot));
            crack = max(crack, span * (1.0 - sealed) * roadLine(d, ${glsl(CRACK_HW)}, roadFoot));
          }
        }
        // Alligator cracking: patches of the wheel paths broken into small polygons,
        // some of them flooded with tar.
        float gator = smoothstep(0.62, 0.74, roadNoise(vWorldXZ * vec2(0.9, 0.28) + 60.0)) * smoothstep(0.3, 0.7, track);
        if (gator > 0.001) {
          vec2 gq = vWorldXZ / ${glsl(GATOR_CELL)};
          gq += 0.35 * vec2(roadNoise(gq * 0.9 + 3.0), roadNoise(gq * 0.9 + 8.0));
          float e = roadCells(gq) * ${glsl(GATOR_CELL)};
          float gSealed = step(0.55, roadNoise(vWorldXZ * 0.2 + 90.0));
          seal = max(seal, gator * gSealed * roadLine(e, 0.009, roadFoot));
          crack = max(crack, gator * (1.0 - gSealed) * roadLine(e, 0.0022, roadFoot));
        }
        // Height proxy: texture detail above its local (mip-blurred) average. Stone
        // tops are lighter in the albedo and smoother in the roughness map. Sampled
        // outside any branch so the implicit derivatives stay defined.
        float wetHeight = 0.0;
        #ifdef USE_MAP
          wetHeight += dot(texture2D(map, vMapUv).rgb - texture2D(map, vMapUv, 4.0).rgb, vec3(0.2126, 0.7152, 0.0722));
        #endif
        #ifdef USE_ROUGHNESSMAP
          wetHeight -= texture2D(roughnessMap, vRoughnessMapUv).g - texture2D(roughnessMap, vRoughnessMapUv, 4.0).g;
        #endif
        wetHeight = clamp(wetHeight * ${glsl(HEIGHT_GAIN)}, -1.0, 1.0);
        // Damp tarmac is not one wet sheet: a film of water fills the valleys
        // between the stones up to a level that rises with damp, on the low gutter
        // side and in the ruts; the stone tops stay rough. Far away the mips
        // average the height out and this becomes a uniform partial film.
        float filmLevel = ${glsl(FILM_LEVEL[0])} + ${glsl(FILM_LEVEL[1])} * damp + ${glsl(FILM_EDGE)} * crownEdge + ${glsl(FILM_TRACK)} * track;
        float film = (1.0 - smoothstep(filmLevel - 0.2, filmLevel + 0.2, wetHeight * 0.5 + 0.5)) * smoothstep(0.0, 0.15, damp);
        // Shallow water only (the margins, and faint puddles): high points break the
        // surface, low points hold water just past the edge.
        float wetShallow = 1.0 - smoothstep(0.4, 0.85, wetMask);
        float wetLevel = wetMask - ${glsl(MARGIN_POKE)} * wetHeight * wetShallow;
        float puddle = smoothstep(${glsl(POOL_RANGE[0])}, ${glsl(POOL_RANGE[1])}, wetLevel);
        // Water soaked into the asphalt just outside the waterline.
        float wetRim = smoothstep(${glsl(RIM_START)}, 0.38, wetLevel) * (1.0 - puddle);
        // Run-off streaming along the foot of each wall, toward -z.
        float gutterDist = abs(abs(vWorldXZ.x) - ${glsl(GUTTER_X)});
        vec3 flowNoise = vec3(0.5, 0.0, 0.0);
        if (gutterDist < ${glsl(GUTTER_W * 2.5)}) {
          vec2 fp = vec2(vWorldXZ.x * ${glsl(FLOW_SCALE[0])}, (vWorldXZ.y + rainTime * ${glsl(FLOW_SPEED)}) * ${glsl(FLOW_SCALE[1])});
          vec3 n2 = wetNoise(fp * 2.3 + 31.0);
          flowNoise = 0.65 * wetNoise(fp) + 0.35 * vec3(n2.x, n2.yz * 2.3);
        }
        float gutter = 1.0 - smoothstep(${glsl(GUTTER_W)}, ${glsl(GUTTER_W * 2)}, gutterDist + (flowNoise.x - 0.5) * 0.06);
        float wetWater = max(puddle, gutter * ${glsl(GUTTER_WET)});
        #include <map_fragment>
        diffuseColor.rgb *= mix(${glsl(TONE[0])}, ${glsl(TONE[1])}, tone);
        // Polished tracks: binder worn off, the stones show, so lighter and flatter.
        float roadLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(roadLum * 1.15), ${glsl(TRACK_LIGHTEN)} * track);
        diffuseColor.rgb *= 1.0 - ${glsl(DRIP)} * drip;
        float stoneAlbedo = mix(${glsl(AGG_ALBEDO[0])}, ${glsl(AGG_ALBEDO[1])}, stoneTint);
        diffuseColor.rgb = mix(diffuseColor.rgb, stoneAlbedo * vec3(1.0, 0.98, 0.95), stone);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${glsl((AGG_ALBEDO[0] + AGG_ALBEDO[1]) / 2)}), aggMean);
        diffuseColor.rgb *= 1.0 - ${glsl(FILM_DARKEN)} * film;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${glsl(TAR_ALBEDO)}), seal);
        diffuseColor.rgb *= 1.0 - 0.8 * crack;
        // Wet tarmac goes darker; standing water darker still.
        diffuseColor.rgb *= mix(1.0 - ${glsl(1 - DAMP_DARK)} * smoothstep(0.0, 0.5, damp), ${glsl(WATER_DARK)}, puddle);
        // The soaked rim: darker and a touch more saturated than damp tarmac.
        float wetLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        diffuseColor.rgb = max(mix(vec3(wetLum), diffuseColor.rgb, 1.0 + ${glsl(RIM_SATURATE)} * wetRim), 0.0)
          * (1.0 - ${glsl(RIM_DARKEN)} * wetRim);
        diffuseColor.rgb *= 1.0 - ${glsl(GUTTER_DARKEN)} * gutter * (1.0 - puddle);
        // Grit and oil collect along the foot of each wall.
        float edge = 1.0 - smoothstep(0.0, 0.7, puddleRect.z * 0.5 - abs(vWorldXZ.x));
        diffuseColor.rgb *= 1.0 - 0.32 * edge;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        // Wet asphalt stays rough-ish; only the film, the stone faces, the tar and
        // the water in the cracks go glossy, and puddles go to a mirror.
        float tarmacRough = roughnessFactor * (1.0 - ${glsl(WET_TARMAC)} * damp) * mix(1.0, ${glsl(TRACK_SMOOTH)}, track);
        roughnessFactor = mix(tarmacRough, ${glsl(FILM_ROUGH)}, film);
        roughnessFactor = mix(roughnessFactor, ${glsl(AGG_ROUGH)}, stone * smoothstep(0.0, 0.2, damp));
        roughnessFactor = mix(roughnessFactor, ${glsl(TAR_ROUGH)}, seal);
        roughnessFactor = mix(roughnessFactor, 0.1, crack * 0.7);
        roughnessFactor = mix(roughnessFactor, 0.03, puddle);
        roughnessFactor *= mix(1.0, ${glsl(RIM_ROUGH)}, wetRim);
        // Run-off: a glossy film, its sheen streaking with the flow.
        roughnessFactor = mix(roughnessFactor, mix(0.06, 0.24, flowNoise.x), gutter * (1.0 - puddle));
        roughnessFactor = clamp(roughnessFactor, 0.0, 1.0);
        // How well this pixel resolves each ripple wavelength: 1 up close, 0 once a
        // pixel spans a good part of a wave (far away, or at grazing angles).
        // Computed here, outside any branch, so the derivatives are well defined.
        float rainFootprint = roadFoot;
        float rainFade = 1.0 - smoothstep(${glsl(FADE[0])}, ${glsl(FADE[1])}, rainFootprint / ${glsl(RING_WAVELENGTH)});
        float pitFade = 1.0 - smoothstep(${glsl(FADE[0])}, ${glsl(FADE[1])}, rainFootprint / ${glsl(PIT_WAVELENGTH)});
        // Rings too small to resolve still scatter the reflection a little.
        roughnessFactor += rainIntensity * puddle * ${glsl(FAR_ROUGHEN)} * (1.0 - rainFade);
        // What blurs the mirrored image: on tarmac the macro roughness (the film
        // follows the stones, so it is not a flat mirror), in water and on the tar
        // the surface's own.
        float reflRough = mix(mix(tarmacRough, ${glsl(FILM_ROUGH)}, 0.3), roughnessFactor, max(wetWater, seal));
        // Flow ripples are ~1/FLOW_SCALE across; fade them as they go sub-pixel.
        float flowFade = 1.0 - smoothstep(0.3, 0.9, rainFootprint * ${glsl(FLOW_SCALE[0])});
        vec3 rainNormalDelta = vec3(0.0);
        vec2 stepSlope = vec2(0.0);
        // Waterline: a line a pixel or two wide (a few mm up close) where the water
        // level crosses the puddle threshold, faded out once pixels get coarse.
        float meniscus = 1.0 - smoothstep(0.0, max(fwidth(wetLevel) * 1.2, 0.004), abs(wetLevel - 0.43));
        meniscus *= 1.0 - smoothstep(0.01, 0.05, rainFootprint);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        // Water and fresh tar fill the texture's relief; the film half fills it.
        normal = normalize(mix(normal, nonPerturbedNormal, max(wetWater, max(seal * 0.85, film * 0.4))));
        // The crown: h = CROWN * (1 - (x / CROWN_HALF)^2) on the tarmac; water is level.
        normal = normalize(normal + mat3(viewMatrix) * vec3(${glsl((2 * CROWN) / (CROWN_HALF * CROWN_HALF))} * vWorldXZ.x * (1.0 - wetWater), 0.0, 0.0));
        {
          // World-space slope (dh/dx, dh/dz) of the rain-disturbed surface.
          vec2 slope = flowNoise.yz * (${glsl(FLOW_SLOPE)} * gutter * flowFade);
          float ringWeight = rainIntensity * puddle * rainFade;
          if (ringWeight > 0.001) slope += rainRings(vWorldXZ) * ringWeight;
          // Footfalls can disturb standing water long after rain stops.
          if (rainTime - footfalls[0].z < ${glsl(STEP_LIFE)} && puddle > 0.0 && roadFoot < 0.06) {
            for (int i = 0; i < ${steps.length}; ++i) {
              vec4 hit = footfalls[i];
              float age = rainTime - hit.z;
              if (age >= ${glsl(STEP_LIFE)}) break;
              vec2 offset = vWorldXZ - hit.xy;
              if (dot(offset, offset) < 1.44) {
                stepSlope += rainRing(offset, age, ${glsl(STEP_LIFE)}, 0.95, 48.0, 0.21, 420.0, 42.0, 0.12)
                  * hit.w * puddle * (1.0 - smoothstep(0.018, 0.06, roadFoot));
              }
            }
          }
          float pitWeight = rainIntensity * damp * mix(1.0, ${glsl(PIT_IN_PUDDLE)}, puddle) * pitFade;
          if (pitWeight > 0.001) slope += rainPits(vWorldXZ) * pitWeight;
          // Height field normal is (-dh/dx, 1, -dh/dz); the road faces straight up.
          slope += stepSlope;
          rainNormalDelta = mat3(viewMatrix) * vec3(-slope.x, 0.0, -slope.y);
          normal = normalize(normal + rainNormalDelta);
        }`,
      )
      .replace(
        "#include <aomap_fragment>",
        `reflectedLight.directSpecular *= mix(${glsl(DIRECT_SPEC[0])}, ${glsl(DIRECT_SPEC[1])}, wetWater);
        #include <aomap_fragment>`,
      )
      .replace(
        "#include <opaque_fragment>",
        `{
          // Every normal tilt shifts the mirror image; the rain rings get an extra
          // push so neon reflections visibly wobble as the wavefronts pass.
          vec2 ruv = vReflUv.xy / vReflUv.w + (normal.xy - nonPerturbedNormal.xy) * 0.06
            + rainNormalDelta.xy * ${glsl(REFLECTION_WARP)};
          // Blur grows with view distance, much more on damp tarmac than in water,
          // which stays near-mirror.
          float viewDist = length(vViewPosition);
          float distBlur = smoothstep(${glsl(DIST_BLUR_RANGE[0])}, ${glsl(DIST_BLUR_RANGE[1])}, viewDist);
          float lod = reflRough * 10.0 - 0.5 + ${glsl(DAMP_LOD_BIAS)} * (1.0 - wetWater)
            + mix(${glsl(DAMP_DIST_LOD)}, ${glsl(WATER_DIST_LOD)}, wetWater) * distBlur;
          lod = clamp(lod, 0.0, 8.0);
          float nv = saturate(dot(normal, normalize(vViewPosition)));
          float grazing = 1.0 - nv;
          // Streaks: on rough wet tarmac the glossy lobe stretches toward the viewer,
          // so a light's image becomes a tall thin streak, longest at grazing angles;
          // water stays round. Same filter area as the isotropic blur, reshaped
          // tall and thin; anisotropic filtering walks the long axis.
          float stretch = 1.0 + ${glsl(STREAK - 1)} * (1.0 - 0.85 * wetWater) * smoothstep(0.12, 0.5, reflRough)
            * smoothstep(0.25, 0.85, grazing);
          vec2 reflTexel = exp2(lod) / vec2(textureSize(reflMap, 0));
          vec2 reflGx = vec2(reflTexel.x / pow(stretch, ${glsl(STREAK_NARROW)}), 0.0);
          vec2 reflGy = vec2(0.0, reflTexel.y * sqrt(stretch));
          vec3 refl;
          if (stretch < 1.5) {
            refl = textureGrad(reflMap, ruv, reflGx, reflGy).rgb;
            refl *= ${glsl(REFL_CLAMP)} / max(${glsl(REFL_CLAMP)}, max(refl.r, max(refl.g, refl.b)));
          } else {
            // A string of taps down the streak, each a thin footprint at the
            // narrow mip, each clamped before they are summed: the bright core
            // of a lamp spreads along the streak, not across it.
            float reach = reflGy.y * ${glsl(STREAK_REACH)} * smoothstep(1.5, 3.0, stretch);
            vec2 tapGy = vec2(0.0, max(reflGy.y, 2.0 * reach / ${glsl(STREAK_TAPS)}));
            refl = vec3(0.0);
            float wsum = 0.0;
            for (int i = 0; i < ${STREAK_TAPS}; i++) {
              float t = (float(i) + 0.5) / ${glsl(STREAK_TAPS)} * 2.0 - 1.0;
              float w = exp(-1.2 * t * t);
              vec3 c = textureGrad(reflMap, ruv + vec2(0.0, t * reach), reflGx, tapGy).rgb;
              c *= ${glsl(REFL_CLAMP)} / max(${glsl(REFL_CLAMP)}, max(c.r, max(c.g, c.b)));
              refl += c * w;
              wsum += w;
            }
            refl /= wsum;
          }
          refl = max(mix(vec3(dot(refl, vec3(0.2126, 0.7152, 0.0722))), refl, ${glsl(REFL_SAT)}), 0.0);
          float grazing2 = grazing * grazing;
          // Schlick fresnel for water (F0 ~ 0.02): faint looking down, a mirror at
          // grazing angles.
          float fresnel = min((${glsl(WATER_F0)} + ${glsl(1 - WATER_F0)} * grazing2 * grazing2 * grazing) * ${glsl(REFL_GAIN)}, 1.0);
          float gloss = pow(1.0 - saturate(roughnessFactor), 2.0);
          // Tilted water on the ring slopes catches more of the mirrored lights.
          float glint = 1.0 + clamp(length(rainNormalDelta) * ${glsl(RING_GLINT)}, 0.0, 0.6);
          // At steep viewing angles the sky reflection is weak. Let the
          // displaced water concentrate that light along the wave fronts.
          glint += (1.0 - grazing) * min(1.6, 14.0 * length(stepSlope));
          // Oil: a thin film on a few puddles, mostly near the gutters, tinting the
          // reflection with interference colours that show at grazing angles.
          if (puddle > 0.01) {
            float oilSeed = wetNoise(vWorldXZ * ${glsl(OIL_SCALE)} + 17.0).x;
            float oil = smoothstep(${glsl(1 - OIL_SHARE)}, ${glsl(1 - OIL_SHARE + 0.12)}, oilSeed) * puddle
              * mix(${glsl(OIL_CENTRE)}, 1.0, smoothstep(1.4, 2.5, abs(vWorldXZ.x)));
            if (oil > 0.001) {
              vec2 op = vWorldXZ * 2.2 + vec2(0.0, rainTime * 0.02);
              float swirl = wetNoise(op + 1.7 * wetNoise(op * 0.7 + 9.0).yz).x;
              float thick = mix(${glsl(OIL_THICK[0])}, ${glsl(OIL_THICK[1])}, swirl) * (1.0 + 0.3 * (oilSeed - ${glsl(1 - OIL_SHARE)}));
              // Optical path 2 n d cos(theta_t), film index 1.45; wavelengths in um.
              float cosT = sqrt(max(1.0 - (1.0 - nv * nv) / 2.1025, 0.0));
              vec3 film = 0.5 + 0.5 * cos(6.2831853 * 2.9 * thick * cosT / vec3(0.65, 0.53, 0.46));
              float sheen = ${glsl(OIL_STRENGTH)} * oil * smoothstep(0.35, 0.9, grazing);
              refl *= max(1.0 + sheen * (film * 2.0 - 1.0), 0.0);
            }
          }
          outgoingLight += refl * reflStrength * gloss * fresnel * glint;
          // Stone faces catching the lights: tiny glints out of the water film.
          outgoingLight += refl * reflStrength * ${glsl(AGG_GLINT)} * aggGlint * (1.0 - puddle)
            * smoothstep(0.0, 0.2, damp) * mix(0.25, 1.0, grazing);
          // Meniscus: a thin bright line at the waterline catching the lights at
          // grazing angles.
          outgoingLight += refl * reflStrength * ${glsl(MENISCUS)} * meniscus * grazing2;
        }
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => "wet-asphalt-rain";
  return (x: number, z: number) => {
    const water = depth(x, z);
    if (water > 0) {
      // Newest first lets every fragment stop at the first expired ring.
      for (let i = steps.length - 1; i > 0; i--) steps[i].copy(steps[i - 1]);
      steps[0].set(x, z, wet.time.value, water);
    }
    return water;
  };
}
