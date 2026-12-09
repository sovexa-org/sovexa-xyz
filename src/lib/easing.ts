/** Curves the paint layer applies to progress values before driving a shape.
 *
 * The site has no motion library and no CSS transitions - every animation is
 * painted into the glyph canvas from a 0..1 progress value derived from
 * `(now - stamp) / duration`. Multiplying that linear progress into a shape
 * (dialog height, reveal span, etc) makes the shape crawl at constant speed,
 * which reads as mechanical for a shape morph. Applying a curve here is the
 * canvas-equivalent of a CSS `ease-out`.
 *
 * The curves are centralised so the intro sequence and the dialog painter use
 * the one shared function instead of each file holding its own copy.
 */

/** Clamps progress into the [0, 1] interval the curves are defined on.
 * @param value number raw progress, may be any finite number
 * @returns number clamped progress in [0, 1]
 */
export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** Cubic ease-out: fast departure, slow arrival.
 *
 * Used for state changes that want to feel settled rather than mechanical -
 * a dialog frame growing into place, the raster front finishing a decode.
 * Visually equivalent to the CSS `cubic-bezier(0.2, 0, 0, 1)` recommended as
 * the strong-ease-out fallback when no spring is available.
 * @param value number progress in [0, 1]
 * @returns number eased progress
 */
export function easeOutCubic(value: number): number {
  const clamped = clamp01(value);
  return 1 - (1 - clamped) ** 3;
}

/** Smoothstep between two progress edges.
 *
 * Both edges receive a tangent of zero, so the eased progress enters and
 * leaves the [edge0, edge1] window without a jolt. The intro uses this to
 * fade the raster front in and out of the timeline.
 * @param edge0 number progress at which the result starts rising
 * @param edge1 number progress at which it reaches one
 * @param value number current progress
 * @returns number eased progress in [0, 1]
 */
export function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}
