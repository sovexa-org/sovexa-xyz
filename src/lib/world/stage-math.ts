import { Vector3 } from "three";
import { CELL_WIDTH } from "../glyphs.svelte";
import type { ModeId } from "../content.svelte";

/** Complete revolution rate for the world turntable (1 turn per 28 seconds). */
export const SPIN_RATE = (Math.PI * 2) / 28;

/** Reference camera geometry constants shared by WebGPU, WebGL 2, WebGL 1 and 2D renderers. */
export const WORLD_CAMERA_SPEC = {
  fov: 32,
  near: 0.1,
  far: 80,
  yaw: 0.3,
  pitch: 0.22,
  lookAtZ: 0.25,
  minZoom: 8,
  maxZoom: 23,
  zoomStep: 0.65,
} as const;

/** Normalized directional light vector matching the world solid tone shader. */
export const WORLD_LIGHT_DIR = new Vector3(-0.4, 0.8, 1.3).normalize();

/** Exponentially approaches a target value per frame while jumping immediately in reduced motion.
 * @param current number current eased value
 * @param target number desired target value
 * @param rate number exponential damping constant
 * @param delta number frame delta in seconds
 * @param reduced boolean whether prefers-reduced-motion skips easing
 * @returns number updated value
 */
export function stepEase(
  current: number,
  target: number,
  rate: number,
  delta: number,
  reduced: boolean,
): number {
  if (reduced) return target;
  if (Math.abs(target - current) < 1e-4) return target;
  return current + (target - current) * (1 - Math.exp(-delta * rate));
}

/** Clamps world camera zoom distance to the reference's allowed range.
 * @param distance number candidate distance
 * @returns number clamped distance within [8, 23]
 */
export function clampZoomDistance(distance: number): number {
  return Math.max(WORLD_CAMERA_SPEC.minZoom, Math.min(WORLD_CAMERA_SPEC.maxZoom, distance));
}

/** Computes default camera distance for the embedded world rectangle width.
 * @param worldCols number width of the embedded world viewport in character cells
 * @returns number baseline camera distance in world units
 */
export function baseDistanceForRect(worldCols: number): number {
  return worldCols * CELL_WIDTH < 500 ? 14.3 : 13.2;
}

/** Returns the vertical look target offset for the active world mode.
 * @param mode ModeId active terminal mode
 * @returns number Y coordinate the camera looks toward
 */
export function lookHeightForMode(mode: ModeId): number {
  return mode === "cloud" ? 1.4 : 1.05;
}

/** Writes the fixed-vantage camera position for a given orbit offset and distance.
 * @param rotation number user orbit rotation offset in radians
 * @param distance number eased distance from the look point
 * @param lookY number vertical look target height
 * @param out Vector3 target vector mutated in place
 * @returns Vector3 the populated camera position
 */
export function cameraPositionFor(
  rotation: number,
  distance: number,
  lookY: number,
  out: Vector3 = new Vector3(),
): Vector3 {
  const yaw = WORLD_CAMERA_SPEC.yaw + rotation;
  const cosPitch = Math.cos(WORLD_CAMERA_SPEC.pitch);
  return out.set(
    Math.sin(yaw) * cosPitch * distance,
    Math.sin(WORLD_CAMERA_SPEC.pitch) * distance + lookY,
    Math.cos(yaw) * cosPitch * distance,
  );
}
