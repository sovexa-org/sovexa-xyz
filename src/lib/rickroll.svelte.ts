import { rickrollData, type RickrollVariant } from "./rickroll-data.svelte";

const DENSITY = " .,:;-=+*ox%#@MW";

/** Plays the packed ASCII rickroll loop independent of the CRT refresh rate.
 * Frames are nibble-packed, so decoding is deferred per variant and cached.
 *
 * Reactive (`$state`): `playing` and `currentFrame`, because the dialog paints
 * them and a transport control must repaint the moment it is pressed.
 *
 * Plain: `position` and `lastTime`. They advance every frame while playing and
 * nothing reads them reactively; the frame index derived from them is the only
 * observable.
 */
export class RickrollPlayer {
  playing = $state(false);
  currentFrame = $state(0);
  readonly duration: number;
  readonly frameCount = rickrollData.frameCount;
  private position = 0;
  private lastTime = 0;
  private readonly decoded = new Map<string, Uint8Array>();
  private readonly ends: number[];

  /** Precomputes frame boundaries from the reference durations.
   * @param reduced boolean whether motion should start paused
   */
  constructor(readonly reduced: boolean) {
    let total = 0;
    this.ends = rickrollData.durations.map((duration) => (total += duration));
    this.duration = total;
  }

  /** Starts playback from the first frame.
   * @param now number animation-frame timestamp
   * @returns void
   */
  open(now: number): void {
    this.playing = !this.reduced;
    this.position = 0;
    this.lastTime = now;
    this.currentFrame = 0;
  }

  /** Stops playback and resets the clock.
   * @returns void
   */
  close(): void {
    this.playing = false;
    this.position = 0;
    this.currentFrame = 0;
  }

  /** Advances the loop by the elapsed wall-clock time.
   * @param now number animation-frame timestamp
   * @returns number active frame index
   */
  tick(now: number): number {
    if (this.playing) {
      this.position =
        (this.position + Math.max(0, Math.min(200, now - this.lastTime))) % this.duration;
    }
    this.lastTime = now;
    const frame = Math.max(
      0,
      this.ends.findIndex((end) => this.position < end),
    );
    if (frame !== this.currentFrame) this.currentFrame = frame;
    return frame;
  }

  /** Toggles pause without losing the current position.
   * @param now number animation-frame timestamp
   * @returns boolean whether playback is now running
   */
  toggle(now: number): boolean {
    this.tick(now);
    this.playing = !this.playing;
    return this.playing;
  }

  /** Restarts playback from the first frame.
   * @param now number animation-frame timestamp
   * @returns void
   */
  replay(now: number): void {
    this.position = 0;
    this.currentFrame = 0;
    this.lastTime = now;
    this.playing = true;
  }

  /** Returns the decoded nibble payload for a variant.
   * @param variant "desktop" | "mobile" packed frame set
   * @returns RickrollVariant variant metadata with decoded bytes cached
   */
  variant(variant: "desktop" | "mobile"): RickrollVariant & { bytes: Uint8Array } {
    const source = rickrollData.variants[variant];
    let bytes = this.decoded.get(variant);
    if (!bytes) {
      const binary = atob(source.packed);
      bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      this.decoded.set(variant, bytes);
    }
    return { ...source, bytes };
  }

  /** Progress through the loop, used for the playback bar.
   * @returns number 0-1 position
   */
  get progress(): number {
    return this.duration ? this.position / this.duration : 0;
  }

  /** Density ramp character for a packed nibble value.
   * @param value number nibble 0-15
   * @returns string glyph for that density
   */
  static glyph(value: number): string {
    return DENSITY[value] ?? " ";
  }
}

export const rickroll = new RickrollPlayer(
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches,
);
