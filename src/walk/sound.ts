/** Rain on the street and wet footsteps, synthesised with Web Audio so the
 * page ships no sound files. Starts on the ENTER click (a user gesture). */
export class StreetSound {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private master: GainNode | null = null;

  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);
    this.master = master;

    // Two seconds of pink-ish noise, reused by everything.
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.2;
    }
    this.noise = buffer;

    // Rain: a steady hiss, and a lower roll of drops on roofs and awnings.
    const bed = (freq: number, q: number, gain: number) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = freq;
      filter.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(filter).connect(g).connect(master);
      src.start(0, Math.random() * 2);
    };
    bed(5200, 0.4, 0.22);
    bed(900, 0.7, 0.18);

    // Occasional drips off the gutters.
    const drip = () => {
      if (!this.ctx) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(1400 + Math.random() * 900, t);
      osc.frequency.exponentialRampToValueAtTime(500, t + 0.06);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.05 + Math.random() * 0.05, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.random() * 2 - 1;
      osc.connect(g).connect(pan).connect(master);
      osc.start(t);
      osc.stop(t + 0.1);
      setTimeout(drip, 300 + Math.random() * 1600);
    };
    drip();
  }

  /** A wet footstep: a short splash of filtered noise. */
  step(): void {
    const ctx = this.ctx, noise = this.noise, master = this.master;
    if (!ctx || !noise || !master || ctx.state !== "running") return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1800 + Math.random() * 900;
    filter.Q.value = 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16 + Math.random() * 0.05);
    src.connect(filter).connect(g).connect(master);
    src.start(t, Math.random() * 1.5, 0.25);
  }

  suspend(): void {
    void this.ctx?.suspend();
  }
}
