/** World-solid lighting compiled via TSL for both WebGPU (WGSL) and WebGL 2 (GLSL).
 *
 * Every solid is lit by one fixed directional light and scaled by a tone value,
 * so each face carries a gradient that the ASCII sampler turns into a range of
 * glyph densities.
 */

import {
  abs,
  dot,
  float,
  max,
  normalize,
  normalWorldGeometry,
  positionWorld,
  select,
  smoothstep,
  uniform,
  vec3,
  vec4,
} from "three/tsl";
import { NodeMaterial } from "three/webgpu";

/** Materials keyed by tone so repeated world solids share a compiled pipeline. */
const materialCache = new Map<number, NodeMaterial>();

/** Shared sweep position for the scan band in world units (negative disables it). */
export const scanUniform = uniform(-1);

const lightDirection = normalize(vec3(-0.4, 0.8, 1.3));

/** One TSL NodeMaterial per tone value, cached so repeated solids share a program.
 * @param tone number 0-1 tonal brightness for the solid
 * @returns NodeMaterial cached lit material compatible with WebGPU and WebGL 2
 */
export function toneMaterial(tone: number): NodeMaterial {
  const cached = materialCache.get(tone);
  if (cached) return cached;

  const toneNode = uniform(tone);
  const diffuse = max(dot(normalize(normalWorldGeometry), lightDirection), 0.0);
  const scanBand = float(0.45).mul(
    float(1.0).sub(smoothstep(0.015, 0.22, abs(positionWorld.y.sub(scanUniform)))),
  );
  const scanContribution = select(scanUniform.greaterThanEqual(0.0), scanBand, 0.0);
  const light = toneNode.mul(float(0.35).add(diffuse.mul(0.65))).add(scanContribution);

  const material = new NodeMaterial();
  material.fragmentNode = vec4(vec3(light), 1.0);
  materialCache.set(tone, material);
  return material;
}

/** Releases every cached tone material.
 * @returns void
 */
export function disposeToneMaterials(): void {
  for (const material of materialCache.values()) material.dispose();
  materialCache.clear();
}
