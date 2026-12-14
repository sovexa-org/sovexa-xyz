import type { MeshStandardMaterial } from "three";

/** Surfaces facing up go glossy and a little darker: they hold a film of water. */
export function wet(mat: MeshStandardMaterial, top: number, darken: number): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.wetTop = { value: top };
    shader.uniforms.wetDarken = { value: darken };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWetN;").replace(
      "#include <beginnormal_vertex>",
      `#include <beginnormal_vertex>
      {
        vec3 wn = objectNormal;
        #ifdef USE_INSTANCING
          wn = mat3(instanceMatrix) * wn;
        #endif
        vWetN = mat3(modelMatrix) * wn;
      }`,
    );
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vWetN;\nuniform float wetTop;\nuniform float wetDarken;").replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
      {
        float wetUp = smoothstep(0.35, 0.85, (gl_FrontFacing ? 1.0 : -1.0) * normalize(vWetN).y);
        roughnessFactor = mix(roughnessFactor, wetTop, wetUp);
        diffuseColor.rgb *= mix(1.0, wetDarken, wetUp);
      }`,
    );
  };
  mat.customProgramCacheKey = () => "wet-film";
}
