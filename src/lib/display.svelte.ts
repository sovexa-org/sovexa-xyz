import type { CrtPalette } from "./palette";
import type { ModeId } from "./content";

/** Reactive display settings shared between the terminal runtime and the
 * Threlte scene. The runtime writes individual fields; the scene reads them
 * through effects, so a change repaints without the runtime importing Three.
 */
class DisplayState {
  mode = $state<ModeId>("cloud");
  palette = $state<CrtPalette>({
    rgb: [1, 0.55, 0.2],
    bleed: [1, 0.12, 0.11],
    haze: [0.21, 0.085, 0.7],
  });
  auto = $state(true);
  reduced = $state(false);
  rotation = $state(0);
  curvature = $state(0.11);
  glow = $state(0.9);
  gain = $state(1);
  crt = $state(true);
  boot = $state(0);
  worldVisibility = $state(0);
  mosaic = $state(0);
  scan = $state(-1);
  intro = $state<{ x: number; y: number; opacity: number } | null>(null);
  worldRect = $state({ x: 3, y: 14, w: 54, h: 18 });
  cols = $state(84);
  rows = $state(46);
  frame = $state(0);
}

export const display = new DisplayState();

/** Copies a runtime snapshot into the reactive display state field by field.
 * Field-by-field writes keep each rune's dependency graph intact; assigning a
 * whole object would replace the proxy and leave readers stale.
 * @param patch Partial<DisplayState> values changed this frame
 * @returns void
 */
export function syncDisplay(patch: {
  mode?: ModeId;
  palette?: CrtPalette;
  auto?: boolean;
  reduced?: boolean;
  rotation?: number;
  curvature?: number;
  glow?: number;
  gain?: number;
  crt?: boolean;
  boot?: number;
  worldVisibility?: number;
  mosaic?: number;
  scan?: number;
  intro?: { x: number; y: number; opacity: number } | null;
  worldRect?: { x: number; y: number; w: number; h: number };
  cols?: number;
  rows?: number;
  frame?: number;
}): void {
  if (patch.mode !== undefined) display.mode = patch.mode;
  if (patch.palette !== undefined) display.palette = patch.palette;
  if (patch.auto !== undefined) display.auto = patch.auto;
  if (patch.reduced !== undefined) display.reduced = patch.reduced;
  if (patch.rotation !== undefined) display.rotation = patch.rotation;
  if (patch.curvature !== undefined) display.curvature = patch.curvature;
  if (patch.glow !== undefined) display.glow = patch.glow;
  if (patch.gain !== undefined) display.gain = patch.gain;
  if (patch.crt !== undefined) display.crt = patch.crt;
  if (patch.boot !== undefined) display.boot = patch.boot;
  if (patch.worldVisibility !== undefined) display.worldVisibility = patch.worldVisibility;
  if (patch.mosaic !== undefined) display.mosaic = patch.mosaic;
  if (patch.scan !== undefined) display.scan = patch.scan;
  if (patch.intro !== undefined) display.intro = patch.intro;
  if (patch.worldRect !== undefined) display.worldRect = patch.worldRect;
  if (patch.cols !== undefined) display.cols = patch.cols;
  if (patch.rows !== undefined) display.rows = patch.rows;
  if (patch.frame !== undefined) display.frame = patch.frame;
}
