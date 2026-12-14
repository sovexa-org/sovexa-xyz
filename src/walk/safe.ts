/** Recovery from a lost graphics context.
 *
 * A driver can reject a shader or reset the GPU (a long draw, a failed
 * draw-time recompile on ANGLE's Direct3D backend), and WebGL then loses the
 * context: every later draw is a no-op and the page stays black. Rather than
 * leave it there, the walk reloads one step safer, remembering the step for
 * the tab's session:
 *
 *   0  everything
 *   1  no runtime light transport (gpt.ts, WebGPU): the flat sky fill instead
 *   2  also the low tier and none of the custom air effects (contact, mist,
 *      halos)
 *
 * `?safe=0|1|2` pins a level (and `?gi=0` means at least 1), for checking a
 * driver by hand. The stage a loss happened in is logged, so a console paste
 * says which system the driver refused.
 */
const KEY = "walk-safe";
const MAX = 2;

function pinned(): number | null {
  const q = new URLSearchParams(location.search);
  const s = q.get("safe");
  if (s !== null && /^[0-2]$/.test(s)) return Number(s);
  if (q.get("gi") === "0") return 1;
  return null;
}

function stored(): number {
  try {
    const v = Number(sessionStorage.getItem(KEY));
    return Number.isInteger(v) && v >= 0 && v <= MAX ? v : 0;
  } catch {
    return 0;
  }
}

/** The safety level this page load runs at. */
export const safeLevel: number = pinned() ?? stored();

/** Whether the runtime light transport (gpt.ts) may run: on unless the page
 * runs at safe level 1 or above (after a lost context, or `?gi=0`). It also
 * needs WebGPU; a browser without it keeps the flat fill. The tracer's own
 * WebGPU device is separate from this WebGL context: if that device is
 * lost, the tracer stops by itself and nothing here reloads.
 */
export const giEnabled: boolean = safeLevel < 1;

/** On a lost context, log the stage and reload one level safer (once per
 * level; at the last level the page stays as it is). */
export function watchContext(canvas: HTMLCanvasElement, stage: () => string, signal?: AbortSignal): void {
  canvas.addEventListener(
    "webglcontextlost",
    (e) => {
      e.preventDefault();
      const next = Math.min(safeLevel + 1, MAX);
      console.warn(`walk: graphics context lost during ${stage()} at safe level ${safeLevel}`);
      if (pinned() !== null || next === safeLevel) return;
      try {
        sessionStorage.setItem(KEY, String(next));
      } catch {
        return;
      }
      console.warn(`walk: reloading at safe level ${next}`);
      setTimeout(() => location.reload(), 250);
    },
    { once: true, signal },
  );
}
