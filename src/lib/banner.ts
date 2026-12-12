import { stationsFor } from "./stations";
import { EMBLEM_CELLS } from "./emblem";
import { LOCKUP_EMBLEM_ART, WORDMARK_ROWS_ART } from "./wordmark";

export const PROMPT = "sovexa@lab:~$ ";
export const WORD = WORDMARK_ROWS_ART;
export const WORD_WIDTH = WORD[0].length;

// Keep each half-block aligned with its neighbors. Only trim empty padding.
export const OWL = LOCKUP_EMBLEM_ART.filter(row => row.trim().length > 0);
const compactOwl = EMBLEM_CELLS.map(row => row.slice(2, -2));

export function headerBrand(mobile: boolean, cols: number) {
  const owl = mobile ? compactOwl : OWL;
  const offset = owl[0].length + (mobile ? 2 : 1);
  const width = offset + WORD_WIDTH;
  const station = stationsFor(mobile).status;
  const x = mobile ? Math.floor((cols - width) / 2) : station.x;
  return { owl, offset, width, x, top: station.y };
}
