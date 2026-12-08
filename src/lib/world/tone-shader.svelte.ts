/** World-solid lighting, extracted to match the reference's custom tone shader.
 *
 * The reference does not fill its world meshes with a flat colour. Every solid
 * is lit by one fixed directional light and scaled by a tone value, so each
 * face carries a gradient rather than a constant. That gradient is what the
 * ASCII sampler turns into a range of glyph densities; a flat fill collapses
 * the face onto one density and the art reads thin.
 */

import { ShaderMaterial } from "three";

/** Materials keyed by tone, mirroring the reference's per-tone cache. */
const materialCache = new Map<number, ShaderMaterial>();

export const TONE_VERTEX_SHADER = /* glsl */ `
varying vec3 vNormal;
varying vec3 vPosition;
void main() {
  vNormal = normalize(mat3(modelMatrix) * normal);
  vPosition = (modelMatrix * vec4(position, 1.)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPosition, 1.);
}
`;

export const TONE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
uniform float uTone;
uniform float uScan;
varying vec3 vNormal;
varying vec3 vPosition;
void main() {
  float diffuse = max(dot(normalize(vNormal), normalize(vec3(-.4, .8, 1.3))), 0.);
  float light = uTone * (.35 + .65 * diffuse);
  if (uScan >= 0.) light += .45 * (1. - smoothstep(.015, .22, abs(vPosition.y - uScan)));
  gl_FragColor = vec4(vec3(light), 1.);
}
`;

/** Shared sweep position for the scan band, in world units.
 * A negative value disables the band, which is the resting state.
 */
export const scanUniform: { value: number } = { value: -1 };

/** One material per tone value, cached so repeated solids share a program.
 * @param tone number 0-1 tonal brightness for the solid
 * @returns ShaderMaterial the cached lit material
 */
export function toneMaterial(tone: number): ShaderMaterial {
  const cached = materialCache.get(tone);
  if (cached) return cached;
  const material = new ShaderMaterial({
    vertexShader: TONE_VERTEX_SHADER,
    fragmentShader: TONE_FRAGMENT_SHADER,
    uniforms: { uTone: { value: tone }, uScan: scanUniform },
  });
  materialCache.set(tone, material);
  return material;
}

/** Releases every cached material.
 * @returns void
 */
export function disposeToneMaterials(): void {
  for (const material of materialCache.values()) material.dispose();
  materialCache.clear();
}
