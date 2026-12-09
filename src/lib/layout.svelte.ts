import { worldFor, type WorldRect } from "./stations";

/** The terminal grid shape for one viewport width. */
interface ScreenLayout {
  cols: number;
  rows: number;
  mobile: boolean;
  worldRect: WorldRect;
}

/** Resolves the terminal grid size for a given viewport width.
 * Pure function so it can run without a DOM, including in tests and SSR.
 * @param width number viewport width in CSS pixels
 * @returns ScreenLayout grid dimensions and the embedded 3D viewport
 */
export function resolveLayout(width: number): ScreenLayout {
  const mobile = width < 700;
  return mobile
    ? { mobile, cols: 52, rows: 62, worldRect: worldFor(true) }
    : { mobile, cols: 84, rows: 46, worldRect: worldFor(false) };
}
