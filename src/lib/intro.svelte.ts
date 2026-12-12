import { ACCENT } from "./glyphs.svelte";
import { OWL, WORD, WORD_WIDTH, PROMPT } from "./banner";

const SKIP_DURATION = 130;
const COMMAND = PROMPT + "./sovexa --unicode";

/** Replayable shell startup driven by the same clock as the terminal. */
export class IntroSequence {
  readonly duration = 1850;
  private started: number | null = null;
  private skipAt: number | null = null;

  /** Restarts the sequence from its first frame. */
  reset(): void {
    this.started = null;
    this.skipAt = null;
  }

  get skipped(): boolean {
    return this.skipAt !== null;
  }

  /** Begins the closing fade. Ignored once already skipping.
   * @param now number animation-frame timestamp
   */
  skip(now: number): void {
    if (this.skipAt === null) this.skipAt = now;
  }

  /** Milliseconds since the sequence began, starting it on first call.
   * @param now number animation-frame timestamp
   * @returns number elapsed milliseconds
   */
  elapsed(now: number): number {
    if (this.started === null) this.started = now;
    return Math.max(0, now - this.started);
  }

  /** Milliseconds left before the terminal takes over.
   * @param now number animation-frame timestamp
   * @returns number remaining milliseconds
   */
  remaining(now: number): number {
    if (this.skipAt === null) return this.duration - this.elapsed(now);
    return Math.max(0, SKIP_DURATION - (now - this.skipAt));
  }

  draw(
    grid: {
      cols: number;
      rows: number;
      text: (x: number, y: number, text: string, tone?: number) => void;
    },
    now: number,
  ) {
    const elapsed = this.elapsed(now);
    const { cols, rows } = grid;
    const x = Math.floor((cols - WORD_WIDTH) / 2);
    const y = Math.floor((rows - OWL.length - WORD.length - 1) / 2) - 1;
    const typed = Math.min(COMMAND.length, PROMPT.length + Math.floor(elapsed / 25));
    grid.text(x, y - 3, COMMAND.slice(0, typed) + (typed < COMMAND.length ? "_" : ""), 1);

    // Unfold both wings from the center, then print the name a row at a time.
    const center = OWL[0].length / 2;
    const span = Math.min(center, Math.floor(Math.max(0, elapsed - 400) / 23));
    OWL.forEach((line, row) => {
      grid.text(Math.floor(cols / 2) - span, y + row, line.slice(center - span, center + span), ACCENT);
    });
    const wordY = y + OWL.length + 1;
    WORD.forEach((line, row) => {
      const end = Math.max(0, Math.floor((elapsed - 640 - row * 58) / 6));
      grid.text(x, wordY + row, line.slice(0, end), 1);
    });
    const logY = wordY + WORD.length + 2;
    if (elapsed > 1080) grid.text(x, logY, "[ok] Unicode block renderer", 2);
    if (elapsed > 1280) grid.text(x, logY + 1, "[ok] Cyber AI lab", 2);
    if (elapsed > 1480) grid.text(x, logY + 3, PROMPT + "_", ACCENT);
    const hint = "[ ENTER / ESC ] SKIP SEQUENCE";
    grid.text(Math.floor((cols - hint.length) / 2), rows - 3, hint, 2);
    return {
      id: "boot-skip", x: Math.floor((cols - hint.length) / 2), y: rows - 3,
      w: hint.length, h: 1, label: "Skip the introduction. Enter or Escape.",
    };
  }
}
