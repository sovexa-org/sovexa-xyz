/** Baked indirect light for the street: a dense irradiance volume down the
 * lane, after tokyo-platform's daylight.bin.
 *
 * Every half metre across and along the lane (and up the facades, coarser
 * above the shopfronts) the bake records an "ambient cube": the light arriving
 * from each of the six axis directions. A surface blends the three lobes that
 * face it by the square of its normal. Unlike low-order spherical harmonics,
 * this keeps hard contrasts (a lit shopfront beside a dark doorway) without
 * ringing or negative light.
 *
 * The values come from a path tracer (pathbake.ts) that follows rays through
 * the real geometry with bounces of lamp, sign, window and sky light. It runs
 * offline (scripts/bake-walk-light.mjs) and ships as public/walk/light.bin;
 * the page only samples it.
 */
import { Data3DTexture, DataUtils, HalfFloatType, LinearFilter, Mesh, RGBAFormat, Vector3, type Material, type Object3D } from "three";

/** The grid, in world metres. y levels are uneven: fine near the ground. */
export const GRID = {
  x0: -2.75,
  nx: 12,
  z0: -46,
  nz: 121,
  step: 0.5,
  ys: [0.25, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75, 4.25, 4.75, 5.5, 6.5, 7.5, 8.5, 9.5, 10.5, 11.5, 12.5, 13.5, 14.5, 15.5],
};
export const PROBE_COUNT = GRID.nx * GRID.ys.length * GRID.nz;
/** Six lobes of RGBA half floats per probe. */
export const HALVES_PER_PROBE = 24;

export interface ProbeUniforms {
  probeOn: { value: number };
  probeGain: { value: number };
  probeField: { value: Data3DTexture | null };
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
  for (let i = 0; i < ys.length - 1; i++) {
    s += `  if (y < ${ys[i + 1].toFixed(3)}) return ${i}.0 + clamp((y - ${ys[i].toFixed(3)}) / ${(ys[i + 1] - ys[i]).toFixed(3)}, 0.0, 1.0);\n`;
  }
  s += `  return ${ys.length - 1}.0;\n}\n`;
  return s;
})();

const fieldGLSL = /* glsl */ `
  varying vec3 vProbePos;
  uniform float probeOn;
  uniform float probeGain;
  uniform highp sampler3D probeField;
  ${yGLSL}
  vec3 probeLobe(vec3 uvw, float face) {
    uvw.x = (face + uvw.x) / 6.0;
    return texture(probeField, uvw).rgb;
  }
  vec3 probeIrradiance(vec3 pos, vec3 n) {
    // Step off the surface so a wall reads the air in front of it, not the
    // probes behind it inside the building.
    vec3 q = pos + 0.2 * n;
    vec3 count = vec3(${GRID.nx}.0, ${GRID.ys.length}.0, ${GRID.nz}.0);
    vec3 g = vec3((q.x - (${GRID.x0.toFixed(3)})) / ${GRID.step.toFixed(3)}, probeY(q.y), (q.z - (${GRID.z0.toFixed(3)})) / ${GRID.step.toFixed(3)});
    vec3 uvw = (clamp(g, vec3(0.0), count - 1.0) + 0.5) / count;
    vec3 x = probeLobe(uvw, n.x >= 0.0 ? 0.0 : 1.0);
    vec3 y = probeLobe(uvw, n.y >= 0.0 ? 2.0 : 3.0);
    vec3 z = probeLobe(uvw, n.z >= 0.0 ? 4.0 : 5.0);
    // Lobes hold cosine-weighted mean radiance; pi turns that into irradiance.
    return 3.14159265 * (x * n.x * n.x + y * n.y * n.y + z * n.z * n.z);
  }
`;

/** Make every standard material in the graph sample the probes. */
export function installProbes(root: Object3D): void {
  const seen = new Set<Material>();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      const std = m as Material & { isMeshStandardMaterial?: boolean };
      if (!std.isMeshStandardMaterial || seen.has(m)) continue;
      seen.add(m);
      patch(m);
    }
  });
}

function patch(material: Material): void {
  const previous = material.onBeforeCompile.bind(material);
  const previousKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer);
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
  material.customProgramCacheKey = () => `${previousKey()}|probes`;
  material.needsUpdate = true;
}

/** Upload baked lobes: half floats, laid out as the texture expects (six
 * slabs of nx side by side on x, then y, then z). */
export function useProbeData(data: Uint16Array): void {
  if (data.length !== PROBE_COUNT * HALVES_PER_PROBE) throw new Error(`light.bin has ${data.length} values, expected ${PROBE_COUNT * HALVES_PER_PROBE}`);
  const t = new Data3DTexture(data, GRID.nx * 6, GRID.ys.length, GRID.nz);
  t.format = RGBAFormat;
  t.type = HalfFloatType;
  t.minFilter = t.magFilter = LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  probeUniforms.probeField.value = t;
  probeUniforms.probeOn.value = 1;
}

/** World position of probe (ix, iy, iz). */
export function probePosition(ix: number, iy: number, iz: number, out = new Vector3()): Vector3 {
  return out.set(GRID.x0 + ix * GRID.step, GRID.ys[iy], GRID.z0 + iz * GRID.step);
}

/** Where lobe `lobe` of probe (ix, iy, iz) starts in the half-float array. */
export function lobeOffset(ix: number, iy: number, iz: number, lobe: number): number {
  return ((iz * GRID.ys.length + iy) * GRID.nx * 6 + lobe * GRID.nx + ix) * 4;
}

export const toHalf = DataUtils.toHalfFloat;
