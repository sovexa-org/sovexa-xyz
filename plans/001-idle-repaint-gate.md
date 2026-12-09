# 001 — Idle repaint gate

- **Status**: DONE
- **Commit**: 09f16f2
- **Severity**: MEDIUM
- **Category**: Performance
- **Estimated scope**: 1 file (`src/lib/runtime.svelte.ts`), ~40 lines

## Problem

The terminal repaints 60 times a second for as long as the tab is visible,
even when nothing on screen is moving:

```ts
// src/lib/runtime.svelte.ts:1030-1046 — current
    const tick = (now: number): void => {
      this.frame = requestAnimationFrame(tick);
      if (document.hidden || !this.grid) {
        this.lastTime = now;
        return;
      }
      const delta = Math.min(0.15, (now - this.lastTime) / 1000 || 0.016);
      this.lastTime = now;
      this.state.now = now;
      this.state.delta = delta;
      this.state.zoom = this.view?.zoomPercent() ?? this.state.zoom;
      this.easePointer(delta);
      this.advance(now);
      this.paint();
    };
```

`paint()` rebuilds every region and rewrites every glyph cell each frame.
`GlyphMatrix` dedupes the texture upload, so the waste is the JS paint pass and
the compositor wakeups, not GPU uploads. On a marketing page whose only idle
motion is a caret blink and an 80-step emblem rotation, that is roughly 60
frames of work for 10 real visual changes a second. It drains laptop battery
for no perceivable benefit.

The 3D scene is out of scope: its spin is continuous by design and lives in a
separate Threlte loop.

## Target

Gate only the `paint()` call. `advance(now)` must keep running every frame, or
phase transitions (intro → ready, close → clear) would stall.

Idle-relevant truth (all measured in this repo):

- The header mark rotates in 80 steps over 8s → one visible step every **100ms**
  (`src/lib/emblem-mark.svelte.ts:3`, `src/lib/terminal-paint.svelte.ts:406`).
- Carets blink at 650ms and 800ms; the call counter ticks at 4000ms.
- Windowed animations and their lengths: intro phase (`phase !== "ready"`),
  title shimmer 430ms after `dialogStart`/`pageStart`, log type-out
  `log.length * 12`ms after `logAt`, detail reveal 180 + 7ms/row after
  `detailStart`, dialog open 230ms, dialog close 180ms, signal play, scan.

## Repo conventions to follow

- Timestamp-windowed animation off the shared `state.now` clock is the house
  pattern; the gate must read the same timestamps the painters read.
- Named durations already live as module constants, e.g.
  `const REVEAL_DURATION = 1050;` (`src/lib/runtime.svelte.ts:32`). Add any new
  constant beside it.
- Input handling already funnels through a few seams: `bindCanvas`
  pointer handlers, `setCommand`, `resize()`, and the hash/visibility listeners
  in `attach()` (`src/lib/runtime.svelte.ts:1008-1027`).

## Steps

1. In the `TerminalRuntime` class, add two private fields beside the frame
   bookkeeping:

   ```ts
   /** Set by any input that can change what is painted; cleared by a paint. */
   private dirty = true;
   /** Last 100ms cadence bucket painted while idle, for the stepped animations. */
   private lastIdleStep = -1;
   ```

2. Add a private method above `tick` (inside `start()` or as a class method):

   ```ts
   /** Whether this frame has anything new to show.
    *
    * Two classes of motion exist: windowed animations (intro, reveals,
    * shimmer, dialog open/close, the signal) which need every frame while
    * they run, and stepped ones (the 100ms emblem rotation step, carets at
    * 650ms, the call counter at 4s) which only change on their own cadence.
    * Input sets `dirty`. When none of these hold, the frame is identical to
    * the last one and painting it is pure waste.
    * @param now number current frame timestamp
    * @returns boolean true when the frame should be painted
    */
   private needsPaint(now: number): boolean {
     if (this.dirty) {
       this.dirty = false;
       return true;
     }
     const state = this.state;
     if (
       state.phase !== "ready" ||
       now - state.dialogStart < 230 ||
       (state.dialogClosing > 0 && now - state.dialogClosing < 180) ||
       now - state.logAt < state.log.length * 12 + 50 ||
       now - state.detailStart < 2200 ||
       now - state.pageStart < 430 ||
       this.signal.playing ||
       state.scanning
     ) {
       return true;
     }
     // Idle: the emblem steps every 100ms and is the fastest stepped change.
     // Carets (650/800ms) and the call counter (4s) land on this cadence too.
     const step = Math.floor(now / 100);
     if (step !== this.lastIdleStep) {
       this.lastIdleStep = step;
       return true;
     }
     return false;
   }
   ```

   Verify the field names against the file: `state.phase`, `state.logAt`,
   `state.detailStart`, `state.pageStart`, `state.scanning`,
   `this.signal.playing` are all read by painters today. If any name differs,
   use the file's real name (grep the painter for the timestamp).

3. In `tick`, replace `this.paint();` with:

   ```ts
   if (this.needsPaint(now)) this.paint();
   ```

4. Set `this.dirty = true;` at these seams (and nowhere else):
   - the pointer move / down handlers registered in `bindCanvas`
   - `setCommand`
   - `resize()`
   - the `hashchange` and `visibilitychange` listeners in `attach()`
   - the phase transition in `advance()` (the branch that clears a finished
     dialog or ends the intro) so the final frame of a windowed animation is
     painted even if the window arithmetic rounds one frame early.

5. `npm run check` then `npm run build`.

## Boundaries

- Do NOT gate `advance()` or `easePointer()`; only the `paint()` call.
- Do NOT touch `Scene.svelte` or any Threlte loop.
- Do NOT change any painted output, timing constant or glyph.
- If `state.phase`, `signal.playing` or another field in step 2 does not exist
  under that name, STOP and report rather than inventing one.

## Verification

- **Mechanical**: `npm run check` → 0 errors; `npm run build` → green.
- **Feel check**: `npm run dev`, open `http://127.0.0.1:5199/`:
  - The caret in the prompt still blinks (every 650ms), and the `>`/`#`
    session caret still flips, at the same rate as before.
  - The emblem in the header still rotates smoothly in 8s cycles; watch it
    for a full cycle at 100% zoom for stutter (there should be none, since
    its step is 100ms and the gate repaints exactly on each step).
  - Typing in the command line updates every character immediately.
  - Hovering controls flips the marker immediately.
  - Press `w`, press Escape: the dialog still opens and closes with the same
    smooth 230ms/180ms growth, no stutter.
  - Press `k` (signal): the dump still animates.
  - With DevTools Performance, record 5s idle: paint count should be about
    10/s instead of 60/s. Under `prefers-reduced-motion` (Rendering panel)
    the emblem is static, so idle paints should drop to roughly 2/s (caret
    cadence only).
- **Done when**: idle paint rate is ~10/s at normal motion, all stepped and
  windowed animations above are visually unchanged, and no frame is stale
  after any input.
