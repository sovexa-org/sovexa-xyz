# 003 — One timing scale, one caret period

- **Status**: DONE
- **Commit**: 09f16f2
- **Severity**: LOW
- **Category**: Cohesion & tokens
- **Estimated scope**: 3 files (`src/lib/timing.ts` new, `src/lib/terminal-paint.svelte.ts`, `src/lib/runtime.svelte.ts`), ~30 lines

## Problem

The terminal's motion timings are inline literals scattered across two files,
while only four durations are named:

```ts
// src/lib/terminal-paint.svelte.ts
206:  const reveal = Math.floor(text.length * Math.max(0, Math.min(1, (now - since) / 430)));
212:        : noise[(index * 7 + Math.floor(now / 65)) % noise.length],
555:  const caret = `${reduced || Math.floor(state.now / 800) % 2 ? ">" : "#"} SESSION ACTIVE`;
559:    const calls = 2 + (Math.floor(state.now / 4000) % 90);
798:  const logReveal = reduced ? Infinity : Math.floor((state.now - state.logAt) / 12);
820:  if (reduced || Math.floor(state.now / 650) % 2 === 0) {
958:  const reveal = reduced ? Infinity : Math.max(0, Math.floor((state.now - state.detailStart - 180) / 7));
1361:  const reveal = reduced ? rows.length : Math.min(rows.length, Math.ceil((state.now - state.dialogStart) / 34));
1462:  const progress = reduced ? 1 : Math.min(1, (state.now - state.dialogStart) / 230);
1465:    shown = Math.max(1, Math.floor(height * (1 - Math.min(1, (state.now - state.dialogClosing) / 180))));
```

```ts
// src/lib/runtime.svelte.ts
1082:    if (state.dialogClosing && now - state.dialogClosing > 180) {
```

Two carets on the same screen blink at different periods (800ms in the header,
650ms in the prompt), so the terminal has two cursor idioms. A retune of any
reveal means hunting literals instead of editing one scale.

## Target

A new module `src/lib/timing.ts`:

```ts
/** Shared motion timings for the terminal, in milliseconds.
 *
 * One scale so a reveal in the dock and a reveal in a dialog feel like the
 * same system, and so a retune is one edit rather than fifteen greps.
 * The 3D scene keeps its own per-second damping rates: they are a different
 * unit (per-frame frequencies), not members of this scale.
 */
export const TIMING = {
  /** Character churn inside a shimmering title. */
  SHIMMER_NOISE: 65,
  /** Full wipe of a shimmering title, independent of its length. */
  SHIMMER_REVEAL: 430,
  /** Blink period of a caret. One value for every caret on screen. */
  CARET_BLINK: 650,
  /** Fake call counter tick in the session header. */
  CALL_TICK: 4000,
  /** One character of the command log's type-out. */
  LOG_CHAR: 12,
  /** Delay before a detail body starts revealing after its dialog opens. */
  DETAIL_DELAY: 180,
  /** One row of a detail body reveal. */
  DETAIL_ROW: 7,
  /** One row of a list reveal. */
  LIST_ROW: 34,
  /** Dialog frame opening. */
  DIALOG_OPEN: 230,
  /** Dialog frame closing. */
  DIALOG_CLOSE: 180,
} as const;
```

Every site above uses `TIMING.<NAME>` instead of its literal. The header caret
changes from 800ms to `TIMING.CARET_BLINK` (650ms), the prompt's existing value,
so both carets share one period.

## Repo conventions to follow

- Constants live as module-level `const` in the file that uses them, with a
  JSDoc line, e.g. `const REVEAL_DURATION = 1050;`
  (`src/lib/runtime.svelte.ts:32`) and `const FRAME_MS = 85;`
  (`src/lib/signal.svelte.ts:17`). `timing.ts` follows the same shape, exported
  because two modules share it.
- Imports are grouped and sorted by the project's formatter; add
  `import { TIMING } from "./timing";` with the other local imports.

## Steps

1. Create `src/lib/timing.ts` with the block above.
2. In `terminal-paint.svelte.ts`, import `TIMING` and replace each literal:
   - line 206: `/ 430` → `/ TIMING.SHIMMER_REVEAL`
   - line 212: `/ 65` → `/ TIMING.SHIMMER_NOISE`
   - line 555: `/ 800` → `/ TIMING.CARET_BLINK`
   - line 559: `/ 4000` → `/ TIMING.CALL_TICK`
   - line 798: `/ 12` → `/ TIMING.LOG_CHAR`
   - line 820: `/ 650` → `/ TIMING.CARET_BLINK`
   - line 958: `- 180) / 7` → `- TIMING.DETAIL_DELAY) / TIMING.DETAIL_ROW`
   - line 1361: `/ 34` → `/ TIMING.LIST_ROW`
   - line 1462: `/ 230` → `/ TIMING.DIALOG_OPEN`
   - line 1465: `/ 180` → `/ TIMING.DIALOG_CLOSE`
3. In `runtime.svelte.ts`, import `TIMING` and replace line 1082's `> 180`
   with `> TIMING.DIALOG_CLOSE`.
4. Leave `REVEAL_DURATION`, `DURATION` (intro) and `FRAME_MS` (signal) where
   they are: they are already named and each belongs to one module.
5. `npm run check` then `npm run build`.

## Boundaries

- Do NOT move intro raster constants (`RASTER_START`, `RASTER_SPAN`) or the
  scene damping rates into the scale; they are a different unit/domain.
- Do NOT change any value except the header caret (800 → 650). Every other
  substitution must be exactly value-preserving.
- Do NOT restructure the paint functions.
- If a cited line no longer matches (drift), STOP and report.

## Verification

- **Mechanical**: `npm run check` → 0 errors; `npm run build` → green.
  Then `git diff` and confirm every changed expression is the same number as
  before except the 800 → 650 caret, e.g.
  `grep -n "TIMING\." src/lib/terminal-paint.svelte.ts src/lib/runtime.svelte.ts`.
- **Feel check**: `npm run dev`:
  - The header `>`/`#` caret and the prompt caret blink in step, at the same
    rate (650ms).
  - Dialog open/close, title shimmer, log type-out and list reveal all look
    exactly as before.
- **Done when**: `timing.ts` is the only place a terminal duration is written
  as a number, and no visual timing changed except the unified caret.
