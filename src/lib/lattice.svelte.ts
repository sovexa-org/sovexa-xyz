import type { GlyphMatrix } from "./glyph-matrix.svelte";

/** A sparse plotting grid painted beneath the graph, clear of its captions. */
export function paintLattice(grid: GlyphMatrix, x: number, y: number, w: number, h: number): void {
  for (let row = 0; row < h; row += 2) {
    for (let col = 1; col < w; col += 3) {
      grid.put(x + col, y + row, "·", 7);
    }
  }
}
