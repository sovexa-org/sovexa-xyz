export interface Region {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  callback: () => void;
  href?: string;
  range?: boolean;
  value?: number;
  onChange?: (value: number) => void;
}

/** Finds the topmost region containing a grid coordinate.
 * @param regions Region[] regions in paint order
 * @param point {x,y} grid coordinate under the pointer
 * @returns Region | null topmost hit region
 */
export function regionAt(regions: Region[], point: { x: number; y: number }): Region | null {
  for (let index = regions.length - 1; index >= 0; index -= 1) {
    const region = regions[index];
    if (
      point.x >= region.x &&
      point.x < region.x + region.w &&
      point.y >= region.y - 0.2 &&
      point.y < region.y + region.h + 0.2
    ) {
      return region;
    }
  }
  return null;
}

/** Chooses the next control along a direction using spatial, not DOM, order.
 * @param regions Region[] candidate regions
 * @param current string id of the region that currently owns focus
 * @param key string arrow key that was pressed
 * @returns string | null id of the region to focus next
 */
export function regionToward(regions: Region[], current: string, key: string): string | null {
  if (!regions.length) return null;
  const origin = regions.find((region) => region.id === current) ?? regions[0];
  const horizontal = key === "ArrowLeft" || key === "ArrowRight";
  const direction = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
  const anchorX = origin.x + origin.w / 2;
  const anchorY = origin.y + origin.h / 2;
  const candidates = regions
    .filter((region) => region !== origin)
    .map((region) => {
      const dx = region.x + region.w / 2 - anchorX;
      const dy = region.y + region.h / 2 - anchorY;
      const forward = (horizontal ? dx : dy) * direction;
      const side = Math.abs(horizontal ? dy : dx);
      const aligned = horizontal
        ? Math.abs(dy) < 0.8
        : region.x <= anchorX && region.x + region.w >= anchorX;
      return { region, forward, side, score: forward + side * (aligned ? 0.14 : 3.8) + (aligned ? 0 : 9) };
    });
  const ahead = candidates.filter((candidate) => candidate.forward > 0.25);
  if (ahead.length) {
    ahead.sort((a, b) => a.score - b.score);
    return ahead[0].region.id;
  }
  candidates.sort((a, b) => (a.side - b.side) * 6 + (a.forward - b.forward));
  return candidates[0]?.region.id ?? origin.id;
}

/** Wraps focus through a list of regions.
 * @param regions Region[] candidate regions
 * @param current string id of the region that currently owns focus
 * @param backwards boolean whether to move to the previous region
 * @returns string | null id of the region to focus next
 */
export function regionStep(regions: Region[], current: string, backwards = false): string | null {
  if (!regions.length) return null;
  const index = regions.findIndex((region) => region.id === current);
  if (index < 0) return backwards ? regions[regions.length - 1].id : regions[0].id;
  const next = (index + regions.length + (backwards ? -1 : 1)) % regions.length;
  return regions[next].id;
}
