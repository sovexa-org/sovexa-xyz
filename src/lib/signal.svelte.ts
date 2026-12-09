/** The hidden-string view: a hex dump that resolves into a message.
 *
 * This replaces the previous signal easter egg, which was a 40-frame ASCII loop of
 * a music video that had nothing to do with this lab. A reversing tool's own easter
 * egg is a string hidden in a binary, so this one is a hex dump scrolling over the
 * bytes of its own message while the ASCII gutter spells it out.
 *
 * Frames are generated rather than stored: the old view shipped ~50KB of packed art
 * for something that reads better as a computation.
 */

/** Rows of the dump. */
const HEIGHT = 14;
/** Bytes per row: eight, which is what fits beside an ASCII gutter in a dialog. */
const PER_ROW = 8;
/** Milliseconds each frame is held. */
const FRAME_MS = 85;
/** Frames before the message is fully revealed. */
const REVEAL_FRAMES = 26;

/** Every byte of the message plus its preamble, as the dump's own contents. */
const MESSAGE = "SOVEXA :: the binary is the only source of truth.";

/** The dumped region: the message followed by the zero padding a .rodata section
 * actually carries after a string.
 *
 * The old buffer was read with a modulo, so the message wrapped and repeated two
 * and a bit times inside the window - which reads as a corrupted dump rather than
 * as a string sitting in a section.
 *
 * @returns number[] exactly HEIGHT * PER_ROW bytes
 */
function payload(): number[] {
  const bytes = Array.from(MESSAGE, (character) => character.charCodeAt(0));
  const padding = Array.from({ length: HEIGHT * PER_ROW - bytes.length }, () => 0);
  return bytes.concat(padding);
}

/** Formats one row of a hex dump.
 * @param offset number byte offset the row starts at
 * @param bytes number[] the dump's contents
 * @param ascii boolean whether the gutter is resolved or masked
 * @returns string the row, offset and eight byte pairs wide
 */
function dumpRow(offset: number, bytes: number[], ascii: boolean): string {
  const address = offset.toString(16).toUpperCase().padStart(6, "0");
  const pairs: string[] = [];
  for (let index = 0; index < PER_ROW; index += 1) {
    const value = bytes[(offset + index) % bytes.length];
    pairs.push(value.toString(16).toUpperCase().padStart(2, "0"));
  }
  const gutter = ascii
    ? Array.from({ length: PER_ROW }, (_, index) => {
        const value = bytes[(offset + index) % bytes.length];
        return value >= 0x20 && value < 0x7f ? String.fromCharCode(value) : ".";
      }).join("")
    : ".".repeat(PER_ROW);
  return `${address}  ${pairs.join(" ")}  ${gutter}`;
}

/** Plays the hidden-string view.
 *
 * Reactive: `playing` and `currentFrame`, because the dialog paints them and a
 * transport control has to repaint the moment it is pressed.
 */
export class SignalPlayer {
  playing = $state(false);
  currentFrame = $state(0);
  /** Column width the dialog needs, fixed by the dump's own layout. */
  readonly width = 6 + 2 + PER_ROW * 3 + 2 + PER_ROW;
  /** Row count the dialog needs. */
  readonly height = HEIGHT;

  private startedAt = 0;
  private readonly bytes = payload();
  /** When true the dump is presented already resolved and never autoplays. */
  private still: boolean;

  /** Seeds the motion preference.
   * @param options {reduced} the reader's reduced-motion setting
   */
  constructor(options: { reduced: boolean }) {
    this.still = options.reduced;
  }

  /** Updates the reduced-motion preference live without reconstructing the player.
   * @param reduced boolean whether reduced motion is enabled
   * @returns void
   */
  setReduced(reduced: boolean): void {
    this.still = reduced;
    if (reduced && this.playing) {
      this.playing = false;
      this.currentFrame = this.frames - 1;
    }
  }

  /** Total frames in one pass: the reveal, then a hold on the finished dump. */
  private readonly frames = REVEAL_FRAMES + 16;

  /** Opens the view and starts it.
   * @param now number animation timestamp
   * @returns void
   */
  open(now: number): void {
    this.startedAt = now;
    // Reduced motion presents the finished state: the message is already resolved
    // and the transport still works, it just does not begin by itself.
    this.currentFrame = this.still ? this.frames - 1 : 0;
    this.playing = !this.still;
  }

  /** Stops playback and rewinds.
   * @returns void
   */
  close(): void {
    this.playing = false;
    this.currentFrame = 0;
  }

  /** Advances the frame clock.
   * @param now number animation timestamp
   * @returns void
   */
  tick(now: number): void {
    if (!this.playing) return;
    const elapsed = now - this.startedAt;
    const frame = Math.floor(elapsed / FRAME_MS);
    if (frame >= this.frames) {
      this.playing = false;
      this.currentFrame = this.frames - 1;
      return;
    }
    this.currentFrame = frame;
  }

  /** Toggles playback.
   *
   * Resuming from the final frame would set the clock so that the very next tick
   * crosses the end, so playback would stop again immediately and the control would
   * look dead. Once the reveal has finished, play means replay from the top.
   *
   * @param now number animation timestamp
   * @returns boolean whether it is now playing
   */
  toggle(now: number): boolean {
    if (this.playing) {
      this.playing = false;
      return false;
    }
    if (this.currentFrame >= this.frames - 1) {
      this.open(now);
      return true;
    }
    this.startedAt = now - this.currentFrame * FRAME_MS;
    this.playing = true;
    return true;
  }

  /** Restarts from the first frame.
   * @param now number animation timestamp
   * @returns void
   */
  replay(now: number): void {
    this.startedAt = now;
    this.currentFrame = 0;
    this.playing = true;
  }

  /** Progress through the reveal, 0-1.
   * @returns number progress
   */
  get progress(): number {
    return Math.min(1, this.currentFrame / (REVEAL_FRAMES - 1));
  }

  /** The rows to paint for the current frame.
   *
   * The dump scrolls as the reveal advances, so the message resolves out of motion
   * rather than fading in, and the gutter only opens once a row has settled.
   *
   * @returns string[] one string per row
   */
  rows(): string[] {
    // A still view is the finished state rather than a late frame, so it reads as
    // the answer and not as a dump that happened to stop somewhere.
    if (this.still) {
      return Array.from({ length: HEIGHT }, (_, row) => dumpRow(row * PER_ROW, this.bytes, true));
    }
    // The window never moves. Only the gutter resolves, one row at a time, which is
    // what makes it read as a string coming out of hex rather than as a scrolling
    // log whose rows change under the reader.
    const reveal = Math.min(this.currentFrame, REVEAL_FRAMES - 1);
    const visible = Math.round((reveal / (REVEAL_FRAMES - 1)) * HEIGHT);
    return Array.from({ length: HEIGHT }, (_, row) =>
      dumpRow(row * PER_ROW, this.bytes, row < visible),
    );
  }

  /** Maps a character to the tone it should be painted in.
   * @param character string glyph being painted
   * @returns number tone index
   */
  static tone(character: string): number {
    if (character === " ") return 7;
    if (character >= "0" && character <= "9") return 2;
    if (character >= "A" && character <= "F") return 1;
    return 3;
  }
}
