import { headerBrand, OWL, WORD, PROMPT } from "./banner";
import { ACCENT, TRACE } from "./glyphs.svelte";
import { clamp01, easeOutCubic, smoothstep } from "./easing";

export type Stamp = (x: number, y: number, glyph: string, tone: number, scale: number, alpha: number) => void;
const SKIP_DURATION = 90;
const COMMAND = PROMPT + "./sovexa --unicode";
const TAGLINE = "C Y B E R   A I   L A B";
const flightGlyphs = "01ABCDEF+:\u2591\u2592\u2584\u2580";
const { sin, cos, PI } = Math;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// Fixed launch positions keep the animation identical on replay and across frame rates.
function seed(i: number): number {
  const n = sin(i * 17.31 + 3.14) * 43758.5453;
  return n - Math.floor(n);
}

const particles = Array.from({ length: 540 }, (_, i) => ({
  angle: seed(i) * 2 * PI,
  distance: seed(i + 700),
  speed: 0.5 + 0.5 * seed(i + 1400),
  glyph: flightGlyphs[i % flightGlyphs.length],
}));

/** A spiral of terminal symbols moving past the viewer. Perspective opens
 * a space in the center as the last blocks fall into the owl. */
function flight(stamp: Stamp, cx: number, cy: number, t: number): void {
  const intensity = (1 - smoothstep(1.85, 2.54, t)) * (1 - 0.68 * smoothstep(0.67, 1.45, t));
  if (!intensity) return;
  const travel = 0.94 * easeOutCubic(t / 1.44) + t * 0.046;
  const aperture = 0.06 + 0.82 * smoothstep(0, 1.48, t);
  for (const p of particles) {
    const z = 1 - ((p.distance + p.speed * travel) % 1);
    const r = aperture / (0.12 + z);
    const a = p.angle + z * 0.78 - travel * 0.7;
    const x = cx + r * cx * cos(a);
    const y = cy + r * cy * sin(a);
    const size = 0.36 + (1 - z) * 0.85;
    const light = intensity * smoothstep(0, 0.18, z) * (1 - smoothstep(0.85, 1, z));
    stamp(x, y, p.glyph, p.speed > 0.9 ? ACCENT : TRACE, size, light * p.speed);
    if (t < 1.15 && z < 0.55) {
      for (let j = 1; j <= 3; j++) {
        const tail = 1 - j * 0.053 * (1 - t / 1.15);
        stamp(mix(cx, x, tail), mix(cy, y, tail), "\u2591", TRACE, size, light * (4 - j) / 6);
      }
    }
  }
}

/** The center pixels arrive first. The wing tips fold out of the depth plane
 * and a single highlight travels from the beak to the outside of each eye. */
function wings(stamp: Stamp, x: number, y: number, size: number, t: number, opacity: number): void {
  if (opacity <= 0) return;
  const mid = OWL[0].length / 2;
  OWL.forEach((line, row) => {
    for (let col = 0; col < line.length; col++) {
      if (line[col] === " ") continue;
      const local = col + 0.5 - mid;
      const reach = Math.abs(local) / mid;
      const phase = seed(row * 30 + col);
      const arrival = smoothstep(0.06 + phase * 0.17, 0.67 + reach * 0.43 + phase * 0.09, t);
      const angle = (1 - arrival) * 1.37;
      const depth = (1 - arrival) * (0.42 + phase) + reach * sin(angle);
      const scale = size / (1 + depth);
      const across = local * cos(angle) + (1 - arrival) * (phase - 0.5) * 85;
      const rise = (1 - arrival) * (seed(col * 14 + row) - 0.5) * 51;
      const left = x + (across - 0.5) * scale;
      const top = y + (row - OWL.length / 2 + rise) * scale;
      const shine = Math.abs(t - 0.92 - reach * 0.41) < 0.066;
      if (arrival < 0.86) {
        stamp(left, top, phase > 0.65 ? "\u2584" : "\u2592", ACCENT, scale, opacity * (0.28 + 0.8 * arrival));
      } else {
        stamp(left, top, line[col], shine ? 3 : ACCENT, scale, opacity);
      }
    }
  });
}

function lettering(stamp: Stamp, x: number, y: number, size: number, t: number): void {
  WORD.forEach((line, row) => {
    for (let col = 0; col < line.length; col++) {
      if (line[col] === " ") continue;
      const age = t - 0.89 - col * 0.012 - row * 0.018;
      if (age < 0) continue;
      const ready = easeOutCubic(age / 0.31);
      const glyph = age < 0.075 ? "\u2591" : age < 0.145 ? "\u2593" : line[col];
      const shine = Math.abs(t - 1.38 - col * 0.012) < 0.07;
      stamp(x + col * size, y + (row + (1 - ready) * 2) * size,
        glyph, age < 0.16 || shine ? ACCENT : 1, size, ready);
    }
  });
}

export class IntroSequence {
  readonly duration = 2920;
  private started: number | null = null;
  private skipAt: number | null = null;

  reset(): void {
    this.started = null;
    this.skipAt = null;
  }

  get skipped(): boolean {
    return this.skipAt !== null;
  }

  skip(now: number): void {
    this.skipAt ??= now;
  }

  elapsed(now: number): number {
    this.started ??= now;
    return Math.max(0, now - this.started);
  }

  remaining(now: number): number {
    const end = this.duration - this.elapsed(now);
    return this.skipAt === null ? end : Math.min(end, SKIP_DURATION - (now - this.skipAt));
  }

  draw(cols: number, rows: number, mobile: boolean, now: number, stamp: Stamp): void {
    const t = this.elapsed(now) / 1000;
    const cx = cols / 2, cy = rows / 2;
    // Spread the marks horizontally before the word catches up with the owl.
    const spread = easeOutCubic(smoothstep(2.24, 2.89, t));
    const fade = 1 - smoothstep(2.07, 2.41, t);
    const header = headerBrand(mobile, cols);
    const print = (x: number, y: number, text: string, tone: number, alpha: number) => {
      for (let i = 0; i < text.length; i++) {
        if (text[i] !== " ") stamp(x + i, y, text[i], tone, 1, alpha);
      }
    };

    flight(stamp, cx, cy, t);

    // A short horizontal phosphor trace follows the opening of the CRT.
    const pulse = 1 - smoothstep(0.14, 0.51, t);
    if (pulse) {
      const span = Math.ceil(cx * easeOutCubic(t / 0.33));
      for (let i = -span; i < span; i++) {
        stamp(cx + i, cy, "\u2500", ACCENT, 1, pulse * (1 - Math.abs(i) / cols));
      }
    }

    const owlSize = Math.min(1.83, (cols - 4) / OWL[0].length);
    const centerY = cy - 4.95 * smoothstep(0.43, 1.28, t);
    const owlX = mix(cx, header.x + header.owl[0].length / 2, spread);
    const owlY = mix(centerY, header.top + header.owl.length / 2, smoothstep(2.24, 2.73, t));
    const small = mobile ? smoothstep(0.68, 0.96, spread) : 0;
    wings(stamp, owlX, owlY, mix(owlSize, mobile ? 0.42 : 1, spread), t, 1 - small);
    if (small) {
      header.owl.forEach((line, i) => print(owlX - line.length / 2, owlY - header.owl.length / 2 + i,
        line, ACCENT, small));
    }

    const size = Math.min(1.46, (cols - 4) / WORD[0].length);
    const wordX = mix(cx - WORD[0].length * size / 2, header.x + header.offset, spread);
    const wordY = mix(cy + 0.4, header.top, smoothstep(2.41, 2.89, t));
    lettering(stamp, wordX, wordY, mix(size, 1, spread), t);

    if (fade > 0) {
      const count = Math.floor(clamp01((t - 1.32) / 0.44) * TAGLINE.length);
      const start = Math.floor(cx - TAGLINE.length / 2);
      const baseline = cy + 9;
      print(start, baseline, TAGLINE.slice(0, count), ACCENT, fade);
      if (t > 1.32 && t < 1.87) stamp(start + count, baseline, "\u2588", 3, 1, fade);
      const command = COMMAND.slice(0, Math.floor(t * 42));
      print(3, 2, command, 2, fade * 0.82);
      const hint = mobile ? "[ TAP TO SKIP ]" : "[ ENTER / ESC ] SKIP";
      print(Math.floor(cx - hint.length / 2), rows - 4, hint, 2, fade * 0.85);
    }
  }
}
