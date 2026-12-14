/** The ground-floor eateries seen through their sliding doors (引き戸).
 *
 * Each shopfront's glass is one flat quad, but, as interior.ts does for the
 * upper windows, its shader casts the view ray into an imaginary room behind
 * it and shades what the ray meets there: back and side walls, floor and
 * ceiling, and a set of flat cut-outs at their own depths, so everything
 * shifts in parallax as you walk past. From the back of the shop forward:
 *
 *   the back wall: a tiled or stainless splashback, two shelves of 一升瓶
 *   (bowls in the ramen shop, cups and coffee tins in the kissa), the
 *   お品書き strip of hand-brushed paper slips, a television high in one
 *   corner, a kamidana, a doorway to the back with its own short noren;
 *   stockpots with steam rolling off them (ramen);
 *   the cook (the master, in the kissa), working: shifting along the
 *   counter, hands busy, now and then fanning the grill (yakitori);
 *   the charcoal grill and its smoke (yakitori), siphons over blue flames
 *   (kissa);
 *   the counter: its front, the lacquered top that catches the lamps, the
 *   raised ledge behind with plates on it, glasses and bowls on the top;
 *   the pendant lamps over it (flush panels in the ramen shop);
 *   the row of stools and the customers on them, seen from behind as soft
 *   silhouettes against the light, now and then one lifting a glass;
 *   in the kissa a table by the window instead, two people at it;
 *   the ticket machine just inside the ramen shop's door.
 *
 * The light is a room's: each lamp falls off with distance and the angle of
 * the surface, the shades throw it down, corners are occluded, the counter
 * shadows the floor in front of it, the television and the charcoal add
 * their own colour. Levels are linear HDR and kept under the signs: walls
 * about 0.2 to 0.9, the counter top under a lamp about 1, shades about 1.5,
 * only a bare bulb glimpsed from below reaches 2.4.
 *
 * The glass: per shop some panels are figured (frosted) glass, whole or in
 * a band, which scatters the room into its own glow with shapes near the
 * glass still showing as soft shadows; the warm, humid air fogs the lower
 * part of every pane with condensation that drops have run through; paper
 * notices are taped on the inside; the kissa has a lace café curtain. The
 * pane reflects the street by Fresnel, as the upper windows do.
 *
 * The timber (or aluminium) lattice and door frames in front are real
 * geometry, built by `shopfrontFrame` as one merged mesh per material.
 * No lights, no extra passes: one draw call for the glass. Everything is
 * seeded from the lot's position and kind, never from the street's random
 * stream. */
import {
  BoxGeometry,
  type BufferGeometry,
  Color,
  Matrix3,
  Matrix4,
  Mesh,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector2,
  Vector3,
  type Material,
  type Scene,
  type Texture,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type ShopKind = "izakaya" | "ramen" | "yakitori" | "kissa";

// ---- Tuning knobs -------------------------------------------------------
/** Light, linear. */
const LAMP_POWER = 1.0; // per-lamp power into the room, times the shop's `power`
const BULB = 2.4; // a bare bulb glimpsed under a shade: the one hot spot
const SHADE_GLOW = 1.0; // a paper or glass shade, lit from inside
const PANEL = 1.7; // the ramen shop's flush ceiling panels
const EMBER_LIGHT = 0.35; // the yakitori grill's charcoal, as light
const EMBER = 1.4; // and as glow
const TV = 0.75; // television picture
const LCD = 0.9; // ticket machine buttons
/** Life. */
const LIFT_EVERY = 13.0; // seconds, roughly, between sips for one customer
/** Glass. */
const FROST_MIX = 0.72; // how far figured glass pulls the room to its glow
const CONDENSATION = 1.0; // mist on the inside, low down
const REFLECT = 1.0; // reflection of the street, on top of Fresnel
const GLASS_ROUGH = 0.06; // roughness of the reflection
// -------------------------------------------------------------------------

const f = (x: number) => x.toFixed(4);

const vertex = /* glsl */ `
  #include <fog_pars_vertex>
  varying vec3 vLocal;
  varying vec3 vDir;
  varying vec3 vRight;
  varying vec3 vUp;
  varying vec3 vOut;
  void main() {
    vLocal = position;
    vec4 world = modelMatrix * vec4(position, 1.0);
    // The pane has no scale, so the transpose of its rotation takes the
    // world-space view ray into the pane's own frame (x along the shop,
    // y up, z out to the street).
    mat3 rot = mat3(modelMatrix);
    vDir = transpose(rot) * (world.xyz - cameraPosition);
    vRight = rot[0];
    vUp = rot[1];
    vOut = rot[2];
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const fragment = /* glsl */ `
  uniform float seed;
  uniform float kind;
  uniform float halfW;
  uniform float halfH;
  uniform float roomW;
  uniform float depth;
  uniform float ceilH;
  uniform float time;
  uniform float power;
  uniform float cond;
  uniform vec3 lampColor;
  uniform vec3 wallColor;
  uniform vec3 woodColor;
  uniform vec3 norenColor;
  uniform float cz0;
  uniform float cz1;
  uniform float ctop;
  uniform float cookZ;
  uniform vec2 span;
  uniform float tableX;
  uniform vec3 lamp0;
  uniform vec3 lamp1;
  uniform vec3 lamp2;
  uniform samplerCube envTex;
  uniform mat3 envRot;
  uniform float envLod;
  uniform float envAmt;
  uniform float hasEnv;
  varying vec3 vLocal;
  varying vec3 vDir;
  varying vec3 vRight;
  varying vec3 vUp;
  varying vec3 vOut;
  #include <fog_pars_fragment>

  #define IZAKAYA (kind < 0.5)
  #define RAMEN (kind > 0.5 && kind < 1.5)
  #define YAKITORI (kind > 1.5 && kind < 2.5)
  #define KISSA (kind > 2.5)
  // The raised ledge (付け台) along the back of the counter.
  #define LEDGE_D 0.22
  #define LEDGE_H 0.14
  #define SEAT_PITCH 0.56
  #define TABLE_Z 1.15

  // Per-frame state of the shop, set once in main. Room coordinates: x
  // along the shop, y up from the floor, z out of the glass (the room is
  // z < 0).
  vec3 gLamp[3];
  vec3 gTvPos;
  vec3 gTvCol;
  float gTv;
  float gCookX;
  float gWork;
  float gGrillX;
  float gDoorX;
  float gTableX;
  float gSeat0;
  float gSeatA;
  float gSeatB;
  float gAA;
  float gPx;

  const vec3 SUIT[6] = vec3[6](
    vec3(0.06, 0.065, 0.08), vec3(0.16, 0.16, 0.17), vec3(0.05, 0.06, 0.12),
    vec3(0.55, 0.55, 0.53), vec3(0.3, 0.24, 0.17), vec3(0.42, 0.12, 0.1)
  );

  float hash(float n) { return fract(sin(n * 12.9898 + seed * 78.233) * 43758.5453); }
  float h21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031 + seed * 0.0173);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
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
  float sdEllipse(vec2 p, vec2 c, vec2 r) { return (length((p - c) / r) - 1.0) * min(r.x, r.y); }
  float cover(float d) { return 1.0 - smoothstep(-gAA, gAA, d); }
  // Distance to the nearest of a row of seams (boards, tiles) p apart.
  float seam(float x, float p) { return (0.5 - abs(fract(x / p) - 0.5)) * p; }
  // Coverage for things deeper in the room, whose edges blur more.
  float coverAt(float d, float zDepth) {
    float a = gAA * (1.0 + 0.25 * zDepth);
    return 1.0 - smoothstep(-a, a, d);
  }
  // A fine detail (ink, grout) that fades to its average once it is
  // smaller than a pixel.
  float detail(float scale) { return 1.0 - smoothstep(0.25, 1.0, gPx * 3.0 / scale); }

  // Light reaching point h with normal n: the lamps over the counter
  // (shaded ones throw their light down), what bounces about, the
  // television, and the yakitori's charcoal.
  vec3 lightAt(vec3 h, vec3 n) {
    vec3 l = lampColor * (0.035 * power) + vec3(0.006, 0.007, 0.01);
    for (int i = 0; i < 3; i++) {
      vec3 dl = gLamp[i] - h;
      float d2 = max(dot(dl, dl), 0.03);
      vec3 ld = dl * inversesqrt(d2);
      float lam = max(dot(n, ld), 0.0);
      float shade = RAMEN ? 1.0 : mix(0.18, 1.0, smoothstep(-0.05, 0.35, ld.y));
      l += lampColor * (power * ${f(LAMP_POWER)}) * (0.1 + lam) * shade / (0.45 + d2);
    }
    if (gTv > 0.5) {
      vec3 dt = gTvPos + vec3(0.0, 0.0, 0.15) - h;
      float t2 = max(dot(dt, dt), 0.05);
      l += gTvCol * 0.12 * (0.2 + max(dot(n, dt * inversesqrt(t2)), 0.0)) / (0.3 + t2);
    }
    if (YAKITORI) {
      vec3 dg = vec3(gGrillX, ctop + 0.22, cz1 - 0.08) - h;
      float g2 = max(dot(dg, dg), 0.02);
      float flick = 0.85 + 0.15 * sin(time * 7.0) * sin(time * 2.3 + 1.0);
      l += vec3(1.0, 0.36, 0.08) * (${f(EMBER_LIGHT)} * flick) * (0.15 + max(dot(n, dg * inversesqrt(g2)), 0.0)) / (0.12 + g2);
    }
    return l;
  }

  // Corners and edges of the room are darker. face: 0 back wall, 1 floor
  // or ceiling, 2 side wall.
  float occl(vec3 h, float face) {
    float dx = roomW * 0.5 - abs(h.x);
    float dy = min(h.y, ceilH - h.y);
    float dz = min(depth + h.z, -h.z);
    float d = face < 0.5 ? min(dx, dy) : face < 1.5 ? min(dx, dz) : min(dy, dz);
    return 0.45 + 0.55 * smoothstep(0.0, 0.5, d);
  }

  // Something standing on a shelf: r is metres from the middle of its foot.
  float shelfItem(vec2 r, float id, out vec3 alb, out vec3 emit) {
    emit = vec3(0.0);
    float k = h21(vec2(id, 4.0));
    float d;
    if (KISSA) {
      if (k < 0.55) {
        // A cup on its saucer.
        d = min(sdBox(r - vec2(0.0, 0.035), vec2(0.03, 0.03)) - 0.004, sdBox(r - vec2(0.0, 0.004), vec2(0.048, 0.004)));
        alb = vec3(0.8, 0.78, 0.72);
      } else {
        // A glass jar of beans, or a tin.
        float tall = 0.13 + 0.05 * h21(vec2(id, 5.0));
        d = sdBox(r - vec2(0.0, tall * 0.5), vec2(0.036, tall * 0.5)) - 0.004;
        alb = k < 0.8 ? vec3(0.17, 0.08, 0.035) : vec3(0.45, 0.32, 0.15);
        if (abs(r.y - tall * 0.55) < 0.025) alb = vec3(0.75, 0.7, 0.55);
      }
    } else if (RAMEN) {
      // Stacks of upturned bowls, rimmed with the red key pattern.
      float n = 3.0 + floor(k * 4.0);
      d = sdBox(r - vec2(0.0, n * 0.022), vec2(0.048 - 0.004 * step(fract(r.y / 0.044), 0.3), n * 0.022));
      alb = vec3(0.8, 0.79, 0.74);
      if (fract(r.y / 0.044) > 0.7) alb = mix(alb, vec3(0.55, 0.06, 0.04), 0.7 * detail(0.02));
    } else {
      // Sake and shochu: 一升瓶 and four-go bottles with paper labels.
      float tall = k < 0.6 ? 0.36 : 0.27;
      float bw = k < 0.6 ? 0.042 : 0.036;
      float bodyH = tall * 0.64;
      d = sdBox(r - vec2(0.0, bodyH * 0.5), vec2(bw, bodyH * 0.5));
      d = min(d, sdEllipse(r, vec2(0.0, bodyH), vec2(bw, 0.045)));
      d = min(d, sdCapsule(r, vec2(0.0, bodyH), vec2(0.0, tall - 0.012), 0.013));
      float g = h21(vec2(id, 6.0));
      alb = g < 0.45 ? vec3(0.03, 0.08, 0.04) : g < 0.8 ? vec3(0.1, 0.045, 0.015) : vec3(0.28, 0.3, 0.29);
      if (r.y > bodyH * 0.3 && r.y < bodyH * 0.82 && abs(r.x) < bw * 0.85) {
        alb = h21(vec2(id, 7.0)) < 0.7 ? vec3(0.78, 0.74, 0.62) : vec3(0.6, 0.1, 0.06);
        alb *= 1.0 - 0.6 * step(abs(r.x), 0.01) * step(0.4, fract(r.y * 40.0)) * detail(0.02);
      }
      // The lamp caught in the glass, down one side.
      emit = lampColor * (0.32 * power) * (1.0 - smoothstep(0.0, 0.007, abs(r.x + bw * 0.45))) * step(r.y, tall - 0.02);
    }
    return d;
  }

  // The back wall: splashback, shelves, the menu, a television, a kamidana,
  // the doorway to the back.
  vec3 backWall(vec3 h, out vec3 emit) {
    emit = vec3(0.0);
    float x = h.x;
    float y = h.y;
    vec3 col = wallColor * (0.86 + 0.14 * vnoise(h.xy * vec2(2.0, 3.0)));
    // Years of smoke and grease, heavier towards the ceiling.
    col *= 1.0 - (YAKITORI ? 0.4 : 0.18) * smoothstep(1.4, ceilH, y);
    if (KISSA) col *= mix(0.95, 0.8 + 0.2 * smoothstep(0.002, 0.006, seam(x, 0.15)), detail(0.05));

    if (!KISSA && abs(x - gDoorX) < 0.38 && y < 1.86) {
      // The way through to the back: dim, a short noren across the top.
      col = vec3(0.02, 0.018, 0.016);
      emit = lampColor * 0.03 * power * smoothstep(1.86, 0.4, y);
      float u = x - gDoorX + 0.38;
      if (y > 1.4) {
        float pnl = fract(u / 0.253);
        col = norenColor * (0.85 + 0.15 * sin(pnl * 6.283));
        col = mix(col, vec3(0.85, 0.83, 0.78), step(abs(u - 0.38), 0.07) * step(abs(y - 1.62), 0.08) * 0.8);
        col *= 1.0 - 0.8 * (1.0 - smoothstep(0.0, 0.006, min(pnl, 1.0 - pnl) * 0.253));
        emit = vec3(0.0);
      }
      return col;
    }

    if (y < 1.15) {
      if (RAMEN) col = vec3(0.5, 0.52, 0.54) * (0.8 + 0.2 * vnoise(vec2(x * 1.5, y * 40.0)));
      else if (KISSA) col = woodColor * (0.9 + 0.1 * vnoise(vec2(x * 3.0, y * 30.0)));
      else {
        float g = min(seam(x, 0.1), seam(y, 0.1));
        col = vec3(0.72, 0.7, 0.64) * mix(0.9, mix(0.6, 1.0, smoothstep(0.002, 0.004, g)), detail(0.05));
      }
    }

    // Two shelves of bottles, bowls or cups, each board shading the wall
    // under it.
    for (int b = 0; b < 2; b++) {
      float by = b == 0 ? 1.22 : 1.64;
      if (y > by - 0.004 && y < by + 0.02) {
        col = woodColor * 0.85;
      } else if (y < by && y > by - 0.14) {
        col *= 0.5 + 0.5 * smoothstep(0.0, 0.14, by - y);
      } else if (y > by + 0.02 && y < by + 0.4) {
        float cw = KISSA ? 0.13 : 0.105;
        float c = floor(x / cw);
        float cid = c + float(b) * 31.0;
        if (h21(vec2(cid, 3.0)) < 0.8) {
          vec3 a;
          vec3 e;
          float u = x - (c + 0.5) * cw + (h21(vec2(cid, 8.0)) - 0.5) * cw * 0.25;
          float m = coverAt(shelfItem(vec2(u, y - by - 0.02), cid, a, e), 3.0);
          col = mix(col, a, m);
          emit += e * m;
        }
      }
    }

    // お品書き: brushed paper slips hung in a row from a rail.
    if (!KISSA && y > 1.8 && y < 2.24 && !(gTv > 0.5 && abs(x - gTvPos.x) < 0.42)) {
      float sw = 0.088;
      float sid = floor(x / sw);
      float u = x - (sid + 0.5) * sw;
      float len = 0.28 + 0.1 * h21(vec2(sid, 21.0));
      float v = 2.2 - y;
      if (y > 2.2) {
        col = woodColor * 0.6;
      } else if (v < len && abs(u) < sw * 0.5 - 0.006) {
        float k = h21(vec2(sid, 22.0));
        bool special = k < 0.17;
        vec3 paper = k < 0.1 ? vec3(0.6, 0.08, 0.05) : special ? vec3(0.85, 0.68, 0.18) : vec3(0.86, 0.82, 0.7);
        vec3 ink = special ? vec3(0.9, 0.88, 0.8) : vec3(0.04, 0.035, 0.03);
        if (RAMEN && k > 0.8) paper = vec3(0.92, 0.9, 0.86);
        // A few characters down the middle and a price at the foot: each
        // a random scatter of brush strokes in a 3 x 3 grid.
        float nch = 3.0 + floor(h21(vec2(sid, 23.0)) * 3.5);
        float row = floor((v - 0.025) / 0.042);
        vec2 cr = vec2(u, v - 0.025 - (row + 0.5) * 0.042);
        float on = step(0.42, h21(floor((cr + 0.016) / 0.0107) + vec2(sid * 3.1, row * 5.7)));
        float inside = step(abs(cr.x), 0.016) * step(abs(cr.y), 0.016) * step(0.0, row) * step(row, nch - 1.0);
        float price = step(abs(u), 0.012) * step(abs(v - len + 0.03), 0.009);
        float im = max(inside * mix(0.38, on, detail(0.012)), price * mix(0.5, 1.0, detail(0.01)));
        col = mix(paper, ink, im * 0.85);
        col *= 0.8 + 0.2 * smoothstep(0.0, 0.01, sw * 0.5 - 0.006 - abs(u));
      } else if (v < len + 0.02 && abs(u) < sw * 0.5) {
        col *= 0.7; // the slips' shadow on the wall
      }
    }

    // A kamidana, high in the corner away from the television.
    if (!KISSA && !RAMEN) {
      float kx = -sign(gTvPos.x) * (roomW * 0.5 - 0.55);
      if (abs(x - kx) < 0.3 && y > 2.27 && y < 2.3) col = vec3(0.62, 0.52, 0.36);
      if (abs(x - kx) < 0.11 && y > 2.3 && y < 2.46) {
        col = vec3(0.7, 0.6, 0.42);
        if (y > 2.42) col *= 0.6;
        if (abs(x - kx) < 0.025 && y < 2.4) col = vec3(0.9, 0.9, 0.86);
      }
    }

    // The kissa's wall clock, keeping more or less the right time.
    if (KISSA) {
      vec2 r = h.xy - vec2(gDoorX, 2.02);
      float d = length(r);
      if (d < 0.15) {
        col = d > 0.13 ? woodColor * 0.6 : vec3(0.82, 0.78, 0.66);
        float am = (time / 3600.0 + hash(44.0)) * 6.2832;
        float ah = am / 12.0 + hash(45.0) * 6.2832;
        float hand = min(sdCapsule(r, vec2(0.0), vec2(sin(am), cos(am)) * 0.11, 0.004), sdCapsule(r, vec2(0.0), vec2(sin(ah), cos(ah)) * 0.07, 0.006));
        col = mix(col, vec3(0.03), coverAt(hand, 4.0));
      }
      // A small menu board.
      vec2 mb = h.xy - vec2(gDoorX + (gDoorX > 0.0 ? -0.75 : 0.75), 1.95);
      if (abs(mb.x) < 0.24 && abs(mb.y) < 0.16) {
        col = abs(mb.x) > 0.22 || abs(mb.y) > 0.14 ? woodColor * 0.7 : vec3(0.05, 0.07, 0.06);
        float ln = step(0.5, fract((mb.y + 0.14) / 0.04)) * step(abs(mb.x + 0.04), 0.14 * h21(vec2(floor((mb.y + 0.14) / 0.04), 9.0)) + 0.03);
        col = mix(col, vec3(0.75, 0.73, 0.68), ln * step(abs(mb.y), 0.12) * mix(0.3, 1.0, detail(0.02)) * 0.7);
      }
    }

    // The television, on a bracket high in a corner.
    if (gTv > 0.5) {
      vec2 r = h.xy - gTvPos.xy;
      if (abs(r.x) < 0.3 && abs(r.y) < 0.18) {
        col = vec3(0.02);
        if (abs(r.x) < 0.28 && abs(r.y) < 0.16) {
          float cut = floor(time * 0.18 + hash(46.0) * 9.0);
          vec3 pic = gTvCol * (0.6 + 0.5 * vnoise(r * 9.0 + cut * 3.1));
          // Captions across the foot of the picture.
          pic = mix(pic, vec3(0.9, 0.9, 0.85) * length(gTvCol), step(r.y, -0.11) * step(0.5, h21(vec2(floor(r.x * 40.0), cut))) * 0.5);
          emit = pic;
          col = vec3(0.0);
        }
      }
    }
    return col;
  }

  // Someone on a stool, seen from behind: r is metres from the floor under
  // the middle of the seat. part: 0 clothes, 1 hair, 2 skin, 3 a glass.
  float sitter(vec2 r, float id, out float part) {
    float k = h21(vec2(id, 11.0));
    float s = 0.92 + 0.14 * k;
    r /= s;
    float lean = (h21(vec2(id, 12.0)) - 0.5) * 0.14;
    float sway = 0.012 * sin(time * (0.21 + 0.1 * k) + id * 7.0);
    vec2 b = vec2(r.x - lean * (r.y - 0.7) - sway, r.y);
    float body = sdBox(b - vec2(0.0, 0.98), vec2(0.13 + 0.035 * smoothstep(0.75, 1.2, r.y), 0.22)) - 0.045;
    body = min(body, sdBox(b - vec2(0.0, 0.75), vec2(0.16, 0.06)) - 0.03);
    float nod = 0.012 * sin(time * 0.43 + id * 3.0) * sin(time * 0.17 + id);
    vec2 hc = vec2(lean * 0.55 + sway * 1.5 + 0.015 * sin(time * 0.13 + id * 5.0), 1.44 + nod);
    float head = sdEllipse(r, hc, vec2(0.083, 0.102));
    float neck = sdCapsule(r, vec2(hc.x * 0.6, 1.22), hc - vec2(0.0, 0.06), 0.045);
    // One arm lifts a glass now and then; the other rests on the counter.
    float side = h21(vec2(id, 13.0)) < 0.5 ? -1.0 : 1.0;
    float per = ${f(LIFT_EVERY)} * (0.7 + 0.6 * h21(vec2(id, 14.0)));
    float u = fract(time / per + h21(vec2(id, 15.0)));
    float lift = smoothstep(0.0, 0.08, u) * (1.0 - smoothstep(0.17, 0.26, u));
    vec2 sh = vec2(side * 0.18 + lean * 0.4, 1.18);
    vec2 el = mix(vec2(side * 0.23, 0.98), vec2(side * 0.27, 1.13), lift);
    vec2 ha = mix(vec2(side * 0.21, 1.0), vec2(side * 0.09 + hc.x, 1.36), lift);
    float arm = min(sdCapsule(r, sh, el, 0.05), sdCapsule(r, el, ha, 0.04));
    arm = min(arm, sdCapsule(r, vec2(-side * 0.18 + lean * 0.4, 1.18), vec2(-side * 0.23, 0.98), 0.05));
    float hand = length(r - ha) - 0.035;
    float glass = sdBox(r - ha - vec2(side * 0.02, 0.05), vec2(0.028, 0.055));
    glass = max(glass, -head);
    float d = min(min(body, arm), min(head, neck));
    part = 0.0;
    if (head < 0.0 || (head < body && head < arm)) part = 1.0;
    if (neck < 0.0 && head > 0.0) part = 2.0;
    if (hand < 0.0 && head > 0.0) part = 2.0;
    if (glass < 0.0 && lift > 0.3) part = 3.0;
    if (lift > 0.3) d = min(d, glass);
    return min(d, hand) * s;
  }

  // Someone side-on at the kissa's table, facing +x: r from the floor under
  // the middle of the chair seat. part as for sitter.
  float profileSitter(vec2 r, float id, out float part) {
    float per = ${f(LIFT_EVERY)} * (0.8 + 0.6 * h21(vec2(id, 16.0)));
    float u = fract(time / per + h21(vec2(id, 17.0)));
    float lift = smoothstep(0.0, 0.08, u) * (1.0 - smoothstep(0.2, 0.3, u));
    float talk = 0.015 * sin(time * 0.7 + id * 4.0) * sin(time * 0.29 + id);
    vec2 hc = vec2(0.05 + talk + 0.03 * lift, 1.17);
    float head = sdEllipse(r, hc, vec2(0.09, 0.105));
    float torso = sdBox(vec2(r.x - 0.06 * (r.y - 0.5), r.y) - vec2(0.0, 0.78), vec2(0.1, 0.24)) - 0.035;
    float neck = sdCapsule(r, vec2(0.02, 1.0), hc - vec2(0.01, 0.06), 0.045);
    float thigh = sdCapsule(r, vec2(0.0, 0.5), vec2(0.36, 0.52), 0.07);
    float shin = sdCapsule(r, vec2(0.36, 0.5), vec2(0.34, 0.06), 0.05);
    vec2 el = vec2(0.1, 0.82);
    vec2 ha = mix(vec2(0.3, 0.76), vec2(hc.x + 0.11, 1.12), lift);
    float arm = min(sdCapsule(r, vec2(0.04, 0.98), el, 0.045), sdCapsule(r, el, ha, 0.038));
    float cup = sdBox(r - ha - vec2(0.03, 0.0), vec2(0.03, 0.028));
    float d = min(min(head, torso), min(min(neck, thigh), min(shin, arm)));
    part = head < 0.0 ? 1.0 : neck < 0.0 ? 2.0 : 0.0;
    if (shin < 0.0 && thigh > 0.0) part = 4.0;
    if (lift > 0.2) {
      if (cup < 0.0) part = 3.0;
      d = min(d, cup);
    }
    return d;
  }

  // The cook (or the kissa's master), facing the counter: r from the floor
  // under them. part: 0 jacket, 1 hair, 2 skin, 3 headband, 4 apron, 5 fan.
  float cook(vec2 r, out float part) {
    float bob = 0.012 * sin(time * 1.7) * gWork;
    vec2 hc = vec2(0.02 * sin(time * 0.31 + seed), 1.61 - bob - 0.04 * gWork);
    float head = sdEllipse(r, hc, vec2(0.088, 0.108));
    float neck = sdCapsule(r, vec2(0.0, 1.38), hc - vec2(0.0, 0.05), 0.05);
    float torso = sdBox(r - vec2(0.0, 1.1), vec2(0.15 + 0.04 * smoothstep(1.0, 1.38, r.y), 0.26)) - 0.05;
    float chop = sin(time * 8.0) * gWork;
    vec2 hl = vec2(-0.15, 1.03 + 0.035 * chop);
    vec2 hr = vec2(0.16 + 0.04 * sin(time * 3.1) * gWork, 1.04 + 0.025 * sin(time * 9.0 + 1.0) * gWork);
    float fan = 1e3;
    if (YAKITORI) {
      // Fanning the charcoal with a round uchiwa.
      hl = vec2(-0.22 + 0.05 * sin(time * 9.0) * gWork, 1.08);
      fan = sdEllipse(r, hl + vec2(-0.06, 0.07), vec2(0.075 + 0.02 * sin(time * 9.0) * gWork, 0.09));
    }
    float arms = min(sdCapsule(r, vec2(-0.2, 1.37), vec2(-0.25, 1.13), 0.055), sdCapsule(r, vec2(-0.25, 1.13), hl, 0.045));
    arms = min(arms, min(sdCapsule(r, vec2(0.2, 1.37), vec2(0.26, 1.13), 0.055), sdCapsule(r, vec2(0.26, 1.13), hr, 0.045)));
    float d = min(min(head, neck), min(torso, arms));
    part = 0.0;
    if (torso < 0.0 && r.y < 1.12 && !KISSA) part = 4.0;
    if (KISSA && torso < 0.0 && abs(r.x) > 0.06 && r.y < 1.3) part = 4.0;
    if (neck < 0.0 || (min(length(r - hl), length(r - hr)) < 0.05)) part = 2.0;
    if (head < 0.0) {
      part = r.y > hc.y + 0.02 ? 1.0 : 2.0;
      if (!KISSA && abs(r.y - hc.y - 0.06) < 0.025) part = 3.0;
      if (RAMEN && r.y > hc.y + 0.05) part = 3.0;
    }
    if (fan < 0.0) part = 5.0;
    return min(d, fan);
  }

  // Steam or smoke: a soft plume rising from r = 0.
  float plume(vec2 r, float id, float spread) {
    if (r.y < 0.0) return 0.0;
    float drift = 0.06 * sin(r.y * 2.0 - time * 0.7 + id) + 0.12 * r.y * sin(time * 0.13 + id);
    float w = 0.1 + r.y * spread;
    vec2 s = vec2((r.x - drift) * 5.0, r.y * 3.5 - time * 0.9 + id * 7.0);
    float n = 0.6 * vnoise(s) + 0.4 * vnoise(s * 2.3 + vec2(3.0, -time * 0.8));
    float a = exp(-pow((r.x - drift) / w, 2.0)) * smoothstep(0.0, 0.1, r.y) * (1.0 - smoothstep(0.3, 1.2, r.y));
    return clamp(a * smoothstep(0.25, 0.75, n) * 1.4, 0.0, 1.0);
  }

  // Everything seen through the glass along ray v from pane point q.
  vec3 room(vec2 q, vec3 v) {
    vec3 p = vec3(q.x, q.y + halfH, 0.0);
    if (abs(v.x) < 1e-4) v.x = 1e-4;
    if (abs(v.y) < 1e-4) v.y = 1e-4;
    vec3 inv = 1.0 / v;

    float tx = ((v.x > 0.0 ? roomW * 0.5 : -roomW * 0.5) - p.x) * inv.x;
    float ty = ((v.y > 0.0 ? ceilH : 0.0) - p.y) * inv.y;
    float tz = (-depth - p.z) * inv.z;
    float t = min(min(tx, ty), tz);
    vec3 h = p + v * t;

    vec3 col;
    vec3 n;
    vec3 emit = vec3(0.0);
    float face;
    if (t == tz) {
      n = vec3(0.0, 0.0, 1.0);
      face = 0.0;
      col = backWall(h, emit);
    } else if (t == ty) {
      face = 1.0;
      if (v.y > 0.0) {
        n = vec3(0.0, -1.0, 0.0);
        if (RAMEN) {
          // Flush light panels in a white ceiling.
          col = vec3(0.75, 0.74, 0.71);
          for (int i = 0; i < 3; i++) {
            vec2 d = abs(h.xz - gLamp[i].xz);
            if (d.x < 0.55 && d.y < 0.1) {
              col = vec3(0.9);
              emit = lampColor * (${f(PANEL)} * (0.85 + 0.15 * smoothstep(0.1, 0.0, d.y)));
            }
          }
        } else {
          // Dark boards between beams.
          col = woodColor * 0.55 * mix(0.95, 0.8 + 0.2 * smoothstep(0.002, 0.006, seam(h.x, 0.18)), detail(0.06));
          if (fract(h.z / 0.9 + 0.2) < 0.13) col *= 0.55;
        }
      } else {
        n = vec3(0.0, 1.0, 0.0);
        float g = min(seam(h.x, 0.3), seam(h.z, 0.3));
        col = KISSA ? vec3(0.24, 0.14, 0.08) : vec3(0.17, 0.165, 0.16);
        if (KISSA) col *= 0.8 + 0.2 * step(0.5, fract(floor(h.x / 0.3) * 0.5 + floor(h.z / 0.3) * 0.5));
        col *= mix(0.95, 0.75 + 0.25 * smoothstep(0.002, 0.005, g), detail(0.1));
        // The counter's overhang shadows the floor in front of it.
        if (!KISSA || h.z < cz0) col *= 0.45 + 0.55 * smoothstep(cz0, cz0 + 0.6, h.z);
      }
    } else {
      face = 2.0;
      n = vec3(-sign(h.x), 0.0, 0.0);
      col = wallColor * 0.9 * (0.9 + 0.1 * vnoise(h.zy * 2.5));
      if (h.y < 1.0) col = woodColor * 0.75;
      // A poster or a calendar on each side.
      float side = sign(h.x);
      float pz = -depth * (0.36 + 0.22 * hash(40.0 + side));
      vec2 r = vec2(h.z - pz, h.y - 1.62);
      if (abs(r.x) < 0.22 && abs(r.y) < 0.3) {
        float k = hash(42.0 + side);
        if (k < 0.5) {
          // A beer poster: a bright figure on a blue-to-gold ground.
          col = mix(vec3(0.75, 0.48, 0.12), vec3(0.12, 0.22, 0.5), smoothstep(-0.3, 0.3, r.y));
          if (length((r - vec2(0.0, -0.02)) / vec2(0.09, 0.21)) < 1.0) col = vec3(0.85, 0.68, 0.58);
          if (r.y < -0.2) col = vec3(0.85, 0.82, 0.75);
        } else {
          // A calendar: a picture over a grid of days.
          col = vec3(0.85, 0.84, 0.8);
          vec2 g = abs(fract((r + vec2(0.22, 0.3)) / vec2(0.063, 0.05)) - 0.5);
          if (r.y < 0.06) col *= mix(0.9, 1.0 - 0.3 * step(0.42, max(g.x, g.y)), detail(0.02));
          else col = mix(vec3(0.3, 0.45, 0.35), vec3(0.6, 0.55, 0.5), vnoise(r * 12.0));
        }
      }
    }
    col = col * lightAt(h, n) * occl(h, face) + emit;

    // The kitchen at the back: stockpots and their steam (ramen).
    if (RAMEN) {
      float zp = cookZ - 0.45;
      float tp = -zp * -inv.z;
      if (tp < t) {
        vec3 hp = p + v * tp;
        float steam = 0.0;
        for (int i = 0; i < 2; i++) {
          float px0 = (i == 0 ? -0.6 : 0.5) + (hash(60.0 + float(i)) - 0.5) * 0.3;
          vec2 r = hp.xy - vec2(px0, 0.85);
          float d = sdBox(r - vec2(0.0, 0.26), vec2(0.2, 0.26));
          float m = coverAt(d, 2.5);
          vec3 a = vec3(0.45, 0.46, 0.47) * (0.75 + 0.25 * smoothstep(0.2, -0.1, r.x));
          vec3 c = a * lightAt(hp, vec3(0.0, 0.3, 0.95));
          c += lampColor * (0.4 * power) * (1.0 - smoothstep(0.0, 0.02, abs(r.x + 0.08))) * step(r.y, 0.5);
          c = mix(c, vec3(0.03), step(abs(r.y - 0.52), 0.015) * step(abs(r.x), 0.21));
          col = mix(col, c, m);
          if (m > 0.5) t = tp;
          steam = max(steam, plume(hp.xy - vec2(px0, 1.37), float(i), 0.45));
        }
        col = mix(col, lightAt(hp, vec3(0.0, 0.0, 1.0)) * 0.55, steam * 0.6);
      }
    }

    // The cook.
    {
      float tp = -cookZ * -inv.z;
      if (tp < t) {
        vec3 hp = p + v * tp;
        float part;
        float d = cook(vec2(hp.x - gCookX, hp.y), part);
        float m = coverAt(d, 2.0);
        if (m > 0.0) {
          vec3 a = vec3(0.7, 0.69, 0.64);
          if (RAMEN) a = vec3(0.04, 0.04, 0.045);
          if (YAKITORI) a = vec3(0.68, 0.67, 0.62);
          if (KISSA) a = vec3(0.75, 0.74, 0.7);
          if (part > 0.5) a = part < 1.5 ? vec3(0.03, 0.025, 0.02) : part < 2.5 ? vec3(0.45, 0.3, 0.22) : part < 3.5 ? (YAKITORI ? vec3(0.05) : vec3(0.82, 0.8, 0.74)) : part < 4.5 ? (KISSA ? vec3(0.03) : vec3(0.06, 0.08, 0.17)) : vec3(0.6, 0.48, 0.32);
          vec3 c = a * lightAt(hp, vec3(0.0, 0.35, 0.94));
          col = mix(col, c, m);
          if (m > 0.5) t = tp;
        }
      }
    }

    // On the back of the counter: the charcoal grill and its smoke
    // (yakitori), siphons over their burners (kissa).
    if (YAKITORI || KISSA) {
      float zg = cz1 - 0.08;
      float tp = -zg * -inv.z;
      if (tp < t) {
        vec3 hp = p + v * tp;
        if (YAKITORI) {
          vec2 r = hp.xy - vec2(gGrillX, ctop + LEDGE_H);
          float d = sdBox(r - vec2(0.0, 0.05), vec2(0.5, 0.07));
          float m = coverAt(d, 2.0);
          vec3 c = vec3(0.04) * lightAt(hp, vec3(0.0, 0.0, 1.0));
          // Skewers along the top, the coals glowing between them.
          float sk = step(abs(fract(r.x / 0.045) - 0.5), 0.18) * step(abs(r.y - 0.13), 0.012) * step(abs(r.x), 0.46);
          float flick = 0.8 + 0.2 * vnoise(vec2(r.x * 12.0, time * 3.0));
          vec3 ember = vec3(1.0, 0.3, 0.06) * ${f(EMBER)} * flick * (1.0 - smoothstep(0.0, 0.03, abs(r.y - 0.12))) * step(abs(r.x), 0.47);
          col = mix(col, c, m);
          col += ember * (1.0 - sk);
          col = mix(col, vec3(0.25, 0.14, 0.07) * lightAt(hp, vec3(0.0, 0.5, 0.85)), sk);
          if (m > 0.5) t = tp;
          float smoke = plume(r - vec2(0.0, 0.14), 3.0, 0.7) + 0.6 * plume(r - vec2(0.3, 0.14), 5.0, 0.6);
          vec3 sc = vec3(0.55, 0.55, 0.56) * lightAt(hp + vec3(0.0, 0.2, 0.0), vec3(0.0, 0.0, 1.0)) * 0.6 + vec3(1.0, 0.35, 0.1) * 0.08 * smoothstep(0.5, 0.0, r.y);
          col = mix(col, sc, clamp(smoke, 0.0, 1.0) * 0.55);
        } else {
          for (int i = 0; i < 2; i++) {
            vec2 r = hp.xy - vec2(gCookX * 0.3 + (float(i) - 0.5) * 0.42, ctop + LEDGE_H);
            float bulb = sdEllipse(r, vec2(0.0, 0.11), vec2(0.06, 0.065));
            float tube = sdBox(r - vec2(0.0, 0.3), vec2(0.04, 0.12));
            float stand = sdBox(r - vec2(0.0, 0.02), vec2(0.07, 0.02));
            float d = min(min(bulb, tube), stand);
            float m = coverAt(d, 2.0) * (stand < 0.0 ? 1.0 : 0.55);
            vec3 c = (bulb < 0.0 ? vec3(0.12, 0.06, 0.03) : vec3(0.3, 0.32, 0.33)) * lightAt(hp, vec3(0.0, 0.3, 0.95));
            c += lampColor * (0.5 * power) * (1.0 - smoothstep(0.0, 0.008, abs(r.x + 0.025))) * step(stand, 0.0);
            col = mix(col, c, m);
            // The blue flame under each.
            col += vec3(0.2, 0.35, 1.0) * 1.2 * (1.0 - smoothstep(0.0, 0.012, sdEllipse(r, vec2(0.0, 0.04), vec2(0.012, 0.018 + 0.004 * sin(time * 13.0 + float(i))))));
          }
        }
      }
    }

    // The counter: its front, the top, the ledge behind.
    {
      float zl = cz1 + LEDGE_D;
      float tf = -cz0 * -inv.z;
      if (tf < t) {
        vec3 hf = p + v * tf;
        if (hf.y < ctop && hf.x > span.x && hf.x < span.y) {
          vec3 a = woodColor * (0.8 + 0.2 * vnoise(vec2(hf.x * 1.5, hf.y * 25.0)));
          a *= mix(0.95, 0.8 + 0.2 * smoothstep(0.001, 0.004, seam(hf.x, 0.12)), detail(0.06));
          if (hf.y < 0.09) a *= 0.25;
          vec3 c = a * lightAt(hf, vec3(0.0, 0.0, 1.0)) * (0.55 + 0.45 * smoothstep(0.0, 0.6, hf.y));
          c *= 0.55 + 0.45 * smoothstep(0.0, 0.1, ctop - hf.y);
          // The rounded front edge of the top catches the lamps.
          c += lampColor * (0.25 * power) * smoothstep(ctop - 0.03, ctop, hf.y);
          col = c;
          t = tf;
        }
      }
      if (v.y < 0.0) {
        float tt = (ctop - p.y) * inv.y;
        vec3 ht = p + v * tt;
        if (tt > 0.0 && tt < t && ht.z < cz0 + 0.03 && ht.z > zl && ht.x > span.x && ht.x < span.y) {
          vec3 a = woodColor * 1.2 * (0.85 + 0.15 * vnoise(vec2(ht.x * 0.8, ht.z * 30.0)));
          vec3 c = a * lightAt(ht, vec3(0.0, 1.0, 0.0));
          // Lacquer: soft highlights of the lamps.
          vec3 rv = reflect(v, vec3(0.0, 1.0, 0.0));
          for (int i = 0; i < 3; i++) {
            vec3 ld = normalize(gLamp[i] - ht);
            c += lampColor * (0.35 * power) * pow(max(dot(rv, ld), 0.0), 40.0);
          }
          col = c;
          t = tt;
        }
      }
      float tl = -zl * -inv.z;
      if (tl < t) {
        vec3 hl = p + v * tl;
        if (hl.y > ctop - 0.01 && hl.y < ctop + LEDGE_H && hl.x > span.x && hl.x < span.y) {
          col = woodColor * 0.75 * lightAt(hl, vec3(0.0, 0.0, 1.0));
          t = tl;
        }
      }
      if (v.y < 0.0) {
        float tt = (ctop + LEDGE_H - p.y) * inv.y;
        vec3 ht = p + v * tt;
        if (tt > 0.0 && tt < t && ht.z < zl && ht.z > cz1 && ht.x > span.x && ht.x < span.y) {
          col = woodColor * 1.05 * lightAt(ht, vec3(0.0, 1.0, 0.0));
          t = tt;
        }
      }
    }

    // Plates on the ledge, glasses and bowls on the top.
    for (int layer = 0; layer < 2; layer++) {
      float zi = layer == 0 ? cz1 + LEDGE_D * 0.5 : cz0 - 0.16;
      float base = layer == 0 ? ctop + LEDGE_H : ctop;
      float tp = -zi * -inv.z;
      if (tp >= t) continue;
      vec3 hp = p + v * tp;
      float cw = 0.28;
      float c = floor(hp.x / cw);
      float id = c + float(layer) * 17.0;
      if (hp.x < span.x + 0.1 || hp.x > span.y - 0.1 || h21(vec2(id, 50.0)) > (KISSA ? 0.3 : 0.55)) continue;
      vec2 r = vec2(hp.x - (c + 0.5) * cw - (h21(vec2(id, 51.0)) - 0.5) * cw * 0.4, hp.y - base);
      float k = h21(vec2(id, 52.0));
      float d;
      vec3 a;
      vec3 e = vec3(0.0);
      if (layer == 0) {
        // A platter, or a bowl.
        d = k < 0.5 ? sdBox(r - vec2(0.0, 0.012), vec2(0.1, 0.01)) - 0.004 : sdEllipse(r, vec2(0.0, 0.03), vec2(0.07, 0.035));
        d = max(d, -r.y);
        a = k < 0.25 ? vec3(0.1, 0.12, 0.2) : vec3(0.75, 0.7, 0.62);
      } else if (RAMEN || k < 0.3) {
        // A bowl.
        d = max(sdEllipse(r, vec2(0.0, 0.07), vec2(0.09, 0.075)), r.y - 0.075);
        d = max(d, -r.y);
        a = RAMEN ? vec3(0.62, 0.08, 0.05) : vec3(0.7, 0.66, 0.6);
        if (RAMEN && r.y > 0.055) a = vec3(0.75, 0.73, 0.68);
      } else if (k < 0.7 && !KISSA) {
        // A beer mug, amber with a head of foam, lit through.
        d = sdBox(r - vec2(0.0, 0.075), vec2(0.035, 0.075));
        a = r.y > 0.13 ? vec3(0.85, 0.83, 0.78) : vec3(0.5, 0.28, 0.05);
        if (r.y <= 0.13) e = lampColor * vec3(1.0, 0.65, 0.2) * (0.22 * power);
      } else {
        // A tokkuri of sake (a sugar pot, in the kissa).
        d = min(sdEllipse(r, vec2(0.0, 0.06), vec2(0.038, 0.06)), sdCapsule(r, vec2(0.0, 0.08), vec2(0.0, 0.15), 0.014));
        a = vec3(0.7, 0.68, 0.6);
      }
      float m = coverAt(d, 1.5);
      col = mix(col, a * lightAt(hp, vec3(0.0, 0.5, 0.86)) + e, m);
      if (m > 0.5) t = tp;
    }

    // The lamps: pendants over the counter (and the kissa's table).
    if (!RAMEN) {
      for (int i = 0; i < 3; i++) {
        vec3 lp = gLamp[i];
        float tp = -lp.z * -inv.z;
        vec3 lc = lampColor * power;
        float tBefore = t;
        if (tp < t) {
          vec3 hp = p + v * tp;
          vec2 r = hp.xy - lp.xy;
          float yy = clamp((0.08 - r.y) / 0.16, 0.0, 1.0);
          float m = cover(max(abs(r.x) - mix(0.05, 0.16, yy), abs(r.y) - 0.08));
          float flex = cover(max(abs(r.x) - 0.004, 0.08 - r.y)) * step(r.y, ceilH - lp.y);
          col = mix(col, vec3(0.01), flex);
          vec3 sc;
          if (KISSA) {
            // Amber glass, glowing.
            sc = lc * vec3(1.0, 0.62, 0.3) * ${f(SHADE_GLOW)} * (0.7 + 0.6 * yy) * (0.85 + 0.15 * sin(r.x * 90.0));
          } else if (IZAKAYA) {
            // White glass, lit through.
            sc = lc * ${f(SHADE_GLOW)} * (0.6 + 0.6 * yy);
          } else {
            // Enamelled steel: dark green outside, bright along the rim.
            sc = vec3(0.04, 0.07, 0.05) * lightAt(hp, vec3(0.0, 0.6, 0.8)) + lc * 0.9 * smoothstep(0.85, 1.0, yy);
          }
          col = mix(col, sc, m);
          if (m > 0.5) t = tp;
        }
        // From below: the lit inside of the shade, and the bulb.
        if (v.y > 0.0) {
          float tr = (lp.y - 0.08 - p.y) * inv.y;
          vec3 hr = p + v * tr;
          float dr = length(hr.xz - lp.xz);
          if (tr > 0.0 && tr < tBefore && dr < 0.16) {
            col = lc * (0.5 + 0.4 * smoothstep(0.16, 0.0, dr));
            col = mix(col, lampColor * ${f(BULB)}, 1.0 - smoothstep(0.03, 0.04, dr));
            t = tr;
          }
        }
      }
    }

    // The stools along the counter and the customers on them.
    if (!KISSA) {
      float zs = cz0 + 0.42;
      float tp = -zs * -inv.z;
      if (tp < t) {
        vec3 hp = p + v * tp;
        float si = floor((hp.x - gSeat0) / SEAT_PITCH + 0.5);
        float last = floor((span.y - 0.25 - gSeat0) / SEAT_PITCH);
        if (si >= 0.0 && si <= last) {
          vec2 r = vec2(hp.x - gSeat0 - si * SEAT_PITCH, hp.y);
          bool sat = h21(vec2(si, 7.0)) < 0.4 || si == gSeatA || si == gSeatB;
          vec3 lit = lightAt(hp, vec3(0.0, 0.45, 0.89));
          float soft = gAA * 2.0 + 0.006;
          float hit = 0.0;
          vec3 suit = SUIT[int(h21(vec2(si, 9.0)) * 5.99)];
          if (sat) {
            // Legs, hanging behind the stool to its foot ring.
            float dl = min(sdCapsule(r, vec2(-0.08, 0.62), vec2(-0.1, 0.27), 0.05), sdCapsule(r, vec2(0.08, 0.62), vec2(0.1, 0.27), 0.05));
            float m = 1.0 - smoothstep(-soft, soft, dl);
            col = mix(col, suit * 0.6 * lit, m);
            hit = max(hit, m);
          }
          // The stool: a round vinyl seat on a chrome column.
          float seat = sdBox(r - vec2(0.0, 0.67), vec2(0.16, 0.035)) - 0.015;
          float leg = min(sdBox(r - vec2(0.0, 0.34), vec2(0.022, 0.32)), sdBox(r - vec2(0.0, 0.012), vec2(0.15, 0.012)));
          leg = min(leg, sdBox(r - vec2(0.0, 0.26), vec2(0.12, 0.007)));
          float ms = cover(min(seat, leg));
          vec3 sa = seat < leg ? (YAKITORI ? vec3(0.2, 0.12, 0.07) : vec3(0.42, 0.05, 0.04)) * lit : vec3(0.12) * lit + lampColor * (0.3 * power) * (1.0 - smoothstep(0.0, 0.01, abs(r.x + 0.008)));
          col = mix(col, sa, ms);
          hit = max(hit, ms);
          if (sat) {
            float part;
            float d = sitter(r, si, part);
            float m = 1.0 - smoothstep(-soft, soft, d);
            vec3 a = suit;
            if (part > 0.5) a = part < 1.5 ? mix(vec3(0.02, 0.018, 0.016), vec3(0.3, 0.3, 0.3), step(0.85, h21(vec2(si, 10.0)))) : part < 2.5 ? vec3(0.42, 0.28, 0.2) : vec3(0.5, 0.3, 0.06);
            vec3 c = a * lit;
            // Lit from beyond: a rim of lamp light round the silhouette.
            c += lampColor * (0.22 * power) * (1.0 - smoothstep(-0.03, 0.0, -d)) * smoothstep(0.7, 1.4, r.y);
            col = mix(col, c, m);
            hit = max(hit, m);
          }
          if (hit > 0.5) t = tp;
        }
      }
    }

    // The kissa: a table by the window, two people at it.
    if (KISSA) {
      float tp = TABLE_Z * -inv.z;
      if (tp < t) {
        vec3 hp = p + v * tp;
        vec2 r = vec2(hp.x - gTableX, hp.y);
        vec3 lit = lightAt(hp, vec3(0.0, 0.4, 0.92));
        float soft = gAA * 2.0 + 0.006;
        float hit = 0.0;
        for (int i = 0; i < 2; i++) {
          float s = i == 0 ? -1.0 : 1.0;
          vec2 cr = vec2((r.x - s * 0.52) * -s, r.y);
          // A chair in profile: red velvet seat and back.
          float ch = min(sdBox(cr - vec2(0.0, 0.44), vec2(0.21, 0.035)), sdBox(cr - vec2(-0.2, 0.72), vec2(0.03, 0.28)));
          ch = min(ch, min(sdBox(cr - vec2(-0.17, 0.21), vec2(0.015, 0.21)), sdBox(cr - vec2(0.17, 0.21), vec2(0.015, 0.21))));
          float m = cover(ch);
          col = mix(col, vec3(0.32, 0.05, 0.05) * lit, m);
          hit = max(hit, m);
          if (i == 0 || hash(47.0) < 0.8) {
            float part;
            float d = profileSitter(cr - vec2(0.0, 0.0), 20.0 + float(i), part);
            m = 1.0 - smoothstep(-soft, soft, d);
            vec3 a = SUIT[int(hash(48.0 + float(i)) * 5.99)];
            if (part > 0.5) a = part < 1.5 ? vec3(0.03, 0.025, 0.02) : part < 2.5 ? vec3(0.45, 0.31, 0.23) : part < 3.5 ? vec3(0.8, 0.78, 0.72) : a * 0.6;
            vec3 c = a * lit + lampColor * (0.18 * power) * (1.0 - smoothstep(-0.03, 0.0, -d)) * smoothstep(0.9, 1.3, r.y);
            col = mix(col, c, m);
            hit = max(hit, m);
          }
        }
        // The table: a round marble top on a pedestal, cups on it.
        float tb = min(sdBox(r - vec2(0.0, 0.7), vec2(0.32, 0.02)), min(sdBox(r - vec2(0.0, 0.35), vec2(0.025, 0.35)), sdBox(r - vec2(0.0, 0.012), vec2(0.2, 0.012))));
        float cups = min(sdBox(r - vec2(-0.15, 0.75), vec2(0.03, 0.028)), sdBox(r - vec2(0.17, 0.745), vec2(0.045, 0.025)));
        float m = cover(min(tb, cups));
        vec3 ta = r.y > 0.68 && tb < cups ? vec3(0.78, 0.77, 0.74) : tb < cups ? vec3(0.06) : vec3(0.8, 0.78, 0.72);
        col = mix(col, ta * lit, m);
        hit = max(hit, m);
        if (hit > 0.5) t = tp;
      }
    }

    // The ticket machine just inside the ramen shop's door.
    if (RAMEN) {
      float tp = 0.32 * -inv.z;
      if (tp < t) {
        vec3 hp = p + v * tp;
        vec2 r = vec2(hp.x - gTableX, hp.y);
        float d = sdBox(r - vec2(0.0, 0.88), vec2(0.28, 0.88));
        float m = cover(d);
        if (m > 0.0) {
          vec3 c = vec3(0.12, 0.13, 0.14) * lightAt(hp, vec3(0.0, 0.2, 0.98));
          // Rows of lit buttons, a few dark (sold out), a coin slot.
          vec2 g = (r - vec2(-0.22, 1.0)) / vec2(0.11, 0.065);
          vec2 id = floor(g);
          if (id.x >= 0.0 && id.x < 4.0 && id.y >= 0.0 && id.y < 9.0) {
            vec2 fq = abs(fract(g) - 0.5);
            float b = step(fq.x, 0.4) * step(fq.y, 0.36);
            float k = h21(id + 70.0);
            vec3 lc = k < 0.12 ? vec3(0.0) : k < 0.3 ? vec3(1.0, 0.82, 0.3) : k < 0.4 ? vec3(1.0, 0.3, 0.2) : vec3(0.95, 0.95, 0.9);
            c = mix(c, lc * ${f(LCD)}, b * mix(0.75, 1.0, detail(0.03)));
          }
          if (abs(r.x - 0.12) < 0.05 && abs(r.y - 0.78) < 0.08) c = vec3(0.6, 0.62, 0.6) * lightAt(hp, vec3(0.0, 0.0, 1.0));
          c += vec3(0.1, 1.0, 0.3) * 0.8 * (1.0 - smoothstep(0.004, 0.008, length(r - vec2(-0.12, 0.8))));
          col = mix(col, c, m);
          if (m > 0.5) t = tp;
        }
      }
    }
    return col;
  }

  // The light the panes glow with when the room is scattered by frosting or
  // mist: roughly what the lamps put on the near side of the counter.
  vec3 haze() {
    return lightAt(vec3(0.0, 1.3, -0.3), vec3(0.0, 0.0, -1.0)) * 0.38 + gTvCol * 0.03;
  }

  // How much of this point of the door is figured glass, by kind.
  float frostAt(float y, float panel) {
    float a = gAA;
    if (IZAKAYA) {
      bool outer = panel < 0.5 || panel > 2.5;
      float low = 1.0 - smoothstep(0.9 - a, 0.9 + a, y);
      if (!outer) return low;
      // The outer panels are figured all over but for a clear strip at eye level.
      return 1.0 - smoothstep(-a, a, 0.15 - abs(y - 1.48));
    }
    if (YAKITORI) return 1.0 - smoothstep(0.98 - a, 0.98 + a, y);
    if (RAMEN) return 1.0 - smoothstep(0.45 - a, 0.45 + a, y);
    return 0.0;
  }

  void main() {
    vec2 q = vLocal.xy;
    vec3 v0 = normalize(vDir);
    float px = max(length(fwidth(q)), 1e-5);
    gAA = 0.004 + 1.5 * px;
    gPx = px;

    // The shop's fixed arrangement.
    gLamp[0] = lamp0;
    gLamp[1] = lamp1;
    gLamp[2] = lamp2;
    gTv = KISSA ? 0.0 : 1.0;
    float tvSide = hash(1.0) < 0.5 ? -1.0 : 1.0;
    gTvPos = vec3(tvSide * (roomW * 0.5 - 0.5), 2.16, -depth);
    gDoorX = KISSA ? (hash(2.0) - 0.5) * 0.6 : -tvSide * (roomW * 0.5 - 1.2 - 0.4 * hash(3.0));
    gTableX = KISSA ? tableX : span.x - 0.38;
    gGrillX = (hash(5.0) - 0.5) * 0.6;
    gSeat0 = span.x + 0.32;
    gSeatA = floor((-0.5 - gSeat0) / SEAT_PITCH + 0.5);
    gSeatB = gSeatA + 2.0;

    // The cook works along the counter, with spells of busy hands.
    float base = (hash(6.0) - 0.5) * 0.8;
    gCookX = base + 0.45 * sin(time * 0.083 + seed) + 0.15 * sin(time * 0.31 + seed * 2.0);
    gCookX = clamp(gCookX, span.x + 0.5, span.y - 0.5);
    if (YAKITORI) gCookX = mix(gCookX, gGrillX, 0.7);
    gWork = smoothstep(-0.2, 0.4, sin(time * 0.21 + seed * 3.0));

    // The television: mostly blue-white, a scene cut every few seconds.
    gTvCol = vec3(0.0);
    if (gTv > 0.5) {
      float u = time * 0.2 + 0.5 * sin(time * 0.071 + seed) + hash(7.0) * 9.0;
      float cut = floor(u);
      float hue = h21(vec2(cut, 8.7));
      vec3 tint = hue < 0.55 ? vec3(0.45, 0.58, 1.0) : hue < 0.85 ? vec3(0.7, 0.75, 0.85) : vec3(0.95, 0.7, 0.45);
      float flick = 0.88 + 0.12 * sin(time * 11.0 + seed) * sin(time * 3.7 + cut);
      gTvCol = tint * (0.5 + 0.5 * h21(vec2(cut, 8.1))) * flick * ${f(TV)};
    }

    float y = q.y + halfH;
    float pw = halfW * 0.5;
    float panel = clamp(floor((q.x + halfW) / pw), 0.0, 3.0);
    float frost = frostAt(y, panel);

    // Condensation, thick low down, with clear runs where drops have
    // slid through it; a drop is creeping down each run.
    float colW = 0.03;
    float cx = floor(q.x / colW);
    float runK = h21(vec2(cx, 90.0));
    float xd = (cx + 0.5) * colW + (h21(vec2(cx, 91.0)) - 0.5) * colW * 0.5 + 0.003 * sin(y * 25.0 + cx);
    float head = 0.75 - fract(time * (0.004 + 0.006 * runK) + runK * 7.0) * 0.8;
    float run = runK < 0.45 ? (1.0 - smoothstep(0.0015, 0.004, abs(q.x - xd))) * step(head, y) : 0.0;
    float mist = cond * ${f(CONDENSATION)} * (1.0 - smoothstep(0.12, 0.6 + 0.35 * vnoise(q * vec2(2.0, 1.0) + seed), y));
    mist *= 0.75 + 0.25 * vnoise(q * 14.0);
    mist *= 1.0 - run * smoothstep(0.004, 0.0015, px);
    float bead = runK < 0.45 ? 1.0 - smoothstep(0.0, 0.004 + px, length((q - vec2(xd, head - halfH)) / vec2(1.0, 1.4))) : 0.0;

    // Figured glass and mist bend the view; frosting much more.
    vec3 v = v0;
    vec2 pq = q * 38.0 + v0.xy / max(-v0.z, 0.2) * 2.0;
    vec2 wob = vec2(vnoise(pq), vnoise(pq + 7.3)) - 0.5;
    v.xy += wob * (0.03 * mist + 0.22 * frost);
    v = normalize(v);
    v.z = min(v.z, -0.02);
    vec3 col = room(q, v);

    vec3 hz = haze();
    // Figured glass: the room dissolves into its own light, shapes near the
    // glass left as soft shadows; a pebbled pattern that swims as you move.
    float pat = 0.6 * vnoise(pq * 2.2) + 0.4 * vnoise(pq * 4.7 + 5.0);
    vec3 fr = mix(col, hz * 1.1 + col * 0.25, ${f(FROST_MIX)}) * mix(1.0, 0.8 + 0.4 * pat, detail(0.01));
    col = mix(col, fr, frost);
    col = mix(col, hz * 0.9 + col * 0.15, clamp(mist, 0.0, 1.0) * 0.8);
    // Drops gather the room light low in each and run dark at the rim.
    col += bead * (hz * 0.5 + vec3(0.02)) - bead * col * 0.3;

    // Paper notices taped up inside the glass, lit through.
    if (!KISSA) {
      float np = IZAKAYA ? 0.0 : RAMEN ? 3.0 : 1.0;
      vec2 nr = vec2(q.x + halfW - (np + 0.5) * pw - (hash(9.0) - 0.5) * 0.25, y - 1.43);
      if (abs(nr.x) < 0.105 && abs(nr.y) < 0.148) {
        vec3 paper = vec3(0.9, 0.88, 0.8) * hz * 0.85;
        // Handwriting in vertical columns, right to left.
        float colI = floor((nr.x + 0.09) / 0.03);
        float ch = floor((nr.y + 0.13) / 0.03);
        vec2 cl = vec2(fract((nr.x + 0.09) / 0.03) - 0.5, fract((nr.y + 0.13) / 0.03) - 0.5);
        float len = 3.0 + floor(h21(vec2(colI, 33.0)) * 6.0);
        float ink = step(abs(cl.x), 0.3) * step(abs(cl.y), 0.38) * step(8.0 - len, ch) * step(ch, 8.0) * step(0.0, colI) * step(colI, 5.0);
        ink *= mix(0.4, step(0.4, h21(vec2(colI, ch) + floor((cl + 0.5) * 3.0) * 7.1)), detail(0.006));
        paper = mix(paper, paper * 0.15, ink * 0.85);
        // Tape at the corners.
        if (abs(abs(nr.x) - 0.09) < 0.02 && abs(abs(nr.y) - 0.135) < 0.015) paper *= 1.08;
        col = paper;
      }
    }

    // The kissa's lace café curtain on a rod across the middle of the glass.
    if (KISSA) {
      float zc = 0.05;
      vec2 c = (vec3(q, 0.0) + v0 * (zc / -v0.z)).xy;
      float cy = c.y + halfH;
      if (cy > 0.72 && cy < 1.36) {
        vec3 back = lightAt(vec3(c.x, cy, -zc - 0.1), vec3(0.0, 0.0, -1.0));
        float fold = 0.5 + 0.5 * sin(c.x * 55.0 + sin(c.x * 9.0) * 2.0);
        float lace = 0.5 + 0.5 * sin(c.x * 170.0) * sin(cy * 170.0 + sin(c.x * 40.0));
        lace = mix(0.5, lace, detail(0.004));
        float hem = smoothstep(0.72, 0.76, cy) * (0.7 + 0.3 * step(0.5, fract(c.x * 30.0)) * step(cy, 0.78));
        col = mix(col, vec3(0.9, 0.88, 0.82) * back * (0.3 + 0.15 * fold), (0.4 + 0.25 * lace) * hem);
        col = mix(col, vec3(0.08, 0.06, 0.04), cover(abs(cy - 1.345) - 0.008));
      }
    }

    // A little grime along the bottom of the panes.
    float dirt = smoothstep(0.5, 0.9, vnoise(q * vec2(4.0, 9.0) + 11.0)) * 0.4 + 0.5 * (1.0 - smoothstep(0.0, 0.25, y - 0.08));
    col *= 1.0 - 0.15 * clamp(dirt, 0.0, 1.0);

    // And the glass reflects the street, by Fresnel; the panels sit on two
    // tracks and are never quite flat, so the reflection breaks between them.
    vec2 tilt = vec2(h21(vec2(panel, 80.0)), h21(vec2(panel, 81.0))) - 0.5;
    tilt = tilt * 0.02 + (vec2(vnoise(q * 2.5 + 40.0), vnoise(q * 2.5 + 47.0)) - 0.5) * 0.01;
    vec3 nrm = normalize(vec3(tilt + wob * 0.04 * frost, 1.0));
    vec3 rd = reflect(v0, nrm);
    float cosT = clamp(-dot(v0, nrm), 0.0, 1.0);
    float fres = min((0.04 + 0.96 * pow(1.0 - cosT, 5.0)) * ${f(REFLECT)}, 1.0);
    vec3 env;
    if (hasEnv > 0.5) {
      vec3 wd = vRight * rd.x + vUp * rd.y + vOut * rd.z;
      env = textureLod(envTex, envRot * wd, envLod * (1.0 + 2.0 * frost + 2.0 * mist)).rgb * envAmt;
    } else {
      env = rd.y > 0.0 ? vec3(0.04, 0.045, 0.07) : vec3(0.02, 0.025, 0.035) * (0.8 + 0.4 * hN(floor(rd.xz * 40.0)));
    }
    col = col * (1.0 - fres) + env * fres;
    gl_FragColor = vec4(min(col, vec3(8.0)), 1.0);
    #include <fog_fragment>
  }
`;

const shared = {
  time: { value: 0 },
  envTex: { value: null as Texture | null },
  envRot: { value: new Matrix3() },
  envLod: { value: 0 },
  envAmt: { value: 1 },
  hasEnv: { value: 0 },
};
const rotation = new Matrix4();

/** Point the glass at whatever prefiltered environment the scene has now. */
function syncEnvironment(scene: Scene): void {
  const env = scene.environment as (Texture & { isPMREMTexture?: boolean }) | null;
  if (!env || env.isPMREMTexture !== true || !env.mipmaps?.length) {
    shared.hasEnv.value = 0;
    return;
  }
  shared.envTex.value = env;
  const maxLod = env.mipmaps.length - 1;
  shared.envLod.value = maxLod * GLASS_ROUGH * (2 - GLASS_ROUGH);
  shared.envAmt.value = scene.environmentIntensity;
  shared.envRot.value.setFromMatrix4(rotation.makeRotationFromEuler(scene.environmentRotation)).transpose();
  shared.hasEnv.value = 1;
}

/** Advance the cooks, the customers, the steam and the televisions. */
export function tickShopfronts(t: number): void {
  shared.time.value = t;
}

/** A stable number in [0, 1) from a lot's position and kind. */
function lotHash(z: number, k: number, salt: number): number {
  let x = Math.imul(Math.round(z * 100) + 0x9e37, 0x85ebca6b) ^ Math.imul(k + 1, 0xc2b2ae35) ^ Math.imul(salt + 7, 0x27d4eb2f);
  x ^= x >>> 15;
  x = Math.imul(x, 0x2c1b3c6d);
  x ^= x >>> 12;
  return (x >>> 0) / 4294967296;
}

interface Look {
  index: number;
  lamp: string;
  power: number;
  wall: string;
  wood: string;
  noren: string;
  depth: number;
  ceil: number;
  cond: number;
  /** Counter front and back (z, negative into the shop) and top height. */
  counter: [number, number, number];
}

const LOOKS: Record<ShopKind, Look> = {
  // Warm bulbs under white glass, cream plaster, cedar counter.
  izakaya: { index: 0, lamp: "#ffc584", power: 1.25, wall: "#cfc1a4", wood: "#7a5233", noren: "#1d2a4a", depth: 3.7, ceil: 2.55, cond: 0.7, counter: [-1.45, -2.0, 0.98] },
  // Bright neutral panels, white walls and stainless, a pale counter, steam.
  ramen: { index: 1, lamp: "#fff1dc", power: 1.45, wall: "#e2ddd0", wood: "#b08a62", noren: "#8e1a12", depth: 3.5, ceil: 2.5, cond: 1.0, counter: [-1.25, -1.78, 0.95] },
  // Smoky: dimmer amber light, smoke-stained walls, a dark counter.
  yakitori: { index: 2, lamp: "#ffb66e", power: 1.0, wall: "#b7a382", wood: "#55361f", noren: "#151a2b", depth: 3.7, ceil: 2.5, cond: 0.75, counter: [-1.4, -1.95, 0.98] },
  // Low amber glass shades, dark panelling, the counter at the back.
  kissa: { index: 3, lamp: "#ffb060", power: 0.95, wall: "#6a4a33", wood: "#3e271a", noren: "#e4ddcb", depth: 4.3, ceil: 2.6, cond: 0.35, counter: [-2.5, -3.0, 1.0] },
};

const linear = (hex: string) => {
  const c = new Color(hex);
  return new Vector3(c.r, c.g, c.b);
};

/** The glass of a shopfront `w` x `h` (its centre `h / 2` above the
 * pavement), with the shop behind it. `lotW` is the width of the lot, which
 * the room behind fills; `z` is the lot's centre along the lane, used only
 * to vary one shop from another. */
export function shopInterior(kind: ShopKind, z: number, w: number, h: number, lotW: number): ShaderMaterial {
  const look = LOOKS[kind];
  const r = (salt: number) => lotHash(z, look.index, salt);
  const roomW = lotW - 0.5;
  const [cz0, cz1, ctop] = look.counter;
  const kissa = kind === "kissa";
  // Counters leave an aisle on the left (and the ramen shop its ticket
  // machine); the kissa's runs most of the way across at the back.
  const span = new Vector2(-roomW / 2 + (kind === "ramen" ? 0.95 : kissa ? 0.5 : 0.7), roomW / 2 - 0.15);
  // The kissa's window table, somewhere in front of the door.
  const tableX = -0.35 + 0.5 * r(9);
  const lampY = kissa ? 1.95 : kind === "ramen" ? look.ceil - 0.03 : 1.95 + 0.1 * r(1);
  const lampZ = kind === "ramen" ? (cz0 + cz1) / 2 + 0.1 : (cz0 + cz1) / 2 + 0.05;
  const spread = Math.min(1.15, roomW * 0.27);
  const lamps = [-1, 0, 1].map((i) => new Vector3(i * spread + (r(2 + i) - 0.5) * 0.3, lampY, lampZ));
  if (kissa) {
    // One low over the window table, two over the counter.
    lamps[0].set(tableX, 1.7, -1.15);
    lamps[1].x = -0.6;
    lamps[2].x = 0.7;
  }
  const wall = new Color(look.wall).multiplyScalar(0.92 + 0.12 * r(10));
  const lamp = linear(look.lamp);
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    fog: true,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      seed: { value: r(0) * 100 },
      kind: { value: look.index },
      halfW: { value: w / 2 },
      halfH: { value: h / 2 },
      roomW: { value: roomW },
      depth: { value: look.depth },
      ceilH: { value: look.ceil },
      time: shared.time,
      power: { value: look.power },
      cond: { value: look.cond },
      lampColor: { value: lamp },
      wallColor: { value: wall },
      woodColor: { value: new Color(look.wood) },
      norenColor: { value: new Color(look.noren) },
      cz0: { value: cz0 },
      cz1: { value: cz1 },
      ctop: { value: ctop },
      cookZ: { value: cz1 - 0.48 },
      span: { value: span },
      tableX: { value: tableX },
      lamp0: { value: lamps[0] },
      lamp1: { value: lamps[1] },
      lamp2: { value: lamps[2] },
      envTex: shared.envTex,
      envRot: shared.envRot,
      envLod: shared.envLod,
      envAmt: shared.envAmt,
      hasEnv: shared.hasEnv,
    },
  });
  material.onBeforeRender = (_renderer, scene) => syncEnvironment(scene);
  // Roughly the mean radiance the doors show, for the light bake.
  const glow = 0.42 * look.power;
  material.userData.emit = [lamp.x * glow, lamp.y * glow, lamp.z * glow];
  return material;
}

/** The solid front of a shop: head and sill rails, the four sliding
 * panels' stiles and whatever lattice or glazing bars each kind has, merged
 * into one mesh per material. `doorW` is the width of the opening; the
 * frames stand just proud of the glass (z 0.03), between it and the noren. */
export function shopfrontFrame(kind: ShopKind, doorW: number, timber: Material, aluminium: Material): Mesh[] {
  const wood: BufferGeometry[] = [];
  const metal: BufferGeometry[] = [];
  const frame = kind === "ramen" ? metal : wood;
  const box = (into: BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number) => {
    const g = new BoxGeometry(w, h, d);
    g.translate(x, y, z);
    into.push(g);
  };
  // Head and sill.
  box(frame, doorW + 0.1, 0.08, 0.08, 0, 0.04, 0.06);
  box(frame, doorW + 0.1, 0.08, 0.08, 0, 2.22, 0.06);
  // Four panels on two tracks: jambs at the ends, meeting stiles between.
  const pw = doorW / 4;
  for (let i = 0; i <= 4; i++) {
    const end = i === 0 || i === 4;
    box(frame, end ? 0.06 : 0.05, 2.1, 0.04, -doorW / 2 + i * pw, 1.13, end ? 0.06 : i % 2 ? 0.07 : 0.05);
  }
  if (kind === "izakaya") {
    // 格子戸: fine vertical slats the full height, a tie rail low down.
    for (let x = -doorW / 2 + 0.09; x < doorW / 2 - 0.04; x += 0.09) box(wood, 0.025, 2.1, 0.03, x, 1.13, 0.075);
    box(wood, doorW, 0.03, 0.03, 0, 0.92, 0.075);
  } else if (kind === "yakitori") {
    // A dense lattice to waist height, sparse bars above it.
    for (let x = -doorW / 2 + 0.055; x < doorW / 2 - 0.03; x += 0.055) box(wood, 0.02, 0.9, 0.03, x, 0.53, 0.075);
    box(wood, doorW, 0.05, 0.05, 0, 0.99, 0.075);
    for (let x = -doorW / 2 + 0.17; x < doorW / 2 - 0.08; x += 0.17) box(wood, 0.022, 1.16, 0.03, x, 1.6, 0.075);
  } else if (kind === "ramen") {
    // Aluminium sashes: a kick rail across each panel.
    box(metal, doorW, 0.04, 0.035, 0, 0.45, 0.065);
  } else {
    // Small-paned timber doors: two glazing bars across, one down each panel.
    box(wood, doorW, 0.025, 0.03, 0, 0.72, 0.065);
    box(wood, doorW, 0.025, 0.03, 0, 1.5, 0.065);
    for (let i = 0; i < 4; i++) box(wood, 0.022, 2.1, 0.03, -doorW / 2 + (i + 0.5) * pw, 1.13, 0.065);
  }
  const out: Mesh[] = [];
  if (wood.length) out.push(new Mesh(mergeGeometries(wood), timber));
  if (metal.length) out.push(new Mesh(mergeGeometries(metal), aluminium));
  for (const g of [...wood, ...metal]) g.dispose();
  return out;
}
