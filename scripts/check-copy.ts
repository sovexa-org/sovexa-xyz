/** Enforces that every mode's body copy fits the bay it is painted in.
 *
 * The three modes in `content.svelte.ts` ship a `field` line and a two-line
 * `lines` pair that paint into the viewport bay, plus `mobile` for the mobile
 * stations. Each line is drawn with a width cap taken from `stations.ts`, and if
 * the string is longer than that cap the grid silently clips its tail. The
 * opening segment regressed into this once (REVERSING. clipped to REVERSI); this
 * check fails the build when the same class of regression lands again.
 *
 * Desktop viewport bay width is 54 columns, text width is `bay.w - 4`.
 * Mobile viewport bay width is 36 columns, text width is `bay.w - 4`.
 */
import { modes } from "../src/lib/content.svelte";
import { stationsFor } from "../src/lib/stations";

const DESKTOP_W = stationsFor(false).viewport.w - 4;
const MOBILE_W = stationsFor(true).viewport.w - 4;

type Violation = { mode: string; field: string; copy: string; width: number; cap: number };
const violations: Violation[] = [];

function check(mode: string, field: string, copy: string, cap: number): void {
  if (copy.length > cap) {
    violations.push({ mode, field, copy, width: copy.length, cap });
  }
}

for (const [id, mode] of Object.entries(modes)) {
  check(id, "field", mode.field, DESKTOP_W);
  // paintGraph swaps to shortField on mobile so the viewport does not clip there.
  check(id, "shortField", mode.shortField, MOBILE_W);
  mode.lines.forEach((line, index) => check(id, `lines[${index}]`, line, DESKTOP_W));
  mode.mobile.forEach((line, index) => check(id, `mobile[${index}]`, line, MOBILE_W));
}

if (violations.length > 0) {
  console.error("copy overruns its bay:");
  for (const violation of violations) {
    console.error(
      `  ${violation.mode}.${violation.field}  ${violation.width} > ${violation.cap}  ${JSON.stringify(violation.copy)}`,
    );
  }
  process.exit(1);
}

console.log(`copy-fit: ${Object.keys(modes).length} modes, all within desktop=${DESKTOP_W} mobile=${MOBILE_W}`);
