export interface RippleState {
  active: boolean;
  startedAt: number;
  intensity: number;
  originX: number;
  originY: number;
}

export interface ScreenLayout {
  cols: number;
  rows: number;
  mobile: boolean;
  worldRect: { x: number; y: number; w: number; h: number };
}

/** Resolves the terminal grid size for the current viewport.
 * @param width number viewport width in CSS pixels
 * @returns ScreenLayout grid dimensions and the embedded 3D viewport
 */
export function resolveLayout(width: number): ScreenLayout {
  const mobile = width < 700;
  return mobile
    ? { mobile, cols: 40, rows: 56, worldRect: { x: 2, y: 14, w: 36, h: 17 } }
    : { mobile, cols: 84, rows: 46, worldRect: { x: 3, y: 14, w: 54, h: 18 } };
}
