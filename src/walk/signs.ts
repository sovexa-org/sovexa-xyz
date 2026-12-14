/** Backlit signs: acrylic light boxes and neon.
 *
 * A real Tokyo light box is a sheet of milky acrylic with two or three
 * fluorescent tubes (or LED bars) behind it, so it glows in soft bands where
 * the tubes sit, falls off toward the ends of the tubes and the corners, and
 * goes slightly warmer there where the light has bounced off the painted inside
 * of the box. Its face is glossy and, in the rain, beaded with drops. Neon is a
 * bent glass tube: a hot near-white core, saturated colour around it, a soft
 * coloured bloom, and a gas column that is never quite still. Old tubes fail
 * the way real ones do: a burst of stuttering, then many seconds of calm.
 *
 * A backstreet's signs are not one population. Each sign gets a look from its
 * seed (`signLook`): a few are bright and fairly new, most are dim and old,
 * and about a quarter are dark (closed shops, a dead box). Age yellows the
 * acrylic and bleaches the inks; grime gathers toward the bottom, rain
 * leaves dirt tracks down from the top edge, insects collect in the bottom
 * of a box, rust weeps from the fixings, old tubes blacken at their ends,
 * one may be dead, and tubes set close behind the face make hot spots.
 * Unlit faces still show their print, by diffuse light.
 *
 * `lightBox` patches a MeshStandardMaterial in the shader only. Its
 * emissiveIntensity is scaled by the sign's brightness (0 when dark) and its
 * colour becomes the face's diffuse albedo, so the CPU light bake (which reads
 * those) sees each sign's real average output. All variation is uniforms: one
 * program per kind. */
import { Vector2, Vector4, type IUniform, type MeshStandardMaterial } from "three";

/** Shared clock for every sign, in seconds; advanced by `tickSigns`. */
export const time: IUniform<number> = { value: 0 };

export interface LightBoxOptions {
  /** Any number; picks this sign's tube layout, ageing, droplets and flicker. */
  seed: number;
  kind: "acrylic" | "neon";
  /** Face size in metres (the PlaneGeometry width and height). */
  size: [number, number];
  /** Failing tube: true / false, or leave out to let the seed decide. */
  flicker?: boolean;
  /** The shop under it is trading: its sign may be dim or old, never dark. */
  open?: boolean;
  /** 0..1, how beaded with rain the face is (default 1). */
  wet?: number;
}

// ---- knobs -----------------------------------------------------------------
/** Spacing of fluorescent tubes behind an acrylic face, in metres. */
const TUBE_PITCH = 0.26;
/** How much brighter the face is right over a tube than between tubes. */
const BAND_CONTRAST = 0.38;
/** Darkening at the very edge/corner of the box (fraction lost). */
const EDGE_FALLOFF = 0.32;
/** Chance (by seed) that a sign has a failing tube when `flicker` is unset. */
const FLICKER_CHANCE = { acrylic: 0.12, neon: 0.45 };
/** Neon: how strongly the stroke core goes white, and the bloom strength. */
const NEON_CORE = 0.75;
const NEON_GLOW = 0.55;
/** Raindrop cell size on sign faces, in metres. */
const DROP_CELL = 0.016;

/** Brightness tiers (fractions of a sign's set intensity), by share of signs. */
const SHARE_DARK = 0.12;
const SHARE_DIM = 0.5;
const SHARE_NORMAL = 0.85;
/** A sign street.ts drives at least this bright is a destination (the
 * gallery, the lab, the cabinets' marquees): always lit, barely aged. */
const HERO_INTENSITY = 1.6;
/** Below this it is a shuttered shop's fascia: usually dark. */
const CLOSED_INTENSITY = 0.8;
/** Diffuse albedo of the face (milky acrylic or a neon's backer). */
const ALBEDO = { acrylic: 0.45, neon: 0.3 };

const hash = (a: number, b = 0) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** How one sign has lived: all 0..1 unless noted. */
export interface SignLook {
  /** Fraction of its set brightness (0 = unlit). */
  level: number;
  /** Yellowing of the acrylic, tube-end blackening. */
  age: number;
  /** Grime gradient, rain tracks, dead insects. */
  grime: number;
  /** Sun-bleaching of the inks. */
  fade: number;
  /** Tubes close behind the face: harder bands, a hot spot. */
  hot: number;
  /** A permanently dead tube (acrylic) or the start of a dead stretch along
   * the tube (neon, 0..1); -1 for none. */
  dead: number;
  /** Rust weeping from the top fixings. */
  rust: number;
}

/** A sign's look from its seed. Seeds are spread with the golden ratio so the
 * tiers stay mixed along the lane instead of clumping. */
export function signLook(seed: number, kind: "acrylic" | "neon", intensity: number, flicker: boolean | undefined, open = false): SignLook {
  const h = (k: number) => hash(seed, 20 + k);
  if (intensity >= HERO_INTENSITY) {
    return { level: 1, age: 0.08 * h(0), grime: 0.15 + 0.1 * h(1), fade: 0.05, hot: 0.2 * h(2), dead: -1, rust: 0 };
  }
  const u = ((seed / 37) * 0.618034) % 1;
  let level: number, age: number;
  if (intensity < CLOSED_INTENSITY && flicker !== true) {
    // A shuttered shop: its fascia is off, or (rarely) left on, dim and old.
    level = h(1) > 0.65 ? 0.35 + 0.15 * h(2) : 0;
    age = 0.7 + 0.3 * h(3);
  } else if (u < SHARE_DARK && flicker !== true && !open) {
    level = 0;
    age = 0.5 + 0.5 * h(3);
  } else if (u < SHARE_DIM) {
    level = 0.3 + 0.25 * h(2);
    age = 0.6 + 0.4 * h(3);
  } else if (u < SHARE_NORMAL) {
    level = 0.62 + 0.25 * h(2);
    age = 0.3 + 0.35 * h(3);
  } else {
    level = 1.05 + 0.2 * h(2);
    age = 0.08 + 0.2 * h(3);
  }
  const neon = kind === "neon";
  const old = age > 0.55;
  let dead = -1;
  if (neon) {
    // A neon past its best has a stretch (one character) gone dark for good.
    if (old && level > 0 && h(4) < 0.6) dead = 0.1 + 0.6 * h(5);
  } else if (old && level > 0 && h(4) < 0.45) {
    dead = 99; // resolved to a tube index in lightBox, where the size is known
  }
  return {
    level,
    age: neon ? 0.15 * age : age,
    grime: 0.35 + 0.65 * age * (0.7 + 0.3 * h(6)),
    fade: neon ? 0.1 * age : age * (0.35 + 0.5 * h(7)),
    hot: neon ? 0 : (h(8) < 0.5 ? 0.15 : 0.5 + 0.5 * h(9)),
    dead,
    rust: old && h(10) < 0.7 ? 0.4 + 0.6 * h(11) : 0.15 * h(11),
  };
}

interface Flicker {
  seed: number;
  value: IUniform<number>;
}
const failing: Flicker[] = [];

/** A failing tube: mostly steady, then once every 7-21 s (some cycles skip)
 * a 0.3-2 s burst of rapid on/off at a ragged 12-35 Hz, with a short dim
 * re-strike ramp after it. Deterministic in (seed, t). */
function flickerAt(seed: number, t: number): number {
  const period = 7 + 14 * hash(seed, 1);
  const k = Math.floor(t / period);
  const local = t - k * period;
  if (hash(seed + k, 2) < 0.25) return 1;
  const start = period * (0.15 + 0.55 * hash(seed + k, 3));
  const len = 0.3 + 1.7 * hash(seed + k, 4);
  const since = local - start;
  if (since < 0) return 1;
  if (since > len) {
    // Re-strike: the tube comes back a little dim and warms up.
    const r = (since - len) / 0.35;
    return r >= 1 ? 1 : 0.55 + 0.45 * r;
  }
  const rate = 12 + 23 * hash(seed + k, 5);
  const step = Math.floor(since * rate);
  const h = hash(seed * 3.1 + step, k);
  return h > 0.42 ? 0.75 + 0.25 * hash(step, seed) : 0.02 + 0.2 * hash(seed, step);
}

/** Advance the shared sign clock and every failing tube. Call once per frame. */
export function tickSigns(t: number): void {
  time.value = t;
  for (const f of failing) f.value.value = flickerAt(f.seed, t);
}

const COMMON = /* glsl */ `
uniform float signTime;
uniform float signSeed;
uniform vec2 signSize;
uniform float signFlick;
uniform vec2 signFlickRange;
uniform float signWet;
uniform vec4 signLook;   // level, age, grime, fade
uniform vec4 signLook2;  // hot, dead, rust, insects
varying vec2 vSignPos;
float signHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + signSeed * 17.13) * 43758.5453); }
float signNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(signHash(i), signHash(i + vec2(1, 0)), u.x), mix(signHash(i + vec2(0, 1)), signHash(i + vec2(1, 1)), u.x), u.y);
}
// Raindrops: one candidate per cell, sometimes present, slowly replaced as
// new drops land. xy: offset from the drop centre (for the bump), z: mask.
vec3 signDrops(vec2 p) {
  vec2 c = p / ${DROP_CELL.toFixed(4)};
  vec2 id = floor(c);
  float life = signTime * 0.05 + signHash(id + 7.0) * 10.0;
  vec2 cell = id + floor(life) * 31.0;
  float present = step(0.62, signHash(cell));
  vec2 centre = 0.25 + 0.5 * vec2(signHash(cell + 1.3), signHash(cell + 2.7));
  float r = 0.12 + 0.22 * signHash(cell + 4.1);
  vec2 d = fract(c) - centre;
  float m = present * (1.0 - smoothstep(r * 0.6, r, length(d)));
  return vec3(d / r, m);
}
// Along/across the long axis of the face, both 0..1, and the length/width in metres.
void signAxes(out vec2 q, out vec2 dims) {
  vec2 uv = vSignPos / signSize + 0.5;
  bool wide = signSize.x >= signSize.y;
  q = wide ? uv : uv.yx;
  dims = wide ? signSize : signSize.yx;
}
float signWetness = 0.0;
vec2 signBump = vec2(0.0);
// The face's weathering: a multiplier on both its print and its light, and
// how much rougher the dirt makes it. Filled once by signWeather().
vec3 signDirt = vec3(1.0);
float signDirtRough = 0.0;
// Age: pigments bleach toward a warm grey-white, the acrylic yellows.
vec3 signAge(vec3 c) {
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(c, vec3(l) * 0.85 + vec3(0.16, 0.15, 0.13) * max(l, 0.2) * 2.0, signLook.w * 0.75);
  return c * mix(vec3(1.0), vec3(0.97, 0.86, 0.62), signLook.y * 0.8);
}
void signWeather() {
  vec2 m = vSignPos;                     // metres from the centre, y up
  vec2 uv = m / signSize + 0.5;
  float grime = signLook.z;
  float stain = signNoise(m * 3.5 + 11.0) * 0.6 + signNoise(m * 11.0 + 5.0) * 0.4;
  // Dirt settles toward the bottom and along the top lip.
  float fromBottom = (uv.y * signSize.y);
  float fromTop = (1.0 - uv.y) * signSize.y;
  float low = 1.0 - smoothstep(0.0, 0.08 + 0.3 * signSize.y * grime, fromBottom * (0.7 + 0.6 * stain));
  float lip = 1.0 - smoothstep(0.0, 0.05, fromTop);
  // Rain tracks: water sheets off the top edge in narrow wandering runs and
  // leaves its dirt, fading as each run thins out.
  float wx = m.x + 0.004 * sin(m.y * 23.0 + floor(m.x / 0.016) * 1.7);
  float col = floor(wx / 0.016);
  float hc = signHash(vec2(col, 41.0));
  float runLen = (0.1 + 0.9 * signHash(vec2(col, 43.0))) * signSize.y;
  float across = 1.0 - abs(fract(wx / 0.016) - 0.5) * 2.0;
  float run = step(hc, 0.16 + 0.3 * grime) * (0.35 + 0.65 * signHash(vec2(col, 47.0))) * smoothstep(0.2, 0.9, across)
            * (1.0 - smoothstep(0.0, runLen, fromTop)) * (0.6 + 0.4 * signNoise(vec2(col, m.y * 40.0)));
  float dirt = grime * (0.8 * low + 0.3 * lip + 0.55 * run + 0.3 * smoothstep(0.4, 0.85, stain));
  // Dead insects lying in the bottom of the box: soft shadows through the acrylic.
  vec2 bc = vec2(m.x / 0.022, fromBottom / 0.022);
  vec2 bid = floor(bc);
  vec2 bp = 0.3 + 0.4 * vec2(signHash(bid + 61.0), signHash(bid + 67.0));
  float bug = step(signHash(bid + 71.0), 0.35) * step(bid.y, 2.0) * (1.0 - smoothstep(0.08, 0.3, length(fract(bc) - bp)));
  dirt += signLook2.w * bug * (0.8 - 0.25 * bid.y);
  vec3 tint = mix(vec3(1.0), vec3(0.4, 0.34, 0.27), clamp(dirt, 0.0, 1.0));
  // Rust from the top fixings, widening and fading as it runs down.
  float rx = min(abs(m.x - (-0.5 * signSize.x + 0.05)), abs(m.x - (0.5 * signSize.x - 0.05)));
  float rlen = (0.12 + 0.35 * signHash(vec2(3.0, 77.0))) * signSize.y;
  float rw = 0.008 + 0.03 * fromTop / max(rlen, 0.01);
  float rust = signLook2.z * (1.0 - smoothstep(0.0, rw, rx + 0.01 * (signNoise(m * vec2(30.0, 6.0)) - 0.5)))
             * (1.0 - smoothstep(0.0, rlen, fromTop)) * (0.5 + 0.5 * signNoise(m * 25.0));
  tint *= mix(vec3(1.0), vec3(0.62, 0.34, 0.16), clamp(rust, 0.0, 0.85));
  signDirt = tint;
  signDirtRough = clamp(dirt + rust, 0.0, 1.0);
}
`;

const ACRYLIC = /* glsl */ `
{
  vec2 q; vec2 dims;
  signAxes(q, dims);
  // Tubes run along the long axis, spaced across the short one.
  float n = max(1.0, floor(dims.y / ${TUBE_PITCH.toFixed(3)} + 0.5));
  float across = q.y * n;
  float tube = floor(across);
  float off = (fract(across) - 0.5) / n * dims.y;  // metres from the nearest tube
  // Tubes close behind the face (signLook2.x) make narrower, harder bands.
  float hot = signLook2.x;
  float sigma = (0.045 + 0.04 * dims.y / n) * (1.0 - 0.45 * hot);
  float band = exp(-off * off / (2.0 * sigma * sigma));
  float contrast = ${BAND_CONTRAST.toFixed(3)} + 0.4 * hot;
  // Each tube has its own age: slightly dimmer and pinker as it gets older.
  float age = signHash(vec2(tube, 3.0));
  float tubeLevel = 1.0 - (0.18 + 0.4 * signLook.y) * age;
  if (abs(tube - signFlickRange.x) < 0.5) tubeLevel *= signFlick;
  if (abs(tube - signLook2.y) < 0.5) tubeLevel *= 0.05;  // dead for good
  // Tube ends are dim: the tube is shorter than the box. Old tubes blacken
  // a few centimetres in from each end.
  float along = min(q.x, 1.0 - q.x) * dims.x;
  float ends = smoothstep(0.0, 0.16, along);
  float blacken = signLook.y * smoothstep(0.03, 0.06, along) * (1.0 - smoothstep(0.08, 0.15, along)) * band;
  // A hot spot: the middle of one tube sits nearest the face.
  vec2 hs = vec2((0.25 + 0.5 * signHash(vec2(5.0, 1.0))) * dims.x, 0.0);
  float hsd = length(vec2(q.x * dims.x - hs.x, off * 2.5)) / (0.12 + 0.2 * dims.y);
  float spot = hot * 0.9 * exp(-hsd * hsd) * step(abs(tube - floor(signHash(vec2(5.0, 2.0)) * n)), 0.5);
  float light = (1.0 - contrast + contrast * band + spot) * tubeLevel * mix(0.55, 1.0, ends) * (1.0 - 0.55 * blacken);
  // Edges and corners: dimmer and warmer, off the box's painted inside.
  vec2 edgeD = min(q, 1.0 - q) * dims;
  float edge = smoothstep(0.0, 0.09, edgeD.x) * smoothstep(0.0, 0.07, edgeD.y);
  light *= 1.0 - ${EDGE_FALLOFF.toFixed(3)} * (1.0 - edge);
  vec3 warm = mix(vec3(1.0, 0.86, 0.7), vec3(1.0), edge);
  warm *= mix(vec3(1.0), vec3(1.0, 0.93, 0.96), age * band * 0.5);
  // The diffuser: a fine grain and a faint large-scale mottle.
  float grain = signNoise(vSignPos * 260.0) - 0.5;
  float mottle = signNoise(vSignPos * 6.0 + 3.0) - 0.5;
  light *= 1.0 + 0.05 * grain + 0.12 * mottle;
  // Per-sign brightness spread, and a very slow, small breathing of the ballast.
  light *= 0.92 + 0.16 * signHash(vec2(9.0)) + 0.012 * sin(signTime * 0.7 + signSeed);
  totalEmissiveRadiance = signAge(totalEmissiveRadiance) * signDirt * light * warm * 1.12;
}
`;

const NEON = /* glsl */ `
{
  vec2 q; vec2 dims;
  signAxes(q, dims);
  #ifdef USE_EMISSIVEMAP
    vec3 tex = emissiveColor.rgb;
    vec3 halo = texture2D(emissiveMap, vEmissiveMapUv, 3.5).rgb * 0.6 + texture2D(emissiveMap, vEmissiveMapUv, 5.5).rgb * 0.5;
  #else
    vec3 tex = vec3(1.0);
    vec3 halo = vec3(0.0);
  #endif
  vec3 base = emissive;  // already emissive * emissiveIntensity
  float m = max(tex.r, max(tex.g, tex.b));
  float hm = max(halo.r, max(halo.g, halo.b));
  float stroke = smoothstep(0.3, 0.7, m);
  // Hottest in the middle of a stroke, where the blurred copy is brightest too.
  float core = smoothstep(0.6, 1.0, m) * smoothstep(0.3, 0.75, hm);
  vec3 tubeCol = mix(tex, vec3(m), core * ${NEON_CORE.toFixed(3)}) * (1.0 + 0.9 * core);
  // The gas column: slow striations drifting along the tube, nothing at mains rate.
  float gas = 1.0 + 0.05 * (signNoise(vec2(q.x * dims.x * 9.0 - signTime * 0.6, q.y * 3.0)) - 0.5)
            + 0.018 * sin(signTime * 2.3 + signSeed) + 0.012 * sin(signTime * 5.1 + signSeed * 2.0);
  float f = (q.x >= signFlickRange.x && q.x <= signFlickRange.y) ? signFlick : 1.0;
  if (signLook2.y >= 0.0 && q.x >= signLook2.y && q.x <= signLook2.y + 0.2) f *= 0.03;
  vec3 glow = pow(halo, vec3(1.3)) * ${NEON_GLOW.toFixed(3)} * (1.0 - 0.5 * stroke);
  vec3 bg = tex * (1.0 - stroke) * 0.35;
  totalEmissiveRadiance = base * ((tubeCol * stroke + glow) * gas * f * mix(vec3(1.0), signDirt, 0.4) + signAge(bg) * signDirt);
}
`;

const FACE = /* glsl */ `
#include <map_fragment>
signWeather();
#ifdef USE_EMISSIVEMAP
  // The print, lit from the street: all an unlit sign shows.
  diffuseColor.rgb *= signAge(texture2D(emissiveMap, vEmissiveMapUv).rgb) * signDirt;
#endif
`;

const WET_ROUGH = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.6, signDirtRough * 0.7);
{
  vec3 drop = signDrops(vSignPos);
  signWetness = drop.z * signWet;
  signBump = drop.xy * signWetness;
  // Beads break up the reflection; the film between them is slick.
  roughnessFactor = mix(roughnessFactor * 0.85, 0.42, signWetness);
}
`;

const WET_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
normal = normalize(normal + vec3(signBump * 0.6, 0.0));
`;

const WET_EMIT = /* glsl */ `
// A drop lenses the backlight a touch: brighter rim, darker centre.
totalEmissiveRadiance *= 1.0 + signWetness * (0.25 * dot(signBump, signBump) - 0.08);
`;

/** Turn a black-based emissive MeshStandardMaterial into a backlit acrylic
 * light box or a neon sign. Returns the same material. */
export function lightBox<M extends MeshStandardMaterial>(material: M, opts: LightBoxOptions): M {
  const { seed, kind, size } = opts;
  const look = signLook(seed, kind, material.emissiveIntensity, opts.flicker, opts.open);
  const tubes = Math.max(1, Math.round(Math.min(size[0], size[1]) / TUBE_PITCH));
  if (look.dead > 50) look.dead = tubes > 1 ? Math.floor(hash(seed, 15) * tubes) : -1;
  // A dark sign has nothing left to flicker.
  const flickers = look.level > 0 && (opts.flicker ?? hash(seed, 11) < FLICKER_CHANCE[kind]);
  const flick: IUniform<number> = { value: 1 };
  if (flickers) failing.push({ seed: seed * 1.37 + 0.5, value: flick });
  // The bake reads these: the sign's real output and its face's albedo.
  material.emissiveIntensity *= look.level;
  material.color.setScalar(ALBEDO[kind]);
  // Which part fails: one tube of a light box, or a stretch of a neon sign
  // (usually one character).
  const from = hash(seed, 13) * 0.7;
  const range = kind === "acrylic"
    ? new Vector2(Math.floor(hash(seed, 12) * tubes), 0)
    : new Vector2(from, from + 0.25 + 0.2 * hash(seed, 14));

  material.roughness = kind === "acrylic" ? 0.1 : 0.16;
  material.metalness = 0;
  material.envMapIntensity = 1.1;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.signTime = time;
    shader.uniforms.signSeed = { value: seed % 97 };
    shader.uniforms.signSize = { value: new Vector2(size[0], size[1]) };
    shader.uniforms.signFlick = flick;
    shader.uniforms.signFlickRange = { value: range };
    shader.uniforms.signWet = { value: opts.wet ?? 1 };
    shader.uniforms.signLook = { value: new Vector4(look.level, look.age, look.grime, look.fade) };
    shader.uniforms.signLook2 = { value: new Vector4(look.hot, look.dead, look.rust, kind === "acrylic" ? look.grime : 0) };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vSignPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSignPos = position.xy;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${COMMON}`)
      .replace("#include <map_fragment>", FACE)
      .replace("#include <roughnessmap_fragment>", WET_ROUGH)
      .replace("#include <normal_fragment_maps>", WET_NORMAL)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${kind === "acrylic" ? ACRYLIC : NEON}\n${WET_EMIT}`);
  };
  material.customProgramCacheKey = () => `lightbox-${kind}`;
  material.needsUpdate = true;
  return material;
}
