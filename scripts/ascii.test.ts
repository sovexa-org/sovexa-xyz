/** Run with node --import tsx --test scripts/ascii.test.ts */
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { GlyphVolume, sceneRect, specimens, type LabFrame } from "../src/lib/world/lab-scene";
import { headerBrand } from "../src/lib/banner";
import { LOCKUP_EMBLEM_ART, WORDMARK_ROWS_ART } from "../src/lib/wordmark";
import { CELL_WIDTH, CELL_HEIGHT } from "../src/lib/glyphs.svelte";
import { IntroSequence } from "../src/lib/intro.svelte";

for (const mode of Object.keys(specimens) as LabFrame["mode"][]) {
  test(`${specimens[mode]} renders ASCII and Unicode blocks with stable depth and motion`, () => {
    const frame: LabFrame = {
      mode, zoom: 1, time: 0, yaw: 0, pitch: 0, reveal: 1, silver: true, mosaic: false, scan: null,
    };
    for (const mobile of [false, true]) {
      for (const expanded of [false, true]) {
        const { w, h } = sceneRect(mobile, expanded);
        const volume = new GlyphVolume(Math.floor(w * CELL_WIDTH / 7), Math.floor(h * CELL_HEIGHT / 11));
        volume.project(frame);
        const still = volume.glyphs.slice();
        const highlights = volume.inks.filter(ink => ink >= 10).length;
        assert.ok(highlights > 10);
        assert.ok(new Set(still).size >= 10);
        for (const patch of [{ time: 1 }, { yaw: 0.4, pitch: -0.3 }, { scan: 0.5 }, { zoom: 1.25 }]) {
          volume.project({ ...frame, ...patch });
          assert.ok(volume.glyphs.every(c => c >= 32 && c <= 126));
          assert.notDeepEqual(volume.glyphs, still);
        }
        volume.project({ ...frame, mosaic: true });
        const art = String.fromCharCode(...volume.glyphs);
        assert.match(art, /\u2591/);
        assert.match(art, /\u2592/);
        assert.match(art, /\u2593/);
        assert.match(art, /\u2588/);
        assert.match(art, /[\u2580\u2584]/);
        assert.match(art, /^[ .+<>\-\u2580\u2584\u2588\u2591-\u2593]+$/);
        volume.project({ ...frame, mosaic: true, time: 1, scan: 0.4 });
        assert.notEqual(String.fromCharCode(...volume.glyphs), art);
        volume.project(frame);
        assert.deepEqual(volume.glyphs, still);
      }
    }
  });
}

test("the full Unicode owl and wordmark appear during boot at both widths", () => {
  for (const cols of [52, 84]) {
    const intro = new IntroSequence();
    const printed: string[] = [];
    const grid = {
      cols, rows: 46,
      text(x: number, _y: number, value: string) {
        assert.ok(x >= 0 && x + value.length <= cols);
        assert.match(value, /^[ -~▀▄█]*$/);
        printed.push(value);
      },
    };
    intro.draw(grid, 0);
    intro.draw(grid, intro.duration - 1);
    for (const line of [...LOCKUP_EMBLEM_ART, ...WORDMARK_ROWS_ART]) {
      if (line.trim()) assert.ok(printed.includes(line));
    }
  }
});

test("the owl and SOVEXA share a header without colliding with navigation", () => {
  for (const mobile of [false, true]) {
    const { owl, offset, width } = headerBrand(mobile);
    assert.ok(owl.length > 0 && owl.length <= WORDMARK_ROWS_ART.length);
    assert.ok(owl.every(line => /^[ ▀▄█]+$/.test(line) && line.length < offset));
    assert.ok(WORDMARK_ROWS_ART.every(line => offset + line.length <= width));
    assert.ok(width <= (mobile ? 48 : 63));
  }
});
