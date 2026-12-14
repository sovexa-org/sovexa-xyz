/** Adaptive quality for the walk.
 *
 * Three tiers. High is the scene exactly as designed; Medium and Low trade
 * the costliest per-pixel and per-draw work for frame time on phones,
 * integrated GPUs and software renderers. A tier is picked at startup from
 * what the browser tells us about the device, then a frame-time monitor
 * steps down after sustained slow frames and back up after sustained
 * headroom, with hysteresis so it does not flap. `?quality=low|medium|high`
 * overrides the guess and pins it.
 *
 * Nearly every knob here changes a uniform, an instance count, a visibility
 * or a render-target size. The exceptions, only at a tier change: MSAA and the
 * reflector size reallocate a target, SMAA rebuilds the final pass, and the
 * light budget changes how many lights the lit materials are compiled for
 * (World.svelte compiles those in the background before switching). */
import { Vector3, type Light, type WebGLRenderer } from "three";

export type Tier = "low" | "medium" | "high";
export const TIERS: readonly Tier[] = ["low", "medium", "high"];

export interface TierSettings {
  /** Pixel ratio bounds for the adaptive resolution scaler, and where it starts. */
  ratioStart: number;
  ratioMin: number;
  ratioMax: number;
  /** MSAA samples on the composer's main buffer. */
  msaa: number;
  /** Planar floor reflection: target size and how many frames each render serves. */
  reflection: number;
  reflectionEvery: number;
  /** Keep rain, splashes, drips and steam in the floor reflection. They show
   * there only as sparse glints (measured: ~0.2% of pixels change by more than
   * 1/255 before post), so the lower tiers drop them and save their fill. */
  reflectParticles: boolean;
  /** Rain streaks and splashes drawn (of 9000 / 1400). */
  rain: number;
  splashes: number;
  /** Lamps lighting each rain streak and drip (of 8). */
  rainLights: number;
  /** Mist ray-march steps (of 7) and noise octaves (of 3). */
  mistSteps: number;
  mistOctaves: number;
  /** Contact-shadow taps (of 16). */
  contactTaps: number;
  /** Lamp halos (of 16) and depth taps testing each lamp's star (of 4). */
  halos: number;
  starTaps: number;
  /** N8AO on or off. */
  ao: boolean;
  /** Fake lights on the cross streets (of 24) and how far from the eye they count. */
  junctionLights: number;
  junctionRange: number;
  /** The gallery's traced floor reflection and soft shadows. */
  galleryDetail: boolean;
  /** Area lights kept (those nearest, of the 8 along the lane's sides; the
   * one at its end always stays), spot lights standing in for the others,
   * and the minor fill lights on or off (budget.ts). Changing any of them
   * recompiles the lit materials at a tier move. */
  rectLights: number;
  rectStandIns: number;
  minorLights: boolean;
  /** Static meshes smaller than this (bounding radius, m) are left out of the
   * floor reflection; 0 keeps everything. */
  reflectMinRadius: number;
  /** Static meshes smaller than `detailRadius` (m) are skipped beyond
   * `detailFar` metres (bigger ones of them a little further). */
  detailRadius: number;
  detailFar: number;
  /** SMAA on the final image (for the tiers without MSAA). */
  smaa: boolean;
  /** Rain streaks keep the brightness they would have at a pixel ratio of 1
   * when the tier renders below it (rain.ts). */
  rainPixelFloor: boolean;
  /** Runtime probe light (gpt.ts): paths traced per frame to start with, the
   * GPU milliseconds per frame it may grow or shrink to (timed with WebGPU
   * timestamp queries, or by completion), and the rays per probe at which it
   * stops. */
  gi: { paths: number; ms: number; samples: number };
}

/** The highest pixel ratio the scene ever renders at. */
const dpr = () => (typeof window === "undefined" ? 1 : window.devicePixelRatio || 1);

export function tierSettings(tier: Tier): TierSettings {
  const d = dpr();
  switch (tier) {
    case "high":
      return {
        ratioStart: Math.min(d, 1.5),
        ratioMin: 0.6,
        ratioMax: Math.min(d, 1.5),
        msaa: 4,
        reflection: 1024,
        reflectionEvery: 1,
        reflectParticles: true,
        rain: 9000,
        splashes: 1400,
        rainLights: 8,
        mistSteps: 7,
        mistOctaves: 3,
        contactTaps: 16,
        halos: 16,
        starTaps: 4,
        ao: true,
        junctionLights: 24,
        // Lights reach 40 m and the camera sees 120 m: past 160 m none can show.
        junctionRange: 160,
        galleryDetail: true,
        rectLights: 99,
        rectStandIns: 0,
        minorLights: true,
        reflectMinRadius: 0,
        detailRadius: 0,
        detailFar: Number.POSITIVE_INFINITY,
        smaa: false,
        rainPixelFloor: false,
        gi: { paths: 30500, ms: 3, samples: 512 },
      };
    case "medium":
      return {
        ratioStart: Math.min(d, 1),
        ratioMin: 0.6,
        ratioMax: Math.min(d, 1),
        msaa: 2,
        reflection: 512,
        reflectionEvery: 1,
        reflectParticles: false,
        rain: 6500,
        splashes: 1000,
        rainLights: 6,
        mistSteps: 5,
        mistOctaves: 3,
        contactTaps: 12,
        halos: 12,
        starTaps: 2,
        ao: true,
        junctionLights: 16,
        junctionRange: 90,
        galleryDetail: true,
        rectLights: 4,
        rectStandIns: 4,
        minorLights: false,
        reflectMinRadius: 0.8,
        detailRadius: 0.3,
        detailFar: 18,
        smaa: false,
        rainPixelFloor: true,
        gi: { paths: 11100, ms: 2, samples: 384 },
      };
    case "low":
      return {
        ratioStart: Math.min(d, 0.75),
        ratioMin: 0.5,
        ratioMax: Math.min(d, 0.75),
        msaa: 0,
        reflection: 512,
        reflectionEvery: 2,
        reflectParticles: false,
        // Rain is one instanced draw, lit per vertex: streaks and lamps are
        // cheap, and with fewer it all but vanished at this resolution.
        rain: 5500,
        splashes: 600,
        rainLights: 6,
        mistSteps: 4,
        mistOctaves: 2,
        contactTaps: 8,
        halos: 8,
        starTaps: 1,
        ao: false,
        junctionLights: 10,
        junctionRange: 60,
        galleryDetail: false,
        rectLights: 3,
        rectStandIns: 5,
        minorLights: false,
        reflectMinRadius: 1.2,
        detailRadius: 0.4,
        detailFar: 14,
        smaa: true,
        rainPixelFloor: true,
        gi: { paths: 2800, ms: 1.2, samples: 256 },
      };
  }
}

/** `?quality=low|medium|high`, if given. */
export function pinnedTier(search = typeof location === "undefined" ? "" : location.search): Tier | null {
  const q = new URLSearchParams(search).get("quality")?.toLowerCase();
  if (q === "low" || q === "medium" || q === "high") return q;
  if (q === "med" || q === "mid") return "medium";
  return null;
}

/** What the browser says about the GPU, for the tier guess and for logging. */
export function gpuName(renderer: WebGLRenderer): string {
  try {
    const gl = renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return typeof name === "string" ? name : "";
  } catch {
    return "";
  }
}

/** A first guess at the tier from the device. Unknown desktops get High:
 * the monitor steps down quickly if the guess was wrong. */
export function detectTier(renderer: WebGLRenderer): Tier {
  const nav = (typeof navigator === "undefined" ? {} : navigator) as Navigator & { deviceMemory?: number };
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  const memory = nav.deviceMemory;
  const cores = nav.hardwareConcurrency;
  const gl = renderer.getContext();
  const maxTexture = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
  const gpu = gpuName(renderer).toLowerCase();

  if (/swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/.test(gpu)) return "low";
  if (maxTexture && maxTexture < 8192) return "low";
  if (memory !== undefined && memory <= 2) return "low";
  if (cores !== undefined && cores <= 2) return "low";

  // "Apple GPU" alone is also what Safari on a Mac says, so it is not a phone sign.
  const mobileGpu = /adreno|mali|powervr|videocore|immortalis|xclipse/.test(gpu);
  if (coarse || mobileGpu) {
    // Flagship phones and tablets cope with the middle tier.
    const strong = (memory === undefined || memory >= 6) && (cores === undefined || cores >= 8) && /adreno \(tm\) (7|8)\d\d|apple gpu|immortalis|apple m\d/.test(gpu);
    return strong ? "medium" : "low";
  }
  // Integrated graphics, or a modest machine around it.
  const integrated = /intel|uhd|iris|hd graphics|radeon\(tm\) graphics|radeon graphics|vega \d+ graphics/.test(gpu) && !/intel.*arc|arc\(tm\)/.test(gpu);
  if (integrated) return "medium";
  if ((memory !== undefined && memory <= 4) || (cores !== undefined && cores <= 4)) return "medium";
  return "high";
}

/** GPU time of a stretch of commands, from EXT_disjoint_timer_query_webgl2,
 * read back a few frames later. `ms` is NaN where the extension is missing. */
export class GpuTimer {
  private readonly gl: WebGL2RenderingContext | null;
  private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private readonly pending: WebGLQuery[] = [];
  private readonly free: WebGLQuery[] = [];
  private active: WebGLQuery | null = null;
  /** Last measured span, in milliseconds. */
  ms = Number.NaN;

  constructor(renderer: WebGLRenderer) {
    const gl = renderer.getContext();
    const isGl2 = typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
    this.gl = isGl2 ? gl : null;
    this.ext = isGl2 ? gl.getExtension("EXT_disjoint_timer_query_webgl2") : null;
  }

  get available(): boolean {
    return this.ext !== null;
  }

  begin(): void {
    const { gl, ext } = this;
    if (!gl || !ext || this.active || this.pending.length > 4) return;
    const query = this.free.pop() ?? gl.createQuery();
    if (!query) return;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    this.active = query;
  }

  end(): void {
    const { gl, ext } = this;
    if (!gl || !ext || !this.active) return;
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = null;
    this.poll();
  }

  private poll(): void {
    const { gl, ext } = this;
    if (!gl || !ext) return;
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
    while (this.pending.length) {
      const query = this.pending[0];
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
      const ns = gl.getQueryParameter(query, gl.QUERY_RESULT) as number;
      if (!disjoint) this.ms = ns / 1e6;
      this.free.push(this.pending.shift()!);
    }
  }

  dispose(): void {
    const gl = this.gl;
    if (!gl) return;
    for (const q of [...this.pending, ...this.free]) gl.deleteQuery(q);
    this.pending.length = this.free.length = 0;
  }
}

/** Rolling median over a fixed window, without allocating. */
class RollingMedian {
  private readonly ring: Float64Array;
  private readonly sorted: Float64Array;
  private n = 0;
  private head = 0;

  constructor(size: number) {
    this.ring = new Float64Array(size);
    this.sorted = new Float64Array(size);
  }

  push(v: number): void {
    this.ring[this.head] = v;
    this.head = (this.head + 1) % this.ring.length;
    this.n = Math.min(this.n + 1, this.ring.length);
  }

  get full(): boolean {
    return this.n === this.ring.length;
  }

  clear(): void {
    this.n = this.head = 0;
  }

  median(): number {
    if (!this.n) return Number.NaN;
    const s = this.sorted.subarray(0, this.n);
    s.set(this.ring.subarray(0, this.n));
    s.sort();
    return s[this.n >> 1];
  }
}

export interface MonitorOptions {
  /** Median frame time (ms) that counts as slow, and as very slow. */
  slowMs?: number;
  verySlowMs?: number;
  /** Median frame (or, when known, GPU) time (ms) that counts as headroom. */
  fastMs?: number;
  fastGpuMs?: number;
  /** Seconds a condition must hold before the tier moves. */
  downAfter?: number;
  upAfter?: number;
  /** Seconds after any move during which nothing moves again. */
  cooldown?: number;
}

/** Steps the tier down after sustained slow frames and up after sustained
 * headroom. Hysteresis: separate slow/fast thresholds, a hold time on each,
 * a cooldown after every move, and if a step up is followed by a step down
 * soon after, it never tries that tier again. */
export class QualityMonitor {
  tier: Tier;
  readonly pinned: boolean;
  private ceiling: Tier = "high";
  private readonly frames = new RollingMedian(90);
  private readonly gpu = new RollingMedian(45);
  private slowFor = 0;
  private verySlowFor = 0;
  private fastFor = 0;
  private sinceChange = 0;
  private sinceUp = Number.POSITIVE_INFINITY;
  private sinceCheck = 0;
  private upAfter: number;
  private readonly o: Required<MonitorOptions>;

  constructor(
    tier: Tier,
    pinned: boolean,
    private readonly onChange: (tier: Tier, from: Tier) => void,
    options: MonitorOptions = {},
  ) {
    this.tier = tier;
    this.pinned = pinned;
    this.o = { slowMs: 24, verySlowMs: 40, fastMs: 12, fastGpuMs: 8, downAfter: 3, upAfter: 10, cooldown: 4, ...options };
    this.upAfter = this.o.upAfter;
  }

  /**
   * One frame. `dt` seconds since the last; `gpuMs` the GPU time of a frame
   * if known; `resolutionSpent` when the resolution scaler has nothing left
   * to give at this tier (so only a tier change can help); `resolutionFull`
   * when it is back at the tier's top (so a better tier is worth trying).
   */
  sample(dt: number, gpuMs: number, resolutionSpent: boolean, resolutionFull: boolean): void {
    if (this.pinned) return;
    // A hidden tab or a breakpoint: not the GPU's fault.
    if (!(dt > 0) || dt > 0.25) return;
    this.frames.push(dt * 1000);
    if (Number.isFinite(gpuMs)) this.gpu.push(gpuMs);
    this.sinceChange += dt;
    this.sinceUp += dt;
    this.sinceCheck += dt;
    // The median is a sort of 90 numbers; a few times a second is plenty.
    if (this.sinceCheck < 0.25) return;
    const step = this.sinceCheck;
    this.sinceCheck = 0;
    if (!this.frames.full || this.sinceChange < this.o.cooldown) return;

    const frame = this.frames.median();
    const gpu = this.gpu.full ? this.gpu.median() : Number.NaN;
    this.slowFor = frame > this.o.slowMs && resolutionSpent ? this.slowFor + step : 0;
    this.verySlowFor = frame > this.o.verySlowMs ? this.verySlowFor + step : 0;
    const headroom = Number.isFinite(gpu) ? gpu < this.o.fastGpuMs && frame < 20 : frame < this.o.fastMs;
    this.fastFor = headroom && resolutionFull ? this.fastFor + step : 0;

    const i = TIERS.indexOf(this.tier);
    if ((this.slowFor >= this.o.downAfter || this.verySlowFor >= this.o.downAfter) && i > 0) {
      // Stepped up and soon back down: that tier is out of reach here. Any
      // later fall after a step up also makes the next step up wait longer.
      if (this.sinceUp < 60) this.ceiling = TIERS[i - 1];
      else if (Number.isFinite(this.sinceUp)) this.upAfter *= 2;
      this.move(TIERS[i - 1]);
    } else if (this.fastFor >= this.upAfter && i < TIERS.indexOf(this.ceiling)) {
      this.sinceUp = 0;
      this.move(TIERS[i + 1]);
    }
  }

  private move(tier: Tier): void {
    const from = this.tier;
    this.tier = tier;
    this.slowFor = this.verySlowFor = this.fastFor = this.sinceChange = 0;
    this.frames.clear();
    this.gpu.clear();
    this.onChange(tier, from);
  }
}

/** Picks the nearest visible, lit lights without allocating: the same set
 * and order as `lights.filter(visible && intensity > 0)` sorted (stably) by
 * squared distance and sliced to `max`. */
export class NearestLights {
  /** The picked lights, nearest first; only the first `count` are valid. */
  readonly lights: Light[] = [];
  count = 0;
  private readonly d: number[] = [];
  private readonly v = new Vector3();

  pick(lights: readonly Light[], eye: Vector3, max: number): number {
    const out = this.lights;
    const dist = this.d;
    let n = 0;
    if (max <= 0) return (this.count = 0);
    for (const l of lights) {
      if (!(l.visible && l.intensity > 0)) continue;
      const d = l.getWorldPosition(this.v).distanceToSquared(eye);
      // Ties keep their input order, as a stable sort would.
      if (n === max && !(d < dist[n - 1])) continue;
      let j = n < max ? n++ : max - 1;
      while (j > 0 && d < dist[j - 1]) {
        dist[j] = dist[j - 1];
        out[j] = out[j - 1];
        j--;
      }
      dist[j] = d;
      out[j] = l;
    }
    return (this.count = n);
  }
}
