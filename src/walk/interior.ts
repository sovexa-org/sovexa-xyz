/** Lit windows with rooms behind them: interior mapping.
 *
 * A window pane is a flat quad, but its shader casts the view ray into an
 * imaginary box room behind it and shades whatever the ray hits: back and
 * side walls, a wooden floor, a ceiling with its lamp, a wardrobe or shelf
 * against the back wall. Curtains or a half-drawn blind hang just inside the
 * glass. As you walk past, the room shifts in parallax like a real one.
 *
 * Three moods, as the old painted windows had: warm with curtains, cool
 * fluorescent behind a blind, and dark with a television flickering. */
import { Color, ShaderMaterial, Vector3 } from "three";

const vertex = /* glsl */ `
  varying vec3 vLocal;
  varying vec3 vDir;
  void main() {
    vLocal = position;
    vec4 world = modelMatrix * vec4(position, 1.0);
    // The pane has no scale, so the transpose of its rotation takes the
    // world-space view ray back into the pane's own frame.
    vDir = transpose(mat3(modelMatrix)) * (world.xyz - cameraPosition);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragment = /* glsl */ `
  uniform float seed;
  uniform float roomW;
  uniform float floorY;
  uniform float ceilY;
  uniform float depth;
  uniform float halfW;
  uniform float halfH;
  uniform float mode;
  uniform float time;
  uniform vec3 lampColor;
  uniform vec3 wallColor;
  uniform vec3 curtainColor;
  varying vec3 vLocal;
  varying vec3 vDir;

  float hash(float n) { return fract(sin(n * 12.9898 + seed * 78.233) * 43758.5453); }

  void main() {
    vec3 p = vec3(vLocal.xy, 0.0);
    vec3 v = normalize(vDir);
    v.z = min(v.z, -1e-3);
    vec3 inv = 1.0 / v;
    float tx = ((v.x > 0.0 ? roomW * 0.5 : -roomW * 0.5) - p.x) * inv.x;
    float ty = ((v.y > 0.0 ? ceilY : floorY) - p.y) * inv.y;
    float tz = (-depth - p.z) * inv.z;
    float t = min(min(tx, ty), tz);
    vec3 h = p + v * t;

    vec3 lampPos = vec3((hash(1.0) - 0.5) * roomW * 0.3, ceilY - 0.05, -depth * (0.35 + 0.3 * hash(2.0)));
    vec3 col;
    if (t == tz) {
      // Back wall, with a wardrobe or shelf and a picture.
      col = wallColor;
      float fx = (hash(3.0) - 0.5) * roomW * 0.5;
      float fw = 0.35 + hash(4.0) * 0.35;
      float fh = 0.9 + hash(5.0) * 1.0;
      if (abs(h.x - fx) < fw && h.y < floorY + fh) {
        col = mix(vec3(0.32, 0.22, 0.14), vec3(0.75, 0.74, 0.7), step(0.5, hash(6.0)));
        if (hash(7.0) > 0.4) col *= 0.75 + 0.25 * step(0.06, fract((h.y - floorY) / 0.38));
      }
      vec2 pic = vec2(fx + (hash(8.0) > 0.5 ? 1.0 : -1.0) * (fw + 0.5), floorY + 1.55);
      if (abs(h.x - pic.x) < 0.22 && abs(h.y - pic.y) < 0.16) col = vec3(0.2 + 0.5 * hash(9.0), 0.3, 0.35 + 0.4 * hash(10.0));
    } else if (t == ty) {
      if (v.y > 0.0) {
        col = wallColor * 1.05;
        // The lamp: a bright disc on the ceiling.
        float d = length(h.xz - lampPos.xz);
        col += lampColor * 6.0 * (1.0 - smoothstep(0.16, 0.2, d));
      } else {
        // Wooden flooring, or tatami in a warm room.
        float plank = fract(h.x / 0.14);
        col = mix(vec3(0.36, 0.24, 0.15), vec3(0.42, 0.29, 0.18), hash(floor(h.x / 0.14)));
        col *= 0.85 + 0.15 * smoothstep(0.0, 0.06, plank);
        if (mode < 0.5 && hash(11.0) > 0.5) col = vec3(0.52, 0.5, 0.32) * (0.9 + 0.1 * step(0.5, fract(h.z / 0.9)));
      }
    } else {
      col = wallColor * 0.9;
    }

    // Light from the ceiling lamp, falling off with distance, and a little
    // darkening into the corners.
    float fall = 1.0 / (1.0 + 0.55 * dot(h - lampPos, h - lampPos));
    vec3 light = lampColor * (0.35 + 1.4 * fall);
    if (mode > 1.5) {
      // Dark room lit by a television on the side wall.
      float flicker = 0.6 + 0.4 * sin(time * 7.0 + seed) * sin(time * 2.3 + seed * 3.0);
      vec3 tv = vec3((hash(12.0) - 0.5) * roomW * 0.5, floorY + 0.7, -depth * 0.8);
      light = vec3(0.025, 0.03, 0.05) + vec3(0.35, 0.5, 1.0) * flicker * 0.5 / (1.0 + 2.0 * dot(h - tv, h - tv));
      if (t == tz && abs(h.x - tv.x) < 0.32 && abs(h.y - tv.y - 0.1) < 0.2) light = vec3(0.6, 0.8, 1.4) * flicker * 2.0;
    }
    col *= light;
    col *= 1.0 - 0.45 * smoothstep(depth * 0.4, depth, -h.z);

    // Just inside the glass: curtains with folds, or a blind part-way down.
    vec2 q = vLocal.xy;
    if (mode < 0.5) {
      float gapL = (hash(13.0) - 0.5) * halfW * 0.8 - 0.12;
      float gapR = gapL + 0.15 + hash(14.0) * halfW * 0.9;
      if (q.x < gapL || q.x > gapR) {
        float folds = 0.7 + 0.3 * sin(q.x * 70.0 + sin(q.x * 13.0) * 2.0);
        col = curtainColor * lampColor * folds * 0.9;
      }
    } else if (mode < 1.5) {
      float down = halfH - (0.3 + hash(15.0) * 1.2) * halfH;
      if (q.y > down) {
        float slat = fract(q.y / 0.045);
        col = mix(vec3(0.75, 0.8, 0.85) * lampColor * 0.75, col * 0.6, step(0.8, slat));
      }
    }
    // The frame of the window throws a soft shadow onto the near curtains.
    float edge = smoothstep(0.0, 0.05, halfW - abs(q.x)) * smoothstep(0.0, 0.05, halfH - abs(q.y));
    col *= 0.6 + 0.4 * edge;
    // And the glass reflects a little of the dusk sky.
    float fres = pow(1.0 - abs(normalize(vDir).z), 4.0);
    col += vec3(0.05, 0.07, 0.11) * (0.25 + fres);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const shared = { time: { value: 0 } };

/** Advance the television flicker. */
export function tickInteriors(t: number): void {
  shared.time.value = t;
}

/** A room behind a window of size w x h, or null for a dark window. Uses the
 * same seed space as the old painted windows, so the mix stays the same. */
export function roomWindow(seed: number, w: number, h: number, floorBelow: number): ShaderMaterial | null {
  let s = seed * 7919 + 104729;
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const kind = rand();
  if (kind < 0.32) return null;
  const mode = kind < 0.55 ? 0 : kind < 0.8 ? 1 : 2;
  const lamp = mode === 0 ? new Color("#ffbf73") : new Color("#dbe8ff");
  const walls = ["#d8d0bf", "#c9c4b8", "#e2ddd2", "#bfb6a3"];
  const curtains = ["#c9a06a", "#8a9c7a", "#b98b7a", "#d9cfb8", "#6f7f99"];
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      seed: { value: rand() * 100 },
      roomW: { value: w + 1.6 },
      floorY: { value: -h / 2 - floorBelow },
      ceilY: { value: h / 2 + 0.45 },
      depth: { value: 2.8 + rand() * 1.4 },
      halfW: { value: w / 2 },
      halfH: { value: h / 2 },
      mode: { value: mode },
      time: shared.time,
      lampColor: { value: new Vector3(lamp.r, lamp.g, lamp.b).multiplyScalar(mode === 1 ? 1.1 : 1.25) },
      wallColor: { value: new Color(walls[Math.floor(rand() * walls.length)]) },
      curtainColor: { value: new Color(curtains[Math.floor(rand() * curtains.length)]) },
    },
  });
  // Roughly the mean radiance the window shows, for the light bake.
  const glow = mode === 2 ? 0.04 : mode === 1 ? 0.45 : 0.6;
  material.userData.emit = [lamp.r * glow, lamp.g * glow, lamp.b * glow];
  return material;
}
