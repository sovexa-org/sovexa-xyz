/** The rendering surface the terminal runtime drives.
 * Scene.svelte implements this, so the runtime stays free of Three.js and the
 * scene stays free of runtime internals.
 */
export interface SceneView {
  /** Moves the pointer-driven glass distortion. */
  setPointer(u: number, v: number): void;
  /** Sets the world orbit, in radians. */
  setRotation(value: number): void;
  /** Adjusts the world camera distance by one zoom step. */
  zoom(direction: number): void;
  /** Returns the world camera to its default framing. */
  resetView(): void;
  /** Current world zoom as a percentage of the default framing.
   *
   * Read by the terminal's readout so the figure it prints is the camera's actual
   * distance rather than a fixed 100% that never moved.
   *
   * @returns number zoom percentage, 100 at the default distance
   */
  zoomPercent(): number;
  /** Rebuilds render targets and camera aspect for a new grid size. */
  reflow(cols: number, rows: number, rect: { x: number; y: number; w: number; h: number }): void;
  /** Positions the lit band that sweeps the world solids during a scan.
   * Negative values park the band off the scene, which is the resting state.
   * @param y number world-space height of the band
   */
  setScan(y: number): void;
}
