/** The terminal grid shape for one viewport width. */
export interface ScreenLayout {
  cols: number;
  rows: number;
  mobile: boolean;
  worldRect: { x: number; y: number; w: number; h: number };
}

/** Resolves the terminal grid size for a given viewport width.
 * Pure function so it can run without a DOM, including in tests and SSR.
 * @param width number viewport width in CSS pixels
 * @returns ScreenLayout grid dimensions and the embedded 3D viewport
 */
export function resolveLayout(width: number): ScreenLayout {
  const mobile = width < 700;
  return mobile
    ? { mobile, cols: 40, rows: 56, worldRect: { x: 2, y: 14, w: 36, h: 17 } }
    : { mobile, cols: 84, rows: 46, worldRect: { x: 3, y: 14, w: 54, h: 18 } };
}

/** Live viewport width, so layout is a derivation rather than a chore.
 * Kept module-scoped: there is exactly one viewport per document.
 */
let viewportWidth = $state(typeof window === "undefined" ? 1280 : window.innerWidth);

const derivedLayout = $derived(resolveLayout(viewportWidth));

/** Reads the layout implied by the current viewport width.
 * Exposed as a function because Svelte forbids exporting derived state
 * directly from a module.
 * @returns ScreenLayout current grid shape
 */
export function viewLayout(): ScreenLayout {
  return derivedLayout;
}

/** Publishes a viewport width and re-derives the layout.
 * @param width number viewport width in CSS pixels
 * @returns void
 */
export function setViewportWidth(width: number): void {
  viewportWidth = width;
}

/** Reads the width the layout is currently derived from.
 * @returns number viewport width in CSS pixels
 */
export function getViewportWidth(): number {
  return viewportWidth;
}
