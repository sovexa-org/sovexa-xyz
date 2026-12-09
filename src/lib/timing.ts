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
  /** Idle stepped animation cadence (emblem rotation step). */
  EMBLEM_STEP: 100,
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
  /** Reduced-motion content hold inside an instant dialog frame. */
  REDUCED_DIALOG_HOLD: 120,
  /** Radial terminal reveal after the intro lockup finishes. */
  REVEAL_DURATION: 1050,
  /** Visual field sweep duration. */
  SCAN_DURATION: 3000,
} as const;
