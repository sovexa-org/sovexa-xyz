/** The street's soundscape, synthesised with Web Audio so the page ships no
 * sound files. Starts on the ENTER click / pointer lock (a user gesture).
 *
 * Layers (all procedural):
 *  - rain: a stereo broadband hiss, a low roll, and individual drop ticks;
 *    heavier drumming on the awnings, which swells as the walker steps under
 *    one; eaves and awning edges dripping into puddles at fixed points, each
 *    with its own pitch and rhythm; gutters trickling along both walls;
 *  - city bed: distant traffic rumble with slow swells, an occasional train on
 *    a far line (doppler on its inverter whine, joint clacks) with a level
 *    crossing bell, fluorescent/vending-machine hum that is louder near the
 *    machines, and muffled formant "voices" from TVs behind windows;
 *  - wet footsteps: low thud, sole noise, splash and flung droplets.
 *
 * Usage:
 *   const sound = new StreetSound();        // or new StreetSound({ hum: [[x, z], ...] })
 *   sound.start();                           // from a user gesture; also resumes
 *   player.onStep = (water) => sound.step(water);
 *   sound.update(player.x, player.z, player.yaw); // EVERY FRAME, walker pose
 *   sound.suspend();                         // fades out, then suspends
 *
 * `update()` must be called each frame with the walker's position and yaw
 * (the same yaw the player uses: 0 looks down -z, increasing turns left). It
 * only stores the pose; the audio graph follows it on its own ~25 Hz clock,
 * so it is cheap to call before `start()` and while suspended.
 */
import { LOTS, START } from "./layout";

export type SoundSource = readonly [x: number, z: number];

export interface StreetSoundOptions {
  /** Points that hum (vending machines, light boxes). Default: the vending lots. */
  hum?: SoundSource[];
  traffic?: number;
  mains?: 50 | 60;
  train?: boolean;
  facadeDistance?: number;
  footing?: "stone" | "asphalt" | "earth";
}

/** Master level before the limiter; kept modest. */
const LEVEL = 0.42;
/** Scheduler period and lookahead, seconds. */
const TICK = 0.04;
const AHEAD = 0.14;
const SPEED_OF_SOUND = 343;

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
/** Next arrival of a Poisson stream at `rate` events per second. */
const arrival = (rate: number) => -Math.log(1 - Math.random()) / Math.max(rate, 1e-3);

/** Fraction of an awning over the pavement at (side, z): shops have canopies,
 * houses only shallow eaves, and past the ends of the street there is none. */
function canopy(side: number, z: number): number {
  for (const lot of LOTS) {
    if (lot.side === side && z <= lot.from && z >= lot.to) return lot.kind === "residential" ? 0.35 : 1;
  }
  return 0;
}

function defaultHum(): SoundSource[] {
  const out: SoundSource[] = [];
  for (const lot of LOTS) {
    if (lot.kind !== "vending") continue;
    const mid = (lot.from + lot.to) / 2;
    out.push([lot.side * 2.45, mid + 0.85], [lot.side * 2.45, mid - 0.85]);
  }
  return out;
}

interface DripPoint {
  x: number;
  z: number;
  period: number;
  next: number;
  buffer: number;
  gain: number;
}

interface HumVoice {
  x: number;
  z: number;
  gain: GainNode;
  pan: StereoPannerNode;
}

interface Train {
  t0: number;
  end: number;
  x0: number;
  dir: number;
  speed: number;
  length: number;
  track: number;
  nextClack: number;
  bell: { x: number; from: number; to: number; next: number; strike: number } | null;
}

interface SideBus {
  gain: GainNode;
  pan: StereoPannerNode;
  next: number;
  level: number;
}

export class StreetSound {
  private started = false;
  private muted = false;
  private intensity = 1;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private white: AudioBuffer | null = null;
  private brown: AudioBuffer | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;

  // Walker pose, written by update().
  private x = START.x;
  private z = START.z;
  private yaw = START.yaw;
  private shelterOverride: number | null = null;
  private stepSide = 1;

  // Pre-rendered one-shots.
  private ticks: AudioBuffer[] = [];
  private drums: AudioBuffer[] = [];
  private plops: AudioBuffer[] = [];
  private bubbles: AudioBuffer[] = [];
  private clack: AudioBuffer | null = null;
  private bells: AudioBuffer[] = [];

  // Rain.
  private rainBus: GainNode | null = null;
  private hiss: GainNode | null = null;
  private tickPans: StereoPannerNode[] = [];
  private nextTick = 0;
  private drumSides: SideBus[] = [];
  private gutterSides: SideBus[] = [];
  private drips: DripPoint[] = [];

  // City.
  private cityBus: GainNode | null = null;
  private traffic: GainNode | null = null;
  private tyres: GainNode | null = null;
  private trafficPan: StereoPannerNode | null = null;
  private nextSwell = 0;
  private humSources: SoundSource[];
  private humBank: GainNode | null = null;
  private humVoices: HumVoice[] = [];
  private nextVoice = 0;
  private trainIn: GainNode | null = null;
  private trainLow: BiquadFilterNode | null = null;
  private trainPan: StereoPannerNode | null = null;
  private whine: OscillatorNode[] = [];
  private bellBus: GainNode | null = null;
  private train: Train | null = null;
  private nextTrain = 0;

  constructor(private readonly options: StreetSoundOptions = {}) {
    this.humSources = options.hum ?? defaultHum();
  }

  /** Rain only. Zero leaves the city and footsteps audible. */
  setWeather(intensity: number): void {
    this.intensity = intensity;
    if (this.ctx && this.rainBus) {
      this.rainBus.gain.setTargetAtTime(intensity, this.ctx.currentTime, 0.08);
    }
  }

  /** Muting before entry defers graph creation until the first unmute. */
  setMuted(muted: boolean): void {
    if (muted === this.muted) return;
    this.muted = muted;
    if (!this.started) return;
    if (muted) this.fadeOut();
    else this.start();
  }

  /** Create (first call) or resume the audio graph, fading in. Call from a
   * user gesture. */
  start(): void {
    this.started = true;
    if (this.muted) return;
    if (this.fadeTimer) {
      clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    if (this.ctx) {
      const ctx = this.ctx;
      void ctx.resume().then(() => {
        if (this.ctx === ctx && this.started && !this.muted) this.fade(LEVEL, 0.25);
      });
      this.startScheduler();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -16;
    limiter.knee.value = 10;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.25;
    limiter.connect(ctx.destination);
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(limiter);
    this.master = master;

    this.makeBuffers(ctx);
    this.buildRain(ctx, master);
    this.buildCity(ctx, master);

    const now = ctx.currentTime;
    this.nextTick = now;
    this.nextSwell = now;
    this.nextVoice = now + rand(6, 14);
    this.nextTrain = now + rand(25, 50);

    this.startScheduler();
    this.fade(LEVEL, 0.8);
  }

  private startScheduler(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.schedule(), TICK * 1000);
    this.schedule();
  }

  /** Walker pose, every frame: position in metres, yaw in radians as the
   * player stores it. `shelter` (0..1) optionally overrides how much awning is
   * overhead; by default it is worked out from the shop fronts in layout.ts. */
  update(x: number, z: number, yaw: number, shelter?: number): void {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.shelterOverride = shelter ?? null;
  }

  /** Replace the points that hum, [x, z] in metres. */
  setHumSources(sources: SoundSource[]): void {
    this.humSources = sources;
    if (this.ctx && this.humBank && this.cityBus) this.buildHum(this.ctx, this.humBank, this.cityBus);
  }

  /** A wet footstep: thud, sole, splash and a few flung droplets. `puddle`
   * (0..1) makes it splashier. Each call varies. */
  step(puddle = 0): void {
    const ctx = this.ctx, white = this.white, master = this.master;
    if (this.muted || !this.started || !ctx || !white || !master || ctx.state !== "running") return;
    const t = ctx.currentTime + 0.005;
    const v = rand(0.8, 1.1);
    const damp = this.options.footing ? Math.min(1, this.intensity) : 1;
    const wet = clamp(damp * (1 - 0.45 * this.shelterHere()) + 0.9 * puddle, 0, 1.9);
    this.stepSide = -this.stepSide;
    const pan = ctx.createStereoPanner();
    pan.pan.value = this.stepSide * rand(0.03, 0.09);
    pan.connect(master);

    // Heel thud.
    const thud = ctx.createOscillator();
    thud.type = "sine";
    thud.frequency.setValueAtTime(rand(80, 105), t);
    thud.frequency.exponentialRampToValueAtTime(42, t + 0.09);
    const tg = ctx.createGain();
    this.envelope(tg.gain, t, 0.004, 0.11, 0.22 * v);
    thud.connect(tg).connect(pan);
    thud.start(t);
    thud.stop(t + 0.15);

    const tone = this.options.footing === "stone" ? 1.55 : this.options.footing === "earth" ? 0.68 : 1;
    this.noiseHit(white, t, 0.002, 0.07, 0.16 * v, "lowpass", rand(700, 1100) * tone, 0.7, pan);
    if (!wet) return;
    // Splash, slightly after the heel, longer when wetter.
    this.noiseHit(white, t + rand(0.008, 0.02), 0.012, rand(0.12, 0.2) * (0.7 + 0.3 * wet),
      0.1 * v * wet, "bandpass", rand(1700, 3200), rand(0.6, 1.1), pan);
    // Sole peeling off: a short squelch.
    this.noiseHit(white, t + rand(0.13, 0.19), 0.006, 0.04, 0.035 * v * wet, "highpass", rand(2500, 4000), 0.8, pan);
    // Flung droplets.
    const drops = Math.round(rand(1, 3 + 2 * wet));
    for (let i = 0; i < drops; i++) {
      this.oneShot(pick(this.bubbles), t + rand(0.04, 0.26), rand(0.015, 0.045) * wet, pan, rand(0.9, 1.4));
    }
  }

  /** Fade out, then suspend the context. `start()` resumes. */
  suspend(): void {
    this.started = false;
    this.fadeOut();
  }

  private fadeOut(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    const ctx = this.ctx;
    if (!ctx) return;
    this.fade(0, 0.05);
    if (this.fadeTimer) clearTimeout(this.fadeTimer);
    this.fadeTimer = setTimeout(() => {
      this.fadeTimer = null;
      void ctx.suspend();
    }, 250);
  }

  /** Stop everything and release the audio context. */
  dispose(): void {
    this.started = false;
    if (this.timer) clearInterval(this.timer);
    if (this.fadeTimer) clearTimeout(this.fadeTimer);
    this.timer = this.fadeTimer = null;
    void this.ctx?.close();
    this.ctx = null;
    this.master = null;
  }

  // ---------------------------------------------------------------- graph

  private fade(level: number, tau: number): void {
    const ctx = this.ctx, master = this.master;
    if (!ctx || !master) return;
    const g = master.gain, t = ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.setTargetAtTime(level, t, tau);
  }

  /** A looping noise source through a filter into `dest`, optionally with a
   * slow LFO wobbling the filter frequency. */
  private bed(
    buffer: AudioBuffer, dest: AudioNode, type: BiquadFilterType, freq: number, q: number, gain: number,
    lfo?: { rate: number; depth: number },
  ): GainNode {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(dest);
    if (lfo) {
      const osc = ctx.createOscillator();
      osc.frequency.value = lfo.rate;
      const depth = ctx.createGain();
      depth.gain.value = lfo.depth;
      osc.connect(depth).connect(filter.frequency);
      osc.start();
    }
    src.start(0, Math.random() * buffer.duration);
    return g;
  }

  private buildRain(ctx: AudioContext, master: GainNode): void {
    const white = this.white!, brown = this.brown!;
    const rain = ctx.createGain();
    rain.gain.value = this.intensity;
    rain.connect(master);
    this.rainBus = rain;

    // Broadband hiss, decorrelated left and right for width.
    const hiss = ctx.createGain();
    hiss.connect(rain);
    this.hiss = hiss;
    for (const side of [-0.7, 0.7]) {
      const p = ctx.createStereoPanner();
      p.pan.value = side;
      p.connect(hiss);
      this.bed(white, p, "highpass", 1800, 0.5, 0.075);
      this.bed(white, p, "bandpass", 6500, 0.35, 0.05, { rate: rand(0.05, 0.09), depth: 900 });
    }
    // Low roll of rain on roofs further off.
    this.bed(white, hiss, "bandpass", 850, 0.6, 0.06, { rate: 0.07, depth: 150 });
    this.bed(brown, hiss, "lowpass", 400, 0.5, 0.05);

    // A small bank of panners for the individual drop ticks.
    this.tickPans = [-0.85, -0.45, -0.15, 0.15, 0.45, 0.85].map((v) => {
      const p = ctx.createStereoPanner();
      p.pan.value = v;
      p.connect(rain);
      return p;
    });

    const side = (bedFn: (dest: AudioNode) => void): SideBus => {
      const pan = ctx.createStereoPanner();
      pan.connect(rain);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(pan);
      bedFn(gain);
      return { gain, pan, next: 0, level: 0 };
    };
    // Awning drumming: a dense mid-band bed plus fat, low drop hits.
    this.drumSides = [-1, 1].map(() => side((g) => {
      this.bed(white, g, "bandpass", rand(800, 1000), 0.8, 0.09, { rate: rand(0.1, 0.2), depth: 120 });
      this.bed(brown, g, "bandpass", 260, 1.2, 0.18);
    }));
    // Gutters: narrow, wandering resonances like running water.
    this.gutterSides = [-1, 1].map(() => side((g) => {
      this.bed(white, g, "bandpass", 2400, 3, 0.07, { rate: rand(0.2, 0.4), depth: 700 });
      this.bed(white, g, "bandpass", 1150, 4, 0.06, { rate: rand(0.5, 0.9), depth: 260 });
      this.bed(brown, g, "bandpass", 420, 2, 0.12, { rate: rand(0.3, 0.5), depth: 90 });
    }));

    // Fixed drip points along the awning edges and eaves.
    this.drips = [];
    for (const s of [-1, 1]) {
      for (let z = 13; z > -46; z -= rand(0.9, 2.4)) {
        const cover = this.options.facadeDistance ? 0 : canopy(s, z);
        this.drips.push({
          x: s * (this.options.facadeDistance ?? (cover >= 1 ? rand(2.0, 2.2) : rand(2.75, 2.95))),
          z,
          period: rand(0.35, 2.4),
          next: 0,
          buffer: Math.floor(Math.random() * this.plops.length),
          gain: rand(0.4, 1),
        });
      }
    }
  }

  private buildCity(ctx: AudioContext, master: GainNode): void {
    const white = this.white!, brown = this.brown!;
    const city = ctx.createGain();
    city.connect(master);
    this.cityBus = city;

    // Traffic: deep rumble and wet tyre hiss, from the open end of the street.
    const tpan = ctx.createStereoPanner();
    const road = ctx.createGain();
    road.gain.value = this.options.traffic ?? 1;
    tpan.connect(road);
    road.connect(city);
    this.trafficPan = tpan;
    const traffic = ctx.createGain();
    traffic.gain.value = 0.8;
    traffic.connect(tpan);
    this.traffic = traffic;
    this.bed(brown, traffic, "lowpass", 150, 0.7, 0.55);
    this.bed(brown, traffic, "bandpass", 75, 1.5, 0.35, { rate: 0.03, depth: 15 });
    const tyres = ctx.createGain();
    tyres.gain.value = 0.6;
    tyres.connect(tpan);
    this.tyres = tyres;
    this.bed(white, tyres, "bandpass", 1100, 0.8, 0.018, { rate: 0.04, depth: 300 });

    // Hum: 50 Hz mains in Tokyo, so 100 Hz and harmonics, plus ballast buzz.
    const bank = ctx.createGain();
    this.humBank = bank;
    for (const [f, a] of [[100, 0.02], [200, 0.011], [300, 0.006], [500, 0.0025], [120.3, 0.004]] as const) {
      const osc = ctx.createOscillator();
      osc.frequency.value = f * (this.options.mains ?? 50) / 50;
      const g = ctx.createGain();
      g.gain.value = a;
      osc.connect(g).connect(bank);
      osc.start();
    }
    const buzz = ctx.createOscillator();
    buzz.type = "sawtooth";
    buzz.frequency.value = 100;
    const buzzBand = ctx.createBiquadFilter();
    buzzBand.type = "bandpass";
    buzzBand.frequency.value = 3200;
    buzzBand.Q.value = 2;
    const buzzGain = ctx.createGain();
    buzzGain.gain.value = 0.006;
    buzz.connect(buzzBand).connect(buzzGain).connect(bank);
    buzz.start();
    const floor = ctx.createGain();
    floor.gain.value = 0.12;
    bank.connect(floor).connect(city);
    this.buildHum(ctx, bank, city);

    // A train on a far line: rumble, rattle, inverter whine and joint clacks.
    const pan = ctx.createStereoPanner();
    pan.connect(city);
    this.trainPan = pan;
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 600;
    low.connect(pan);
    this.trainLow = low;
    const tin = ctx.createGain();
    tin.gain.value = 0;
    tin.connect(low);
    this.trainIn = tin;
    this.bed(brown, tin, "bandpass", 70, 0.9, 1.4);
    this.bed(white, tin, "bandpass", 420, 1.2, 0.3, { rate: 3.1, depth: 60 });
    this.whine = [];
    for (const [f, a] of [[880, 0.02], [1320, 0.012]] as const) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = f;
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = f;
      band.Q.value = 6;
      const g = ctx.createGain();
      g.gain.value = a;
      osc.connect(band).connect(g).connect(tin);
      osc.start();
      this.whine.push(osc);
    }

    // Crossing bell, heard through a lot of air.
    const bellLow = ctx.createBiquadFilter();
    bellLow.type = "lowpass";
    bellLow.frequency.value = 2600;
    bellLow.connect(city);
    const bell = ctx.createGain();
    bell.connect(bellLow);
    this.bellBus = bell;
  }

  private buildHum(ctx: AudioContext, bank: GainNode, city: GainNode): void {
    for (const v of this.humVoices) {
      bank.disconnect(v.gain);
      v.pan.disconnect();
    }
    this.humVoices = this.humSources.map(([x, z]) => {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      bank.connect(gain).connect(pan).connect(city);
      return { x, z, gain, pan };
    });
  }

  // ------------------------------------------------------------ buffers

  private makeBuffers(ctx: AudioContext): void {
    const sr = ctx.sampleRate;
    const render = (seconds: number, fill: (d: Float32Array) => void, peak = 1) => {
      const buffer = ctx.createBuffer(1, Math.ceil(sr * seconds), sr);
      const d = buffer.getChannelData(0);
      fill(d);
      let max = 1e-9;
      for (let i = 0; i < d.length; i++) max = Math.max(max, Math.abs(d[i]));
      const fadeN = Math.min(d.length, Math.floor(sr * 0.004));
      for (let i = 0; i < d.length; i++) {
        const tail = d.length - i;
        d[i] = (d[i] / max) * peak * (tail < fadeN ? tail / fadeN : 1);
      }
      return buffer;
    };
    /** Two-pole resonator excited by a decaying noise burst, added into d. */
    const resonate = (d: Float32Array, freq: number, bw: number, burst: number, amp = 1) => {
      const r = Math.exp((-Math.PI * bw) / sr), c = 2 * r * Math.cos((2 * Math.PI * freq) / sr), r2 = r * r;
      let y1 = 0, y2 = 0;
      for (let i = 0; i < d.length; i++) {
        const x = (Math.random() * 2 - 1) * Math.exp(-i / (burst * sr)) * amp;
        const y = x + c * y1 - r2 * y2;
        d[i] += y * (1 - r);
        y2 = y1;
        y1 = y;
      }
    };
    /** A water bubble: a sine whose pitch rises as it decays, after a tick. */
    const bubble = (d: Float32Array, f0: number, rise: number, decay: number) => {
      let phase = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        phase += (2 * Math.PI * f0 * (1 + rise * (1 - Math.exp(-t / 0.02)))) / sr;
        d[i] += Math.sin(phase) * Math.exp(-t / decay) * Math.min(1, t / 0.0008);
        if (t < 0.002) d[i] += (Math.random() * 2 - 1) * 0.4 * (1 - t / 0.002);
      }
    };

    // Brief, bright drop ticks on asphalt and puddles.
    this.ticks = Array.from({ length: 24 }, () => render(0.03, (d) =>
      resonate(d, rand(2200, 7500), rand(700, 2200), rand(0.0006, 0.002))));
    // Fatter drops on canvas and tin awnings.
    this.drums = Array.from({ length: 24 }, () => render(0.09, (d) => {
      resonate(d, rand(220, 1300), rand(120, 450), rand(0.002, 0.005));
      resonate(d, rand(2000, 4000), 1500, 0.0008, 0.5);
    }));
    // Drips landing in standing water.
    this.plops = Array.from({ length: 14 }, () => render(0.16, (d) =>
      bubble(d, rand(450, 1100), rand(0.6, 1.4), rand(0.02, 0.04))));
    // Tiny gutter / splash bubbles.
    this.bubbles = Array.from({ length: 14 }, () => render(0.05, (d) =>
      bubble(d, rand(1300, 3200), rand(0.3, 0.9), rand(0.006, 0.012))));
    // A rail joint: a dull clank.
    this.clack = render(0.25, (d) => {
      resonate(d, 160, 60, 0.004);
      resonate(d, 780, 200, 0.002, 0.6);
    });
    // Crossing bell strikes, two alternating pitches, inharmonic partials.
    this.bells = [760, 680].map((f) => render(1.1, (d) => {
      const parts = [[1, 1, 0.45], [2.76, 0.45, 0.22], [5.4, 0.22, 0.1], [8.93, 0.1, 0.05]] as const;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        let s = 0;
        for (const [ratio, amp, decay] of parts) s += amp * Math.sin(2 * Math.PI * f * ratio * t) * Math.exp(-t / decay);
        d[i] = s * Math.min(1, t / 0.001);
      }
    }, 0.9));

    // Shared noise, white and brown (for rumbles), rendered with a lead-in
    // that the loop's last 50 ms cross-fade into, so the seam is continuous.
    const len = sr * 4, seam = Math.floor(sr * 0.05);
    const gw = new Float32Array(len + seam), gb = new Float32Array(len + seam);
    let last = 0;
    for (let i = 0; i < gw.length; i++) {
      const n = Math.random() * 2 - 1;
      gw[i] = n * 0.7;
      last = (last + 0.02 * n) / 1.02;
      gb[i] = last * 3.2;
    }
    const loop = (g: Float32Array) => {
      const buffer = ctx.createBuffer(1, len, sr);
      const d = buffer.getChannelData(0);
      d.set(g.subarray(seam));
      for (let i = 0; i < seam; i++) {
        const k = i / seam;
        d[len - seam + i] = d[len - seam + i] * (1 - k) + g[i] * k;
      }
      return buffer;
    };
    this.white = loop(gw);
    this.brown = loop(gb);
  }

  // ------------------------------------------------------- scheduling

  /** Where a point is relative to the walker: distance, and stereo pan. */
  private rel(px: number, pz: number, near = 1): { d: number; pan: number } {
    const dx = px - this.x, dz = pz - this.z;
    const d = Math.hypot(dx, dz);
    const right = dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw);
    return { d, pan: clamp(right / Math.max(d, near), -1, 1) * 0.85 };
  }

  /** How much awning is over the walker, 0..1. */
  private shelterHere(): number {
    if (this.shelterOverride !== null) return clamp(this.shelterOverride, 0, 1);
    const s = this.x >= 0 ? 1 : -1;
    const ax = Math.abs(this.x);
    const under = clamp((ax - 1.9) / 0.4, 0, 1);
    return under * under * (3 - 2 * under) * canopy(s, this.z);
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime, until = now + AHEAD;
    this.spatial(now);
    if (this.intensity > 0) this.scheduleRain(now, until);
    this.scheduleCity(now, until);
  }

  private scheduleRain(now: number, until: number): void {
    // Rain ticks: a steady random stream, sparser under an awning.
    const shelter = this.shelterHere();
    const tickRate = 30 * this.intensity * (1 - 0.5 * shelter);
    if (this.nextTick < now - 0.2) this.nextTick = now;
    while (this.nextTick < until) {
      this.oneShot(pick(this.ticks), this.nextTick, rand(0.012, 0.07), pick(this.tickPans), rand(0.85, 1.15));
      this.nextTick += arrival(tickRate);
    }

    // Awning drumming and gutter bubbles, each side at its own density.
    for (const bus of this.drumSides) {
      if (bus.next < now - 0.2) bus.next = now;
      while (bus.next < until) {
        if (bus.level > 0.03) this.oneShot(pick(this.drums), bus.next, rand(0.04, 0.16), bus.gain, rand(0.9, 1.1));
        bus.next += bus.level > 0.03 ? arrival(this.intensity * (8 + 55 * bus.level)) : 0.1;
      }
    }
    for (const bus of this.gutterSides) {
      if (bus.next < now - 0.2) bus.next = now;
      while (bus.next < until) {
        if (bus.level > 0.03) this.oneShot(pick(this.bubbles), bus.next, rand(0.03, 0.1), bus.gain, rand(0.8, 1.25));
        bus.next += bus.level > 0.03 ? arrival(this.intensity * (5 + 16 * bus.level)) : 0.1;
      }
    }

    // Drips: fixed points, each in its own rhythm, only near the walker.
    for (const p of this.drips) {
      if (Math.abs(p.z - this.z) > 10) continue;
      if (p.next < now - 0.2) p.next = now + Math.random() * p.period;
      while (p.next < until) {
        const { d, pan } = this.rel(p.x, p.z, 1.2);
        const g = (p.gain * 0.22) / (1 + 0.3 * (d * d + 1.5));
        if (g > 0.003) this.spatialShot(this.plops[p.buffer], p.next, g, pan, rand(0.97, 1.03), this.rainBus!);
        p.next += p.period * rand(0.85, 1.15) / this.intensity;
      }
    }
  }

  private scheduleCity(now: number, until: number): void {
    // Traffic swells, and now and then a heavier vehicle.
    if (now >= this.nextSwell) {
      const heavy = Math.random() < 0.15;
      const tau = rand(1.2, 3.5);
      this.traffic!.gain.setTargetAtTime(heavy ? rand(1.3, 1.7) : rand(0.5, 1.1), now, tau);
      this.tyres!.gain.setTargetAtTime(rand(0.3, 1.2), now, tau * rand(0.6, 1.2));
      this.nextSwell = now + rand(3, 9);
    }

    // Voices / TV through a window.
    if (now >= this.nextVoice) {
      this.voice(now + 0.05);
      this.nextVoice = now + rand(9, 28);
    }

    // Trains, and the crossing bell with most of them.
    if (this.options.train !== false && !this.train && now >= this.nextTrain) this.startTrain(now);
    this.runTrain(now, until);
  }

  /** Continuous, position-dependent levels and pans. */
  private spatial(now: number): void {
    const set = (p: AudioParam, v: number, tau = 0.08) => p.setTargetAtTime(v, now, tau);
    const shelter = this.shelterHere();
    set(this.hiss!.gain, 1 - 0.3 * shelter, 0.3);

    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      // Awnings on this side: full when under, falling off across the street.
      const gap = Math.max(0, 2.3 - side * this.x);
      let level = this.options.facadeDistance ? 0 : canopy(side, this.z) / (1 + 3 * gap * gap);
      if (this.shelterOverride !== null && side === (this.x >= 0 ? 1 : -1)) level = Math.max(level * 0.3, shelter);
      const drum = this.drumSides[i];
      drum.level = level;
      set(drum.gain.gain, level, 0.25);
      set(drum.pan.pan, this.rel(side * 2.6, this.z, 1.5).pan);

      const g = Math.abs(this.x - side * 2.7);
      const near = 1 / (1 + 2.5 * g * g);
      const gutter = this.gutterSides[i];
      gutter.level = near;
      set(gutter.gain.gain, near, 0.15);
      set(gutter.pan.pan, this.rel(side * 2.7, this.z, 1).pan);
    }

    // Traffic from the open end (+z), a little louder nearer it.
    set(this.trafficPan!.pan, -Math.sin(this.yaw) * 0.45, 0.2);
    set(this.cityBus!.gain, 0.75 + 0.25 * clamp((this.z + 46) / 60, 0, 1), 0.5);

    for (const v of this.humVoices) {
      const { d, pan } = this.rel(v.x, v.z, 0.8);
      set(v.gain.gain, 1 / (1 + 0.6 * d * d));
      set(v.pan.pan, pan);
    }
  }

  // ---------------------------------------------------------- one-shots

  private oneShot(buffer: AudioBuffer | null | undefined, t: number, gain: number, dest: AudioNode, rate = 1): void {
    const ctx = this.ctx;
    if (!ctx || !buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(dest);
    src.start(t);
  }

  private spatialShot(buffer: AudioBuffer | null | undefined, t: number, gain: number, pan: number, rate: number, dest: AudioNode): void {
    const ctx = this.ctx;
    if (!ctx || !buffer) return;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    p.connect(dest);
    this.oneShot(buffer, t, gain, p, rate);
  }

  /** Attack to `peak`, then exponential decay over `length` seconds. */
  private envelope(p: AudioParam, t: number, attack: number, length: number, peak: number): void {
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(peak, t + attack);
    p.exponentialRampToValueAtTime(0.0001, t + attack + length);
  }

  private noiseHit(
    buffer: AudioBuffer, t: number, attack: number, length: number, peak: number,
    type: BiquadFilterType, freq: number, q: number, dest: AudioNode,
  ): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = ctx.createGain();
    this.envelope(g.gain, t, attack, length, peak);
    src.connect(filter).connect(g).connect(dest);
    src.start(t, Math.random() * (buffer.duration - 1), attack + length + 0.02);
  }

  /** Muffled speech-like murmur from a window: a glottal buzz through two
   * moving formant filters, syllable by syllable, behind glass. No words. */
  private voice(t0: number): void {
    const ctx = this.ctx!, white = this.white!;
    const side = Math.random() < 0.5 ? -1 : 1;
    const wx = side * (this.options.facadeDistance ?? 3.1), wz = this.z + rand(-12, 12);
    const { d, pan } = this.rel(wx, wz, 2);
    const dist = Math.hypot(d, 3.5);
    const tv = Math.random() < 0.45;
    const level = (tv ? 0.035 : 0.028) / (1 + 0.18 * dist);
    if (level < 0.002) return;

    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.cityBus!);
    const glass = ctx.createBiquadFilter();
    glass.type = "lowpass";
    glass.frequency.value = tv ? 1500 : 950;
    glass.Q.value = 0.5;
    const env = ctx.createGain();
    env.gain.value = 0;
    env.connect(glass).connect(out);

    const buzz = ctx.createOscillator();
    buzz.type = "sawtooth";
    const breath = ctx.createBufferSource();
    breath.buffer = white;
    breath.loop = true;
    const breathGain = ctx.createGain();
    breathGain.gain.value = 0.25;
    const f1 = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter();
    f1.type = f2.type = "bandpass";
    f1.Q.value = 6;
    f2.Q.value = 9;
    const f2g = ctx.createGain();
    f2g.gain.value = 0.6;
    for (const src of [buzz, breath.connect(breathGain)]) {
      src.connect(f1);
      src.connect(f2);
    }
    f1.connect(env);
    f2.connect(f2g).connect(env);

    const vowels = [[730, 1090], [270, 2290], [300, 870], [530, 1840], [570, 840]] as const;
    const duration = rand(1.4, 4.5);
    let pitch = tv ? rand(120, 230) : pick([rand(100, 140), rand(180, 240)]);
    let t = t0;
    env.gain.setValueAtTime(0, t);
    buzz.frequency.setValueAtTime(pitch, t);
    while (t < t0 + duration) {
      // Words of a few syllables, then a short pause; speakers alternate on TV.
      const syllables = Math.floor(rand(2, 6));
      if (tv && Math.random() < 0.3) pitch = rand(110, 240);
      for (let s = 0; s < syllables; s++) {
        const len = rand(0.08, 0.2);
        const [a, b] = pick(vowels);
        f1.frequency.setTargetAtTime(a * rand(0.9, 1.1), t, 0.015);
        f2.frequency.setTargetAtTime(b * rand(0.9, 1.1), t, 0.015);
        buzz.frequency.setTargetAtTime(pitch * rand(0.9, 1.15) * (1 - 0.04 * s), t, 0.03);
        env.gain.setTargetAtTime(level * rand(0.5, 1), t, 0.02);
        env.gain.setTargetAtTime(level * 0.15, t + len * 0.7, 0.025);
        t += len;
      }
      env.gain.setTargetAtTime(0, t, 0.04);
      t += rand(0.12, 0.45);
    }
    env.gain.setTargetAtTime(0, t, 0.05);
    const end = t + 0.4;
    buzz.start(t0);
    buzz.stop(end);
    breath.start(t0, Math.random() * 2);
    breath.stop(end);
  }

  // -------------------------------------------------------------- trains

  private startTrain(now: number): void {
    const speed = rand(16, 24);
    const dir = Math.random() < 0.5 ? -1 : 1;
    const track = pick([95, -120]);
    const length = pick([100, 160, 200]);
    const crossX = rand(-70, 70);
    const lead = 22; // seconds until the head reaches the crossing
    const crossing = now + lead;
    const bell = Math.random() < 0.7
      ? { x: crossX, from: crossing - rand(7, 10), to: crossing + length / speed + rand(2, 4), next: 0, strike: 0 }
      : null;
    if (bell) bell.next = bell.from;
    this.train = {
      t0: now,
      end: now + lead + (length + 420) / speed,
      x0: crossX - dir * speed * lead,
      dir,
      speed,
      length,
      track,
      nextClack: now,
      bell,
    };
  }

  private runTrain(now: number, until: number): void {
    const train = this.train;
    const tin = this.trainIn!.gain;
    if (!train) return;
    if (now > train.end && (!train.bell || now > train.bell.to)) {
      tin.setTargetAtTime(0, now, 0.5);
      this.train = null;
      this.nextTrain = now + rand(70, 150);
      return;
    }

    const head = train.x0 + train.dir * train.speed * (now - train.t0);
    const tail = head - train.dir * train.length;
    const nearX = clamp(this.x, Math.min(head, tail), Math.max(head, tail));
    const { d, pan } = this.rel(nearX, train.track, 1);
    const level = now > train.end ? 0 : 0.9 / (1 + (d / 45) ** 2);
    tin.setTargetAtTime(level, now, 0.15);
    this.trainLow!.frequency.setTargetAtTime(250 + 2600 / (1 + d / 50), now, 0.15);
    this.trainPan!.pan.setTargetAtTime(pan * 0.8, now, 0.15);

    // Doppler on the motor cars' whine, from the middle of the train.
    const cx = head - (train.dir * train.length) / 2;
    const dx = cx - this.x, dz = train.track - this.z;
    const radial = (train.dir * train.speed * dx) / Math.max(1, Math.hypot(dx, dz));
    const shift = SPEED_OF_SOUND / (SPEED_OF_SOUND + radial);
    const base = 560 + 22 * train.speed;
    this.whine[0].frequency.setTargetAtTime(base * shift, now, 0.1);
    this.whine[1].frequency.setTargetAtTime(base * 1.5 * shift, now, 0.1);

    // Bogies over rail joints: ta-tan ... ta-tan, once per car.
    const car = 20 / train.speed;
    if (train.nextClack < now - 0.2) train.nextClack = now;
    while (train.nextClack < until && train.nextClack < train.end) {
      const t = train.nextClack;
      for (const off of [0, 0.11, 0.37, 0.48]) {
        this.oneShot(this.clack, t + off * car, rand(0.25, 0.4), this.trainIn!, rand(0.95, 1.05));
      }
      train.nextClack += car;
    }

    const bell = train.bell;
    if (bell) {
      const b = this.rel(bell.x, train.track + 4, 1);
      const g = 0.07 / (1 + (b.d / 40) ** 2);
      while (bell.next < until && bell.next < bell.to) {
        if (bell.next >= now - 0.05) {
          this.spatialShot(this.bells[bell.strike % 2], Math.max(bell.next, now), g, b.pan * 0.8, 1, this.bellBus!);
        }
        bell.strike++;
        bell.next += 0.42;
      }
    }
  }
}
