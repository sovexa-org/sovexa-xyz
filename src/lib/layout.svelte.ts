/** Character grid for the current viewport. */
export interface ScreenLayout {
  cols: number;
  rows: number;
  mobile: boolean;
}

/** Short landscape phones have room for wider rows and fewer lines. */
export function resolveLayout(width: number, height: number): ScreenLayout {
  const mobile = width < 700 && width < height;
  return mobile
    ? { mobile, cols: 52, rows: 62 }
    : { mobile, cols: 84, rows: 46 };
}
