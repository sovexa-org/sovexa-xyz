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

/** Desktop: 84x46 cells. Three bays on one row, one dock beneath. */
const DESKTOP: StationGrid = {
  status: { x: 1, y: 1, w: 82, h: 6 },
  identity: { x: 2, y: 8, w: 26, h: 22 },
  viewport: { x: 31, y: 8, w: 26, h: 22 },
  session: { x: 60, y: 8, w: 22, h: 22 },
  dock: { x: 2, y: 31, w: 80, h: 11 },
};

const DESKTOP_WORLD: WorldRect = { x: 32, y: 11, w: 24, h: 17 };

/** Narrow screens: 40x56 cells. The same bays, stacked, because three do not fit. */
const MOBILE: StationGrid = {
  status: { x: 1, y: 1, w: 38, h: 5 },
  identity: { x: 2, y: 7, w: 36, h: 9 },
  viewport: { x: 2, y: 17, w: 36, h: 14 },
  session: { x: 2, y: 32, w: 36, h: 11 },
  dock: { x: 2, y: 44, w: 36, h: 10 },
};

const MOBILE_WORLD: WorldRect = { x: 3, y: 19, w: 34, h: 11 };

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
