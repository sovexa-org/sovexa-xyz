/** Run with node --import tsx --test scripts/ascii.test.ts */
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { AsciiVolume, sceneRect, specimens, type LabFrame } from "../src/lib/world/lab-scene";
import { BANNER, BANNER_WIDTH } from "../src/lib/banner";
import { CELL_WIDTH, CELL_HEIGHT } from "../src/lib/glyphs.svelte";
import { IntroSequence } from "../src/lib/intro.svelte";

for (const mode of Object.keys(specimens) as LabFrame["mode"][]) {
  test(`${specimens[mode]} renders printable ASCII with stable depth and motion`, () => {
    const frame: LabFrame = {
      mode, zoom: 1, time: 0, yaw: 0, pitch: 0, reveal: 1, silver: true, mosaic: false, scan: null,
    };
    for (const mobile of [false, true]) {
      for (const expanded of [false, true]) {
        const { w, h } = sceneRect(mobile, expanded);
        const volume = new AsciiVolume(Math.floor(w * CELL_WIDTH / 7), Math.floor(h * CELL_HEIGHT / 11));
        volume.project(frame);
        const still = volume.glyphs.slice();
        const highlights = volume.inks.filter(ink => ink >= 10).length;
        assert.ok(highlights > 10);
        assert.ok(new Set(still).size >= 10);
        for (const patch of [{ time: 1 }, { yaw: 0.4, pitch: -0.3 }, { scan: 0.5 }, { zoom: 1.25 }, { mosaic: true }]) {
          volume.project({ ...frame, ...patch });
          assert.ok(volume.glyphs.every(c => c >= 32 && c <= 126));
          assert.notDeepEqual(volume.glyphs, still);
        }
        volume.project(frame);
        assert.deepEqual(volume.glyphs, still);
      }
    }
  });
}

test("the terminal boots into a complete text banner at both widths", () => {
  for (const cols of [52, 84]) {
    const intro = new IntroSequence();
    const printed: string[] = [];
    const grid = {
      cols, rows: 46,
      text(x: number, _y: number, value: string) {
        assert.ok(x >= 0 && x + value.length <= cols);
        assert.match(value, /^[ -~]*$/);
        printed.push(value);
      },
    };
    intro.draw(grid, 0);
    intro.draw(grid, intro.duration - 1);
    assert.ok(BANNER_WIDTH <= cols);
    assert.ok(BANNER.every(line => printed.includes(line)));
  }
});
