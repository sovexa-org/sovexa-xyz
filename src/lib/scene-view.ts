/** The rendering surface the terminal runtime drives.
 * Scene.svelte implements this, so the runtime stays free of Three.js and the
 * scene stays free of runtime internals.
 */
export interface SceneView {
  /** Uploads a replacement character grid and its rect to the compositor. */
  syncGrid(): void;
  /** Moves the pointer-driven glass distortion. */
  setPointer(u: number, v: number): void;
  /** Sets the world orbit, in radians. */
  setRotation(value: number): void;
  /** Adjusts the world camera distance by one zoom step. */
  zoom(direction: number): void;
  /** Returns the world camera to its default framing. */
  resetView(): void;
  /** Pushes the per-frame display values into the shader uniforms. */
  syncLive(): void;
  /** Rebuilds render targets and camera aspect for a new grid size. */
  reflow(cols: number, rows: number, rect: { x: number; y: number; w: number; h: number }): void;
}
