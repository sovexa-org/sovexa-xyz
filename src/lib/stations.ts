/** The workstation grid.
 *
 * The layout this replaces ran full-width bands down the page: a hero with
 * marketing copy, then the 3D scene, then a numbered sidebar, then a call-to-action
 * footer. That is the shape of a landing page - every band stood alone and the eye
 * travelled vertically. An instrument is read the other way, as bays side by side
 * on one grid with the work in the middle and its readouts beside it.
 *
 * Every value is a character cell. Nothing derives from another station's width,
 * because the bays are peers on one grid rather than a stack that reflows.
 */
export interface Station {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StationGrid {
  status: Station;
  identity: Station;
  viewport: Station;
  session: Station;
  dock: Station;
}

/** Where the composited graph is drawn, in character cells. It lives here rather
 * than in the layout module so the render target, the ASCII sampler and the bay
 * frame all read one rectangle. */
export interface WorldRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Desktop: 84x46 cells.
 *
 * The previous arrangement gave three columns equal width, which is what made the
 * screen read as a dashboard: three peer panels of dense text with no focal point.
 * This is asymmetric on purpose. The graph takes two thirds of the width and most
 * of the height as the one hero element; the segment picker is a horizontal strip
 * above it rather than a left column, and the session readouts sit in a narrower
 * rail beside it. The eye lands once, on the graph, then moves out.
 */
// The stack sits three rows below the top of the grid so the barrel-warped CRT
// shader cannot graze the status row. Two rows of margin still clipped the right
// half of the status line: the asymmetric lens (uCurvature with a 0.72 modifier on
// x) pulls the right-of-center columns UP past the visible area. Three rows of
// clearance is the minimum that reads clean at the default lens strength. The
// grid is 84x46; the stack now uses rows 3 through 45.
const DESKTOP: StationGrid = {
  status: { x: 1, y: 3, w: 82, h: 5 },
  identity: { x: 2, y: 8, w: 80, h: 1 },
  viewport: { x: 2, y: 9, w: 54, h: 24 },
  // Was w: 24, text width 20. The session's byte dump needs 21 chars for its jz
  // row ("140001018  0F 84 E2 …") and the ellipsis was being clipped. Widened by
  // two so the row fits; grid is 84 columns wide, so cols 58..83 are all available.
  session: { x: 58, y: 9, w: 26, h: 24 },
  dock: { x: 2, y: 35, w: 80, h: 10 },
};

/** The graph fills its bay's interior, less two rows of caption and readout. */
const DESKTOP_WORLD: WorldRect = { x: 3, y: 10, w: 52, h: 18 };

/** Narrow screens: 52x62 cells. Was 40x62, which has aspect ratio 480/1116 =
 * 0.43; portrait phones are 0.56 to 0.60, so the smaller scale always lost to
 * the width constraint and the canvas rendered at 71% of the viewport width
 * with visible black bars. Widening cols to 52 (624/1116 = 0.56, matching
 * iPhone SE exactly) fills every modern phone to 93 to 98% width. Station
 * widths grow in step so the bay painters' wrapText() budgets expand to use
 * the extra space; row counts are unchanged so the stack holds the same rows
 * it did. MOBILE_WORLD width grows with viewport.w so the compact ASCII
 * graph layouts in world/ascii-graph.ts have 46 cols to render into. */
const MOBILE: StationGrid = {
  status: { x: 1, y: 1, w: 50, h: 5 },
  identity: { x: 2, y: 6, w: 48, h: 6 },
  viewport: { x: 2, y: 12, w: 48, h: 17 },
  session: { x: 2, y: 29, w: 48, h: 19 },
  dock: { x: 2, y: 48, w: 48, h: 14 },
};

const MOBILE_WORLD: WorldRect = { x: 3, y: 15, w: 46, h: 11 };

/** Station coordinates for the current screen.
 * @param mobile boolean whether the narrow layout is in use
 * @returns StationGrid the five bays in character cells
 */
export function stationsFor(mobile: boolean): StationGrid {
  return mobile ? MOBILE : DESKTOP;
}

/** Graph rectangle for the current screen.
 * @param mobile boolean whether the narrow layout is in use
 * @returns WorldRect the composited graph's place, in character cells
 */
export function worldFor(mobile: boolean): WorldRect {
  return mobile ? MOBILE_WORLD : DESKTOP_WORLD;
}

export { DESKTOP_WORLD, MOBILE_WORLD };
