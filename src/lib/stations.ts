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

/** Desktop uses a side rail. Portrait stacks the rail below the diagram. */
const DESKTOP: StationGrid = {
  status: { x: 3, y: 3, w: 78, h: 4 },
  identity: { x: 3, y: 8, w: 78, h: 1 },
  viewport: { x: 2, y: 10, w: 54, h: 23 },
  session: { x: 57, y: 10, w: 26, h: 23 },
  dock: { x: 2, y: 34, w: 80, h: 11 },
};

const DESKTOP_WORLD: WorldRect = { x: 3, y: 11, w: 52, h: 18 };

const MOBILE: StationGrid = {
  status: { x: 3, y: 2, w: 46, h: 4 },
  identity: { x: 3, y: 8, w: 46, h: 4 },
  viewport: { x: 2, y: 13, w: 48, h: 19 },
  session: { x: 2, y: 35, w: 48, h: 14 },
  dock: { x: 2, y: 50, w: 48, h: 12 },
};

const MOBILE_WORLD: WorldRect = { x: 3, y: 16, w: 46, h: 11 };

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
