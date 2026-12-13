/** Baked indirect light for the street: a grid of irradiance probes down the
 * lane, in the spirit of tokyo-platform's daylight.bin.
 *
 * Each probe renders a small cube map of the lit street (the sky between the
 * rooftops, every lit shopfront, sign and window, and the walls those light),
 * which LightProbeGenerator projects onto spherical harmonics. The bands we
 * keep (L0 and L1, twelve numbers a probe) go into three 3D textures, and every
 * standard material swaps the unoccluded sky ambient for the baked value at
 * its own position. That single change is what puts light spill from shops on
 * the walls opposite and lets the bottom of the alley fall into shade.
 *
 * The bake runs offline (scripts/bake-walk-light.mjs) and ships as
 * public/walk/light.bin; the page only samples it.
 */
import {
  CubeCamera,
  Data3DTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  Mesh,
  RGBAFormat,
  Vector3,
  WebGLCubeRenderTarget,
  type Material,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from "three";
import { LightProbeGenerator } from "three/examples/jsm/lights/LightProbeGenerator.js";

/** The grid, in world metres. */
export const PROBES = {
  xs: [-2.3, 0, 2.3],
  ys: [0.35, 1.5, 3.0, 5.0, 7.5],
  zStart: 13,
  zStep: 2,
  zCount: 30,
};
const COUNT = PROBES.xs.length * PROBES.ys.length * PROBES.zCount;
const FLOATS = 12;

export interface ProbeUniforms {
  probeOn: { value: number };
  probeGain: { value: number };
  probeMin: { value: Vector3 };
  probeStep: { value: Vector3 };
  probeCount: { value: Vector3 };
  probeT0: { value: Data3DTexture | null };
  probeT1: { value: Data3DTexture | null };
  probeT2: { value: Data3DTexture | null };
}

const zMin = PROBES.zStart - PROBES.zStep * (PROBES.zCount - 1);
export const probeUniforms: ProbeUniforms = {
  probeOn: { value: 0 },
  probeGain: { value: 1 },
  probeMin: { value: new Vector3(PROBES.xs[0], PROBES.ys[0], zMin) },
  probeStep: { value: new Vector3(PROBES.xs[1] - PROBES.xs[0], 1, PROBES.zStep) },
  probeCount: { value: new Vector3(PROBES.xs.length, PROBES.ys.length, PROBES.zCount) },
  probeT0: { value: null },
  probeT1: { value: null },
  probeT2: { value: null },
};

/** The y levels are uneven, so the shader remaps height through this table. */
const yGLSL = (() => {
  const ys = PROBES.ys;
  let s = "float probeY(float y) {\n";
  for (let i = 0; i < ys.length - 1; i++) {
    s += `  if (y < ${ys[i + 1].toFixed(3)}) return ${i}.0 + clamp((y - ${ys[i].toFixed(3)}) / ${(ys[i + 1] - ys[i]).toFixed(3)}, 0.0, 1.0);\n`;
  }
  s += `  return ${ys.length - 1}.0;\n}\n`;
  return s;
})();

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
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vProbePos;
        uniform float probeOn;
        uniform float probeGain;
        uniform vec3 probeMin;
        uniform vec3 probeStep;
        uniform vec3 probeCount;
        uniform highp sampler3D probeT0;
        uniform highp sampler3D probeT1;
        uniform highp sampler3D probeT2;
        ${yGLSL}`,
      )
      .replace(
        "#include <lights_fragment_maps>",
        `#include <lights_fragment_maps>
        #if defined( RE_IndirectSpecular )
        if (probeOn > 0.5) {
          vec3 wn = inverseTransformDirection(normal, viewMatrix);
          vec3 p = vProbePos + wn * 0.35;
          vec3 g = vec3((p.x - probeMin.x) / probeStep.x, probeY(p.y), (p.z - probeMin.z) / probeStep.z);
          vec3 uvw = (clamp(g, vec3(0.0), probeCount - 1.0) + 0.5) / probeCount;
          vec4 a = texture(probeT0, uvw);
          vec4 b = texture(probeT1, uvw);
          vec4 c = texture(probeT2, uvw);
          vec3 sh0 = a.rgb, sh1 = vec3(a.a, b.r, b.g), sh2 = vec3(b.b, b.a, c.r), sh3 = c.gba;
          vec3 baked = max(0.886227 * sh0 + 1.023328 * (sh1 * wn.y + sh2 * wn.z + sh3 * wn.x), 0.0) * probeGain;
          // Where the probes see less light than the open sky, reflections dim too.
          float open = dot(iblIrradiance, vec3(0.2126, 0.7152, 0.0722));
          float seen = dot(baked, vec3(0.2126, 0.7152, 0.0722));
          if (open > 1e-4) radiance *= mix(1.0, clamp(seen / open, 0.0, 1.0), 0.8);
          iblIrradiance = baked;
        }
        #endif`,
      );
  };
  material.customProgramCacheKey = () => `${previousKey()}|probes`;
  material.needsUpdate = true;
}

/** Index of a probe in the flat array. */
const index = (ix: number, iy: number, iz: number) => (iz * PROBES.ys.length + iy) * PROBES.xs.length + ix;

/** Pack baked coefficients into the three textures the shader reads. */
export function useProbeData(data: Float32Array): void {
  if (data.length !== COUNT * FLOATS) throw new Error(`light.bin has ${data.length} floats, expected ${COUNT * FLOATS}`);
  const nx = PROBES.xs.length, ny = PROBES.ys.length, nz = PROBES.zCount;
  const planes = [0, 1, 2].map(() => new Uint16Array(nx * ny * nz * 4));
  for (let i = 0; i < COUNT; i++) {
    for (let k = 0; k < FLOATS; k++) {
      planes[Math.floor(k / 4)][i * 4 + (k % 4)] = DataUtils.toHalfFloat(data[i * FLOATS + k]);
    }
  }
  const textures = planes.map((plane) => {
    const t = new Data3DTexture(plane, nx, ny, nz);
    t.format = RGBAFormat;
    t.type = HalfFloatType;
    t.minFilter = t.magFilter = LinearFilter;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    return t;
  });
  probeUniforms.probeT0.value = textures[0];
  probeUniforms.probeT1.value = textures[1];
  probeUniforms.probeT2.value = textures[2];
  probeUniforms.probeOn.value = 1;
}

/** Render every probe and project it. Hide `transient` objects (rain, the
 * reflector) while baking. With `bounces` > 1 the second pass sees the first
 * pass's light on every surface. */
export async function bakeProbes(
  renderer: WebGLRenderer,
  scene: Scene,
  transient: Object3D[],
  bounces: number,
  onProgress: (done: number, total: number) => void,
): Promise<Float32Array> {
  const target = new WebGLCubeRenderTarget(16, { type: HalfFloatType });
  const camera = new CubeCamera(0.05, 60, target);
  scene.add(camera);
  const wasVisible = transient.map((o) => o.visible);
  transient.forEach((o) => (o.visible = false));
  const environment = scene.environment;
  scene.environment = null;
  // The post-processing composer turns autoClear off; without it every cube
  // face after the first keeps the last depth buffer and draws only the sky.
  const autoClear = renderer.autoClear;
  renderer.autoClear = true;
  const autoShadows = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  let data = new Float32Array(COUNT * FLOATS);
  for (let pass = 0; pass < bounces; pass++) {
    const next = new Float32Array(COUNT * FLOATS);
    for (let iz = 0; iz < PROBES.zCount; iz++) {
      for (let iy = 0; iy < PROBES.ys.length; iy++) {
        for (let ix = 0; ix < PROBES.xs.length; ix++) {
          camera.position.set(PROBES.xs[ix], PROBES.ys[iy], PROBES.zStart - iz * PROBES.zStep);
          camera.update(renderer, scene);
          const probe = await LightProbeGenerator.fromCubeRenderTarget(renderer, target);
          const c = probe.sh.coefficients;
          const o = index(ix, iy, iz) * FLOATS;
          for (let k = 0; k < 4; k++) {
            next[o + k * 3] = c[k].x;
            next[o + k * 3 + 1] = c[k].y;
            next[o + k * 3 + 2] = c[k].z;
          }
        }
      }
      onProgress(pass * PROBES.zCount + iz + 1, bounces * PROBES.zCount);
    }
    data = next;
    useProbeData(data);
  }

  transient.forEach((o, i) => (o.visible = wasVisible[i]));
  scene.environment = environment;
  renderer.shadowMap.autoUpdate = autoShadows;
  renderer.autoClear = autoClear;
  scene.remove(camera);
  target.dispose();
  return data;
}

/** One probe's L0 colour at a point, for checking a bake by hand. */
export async function probeAt(renderer: WebGLRenderer, scene: Scene, x: number, y: number, z: number): Promise<number[]> {
  const target = new WebGLCubeRenderTarget(16, { type: HalfFloatType });
  const camera = new CubeCamera(0.05, 60, target);
  camera.position.set(x, y, z);
  scene.add(camera);
  const autoClear = renderer.autoClear;
  renderer.autoClear = true;
  camera.update(renderer, scene);
  renderer.autoClear = autoClear;
  const probe = await LightProbeGenerator.fromCubeRenderTarget(renderer, target);
  scene.remove(camera);
  target.dispose();
  return probe.sh.coefficients.slice(0, 4).map((c) => +((c.x + c.y + c.z) / 3).toFixed(3));
}
