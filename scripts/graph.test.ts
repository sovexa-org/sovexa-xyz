/** Run with node --import tsx --test scripts/graph.test.ts */
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { worldFor } from "../src/lib/stations";
import { TIMING } from "../src/lib/timing";
import { WORLD_GRAPHS } from "../src/lib/world/control-flow-graph";
import { asciiGraphCounts, paintAsciiGraph } from "../src/lib/world/ascii-graph";
import type { GlyphMatrix } from "../src/lib/glyph-matrix.svelte";

for (const mobile of [false, true]) {
  for (const variant of Object.values(WORLD_GRAPHS)) {
    test(`${variant} / ${mobile ? "phone" : "desktop"} trace`, () => {
      const world = worldFor(mobile);
      const { blocks, edges } = asciiGraphCounts(variant, mobile);
      const visited = new Set<string>();
      // Record the cells occupied by each block and connector. The real
      // canvas silently crops out-of-bounds cells and overwrites collisions.
      for (let tick = 0; tick < 80; tick++) {
        const occupied = new Set<number>();
        const addresses = new Set<string>();
        let arrows = 0;
        const mark = (x: number, y: number) => {
          assert.ok(x >= world.x && x < world.x + world.w);
          assert.ok(y >= world.y && y < world.y + world.h);
          const key = y * world.w + x;
          assert.ok(!occupied.has(key), `overlap at ${x}, ${y}`);
          occupied.add(key);
        };
        const grid = {
          box(x: number, y: number, w: number, h: number) {
            for (let j = 0; j < h; j++) {
              for (let i = 0; i < w; i++) mark(x + i, y + j);
            }
          },
          put(x: number, y: number, glyph: string) {
            mark(x, y);
            if ("◀▶▲▼".includes(glyph)) arrows++;
          },
          text(_x: number, _y: number, value: string) {
            if (/^[0-9A-F]{9}$/.test(value.trim())) addresses.add(value.trim());
          },
          rule() {},
        };
        const pc = paintAsciiGraph(grid as GlyphMatrix, world, variant, mobile,
          tick * TIMING.FLOW_STEP / 10, null);
        assert.equal(arrows, edges);
        assert.equal(addresses.size, blocks);
        assert.ok(addresses.has(pc));
        visited.add(pc);
      }
      assert.equal(visited.size, blocks);
    });
  }
}
