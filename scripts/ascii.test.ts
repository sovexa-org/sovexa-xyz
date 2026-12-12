/** Run with node --import tsx --test scripts/ascii.test.ts */
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { GlyphVolume, sceneRect, specimens, type LabFrame } from "../src/lib/world/lab-scene";
import { headerBrand } from "../src/lib/banner";
import { LOCKUP_EMBLEM_ART, WORDMARK_ROWS_ART } from "../src/lib/wordmark";
import { resolveLayout } from "../src/lib/layout.svelte";
import { ACCENT, CELL_WIDTH, CELL_HEIGHT, GLYPH_INDEX } from "../src/lib/glyphs.svelte";
import { IntroSequence, type Stamp } from "../src/lib/intro.svelte";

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

test("short phones use the wide grid in landscape and the tall grid in portrait", () => {
  const wide = resolveLayout(1200, 900);
  const tall = resolveLayout(390, 844);
  assert.equal(wide.cols, 84);
  assert.equal(tall.cols, 52);
  for (const [width, height] of [[320, 568], [375, 667], [390, 844]]) {
    assert.deepEqual(resolveLayout(width, height), tall);
    assert.deepEqual(resolveLayout(height, width), wide);
  }
});

for (const [width, height] of [[390, 844], [1200, 900]]) {
  const { cols, rows, mobile } = resolveLayout(width, height);
  const brand = headerBrand(mobile, cols);
  test(`Unicode boot assembles the full logo and lands on the ${cols}-column header`, () => {
    const intro = new IntroSequence();
    const frame = (now: number) => {
      const cells: Parameters<Stamp>[] = [];
      intro.draw(cols, rows, mobile, now, (...cell) => {
        assert.ok(GLYPH_INDEX.has(cell[2]));
        if (cell[5] > 0) cells.push(cell);
      });
      return cells;
    };
    frame(0);
    const title = frame(2050).filter(([, , glyph, , , alpha]) =>
      alpha === 1 && /[\u2580\u2584\u2588]/.test(glyph));
    const ink = (art: readonly string[]) => art.join("").replaceAll(" ", "");
    assert.equal(title.map(cell => cell[2]).join(""), ink(LOCKUP_EMBLEM_ART) + ink(WORDMARK_ROWS_ART));

    // Keep the two marks apart as the stacked logo becomes a single row.
    for (let t = 2240; t < intro.duration; t += 10) {
      const cells = frame(t).filter(([, , glyph, , , alpha]) =>
        alpha > 0.4 && /[\u2580\u2584\u2588]/.test(glyph));
      const word = cells.filter(cell => cell[3] === 1);
      const owl = cells.filter(cell => cell[3] === ACCENT);
      assert.ok(word.length && owl.length);
      const right = Math.max(...owl.map(([x, , , , size]) => x + size));
      const bottom = Math.max(...owl.map(([, y, , , size]) => y + size));
      assert.ok(word.every(([x, y]) => x >= right || y >= bottom), `collision at ${t}ms`);
    }

    const landed = frame(intro.duration - 1);
    const expected = new Map<string, string>();
    for (const [art, x] of [[brand.owl, brand.x], [WORDMARK_ROWS_ART, brand.x + brand.offset]] as const) {
      art.forEach((line, row) => [...line].forEach((glyph, col) => {
        if (glyph !== " ") expected.set(`${x + col},${brand.top + row}`, glyph);
      }));
    }
    assert.equal(landed.length, expected.size);
    for (const [x, y, glyph, , size, alpha] of landed) {
      assert.equal(size, 1);
      assert.equal(alpha, 1);
      assert.equal(expected.get(`${Math.round(x)},${Math.round(y)}`), glyph);
    }
    assert.ok(brand.owl.every(line => line.length < brand.offset));
    assert.ok(brand.width <= (mobile ? 48 : 63));
  });
}

test("skip does not extend the intro or carry over to replay", () => {
  const intro = new IntroSequence();
  assert.equal(intro.remaining(500), intro.duration);
  intro.skip(800);
  intro.skip(870);
  assert.ok(intro.remaining(900) <= 0);
  intro.reset();
  assert.equal(intro.skipped, false);
  assert.equal(intro.remaining(2000), intro.duration);
  intro.skip(2000 + intro.duration - 1);
  assert.equal(intro.remaining(2000 + intro.duration), 0);
});
