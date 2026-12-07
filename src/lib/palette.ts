/** A phosphor palette: the emitted colour plus the two halation tints the
 * glass shader blends around it.
 */
export interface CrtPalette {
  rgb: [number, number, number];
  bleed: [number, number, number];
  haze: [number, number, number];
}
