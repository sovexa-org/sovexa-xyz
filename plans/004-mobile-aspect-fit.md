# 004 — Mobile aspect fit

- **Status**: DONE
- **Commit**: (next in the log)
- **Severity**: MEDIUM
- **Category**: Layout
- **Estimated scope**: 3 files (`src/lib/layout.svelte.ts`, `src/lib/stations.ts`,
  `src/lib/world/ascii-graph.ts`), plus one new mobile layout per CFG variant,
  ~120 lines

## Problem

On every modern iPhone the site renders with large black bars down each side.
A WebKit probe with the iPhone 15 Pro device descriptor against the live site
measures the canvas at 280 x 651 inside a 393 x 659 viewport - 71% of the
viewport width in use, 113 px wasted. iPhone SE wastes 80 px (25%), iPhone 14
Pro Max wastes 116 px (27%). iPad falls into the desktop layout above 700 px
and is unaffected.

The cause is the mobile grid's aspect ratio. The layout module declares
40 cols x 62 rows at 12 x 18 px cells:

```ts
// src/lib/layout.svelte.ts:16-21 — current
export function resolveLayout(width: number): ScreenLayout {
  const mobile = width < 700;
  return mobile
    ? { mobile, cols: 40, rows: 62, worldRect: worldFor(true) }
    : { mobile, cols: 84, rows: 46, worldRect: worldFor(false) };
}
```

That is a canvas of 480 x 1116 px, aspect 0.43. Portrait phones are 0.56 to
0.60. The resize() function in App.svelte picks the smaller scale that fits
both axes, which on phones is always the height scale, and the canvas
leaves a visible black band on each side.

## Why the simple fix is not enough

Widening the grid cols from 40 to 52 (aspect 0.56, matching iPhone SE) and
the MOBILE stations widths in step from 36/38 to 48/50 fills the viewport to
93-98% on every phone probed, but surfaces two pre-existing defects the
old clipping had been hiding:

1. The ASCII control-flow graph layouts in `src/lib/world/ascii-graph.ts`
   place blocks at columns up to 51 (block 3, `140001018 jz fail`, is at
   col 29 width 11, block 4, `14000101E ret`, is at col 41 width 11). The
   docblock says "sized to drop into the 52-column by 15-row area inside
   the world rectangle", meaning desktop's `DESKTOP_WORLD` w: 52. Mobile's
   `MOBILE_WORLD` is w: 34, so block 3 was clipped past the right edge of
   the world rect and block 4 never showed at all. Widening the mobile
   world to 46 made block 4 partially appear but it still runs off the
   canvas edge.

2. The fall-through block (`140002100 int3`) is painted at `row: 9` within
   the graph's local frame. The painter offsets it by `world.y + 2`, so with
   mobile's `world.y: 15` the block sits at rows 26 to 28 - three rows past
   the declared `world.y + world.h = 26` boundary. On desktop the
   `paintGraph` function places the readout (`sub_...`, `BLOCKS / EDGES`,
   `VIEW / GRID`) starting at `footTop = world.y + world.h = 28` and the
   tagline at `bay.y + bay.h - 1 = 32`, all below the overflowing block.
   On mobile the same calculation puts the readout at row 26 and the
   tagline at row 28 - exactly on top of the int3 block. When the tagline
   text was clipped to 32 chars by the old viewport width, the overlap sat
   off-screen past the bay's text budget. Widening the viewport lets the
   full 40-char tagline ("EACH TOOL ITS OWN RELEASE. NONE A SUITE.")
   render and it collides with the box.

The half-measure of widening the grid but leaving station widths at 36 was
worse than the status quo: the CRT shader's dot lattice is amplified into
visible ladder lines wherever the terminal leaves empty space, so a 29% dead
zone on the right of the content became a prominent ladder instead of a
black band.

## Target

Portrait phones fill 90% or more of the viewport width without new overflow
or overlap, and the ASCII CFG graph fits inside the mobile world rectangle
with every block fully visible and no collision with the readout rows below.
The desktop layout is unchanged. Tap/key behaviour is unchanged.

## Change set

### 1. Widen the mobile grid

`src/lib/layout.svelte.ts`:

```ts
// mobile case becomes:
? { mobile, cols: 52, rows: 62, worldRect: worldFor(true) }
```

52 cols x 62 rows x 12 x 18 = 624 x 1116 px, aspect 0.56 (matches iPhone SE
320 / 568 = 0.56 exactly; fills iPhone 15 Pro at 93%, iPhone 14 Pro Max at
95%).

### 2. Widen the mobile stations in step

`src/lib/stations.ts`:

- `status`: `w: 38 -> 50` (leaves one col right margin as today)
- `identity`, `viewport`, `session`, `dock`: `w: 36 -> 48` (two cols right
  margin, symmetric with the two cols on the left)
- `MOBILE_WORLD`: `w: 34 -> 46`

### 3. New compact mobile CFG layouts

`src/lib/world/ascii-graph.ts` currently exports one `LAYOUTS` map keyed by
`GraphVariant`. The desktop layouts are five blocks wide (4 across plus a
fall-through below block 3). Mobile needs a layout that fits in the 46-col
world without clipping any block, keeps the same semantic (push -> test ->
branch, with both the taken and fall-through arms visible), and leaves rows
clear below the graph for the readout and tagline.

Proposed shape for `entry` (`branch` and `loop` follow the same reshaping):

```
[140001000] -> [14000100C]
                  |
                  v
[140001018] -> [14000101E]
    |
    v
[140002100]
    int3
```

Three rows of block pairs: push and test across the top, jz and ret in the
middle, int3 alone at the bottom under jz. Block widths stay at 11 (the
address is 9 chars plus one border on each side). Horizontal span: 11 + 2
spacing + 14 = 27 cols, inside the 46-col world. Vertical span: 3 blocks x 3
rows + 2 arrow rows = 11 rows, inside the mobile `world.h: 11`.

A new `MOBILE_LAYOUTS` map holds the three variants. `paintAsciiGraph`
chooses between `LAYOUTS` and `MOBILE_LAYOUTS` based on an argument the
caller already knows (`state.mobile`).

### 4. Keep the tagline inside the bay's clear rows

After step 3 the graph fits inside the world, so `footTop = world.y +
world.h` is a real floor. The readout at `footTop + 0, 1, 2` and tagline at
`bay.y + bay.h - 1` continue to render without collision.

### 5. `check-copy.ts` adjusts automatically

The script reads `stationsFor(true).viewport.w - 4` to compute the mobile
text budget, so widening the viewport station raises the mobile budget from
32 to 44 chars. Existing `mobile:` arrays are all shorter than 32, so
nothing new gets flagged.

## Verification

- `npm run check` stays at 0 errors on 716 files.
- `npm run build` stays green; `scripts/check-copy.ts` prints `copy-fit: 3
  modes, all within desktop=50 mobile=44`.
- WebKit probes (Python playwright, `p.webkit.launch` + `p.devices["iPhone
  SE"]`, `iPhone 15 Pro`, `iPhone 14 Pro Max`) each report canvas width
  at >= 90% of viewport width, no `pageerror`, no failed resources.
- A visual read of each probe screenshot confirms: no black side bars, every
  CFG block fully visible, no text-on-box overlap, tagline row clear of the
  graph.
- The three segments (OVERVIEW / LIBRARY / METHOD) each render their variant
  cleanly on mobile; pressing `1`, `2`, `3` through agent-browser with
  `.touchscreen.tap` switches them without layout shift.

## Risks

- **Desktop regression.** The simplest layout swap gates only on
  `state.mobile`, so desktop CFG rendering stays on `LAYOUTS` and is
  untouched. Verified by re-reading one desktop screenshot after the
  change.
- **`asciiGraphCounts` drift.** The counter function reads the layout
  itself, so new mobile layouts must either match the block/edge counts of
  the desktop layouts (easiest) or `paintGraph` must switch to the mobile
  layout for the readout too. Easiest to keep counts equal across layouts
  so the readout stays consistent.
- **Reduced-motion compliance.** `paintAsciiGraph` draws arrows as static
  characters, so no new motion is introduced; existing `reduced` paths need
  no changes.

## Non-goals

- Changing when a viewport counts as mobile (the `width < 700` threshold
  stays; iPad continues to use desktop).
- Replacing the CFG graph on mobile with something other than ASCII.
- Rewriting dialog widths; the hardcoded `mobile ? 36` in `dialogRect` stays
  fine inside a 52-col grid (centred with 8-col margins each side).
- Redesigning the three mode taglines, which are the same length today and
  do not need to shrink for mobile.
