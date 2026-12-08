/** Ambient terminal hum: detuned sine stack, filtered noise and a slow LFO.
 * Mirrors the reference's four-oscillator drone plus tape-style noise bed.
 *
 * Reactive (`$state`): `active`. It is the audible on/off state a transport
 * control or a probe may want to observe directly.
 *
 * Plain: the `AudioContext` and every Web Audio node. Those are live host
 * handles with internal engine state; deep-proxying them would both cost real
 * work on every node property access and risk breaking the audio graph's
 * identity checks. They are owned privately and only ever called through.
 */
export class AmbientAudio {
  active = $state(false);
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private readonly nodes: AudioScheduledSourceNode[] = [];

  /** Starts or stops the drone, creating the graph on first use.
   * @returns boolean whether the drone is now audible
   */
  async toggle(): Promise<boolean> {
    if (!this.context) {
      const Ctor = window.AudioContext;
      if (!Ctor) throw new Error("Audio unavailable");
      this.context = new Ctor();
      const context = this.context;
      this.master = context.createGain();
      this.master.gain.value = 0;
      this.master.connect(context.destination);
      const lowpass = context.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 680;
      lowpass.Q.value = 0.3;
      lowpass.connect(this.master);
      const voices: Array<[number, number, number]> = [
        [55, 0.05, -7],
        [82.4069, 0.025, 4],
        [110, 0.018, 7],
        [164.8138, 0.009, -4],
      ];
      for (const [frequency, level, detune] of voices) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = "sine";
        oscillator.frequency.value = frequency;
        oscillator.detune.value = detune;
        gain.gain.value = level;
        oscillator.connect(gain);
        gain.connect(lowpass);
        oscillator.start();
        this.nodes.push(oscillator);
      }
      const noise = context.createBuffer(1, context.sampleRate * 4, context.sampleRate);
      const channel = noise.getChannelData(0);
      let previous = 0;
      for (let index = 0; index < channel.length; index += 1) {
        const white = Math.random() * 2 - 1;
        previous = (previous + 0.02 * white) / 1.02;
        channel[index] = previous * 3.5;
      }
      const source = context.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      this.noiseFilter = context.createBiquadFilter();
      this.noiseFilter.type = "bandpass";
      this.noiseFilter.frequency.value = 1600;
      this.noiseFilter.Q.value = 0.5;
      const noiseGain = context.createGain();
      noiseGain.gain.value = 0.027;
      source.connect(this.noiseFilter);
      this.noiseFilter.connect(noiseGain);
      noiseGain.connect(this.master);
      source.start();
      this.nodes.push(source);
      const lfo = context.createOscillator();
      const lfoDepth = context.createGain();
      lfo.frequency.value = 0.085;
      lfoDepth.gain.value = 200;
      lfo.connect(lfoDepth);
      lfoDepth.connect(lowpass.frequency);
      lfo.start();
      this.nodes.push(lfo);
    }
    await this.context.resume();
    this.active = !this.active;
    this.master?.gain.cancelScheduledValues(this.context.currentTime);
    this.master?.gain.setTargetAtTime(this.active ? 0.7 : 0, this.context.currentTime, 0.35);
    return this.active;
  }

  /** Silences the drone while the page is hidden, without changing `active`.
   *
   * The reference suspends the context rather than the graph, so returning to
   * the tab resumes the same oscillators mid-cycle instead of restarting the
   * noise buffer from its beginning.
   *
   * @returns void
   */
  suspend(): void {
    if (!this.context || !this.active) return;
    void this.context.suspend();
  }

  /** Restores the drone after the page becomes visible again.
   *
   * Guarded on `active` so a tab that was hidden while muted does not start
   * making noise on return. The resume promise is swallowed for the same
   * reason the reference catches it: a browser that revoked autoplay grants
   * rejects here, and that must not surface as an unhandled rejection.
   *
   * @returns void
   */
  resume(): void {
    if (!this.context || !this.active) return;
    void this.context.resume().catch(() => undefined);
  }

  /** Emits a short blip for a discrete terminal interaction.
   * @param kind "tap" | "scan" flavour of the click
   * @returns void
   */
  tick(kind: "tap" | "scan" = "tap"): void {
    if (!this.active || !this.context || !this.master) return;
    const context = this.context;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(kind === "scan" ? 220 : 560, context.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(
      kind === "scan" ? 880 : 360,
      context.currentTime + 0.12,
    );
    gain.gain.setValueAtTime(0.009, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(1e-4, context.currentTime + 0.13);
    oscillator.connect(gain);
    gain.connect(this.master);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.15);
  }

  /** Releases the audio graph. Safe to call more than once.
   * @returns void
   */
  dispose(): void {
    for (const node of this.nodes) {
      if ("stop" in node) {
        try {
          node.stop();
        } catch {
          // A node already stopped throws on a second stop call.
        }
      }
    }
    this.nodes.length = 0;
    this.master = null;
    this.noiseFilter = null;
    this.active = false;
    const context = this.context;
    this.context = null;
    if (context) void context.close();
  }
}
