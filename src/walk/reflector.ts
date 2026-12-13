/** Wet asphalt: blurred planar reflections plus a puddle mask.
 *
 * three's Reflector already renders the mirrored view into a target each frame.
 * Here it draws nothing itself: it only drives that render, and the road's own
 * MeshStandardMaterial samples the target, picking a mip level from its
 * roughness so the reflection is sharp in puddles and smeared on damp tarmac.
 * The road and the reflector share one transform: the reflector's texture
 * matrix maps its own local coordinates, so the road feeds it local positions.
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
        // Raindrop rings: one drop per cell at a random moment, expanding and fading.
        vec2 ripple(vec2 p) {
          vec2 grad = vec2(0.0);
          for (int layer = 0; layer < 2; layer++) {
            vec2 q = p * (layer == 0 ? 3.1 : 4.3) + float(layer) * 17.0;
            vec2 cell = floor(q);
            for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
              vec2 c = cell + vec2(i, j);
              vec3 h = fract(sin(vec3(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)), dot(c, vec2(419.2, 371.9)))) * 43758.5453);
              vec2 centre = c + 0.2 + 0.6 * h.xy;
              float t = fract(rainTime * 0.9 + h.z);
              vec2 d = q - centre;
              float r = length(d);
              float ring = sin(clamp((r - t * 0.9) * 40.0, -3.1416, 3.1416)) * (1.0 - t) * (1.0 - t);
              ring *= smoothstep(0.9, 0.0, r);
              grad += ring * d / max(r, 0.001);
            }
          }
          return grad;
        }
        varying vec2 vWorldXZ;`,
      )
      .replace(
        "#include <map_fragment>",
        `float puddle = smoothstep(0.35, 0.6, texture2D(puddleMap, (vWorldXZ - puddleRect.xy) / puddleRect.zw).r);
        #include <map_fragment>
        // Wet tarmac goes darker; standing water darker still.
        diffuseColor.rgb *= mix(1.0 - 0.35 * damp, 0.38, puddle);
        // Grit and oil collect along the foot of each wall.
        float edge = 1.0 - smoothstep(0.0, 0.7, puddleRect.z * 0.5 - abs(vWorldXZ.x));
        diffuseColor.rgb *= 1.0 - 0.32 * edge;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor * (1.0 - 0.45 * damp), 0.03, puddle);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, puddle));
        {
          vec2 rg = ripple(vWorldXZ) * puddle * 0.05;
          normal = normalize(normal + mat3(viewMatrix) * vec3(rg.x, 0.0, rg.y));
        }`,
      )
      .replace(
        "#include <opaque_fragment>",
        `{
          vec2 ruv = vReflUv.xy / vReflUv.w + (normal.xy - nonPerturbedNormal.xy) * 0.06;
          float lod = clamp(roughnessFactor * 10.0 - 0.5, 0.0, 8.0);
          vec3 refl = textureLod(reflMap, ruv, lod).rgb;
          float nv = saturate(dot(normal, normalize(vViewPosition)));
          float fresnel = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
          float gloss = pow(1.0 - roughnessFactor, 2.0);
          outgoingLight += refl * reflStrength * gloss * mix(0.3, 1.0, fresnel);
        }
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => "wet-asphalt";
}
