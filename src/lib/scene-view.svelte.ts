import type { ModeId, Phosphor } from "./content.svelte";
import type { GlyphMatrix } from "./glyph-matrix.svelte";
import type { WorldRect } from "./stations";

/** The rendering surface the terminal runtime drives.
 * Every stage renderer (WebGPU/WebGL 2, WebGL 1, and 2D Canvas) implements this,
 * so the runtime stays decoupled from GPU backend specifics.
 */
export interface SceneView {
  /** Moves the pointer-driven glass distortion. */
  setPointer(u: number, v: number): void;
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
  reflow(cols: number, rows: number, rect: WorldRect): void;
  /** Positions the lit band that sweeps the world solids during a scan.
   * Negative values park the band off the scene, which is the resting state.
   * @param y number world-space height of the band
   */
  setScan(y: number): void;
}

/** Shared props accepted by every graphics stage component (WebGPU, WebGL 2, WebGL 1, 2D Canvas). */
export interface StageProps {
  grid: GlyphMatrix;
  mode: ModeId;
  palette: Phosphor;
  auto: boolean;
  reduced: boolean;
  rotation: number;
  curvature: number;
  glow: number;
  gain: number;
  crt: boolean;
  boot: number;
  worldVisibility: number;
  mosaic: number;
  scan: number;
  worldRect: WorldRect;
  onReady: (handle: SceneView, canvas: HTMLCanvasElement) => void;
  onError?: (reason?: string) => void;
}

/** Frame props passed down from StageProps into custom WebGL 1 and 2D renderers. */
export type StageFrameState = Pick<
  StageProps,
  | "grid"
  | "mode"
  | "palette"
  | "auto"
  | "reduced"
  | "rotation"
  | "curvature"
  | "glow"
  | "gain"
  | "crt"
  | "boot"
  | "worldVisibility"
  | "mosaic"
  | "scan"
  | "worldRect"
>;

/** Extracts a plain mutable-frame snapshot from reactive StageProps.
 * @param props StageProps component properties
 * @returns StageFrameState uniform state snapshot
 */
export function toStageFrameState(props: StageProps): StageFrameState {
  return {
    grid: props.grid,
    mode: props.mode,
    palette: props.palette,
    auto: props.auto,
    reduced: props.reduced,
    rotation: props.rotation,
    curvature: props.curvature,
    glow: props.glow,
    gain: props.gain,
    crt: props.crt,
    boot: props.boot,
    worldVisibility: props.worldVisibility,
    mosaic: props.mosaic,
    scan: props.scan,
    worldRect: props.worldRect,
  };
}
