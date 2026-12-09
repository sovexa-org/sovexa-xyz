# 002 — Dialog close keeps its content and shrinks from where it is

- **Status**: DONE
- **Commit**: 09f16f2
- **Severity**: MEDIUM
- **Category**: Interruptibility (merges the reduced-motion nuance of the same seam)

- **Estimated scope**: 2 files (`src/lib/terminal-paint.svelte.ts`,
  `src/lib/runtime.svelte.ts`), ~15 lines

## Problem

Closing a dialog removes all of its content on the first frame and then
shrinks the now-empty box for 180ms:

```ts
// src/lib/terminal-paint.svelte.ts:1462-1467 — current
  const progress = reduced ? 1 : Math.min(1, (state.now - state.dialogStart) / 230);
  let shown = Math.max(1, Math.floor(height * progress));
  if (state.dialogClosing)
    shown = Math.max(1, Math.floor(height * (1 - Math.min(1, (state.now - state.dialogClosing) / 180))));
  grid.box(x, y + Math.floor((height - shown) / 2), width, shown, 1, 0);
  if (progress < 1 || state.dialogClosing) return;
```

Two defects in one seam:

1. The content vanishes while its frame is still on screen for 180ms. The eye
   reads "text teleported away, box lingered".
2. If Escape lands while the dialog is still opening (`progress < 1`), the
   closing branch recomputes from full `height`, so the box **jumps larger**
   before shrinking.

Reduced motion already closes instantly (`src/lib/runtime.svelte.ts:343-350`
clears the dialog when `this.reduced`), but opening is instant with no gentler
step: `progress = reduced ? 1 : …`. Reduced motion means fewer and gentler
animations, not zero: a 120ms content hold on open is the gentler option.

## Target

```ts
// src/lib/terminal-paint.svelte.ts:1462-1467 — target
  const progress = reduced ? 1 : Math.min(1, (state.now - state.dialogStart) / 230);
  let shown = Math.max(1, Math.floor(height * progress));
  if (state.dialogClosing) {
    // Shrink from the last painted opening extent, not from full height, so a
    // close that interrupts the open never jumps larger first.
    const closed = Math.min(1, (state.now - state.dialogClosing) / 180);
    shown = Math.max(1, Math.floor(state.dialogShown * (1 - closed)));
  } else {
    state.dialogShown = shown;
  }
  grid.box(x, y + Math.floor((height - shown) / 2), width, shown, 1, 0);
  if (progress < 1) return;
  // Under reduced motion hold the content 120ms so the instant box is not a
  // hard cut; no movement is added.
  if (reduced && state.now - state.dialogStart < 120) return;
```

Content stays painted during the close (the early return no longer fires on
`dialogClosing`), so the text rides the shrinking frame out.

## Repo conventions to follow

- `TerminalState` keeps its animation timestamps as plain fields with JSDoc,
  e.g. `dialogStart = 0;` and `dialogClosing = 0;`
  (`src/lib/terminal-paint.svelte.ts:59-60`). Add `dialogShown = 0;` beside
  them in the same style.
- The close is settled by `advance()` at
  `src/lib/runtime.svelte.ts:1082-1084` (`now - dialogClosing > 180`), which
  stays the single source of truth for when the dialog is gone; the painter
  must not clear it.

## Steps

1. In `TerminalState` (around `terminal-paint.svelte.ts:59`), add:

   ```ts
   /** Height in rows the opening frame last painted, so a close that
    * interrupts the open shrinks from there instead of from full height. */
   dialogShown = 0;
   ```

2. Replace `terminal-paint.svelte.ts:1462-1467` with the target block above.

3. In `runtime.svelte.ts`, reset the field when a dialog opens: in `open()`
   beside `this.state.dialogStart = performance.now();` (line 303) add
   `this.state.dialogShown = 0;`. (A close→open retarget then starts fresh.)

4. `npm run check` then `npm run build`.

## Boundaries

- Do NOT change the 230ms open or 180ms close durations.
- Do NOT change `advance()`'s 180ms clear, or clear the dialog from the painter.
- Do NOT add dimming or per-tone fading; the content simply stays.
- Do NOT touch the `reduced` close path in `close()` (it is already correct).

## Verification

- **Mechanical**: `npm run check` → 0 errors; `npm run build` → green.
- **Feel check**: `npm run dev` at `http://127.0.0.1:5199/`:
  - Press `w`, then Escape immediately (mid-open): the box must shrink from
    its current partial height, never jump larger first.
  - Press `w`, wait for it to settle, press Escape: the TEAM content stays
    legible while the frame closes, then disappears with it.
  - Spam `w`/Escape: no flicker of content before the frame.
  - Rendering panel → `prefers-reduced-motion: reduce`: opening `w` shows the
    box at once and the content 120ms later; Escape still closes instantly.
- **Done when**: no close shows an empty frame around nothing, no close
  ever starts larger than the last open frame, and reduced motion adds no
  movement.
