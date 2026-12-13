/** Lit windows with rooms behind them: interior mapping.
 *
 * A window pane is a flat quad, but its shader casts the view ray into an
 * imaginary box room behind it and shades whatever the ray hits: back and
 * side walls, a floor, a ceiling with its lamp, shelves, an air conditioner,
 * a door. Between the glass and the back wall sit a few flat cut-outs at
 * their own depths (hanging laundry, a house plant, now and then someone
 * crossing the room), so everything shifts in correct parallax as you walk
 * past. The opening has a shallow reveal, and curtains, lace or a blind
 * hang just inside it.
 *
 * The glass itself is wet: beads of rain, heavier towards the sill, a few
 * drops sliding down in fits and starts and leaving trails, each one a tiny
 * lens that bends the room behind it and catches the street light. The
 * pane reflects the night street, carries a little grime, and in warm
 * rooms mists over on the inside. Some cool rooms have the patterned
 * frosted glass of a bathroom.
 *
 * Three moods, as the old painted windows had: warm with curtains, cool
 * fluorescent behind a blind, and dark with a television flickering.
 * Everything is procedural; the only input that changes is `time`. */
import { Color, ShaderMaterial, Vector3 } from "three";

// ---- Tuning knobs -------------------------------------------------------
/** Life events are drawn per window per time slot (50 to 90 s long). */
const WALK_CHANCE = 0.16; // chance someone crosses the room in a slot
const SWITCH_CHANCE = 0.07; // chance the light goes off for a while in a slot
const TV_CUT_RATE = 0.18; // television scene cuts per second, roughly
/** Glass. */
const RAIN = 1.0; // overall amount of water on the panes
const DROP_REFRACT = 0.45; // how strongly a drop bends the view through it
const DROP_GLINT = 0.55; // brightness of the street light caught in drops
const FOG_MIX = 0.5; // how far condensation pulls the room to a soft glow
const DIRT = 1.0; // grime and smudges on the glass
const REFLECT = 1.0; // reflection of the night street and sky
// -------------------------------------------------------------------------

const f = (x: number) => x.toFixed(4);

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
  uniform float coolLamp;
  uniform float fogAmt;
  uniform float wet;
  uniform float frosted;
  varying vec3 vLocal;
  varying vec3 vDir;

  #define JAMB 0.07
  #define CURTAIN_Z 0.11

  // Per-frame state of the room, set once in main.
  vec3 gLampPos;
  float gLamp;
  vec3 gTvPos;
  vec3 gTvCol;
  float gWalk;
  float gWalkX;
  float gWalkZ;
  float gWalkPh;
  float gWalkDir;
  float gAA;
  float gShadow;

  const vec3 CLOTH[6] = vec3[6](
    vec3(0.86, 0.86, 0.83), vec3(0.55, 0.66, 0.8), vec3(0.85, 0.62, 0.63),
    vec3(0.5, 0.5, 0.52), vec3(0.18, 0.22, 0.36), vec3(0.85, 0.76, 0.46)
  );

  float hash(float n) { return fract(sin(n * 12.9898 + seed * 78.233) * 43758.5453); }
  // Seeded 2D hash, for per-cell choices on this window.
  float h21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031 + seed * 0.0173);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  // Unseeded, for the reflected street every pane sees alike.
  float hN(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 u = fract(p);
    u = u * u * (3.0 - 2.0 * u);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  }
  float sdCapsule(vec2 p, vec2 a, vec2 b, float r) {
    vec2 pa = p - a;
    vec2 ba = b - a;
    float k = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * k) - r;
  }
  float cover(float d) { return 1.0 - smoothstep(-gAA, gAA, d); }

  // Light reaching a point in the room: the ceiling lamp, the television,
  // and a little street glow coming in through the window.
  vec3 lightAt(vec3 h) {
    vec3 l = vec3(0.02, 0.024, 0.035);
    vec3 dl = h - gLampPos;
    l += lampColor * gLamp * (0.35 + 1.4 / (1.0 + 0.55 * dot(dl, dl)));
    if (mode > 1.5) {
      vec3 dt = h - gTvPos;
      l += gTvCol * 0.5 / (1.0 + 2.0 * dot(dt, dt));
    }
    return l;
  }

  // Someone side-on, walking: r is metres from the point between the feet.
  float person(vec2 r, float ph, float dir) {
    r.x *= dir;
    r.y -= 0.025 * abs(sin(ph));
    float sw = sin(ph) * 0.2;
    float d = (length((r - vec2(0.03, 1.57)) / vec2(0.095, 0.115)) - 1.0) * 0.095;
    d = min(d, sdCapsule(r, vec2(0.0, 1.38), vec2(0.02, 1.5), 0.05));
    d = min(d, sdBox(r - vec2(0.0, 1.12), vec2(0.1, 0.25)) - 0.045);
    d = min(d, sdCapsule(r, vec2(0.0, 0.88), vec2(sw, 0.06), 0.065));
    d = min(d, sdCapsule(r, vec2(0.0, 0.88), vec2(-sw, 0.06), 0.065));
    d = min(d, sdCapsule(r, vec2(0.0, 1.36), vec2(-sw * 0.8, 0.9), 0.045));
    return d;
  }

  // Laundry on a pole: r.x along the pole, r.y downward from it.
  float laundry(vec2 r, out vec3 tint) {
    float cw = 0.3;
    float ci = floor(r.x / cw);
    float fx = r.x - (ci + 0.5) * cw;
    float k = h21(vec2(ci, 41.0));
    tint = CLOTH[int(h21(vec2(ci, 43.0)) * 5.99)];
    float d = 1.0;
    if (k < 0.35) {
      d = sdBox(vec2(fx, r.y - 0.3), vec2(0.1, 0.22 + 0.08 * h21(vec2(ci, 44.0))));
    } else if (k < 0.7) {
      d = sdCapsule(vec2(fx, r.y), vec2(0.0, 0.0), vec2(0.0, 0.07), 0.008);
      d = min(d, sdBox(vec2(fx, r.y - 0.42), vec2(0.14, 0.28)) - 0.01);
      d = min(d, sdBox(vec2(fx, r.y - 0.19), vec2(0.22, 0.07)) - 0.01);
    } else if (k < 0.85) {
      d = sdBox(vec2(fx, r.y - 0.1), vec2(0.14, 0.006));
      if (abs(fx) < 0.13) d = min(d, sdBox(vec2(mod(fx, 0.065) - 0.0325, r.y - 0.2), vec2(0.02, 0.06)));
    }
    return d;
  }

  // A potted plant: r is metres from the bottom of the pot.
  float plant(vec2 r) {
    float d = sdBox(r - vec2(0.0, 0.15), vec2(0.1 + 0.025 * (r.y / 0.3), 0.15));
    float tall = 0.6 + 0.7 * hash(30.0);
    for (int i = 0; i < 7; i++) {
      float fi = float(i);
      float a = (fi / 6.0 - 0.5) * 2.2 + (hash(31.0 + fi) - 0.5) * 0.4;
      float len = tall * (0.55 + 0.45 * hash(40.0 + fi));
      vec2 dir = vec2(sin(a), cos(a));
      vec2 base = vec2(0.0, 0.3);
      d = min(d, sdCapsule(r, base, base + dir * len * 0.7, 0.008));
      vec2 lp = r - (base + dir * len * 0.75);
      lp = vec2(dot(lp, vec2(dir.y, -dir.x)), dot(lp, dir));
      float lw = 0.07 + 0.04 * tall;
      d = min(d, (length(lp / vec2(lw, lw * 2.1)) - 1.0) * lw);
    }
    return d;
  }

  vec3 backWall(vec3 h) {
    vec3 col = wallColor;
    if (hash(23.0) > 0.6) col *= 0.96 + 0.04 * step(0.5, fract(h.x / 0.09));
    if (h.y < floorY + 0.07) col *= 0.7;
    // An air conditioner high on the wall, as every room has.
    vec2 ac = vec2((hash(24.0) - 0.5) * roomW * 0.5, ceilY - 0.32);
    if (hash(25.0) > 0.3 && abs(h.x - ac.x) < 0.4 && abs(h.y - ac.y) < 0.13) {
      col = vec3(0.86, 0.87, 0.85) * (h.y < ac.y - 0.08 ? 0.72 : 1.0);
    }
    // A wardrobe, or open shelves of books.
    float fx = (hash(3.0) - 0.5) * roomW * 0.5;
    float fw = 0.35 + hash(4.0) * 0.35;
    float fh = 0.9 + hash(5.0) * 1.0;
    if (abs(h.x - fx) < fw && h.y < floorY + fh) {
      col = mix(vec3(0.32, 0.22, 0.14), vec3(0.75, 0.74, 0.7), step(0.5, hash(6.0)));
      if (hash(7.0) > 0.4) {
        float row = (h.y - floorY) / 0.38;
        float fr = fract(row);
        col *= 0.75 + 0.25 * step(0.06, fr);
        float bu = h.x / 0.042 + floor(row) * 0.37;
        vec2 bk = vec2(floor(bu), floor(row));
        float bh = 0.45 + 0.4 * h21(bk);
        if (fr > 0.08 && fr < 0.08 + bh && h21(bk + 50.0) > 0.2) {
          col = mix(vec3(0.16, 0.13, 0.11), CLOTH[int(h21(bk + 70.0) * 5.99)] * 0.75, h21(bk + 90.0));
          col *= 0.8 + 0.2 * step(0.12, fract(bu));
        }
      }
    }
    vec2 pic = vec2(fx + (hash(8.0) > 0.5 ? 1.0 : -1.0) * (fw + 0.5), floorY + 1.55);
    if (abs(h.x - pic.x) < 0.22 && abs(h.y - pic.y) < 0.16) col = vec3(0.2 + 0.5 * hash(9.0), 0.3, 0.35 + 0.4 * hash(10.0));
    return col;
  }

  // Everything seen through the glass along ray v from pane point q.
  vec3 room(vec2 q, vec3 v) {
    vec3 p = vec3(q, 0.0);
    vec3 inv = 1.0 / v;
    gShadow = 0.0;

    // The window reveal: a short tunnel the size of the opening.
    vec3 pj = p + v * (JAMB * -inv.z);
    if (abs(pj.x) > halfW || abs(pj.y) > halfH) {
      float sx = ((v.x > 0.0 ? halfW : -halfW) - p.x) * inv.x;
      float sy = ((v.y > 0.0 ? halfH : -halfH) - p.y) * inv.y;
      vec3 hj = p + v * min(sx, sy);
      return wallColor * 0.8 * lightAt(hj + vec3(0.0, 0.0, -0.3)) * (0.55 + 0.25 * smoothstep(0.0, JAMB, -hj.z));
    }

    float tx = ((v.x > 0.0 ? roomW * 0.5 : -roomW * 0.5) - p.x) * inv.x;
    float ty = ((v.y > 0.0 ? ceilY : floorY) - p.y) * inv.y;
    float tz = (-depth - p.z) * inv.z;
    float t = min(min(tx, ty), tz);
    vec3 h = p + v * t;

    vec3 col;
    bool screen = false;
    if (t == tz) {
      col = backWall(h);
      screen = mode > 1.5 && abs(h.x - gTvPos.x) < 0.32 && abs(h.y - gTvPos.y - 0.1) < 0.2;
    } else if (t == ty) {
      if (v.y > 0.0) {
        col = wallColor * 1.05;
        // The round ceiling light, with a soft halo; a ring for a tube lamp.
        float d = length(h.xz - gLampPos.xz);
        float disc = 1.0 - smoothstep(0.2, 0.24, d);
        if (coolLamp > 0.5) disc *= 0.75 + 0.25 * (1.0 - smoothstep(0.0, 0.04, abs(d - 0.15)));
        col += lampColor * gLamp * (5.5 * disc + 0.35 * exp(-d * d * 5.0));
        col = mix(col, vec3(0.75), disc * (1.0 - gLamp) * 0.5);
      } else {
        // Wooden flooring, or tatami in a warm room, and perhaps a rug.
        float plank = fract(h.x / 0.14);
        col = mix(vec3(0.36, 0.24, 0.15), vec3(0.42, 0.29, 0.18), hash(floor(h.x / 0.14)));
        col *= 0.85 + 0.15 * smoothstep(0.0, 0.06, plank);
        if (mode < 0.5 && hash(11.0) > 0.5) col = vec3(0.52, 0.5, 0.32) * (0.9 + 0.1 * step(0.5, fract(h.z / 0.9)));
        if (hash(26.0) > 0.5 && abs(h.x - (hash(27.0) - 0.5) * roomW * 0.4) < 0.7 && abs(h.z + depth * 0.55) < 0.5) {
          col = CLOTH[int(hash(28.0) * 5.99)] * 0.6;
        }
      }
    } else {
      col = wallColor * 0.9;
      // A door in one side wall, a calendar on the other.
      float side = sign(h.x);
      if (hash(50.0) > 0.45 && side * (hash(51.0) - 0.5) > 0.0) {
        float dz = -depth * (0.45 + 0.25 * hash(52.0));
        if (abs(h.z - dz) < 0.42 && h.y < floorY + 2.0) {
          col = mix(vec3(0.42, 0.3, 0.2), vec3(0.78, 0.76, 0.72), step(0.5, hash(53.0)));
          col *= 0.9 + 0.1 * step(0.03, 0.42 - abs(h.z - dz));
        }
      } else if (hash(54.0) > 0.5 && abs(h.z + depth * 0.5) < 0.15 && abs(h.y - floorY - 1.5) < 0.22) {
        col = vec3(0.9, 0.9, 0.88) * (abs(h.y - floorY - 1.62) < 0.08 ? vec3(0.7, 0.75, 0.9) : vec3(1.0));
      }
    }

    col *= lightAt(h);
    col *= 1.0 - 0.45 * smoothstep(depth * 0.4, depth, -h.z);
    if (screen) {
      float band = 0.85 + 0.15 * sin(h.y * 90.0 + time * 3.0);
      col = gTvCol * 2.0 * band;
    }

    // Someone crossing the room.
    if (gWalk > 0.5) {
      float tp = gWalkZ * -inv.z;
      if (tp < t) {
        vec3 hp = p + v * tp;
        float m = cover(person(vec2(hp.x - gWalkX, hp.y - floorY), gWalkPh, gWalkDir));
        col = mix(col, vec3(0.13, 0.12, 0.13) * lightAt(hp), m);
        gShadow = m;
        if (m > 0.5) t = tp;
      }
    }
    // Laundry hung up indoors on a pole.
    if (hash(33.0) > 0.6) {
      float tp = (0.4 + 0.2 * hash(35.0)) * -inv.z;
      vec3 hp = p + v * tp;
      float pole = halfH + 0.02 + 0.15 * hash(36.0);
      float x0 = (hash(37.0) - 0.5) * roomW * 0.5 - 0.6;
      float x1 = x0 + 0.9 + hash(38.0) * 1.0;
      if (tp < t && hp.x > x0 && hp.x < x1) {
        vec3 tint;
        float m = cover(laundry(vec2(hp.x - x0, pole - hp.y), tint));
        m = max(m, cover(abs(hp.y - pole) - 0.01));
        col = mix(col, tint * lightAt(hp) * 0.5, m);
        if (m > 0.5) t = tp;
      }
    }
    // A house plant near the window.
    if (hash(34.0) > 0.68) {
      float tp = (0.3 + 0.15 * hash(39.0)) * -inv.z;
      vec3 hp = p + v * tp;
      vec2 r = vec2(hp.x - (hash(32.0) - 0.5) * halfW * 1.4, hp.y - floorY);
      if (tp < t && r.y < 1.6) {
        float m = cover(plant(r));
        vec3 pc = r.y < 0.31 ? mix(vec3(0.45, 0.25, 0.16), vec3(0.8), step(0.5, hash(46.0))) : vec3(0.1, 0.17, 0.08);
        col = mix(col, pc * lightAt(hp) * 0.6, m);
      }
    }

    // Just inside the glass: curtains with folds, lace, or a blind.
    vec2 c = (p + v * (CURTAIN_Z * -inv.z)).xy;
    vec3 back = lightAt(vec3(c, -0.5));
    if (mode < 0.5) {
      float gapL = (hash(13.0) - 0.5) * halfW * 0.8 - 0.12;
      float gapR = gapL + 0.15 + hash(14.0) * halfW * 0.9;
      // Lit from behind, so someone passing shows as a soft shadow.
      vec3 through = (lampColor * gLamp * 0.9 + vec3(0.02, 0.024, 0.035)) * (1.0 - 0.45 * gShadow);
      if (c.x < gapL || c.x > gapR) {
        float folds = 0.7 + 0.3 * sin(c.x * 70.0 + sin(c.x * 13.0) * 2.0);
        col = curtainColor * through * folds;
      } else if (hash(16.0) > 0.45) {
        float lace = 0.5 + 0.5 * sin(c.x * 160.0) * sin(c.y * 160.0 + sin(c.x * 40.0));
        col = mix(col, vec3(0.88, 0.88, 0.84) * through * 0.55, 0.45 + 0.15 * lace);
      }
    } else if (mode < 1.5 && frosted < 0.5) {
      float down = halfH - (0.3 + hash(15.0) * 1.2) * halfH;
      if (c.y > down) {
        float slat = fract(c.y / 0.045);
        col = mix(vec3(0.75, 0.8, 0.85) * back * 0.6 * (1.0 - 0.3 * gShadow), col * 0.6, step(0.8, slat));
      }
    }
    return col;
  }

  // The night outside, as the glass reflects it: a dull orange-violet city
  // sky, the dark wet street, and the lit windows of the far side.
  vec3 street(vec3 r) {
    vec3 sky = mix(vec3(0.075, 0.075, 0.11), vec3(0.03, 0.04, 0.07), smoothstep(0.0, 0.7, r.y));
    vec3 env = r.y > 0.0 ? sky : vec3(0.025, 0.03, 0.045) * (0.8 + 0.4 * hN(floor(r.xz * 40.0)));
    vec2 s = r.xy / max(r.z, 0.08) * vec2(2.5, 3.0) + 7.0;
    vec2 id = floor(s);
    vec2 fs = fract(s);
    if (r.y > -0.25 && r.y < 0.55 && hN(id) < 0.22 && max(abs(fs.x - 0.5), abs(fs.y - 0.5)) < 0.3) {
      env += mix(vec3(0.22, 0.15, 0.08), vec3(0.14, 0.17, 0.2), step(0.6, hN(id + 3.0))) * 0.5;
    }
    return env;
  }

  // Water on the outside of the glass. xy: surface slope a ray bends by,
  // z: wet coverage, w: how much of it is lost to distance (fine detail
  // averaged into a faint haze).
  vec4 rain(vec2 q, float px) {
    float low = 1.0 - smoothstep(-halfH, halfH, q.y);
    vec2 n = vec2(0.0);
    float cov = 0.0;
    float clear = 0.0;

    // A few drops sliding down in fits and starts, trailing water.
    float colW = 0.07;
    float cx = floor(q.x / colW);
    float va = h21(vec2(cx, 91.0));
    float vis = 1.0 - smoothstep(0.004, 0.012, px);
    if (va < 0.3 * wet) {
      float u = time * (0.02 + 0.04 * h21(vec2(cx, 92.0))) + va * 13.0;
      float cyc = floor(u);
      float k = fract(u) * 6.0;
      float prog = (floor(k) + smoothstep(0.55, 1.0, fract(k))) / 6.0;
      float span = 2.0 * halfH + 0.3;
      float yd = halfH + 0.15 - prog * span;
      float xd = (cx + 0.5) * colW + (h21(vec2(cx, cyc)) - 0.5) * colW * 0.5 + 0.006 * sin(q.y * 23.0 + cx * 1.7 + cyc);
      float above = q.y - yd;
      vec2 d = vec2((q.x - xd) / 0.0055, above / (above > 0.0 ? 0.0095 : 0.0065));
      float e = px / 0.0055 * 1.5 + 0.05;
      float hm = clamp((1.0 - length(d)) / e, 0.0, 1.0) * vis;
      n += d * hm;
      cov = max(cov, hm);
      float trail = (1.0 - smoothstep(0.001, 0.0022, abs(q.x - xd))) * step(0.0, above) * exp(-above * 4.0);
      trail *= smoothstep(0.3, 0.8, 0.5 + 0.5 * sin(q.y * 420.0 + cx * 5.0)) * vis;
      n.x += sign(q.x - xd) * trail * 0.4;
      cov = max(cov, trail * 0.6);
      clear = (1.0 - smoothstep(0.005, 0.009, abs(q.x - xd))) * step(0.0, above) * (1.0 - smoothstep(0.2, 0.7, above));
    }

    // Beads that stay put: sparse big ones, a dense mist of fine ones,
    // both thicker low down and collecting along the sill.
    float far = 0.0;
    for (int i = 0; i < 2; i++) {
      float cell = i == 0 ? 0.024 : 0.011;
      float dens = (i == 0 ? mix(0.15, 0.6, low * low) : mix(0.25, 0.55, low)) * wet;
      dens = min(dens + 0.5 * (1.0 - smoothstep(0.0, 0.03, q.y + halfH)), 0.95);
      float lv = 1.0 - smoothstep(cell * 0.12, cell * 0.45, px);
      far += (1.0 - lv) * dens * 0.5;
      vec2 g = q / cell + float(i) * 17.3;
      vec2 id = floor(g);
      vec2 fq = fract(g) - 0.5;
      if (h21(id + float(i) * 31.0) < dens && lv > 0.0) {
        vec2 c = vec2(h21(id + 7.0), h21(id + 9.0)) - 0.5;
        float rad = 0.12 + 0.2 * h21(id + 5.0);
        vec2 d = (fq - c * 0.3) / rad;
        d.y *= d.y > 0.0 ? 1.15 : 0.9;
        float e = px / (cell * rad) * 1.5 + 0.05;
        float m = clamp((1.0 - length(d)) / e, 0.0, 1.0) * lv * (1.0 - clear);
        n += d * m;
        cov = max(cov, m);
      }
    }
    return vec4(n, cov, clamp(far, 0.0, 1.0));
  }

  void main() {
    vec2 q = vLocal.xy;
    vec3 v0 = normalize(vDir);
    float px = max(length(fwidth(q)), 1e-5);
    gAA = 0.004 + 1.5 * px;

    gLampPos = vec3((hash(1.0) - 0.5) * roomW * 0.3, ceilY - 0.05, -depth * (0.35 + 0.3 * hash(2.0)));
    gTvPos = vec3((hash(12.0) - 0.5) * roomW * 0.5, floorY + 0.7, -depth * 0.8);

    // Life. Time is cut into slots of a minute or so per window, and in
    // each there is a small chance of the light going off for a while or
    // of someone crossing the room.
    float slotLen = 50.0 + 40.0 * hash(20.0);
    float tt = time + hash(21.0) * 997.0;
    float slot = floor(tt / slotLen);
    float ts = tt - slot * slotLen;
    gLamp = mode > 1.5 ? 0.0 : 1.0;
    if (mode < 1.5 && h21(vec2(slot, 1.7)) < ${f(SWITCH_CHANCE)}) {
      float off0 = h21(vec2(slot, 2.3)) * slotLen * 0.5;
      float off1 = off0 + 4.0 + h21(vec2(slot, 2.9)) * slotLen * 0.4;
      if (ts > off0 && ts < off1) gLamp = 0.0;
      // A fluorescent tube stutters as it comes back on.
      float since = ts - off1;
      if (coolLamp > 0.5 && since > 0.0 && since < 0.6) gLamp = h21(vec2(floor(since * 14.0), slot)) > 0.45 ? 1.0 : 0.05;
    }
    gWalk = 0.0;
    gWalkX = 0.0;
    gWalkZ = 1.0;
    gWalkPh = 0.0;
    gWalkDir = 1.0;
    if (h21(vec2(slot, 5.1)) < ${f(WALK_CHANCE)}) {
      float speed = 0.6 + 0.5 * h21(vec2(slot, 5.7));
      float span = roomW + 0.8;
      float t0 = h21(vec2(slot, 6.3)) * (slotLen - span / speed);
      float u = (ts - t0) * speed;
      if (u > 0.0 && u < span) {
        gWalk = 1.0;
        gWalkDir = h21(vec2(slot, 6.9)) < 0.5 ? -1.0 : 1.0;
        gWalkX = gWalkDir * (u - span * 0.5);
        gWalkZ = depth * (0.35 + 0.4 * h21(vec2(slot, 7.3)));
        gWalkPh = u * 4.5;
      }
    }
    // The television: mostly blue, with scene cuts every few seconds.
    gTvCol = vec3(0.0);
    if (mode > 1.5) {
      float u = time * ${f(TV_CUT_RATE)} + 0.5 * sin(time * 0.071 + seed) + hash(22.0) * 9.0;
      float cut = floor(u);
      float lvl = 0.35 + 0.65 * h21(vec2(cut, 8.1));
      float hue = h21(vec2(cut, 8.7));
      vec3 tint = hue < 0.7 ? vec3(0.35, 0.5, 1.0) : hue < 0.9 ? vec3(0.55, 0.62, 0.9) : vec3(0.8, 0.62, 0.5);
      float flick = 0.85 + 0.15 * sin(time * 11.0 + seed) * sin(time * 3.7 + cut);
      float flash = 1.0 + 0.5 * (1.0 - smoothstep(0.0, 0.03, fract(u)));
      gTvCol = tint * lvl * flick * flash;
    }

    // The wet outer surface bends the view; condensation and frosted
    // glass scatter it.
    vec4 r = rain(q, px) * vec4(vec3(${f(RAIN)}), 1.0);
    float low = 1.0 - smoothstep(-halfH, halfH, q.y);
    float edgeD = min(halfW - abs(q.x), halfH - abs(q.y));
    float fog = fogAmt * (0.45 + 0.55 * vnoise(q * 6.0 + 3.0)) * (0.6 + 0.5 * low + 0.6 * (1.0 - smoothstep(0.0, 0.15, edgeD)));
    fog = clamp(fog, 0.0, 1.0);
    vec3 v = v0;
    v.xy -= r.xy * ${f(DROP_REFRACT)};
    v.xy += (vec2(vnoise(q * 55.0), vnoise(q * 55.0 + 7.3)) - 0.5) * 0.08 * fog;
    float pattern = 0.0;
    if (frosted > 0.5) {
      vec2 g = fract(vec2(q.x + q.y, q.y - q.x) * 20.0) - 0.5;
      v.xy += g * 0.6;
      pattern = dot(g, g);
    }
    v = normalize(v);
    v.z = min(v.z, -0.02);
    vec3 col = room(q, v);

    // Mist on the inside: the room softens into its own glow.
    vec3 haze = (lampColor * gLamp * 0.55 + gTvCol * 0.12 + vec3(0.02, 0.024, 0.035)) * 0.85;
    col = mix(col, haze, fog * ${f(FOG_MIX)});
    if (frosted > 0.5) col = mix(col, haze * (0.85 + 0.6 * pattern), 0.6);

    // The frame throws a soft shadow just inside the glass.
    float edge = smoothstep(0.0, 0.05, halfW - abs(q.x)) * smoothstep(0.0, 0.05, halfH - abs(q.y));
    col *= 0.72 + 0.28 * edge;

    // Grime: blotches, a wiped smear, dirt gathered in the corners and
    // along the bottom. It dims the view and scatters a little light.
    float dirt = smoothstep(0.45, 0.9, vnoise(q * vec2(4.0, 9.0) + 11.0)) * 0.5;
    dirt += 0.25 * smoothstep(0.7, 1.0, sin(length(q - vec2(hash(60.0) - 0.5, -halfH)) * 30.0) * vnoise(q * 3.0 + 5.0));
    dirt += 0.6 * (1.0 - smoothstep(0.0, 0.08, edgeD)) + 0.3 * (1.0 - smoothstep(0.0, 0.2, q.y + halfH));
    dirt = clamp(dirt * ${f(DIRT)}, 0.0, 1.0);
    col *= 1.0 - 0.15 * dirt;
    col += dirt * (vec3(0.012, 0.013, 0.016) + lampColor * gLamp * 0.025 + gTvCol * 0.02);

    // Drops: dark rims where they mirror the street, a bright fleck of
    // the room light gathered low in each, and a glint of the street lamp.
    float slope = length(r.xy);
    col *= 1.0 - 0.5 * r.z * smoothstep(0.55, 1.0, slope);
    col += lampColor * gLamp * 0.12 * r.z * smoothstep(0.2, 0.8, -r.y);
    vec3 nrm = normalize(vec3(r.xy * 0.8, 1.0));
    vec3 hv = normalize(normalize(vec3(-0.3, 0.7, 0.65)) - v0);
    col += vec3(1.0, 0.88, 0.7) * pow(max(dot(nrm, hv), 0.0), 80.0) * r.z * ${f(DROP_GLINT)};
    // Water too fine to resolve from here: a faint grey veil.
    col = mix(col, col * 0.85 + vec3(0.015, 0.018, 0.025), r.w * 0.5);
    // A bead of water along the sill.
    col += vec3(0.05, 0.055, 0.065) * wet * (1.0 - smoothstep(0.003, 0.01, q.y + halfH));

    // And the glass reflects the night street and sky.
    vec3 rd = reflect(v0, nrm);
    float fres = pow(1.0 - clamp(-dot(v0, nrm), 0.0, 1.0), 4.0);
    col += street(rd) * (0.25 + fres) * (1.0 - 0.3 * dirt) * ${f(REFLECT)};
    gl_FragColor = vec4(col, 1.0);
  }
`;

const shared = { time: { value: 0 } };

/** Advance the television flicker, and everything else that lives. */
export function tickInteriors(t: number): void {
  shared.time.value = t;
}

/** Lamp colours by colour temperature. Warm bulbs (about 2700 K) and the
 * cool daylight or neutral-white fluorescents (5000 to 6500 K) that light
 * most Japanese apartments, plus the odd greenish old tube. */
const WARM = ["#ffbf73", "#ffbf73", "#ffcb8a"];
const COOL = ["#dbe8ff", "#eef0f2", "#f3efe6", "#e2f1e4"];

/** A room behind a window of size w x h, or null for a dark window. Uses the
 * same seed space as the old painted windows, so the mix stays the same. */
export function roomWindow(seed: number, w: number, h: number, floorBelow: number): ShaderMaterial | null {
  let s = seed * 7919 + 104729;
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const kind = rand();
  if (kind < 0.32) return null;
  const mode = kind < 0.55 ? 0 : kind < 0.8 ? 1 : 2;
  const walls = ["#d8d0bf", "#c9c4b8", "#e2ddd2", "#bfb6a3", "#e6dfcb", "#d3d8cc", "#ddd2c2", "#cdd3d8"];
  const curtains = ["#c9a06a", "#8a9c7a", "#b98b7a", "#d9cfb8", "#6f7f99"];
  const shaderSeed = rand() * 100;
  const depth = 2.8 + rand() * 1.4;
  const wall = new Color(walls[Math.floor(rand() * walls.length)]);
  const curtain = new Color(curtains[Math.floor(rand() * curtains.length)]);
  wall.multiplyScalar(0.9 + rand() * 0.15);

  // A warm room is now and then lit by a neutral tube; a blind room is
  // always fluorescent.
  const cool = mode === 1 || (mode === 0 && rand() < 0.2);
  const pick = rand();
  const lamp = mode === 2 ? new Color("#dbe8ff") : new Color(cool ? COOL[Math.floor(pick * COOL.length)] : WARM[Math.floor(pick * WARM.length)]);
  const fogAmt = mode === 0 ? (rand() < 0.7 ? 0.25 + rand() * 0.55 : 0) : rand() * (mode === 1 ? 0.15 : 0.1);
  const frosted = mode === 1 && rand() < 0.22 ? 1 : 0;
  const wet = 0.55 + rand() * 0.45;

  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      seed: { value: shaderSeed },
      roomW: { value: w + 1.6 },
      floorY: { value: -h / 2 - floorBelow },
      ceilY: { value: h / 2 + 0.45 },
      depth: { value: depth },
      halfW: { value: w / 2 },
      halfH: { value: h / 2 },
      mode: { value: mode },
      time: shared.time,
      lampColor: { value: new Vector3(lamp.r, lamp.g, lamp.b).multiplyScalar(cool ? 1.1 : 1.25) },
      wallColor: { value: wall },
      curtainColor: { value: curtain },
      coolLamp: { value: cool ? 1 : 0 },
      fogAmt: { value: fogAmt },
      wet: { value: wet },
      frosted: { value: frosted },
    },
  });
  // Roughly the mean radiance the window shows, for the light bake.
  const glow = mode === 2 ? 0.04 : mode === 1 ? 0.45 : 0.6;
  material.userData.emit = [lamp.r * glow, lamp.g * glow, lamp.b * glow];
  return material;
}
