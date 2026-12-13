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
 */
import {
  LinearMipmapLinearFilter,
  NoColorSpace,
  PlaneGeometry,
  Vector4,
  type Matrix4,
  type MeshStandardMaterial,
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

export function floorReflection(width: number, depth: number, resolution: number): Reflector {
  const reflector = new Reflector(new PlaneGeometry(width, depth), {
    textureWidth: resolution,
    textureHeight: resolution,
    clipBias: 0.002,
  });
  const target = reflector.getRenderTarget();
  target.texture.generateMipmaps = true;
  target.texture.minFilter = LinearMipmapLinearFilter;
  const material = reflector.material as unknown as { colorWrite: boolean; depthWrite: boolean };
  material.colorWrite = false;
  material.depthWrite = false;
  return reflector;
}

export interface Wetness {
  /** Mask over the whole road, white where water stands. */
  puddles: Texture;
  /** World rectangle the mask covers: minX, minZ, sizeX, sizeZ. */
  rect: Vector4;
  /** How damp the dry parts are, 0..1. */
  damp: number;
  /** Seconds, advanced by the caller each frame so raindrops ring the puddles. */
  time: { value: number };
}

/** Teach a standard material to blend in the reflector's target and to pool water. */
export function reflective(material: MeshStandardMaterial, reflector: Reflector, strength: number, wet: Wetness): void {
  const uniforms = (reflector.material as unknown as { uniforms: { textureMatrix: { value: Matrix4 } } }).uniforms;
  const texture: Texture = reflector.getRenderTarget().texture;
  wet.puddles.colorSpace = NoColorSpace;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.reflMatrix = uniforms.textureMatrix;
    shader.uniforms.reflMap = { value: texture };
    shader.uniforms.reflStrength = { value: strength };
    shader.uniforms.puddleMap = { value: wet.puddles };
    shader.uniforms.puddleRect = { value: wet.rect };
    shader.uniforms.damp = { value: wet.damp };
    shader.uniforms.rainTime = wet.time;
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
        varying vec4 vReflUv;
        ${RAIN_GLSL}
        varying vec2 vWorldXZ;`,
      )
      .replace(
        "#include <map_fragment>",
        `float wetMask = texture2D(puddleMap, (vWorldXZ - puddleRect.xy) / puddleRect.zw).r;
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
        // Shallow water only (the margins, and faint puddles): high points break the
        // surface, low points hold water just past the edge.
        float wetShallow = 1.0 - smoothstep(0.4, 0.85, wetMask);
        float wetLevel = wetMask - ${glsl(MARGIN_POKE)} * wetHeight * wetShallow;
        float puddle = smoothstep(0.35, 0.6, wetLevel);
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
        // Wet tarmac goes darker; standing water darker still.
        diffuseColor.rgb *= mix(1.0 - 0.35 * damp, 0.38, puddle);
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
        roughnessFactor = mix(roughnessFactor * (1.0 - 0.45 * damp), 0.03, puddle);
        roughnessFactor *= mix(1.0, ${glsl(RIM_ROUGH)}, wetRim);
        // Run-off: a glossy film, its sheen streaking with the flow.
        roughnessFactor = mix(roughnessFactor, mix(0.06, 0.24, flowNoise.x), gutter * (1.0 - puddle));
        roughnessFactor = clamp(roughnessFactor, 0.0, 1.0);
        // How well this pixel resolves each ripple wavelength: 1 up close, 0 once a
        // pixel spans a good part of a wave (far away, or at grazing angles).
        // Computed here, outside any branch, so the derivatives are well defined.
        float rainFootprint = length(fwidth(vWorldXZ));
        float rainFade = 1.0 - smoothstep(${glsl(FADE[0])}, ${glsl(FADE[1])}, rainFootprint / ${glsl(RING_WAVELENGTH)});
        float pitFade = 1.0 - smoothstep(${glsl(FADE[0])}, ${glsl(FADE[1])}, rainFootprint / ${glsl(PIT_WAVELENGTH)});
        // Rings too small to resolve still scatter the reflection a little.
        roughnessFactor += puddle * ${glsl(FAR_ROUGHEN)} * (1.0 - rainFade);
        // Flow ripples are ~1/FLOW_SCALE across; fade them as they go sub-pixel.
        float flowFade = 1.0 - smoothstep(0.3, 0.9, rainFootprint * ${glsl(FLOW_SCALE[0])});
        vec3 rainNormalDelta = vec3(0.0);
        // Waterline: a line a pixel or two wide (a few mm up close) where the water
        // level crosses the puddle threshold, faded out once pixels get coarse.
        float meniscus = 1.0 - smoothstep(0.0, max(fwidth(wetLevel) * 1.2, 0.004), abs(wetLevel - 0.43));
        meniscus *= 1.0 - smoothstep(0.01, 0.05, rainFootprint);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, wetWater));
        {
          // World-space slope (dh/dx, dh/dz) of the rain-disturbed surface.
          vec2 slope = flowNoise.yz * (${glsl(FLOW_SLOPE)} * gutter * flowFade);
          if (rainFade * puddle > 0.001) slope += rainRings(vWorldXZ) * (puddle * rainFade);
          float pitWeight = damp * mix(1.0, ${glsl(PIT_IN_PUDDLE)}, puddle) * pitFade;
          if (pitWeight > 0.001) slope += rainPits(vWorldXZ) * pitWeight;
          // Height field normal is (-dh/dx, 1, -dh/dz); the road faces straight up.
          rainNormalDelta = mat3(viewMatrix) * vec3(-slope.x, 0.0, -slope.y);
          normal = normalize(normal + rainNormalDelta);
        }`,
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
          float lod = roughnessFactor * 10.0 - 0.5 + ${glsl(DAMP_LOD_BIAS)} * (1.0 - wetWater)
            + mix(${glsl(DAMP_DIST_LOD)}, ${glsl(WATER_DIST_LOD)}, wetWater) * distBlur;
          vec3 refl = textureLod(reflMap, ruv, clamp(lod, 0.0, 8.0)).rgb;
          float nv = saturate(dot(normal, normalize(vViewPosition)));
          float grazing = 1.0 - nv;
          float grazing2 = grazing * grazing;
          // Schlick fresnel for water (F0 ~ 0.02): faint looking down, a mirror at
          // grazing angles.
          float fresnel = min((${glsl(WATER_F0)} + ${glsl(1 - WATER_F0)} * grazing2 * grazing2 * grazing) * ${glsl(REFL_GAIN)}, 1.0);
          float gloss = pow(1.0 - saturate(roughnessFactor), 2.0);
          // Tilted water on the ring slopes catches more of the mirrored lights.
          float glint = 1.0 + clamp(length(rainNormalDelta) * ${glsl(RING_GLINT)}, 0.0, 0.6);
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
          // Meniscus: a thin bright line at the waterline catching the lights at
          // grazing angles.
          outgoingLight += refl * reflStrength * ${glsl(MENISCUS)} * meniscus * grazing2;
        }
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => "wet-asphalt-rain";
}
