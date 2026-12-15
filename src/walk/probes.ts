/** Indirect light for the street: a dense irradiance volume down the lane,
 * after tokyo-platform's daylight.bin.
 *
 * Every half metre across and along the lane (and up the facades, coarser
 * above the shopfronts) the volume records an "ambient cube": the light
 * arriving from each of the six axis directions. A surface blends the three
 * lobes that face it by the square of its normal. Unlike low-order spherical
 * harmonics, this keeps hard contrasts (a lit shopfront beside a dark doorway)
 * without ringing or negative light.
 *
 * The values come from a path tracer in WebGPU compute shaders (gpt.ts)
 * that follows rays through the real geometry with bounces of lamp, sign,
 * window and sky light. Production loads the converged atlas directly.
 * Without a matching bake, WebGPU traces progressively at runtime or
 * the scene retains its sky fill if compute is unavailable.
 *
 * Atlas layout: one RGBA half-float texel per lobe, `nx * 6` wide (six slabs
 * of nx side by side) and `ny * nz` tall (each z slice is ny rows). The
 * shader filters x and y in hardware and blends two slices for z.
 */
import { DataTexture, HalfFloatType, LinearFilter, RGBAFormat, ShaderChunk, type Material, type Mesh, type Object3D, type Texture } from "three";

/** The grid, in world metres. y levels are uneven: fine near the ground. */
export const GRID = {
  x0: -2.75,
  nx: 12,
  z0: -46,
  nz: 121,
  step: 0.5,
  ys: [0.25, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75, 4.25, 4.75, 5.5, 6.5, 7.5, 8.5, 9.5, 10.5, 11.5, 12.5, 13.5, 14.5, 15.5],
};
/** The atlas, in texels. */
export const ATLAS_WIDTH = GRID.nx * 6;
export const ATLAS_HEIGHT = GRID.ys.length * GRID.nz;

export function probeTexture(data: Uint16Array) {
  const atlas = new DataTexture(data, ATLAS_WIDTH, ATLAS_HEIGHT, RGBAFormat, HalfFloatType);
  atlas.minFilter = atlas.magFilter = LinearFilter;
  atlas.generateMipmaps = false;
  atlas.name = "probe atlas";
  atlas.needsUpdate = true;
  return atlas;
}

export async function bakedLight(signal: AbortSignal): Promise<Uint16Array | null> {
  const key = import.meta.env.WALK_LIGHT_KEY;
  if (import.meta.env.DEV || import.meta.env.MODE === "bake-walk" || !key) return null;
  try {
    const response = await fetch(`/walk/probes.bin?v=${key}`, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== key.length + ATLAS_WIDTH * ATLAS_HEIGHT * 8 ||
        new TextDecoder().decode(new Uint8Array(bytes, 0, key.length)) !== key) {
      throw new Error("stale or incomplete probe atlas");
    }
    return new Uint16Array(bytes, key.length);
  } catch (error) {
    if (!signal.aborted) console.warn("walk: falling back to live lighting", error);
    return null;
  }
}

export interface ProbeUniforms {
  probeOn: { value: number };
  probeGain: { value: number };
  probeField: { value: Texture | null };
}

export const probeUniforms: ProbeUniforms = {
  probeOn: { value: 0 },
  probeGain: { value: 1 },
  probeField: { value: null },
};

/** The y levels are uneven, so the shader remaps height through this table. */
const yGLSL = (() => {
  const ys = GRID.ys;
  let s = "float probeY(float y) {\n";
  // Collapse equally spaced runs into one interpolation per height band.
  for (let i = 0; i < ys.length - 1;) {
    const step = ys[i + 1] - ys[i];
    let end = i + 1;
    while (end + 1 < ys.length && ys[end + 1] - ys[end] === step) end++;
    s += `  if (y < ${ys[end].toFixed(3)}) return ${i}.0 + max(0.0, (y - ${ys[i].toFixed(3)}) / ${step.toFixed(3)});\n`;
    i = end;
  }
  s += `  return ${ys.length - 1}.0;\n}\n`;
  return s;
})();

const fieldGLSL = /* glsl */ `
  // Lets a material's own chunks (plantgen.ts leaf transmission) sample the
  // volume where it is installed.
  #define PROBE_FIELD
  varying vec3 vProbePos;
  uniform float probeOn;
  uniform float probeGain;
  uniform highp sampler2D probeField;
  ${yGLSL}
  // One lobe, bilinear across x and y inside two z slices, blended between them.
  vec3 probeLobe(vec2 xy, vec2 rows, float fz, float face) {
    float x = (face * ${GRID.nx}.0 + xy.x + 0.5) / ${ATLAS_WIDTH}.0;
    vec3 a = texture(probeField, vec2(x, (rows.x + xy.y + 0.5) / ${ATLAS_HEIGHT}.0)).rgb;
    vec3 b = texture(probeField, vec2(x, (rows.y + xy.y + 0.5) / ${ATLAS_HEIGHT}.0)).rgb;
    return mix(a, b, fz);
  }
  vec3 probeIrradiance(vec3 pos, vec3 n) {
    // Step off the surface so a wall reads the air in front of it, not the
    // probes behind it inside the building.
    vec3 q = pos + 0.2 * n;
    vec3 count = vec3(${GRID.nx}.0, ${GRID.ys.length}.0, ${GRID.nz}.0);
    vec3 g = vec3((q.x - (${GRID.x0.toFixed(3)})) / ${GRID.step.toFixed(3)}, probeY(q.y), (q.z - (${GRID.z0.toFixed(3)})) / ${GRID.step.toFixed(3)});
    g = clamp(g, vec3(0.0), count - 1.0);
    float z0 = floor(g.z);
    vec2 rows = vec2(z0, min(z0 + 1.0, count.z - 1.0)) * count.y;
    float fz = g.z - z0;
    vec3 x = probeLobe(g.xy, rows, fz, n.x >= 0.0 ? 0.0 : 1.0);
    vec3 y = probeLobe(g.xy, rows, fz, n.y >= 0.0 ? 2.0 : 3.0);
    vec3 z = probeLobe(g.xy, rows, fz, n.z >= 0.0 ? 4.0 : 5.0);
    // Lobes hold cosine-weighted mean radiance; pi turns that into irradiance.
    return 3.14159265 * (x * n.x * n.x + y * n.y * n.y + z * n.z * n.z);
  }
`;

/** Use the compact direct-light loop outside the volume as well. */
export function installDirectLights(root: Object3D): void {
  installLighting(root, false);
}

export function installProbes(root: Object3D): void {
  installLighting(root, true);
}

function installLighting(root: Object3D, probes: boolean): void {
  // A shared material needs shadow code if any of its meshes receives it.
  // Shadow reception is fixed when the graph is built.
  const receivers = new Map<Material, boolean>();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      const std = m as Material & { isMeshStandardMaterial?: boolean };
      if (std.isMeshStandardMaterial) receivers.set(m, mesh.receiveShadow || !!receivers.get(m));
    }
  });
  for (const [material, shadows] of receivers) patch(material, probes, shadows);
}

// Keep the area-light integral in one loop per material. Shadow samplers in
// the other light loops still require Three's constant-index expansion.
const directLights = ShaderChunk.lights_fragment_begin.replace(
  /#pragma unroll_loop_start\s+(for\s*\([^)]*NUM_RECT_AREA_LIGHTS[^)]*\)\s*\{[^}]*\})\s*#pragma unroll_loop_end/,
  "$1",
);

// Keep Three's point-then-spot order, but compile the physical BRDF once.
// Only sampler indices need constant expansion in WebGL 2.
const streetLights = directLights.replace(
  /#if \( NUM_POINT_LIGHTS > 0 \) && defined\( RE_Direct \)[\s\S]*?(?=#if \( NUM_SUN_LIGHTS > 0 \))/,
  `
  #if defined( RE_Direct )
    for (int light = 0; light < NUM_POINT_LIGHTS + NUM_SPOT_LIGHTS; ++light) {
      int spot = light - NUM_POINT_LIGHTS;
      if (spot < 0) {
        getPointLightInfo(pointLights[light], geometryPosition, directLight);
      } else {
        getSpotLightInfo(spotLights[spot], geometryPosition, directLight);
      }
      if (!directLight.visible) continue;
      // Leaves transmit backlight and clearcoat has its own normal.
      #if !defined( USE_CLEARCOAT ) && !defined( STREET_TRANSMISSION )
        if (dot(geometryNormal, directLight.direction) <= 0.0) continue;
      #endif
      #if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0 && !defined( STREET_UNSHADOWED )
        if (spot >= 0 && spot < NUM_SPOT_LIGHT_SHADOWS && receiveShadow) {
          #pragma unroll_loop_start
          for ( int i = 0; i < NUM_SPOT_LIGHT_SHADOWS; i ++ ) {
            if (spot == UNROLLED_LOOP_INDEX) {
              SpotLightShadow s = spotLightShadows[i];
              directLight.color *= getShadow(spotShadowMap[i], s.shadowMapSize, s.shadowIntensity,
                s.shadowBias, s.shadowRadius, vSpotLightCoord[i]);
            }
          }
          #pragma unroll_loop_end
        }
      #endif
      RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    }
  #endif
  `,
);

// PCF depth maps have one level. Explicit LOD avoids implicit derivatives
// under the per-fragment visibility branch in the shared loop.
const streetShadows = ShaderChunk.shadowmap_pars_fragment.replace(
  /texture\( shadowMap, (vec3\( shadowCoord\.xy [^\n]+?shadowCoord\.z \)) \)/g,
  "textureLod( shadowMap, $1, 0.0 )",
);

function patch(material: Material, probes: boolean, shadows: boolean): void {
  const previous = material.onBeforeCompile.bind(material);
  const previousKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer);
    const street = shader.numPointLights && shader.numSpotLights && !shader.numPointLightShadows && !shader.numSpotLightMaps;
    if (street && !shadows) shader.fragmentShader = "#define STREET_UNSHADOWED\n" + shader.fragmentShader;
    if (street && shadows) shader.fragmentShader = shader.fragmentShader.replace("#include <shadowmap_pars_fragment>", streetShadows);
    shader.fragmentShader = shader.fragmentShader.replace("#include <lights_fragment_begin>", street ? streetLights : directLights);
    if (!probes) return;
    Object.assign(shader.uniforms, probeUniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vProbePos;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        {
          vec4 pw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            pw = instanceMatrix * pw;
          #endif
          vProbePos = (modelMatrix * pw).xyz;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${fieldGLSL}`).replace(
      "#include <lights_fragment_maps>",
      `#include <lights_fragment_maps>
        #if defined( RE_IndirectSpecular )
        if (probeOn > 0.5) {
          // The unbumped normal: normal maps add detail to direct light, but
          // the volume is too coarse to resolve them.
          vec3 wn = inverseTransformDirection(geometryNormal, viewMatrix);
          vec3 baked = probeIrradiance(vProbePos, wn) * probeGain;
          // Where the probes see less light than the reflection capture,
          // reflections dim a little too (a doorway's recess, a balcony soffit).
          float open = dot(iblIrradiance, vec3(0.2126, 0.7152, 0.0722));
          float seen = dot(baked, vec3(0.2126, 0.7152, 0.0722));
          if (open > 1e-4) radiance *= mix(1.0, clamp(seen / open, 0.0, 1.0), 0.5);
          iblIrradiance = baked;
        }
        #endif`,
    );
  };
  material.customProgramCacheKey = () => `${previousKey()}|street:${+probes}:${+shadows}`;
  material.needsUpdate = true;
}

/** Point the materials at an atlas texture (gpt.ts fills one). */
export function useProbeTexture(texture: Texture): void {
  probeUniforms.probeField.value = texture;
  probeUniforms.probeOn.value = 1;
}
