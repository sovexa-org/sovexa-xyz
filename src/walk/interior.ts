/** Lit windows with rooms behind them: interior mapping.
 *
 * A window pane is a flat quad, but its shader casts the view ray into an
 * imaginary box room behind it and shades whatever the ray hits: back and
 * side walls, a floor, a ceiling with its light fitting, shelves, an air
 * conditioner, a door. Between the glass and the back wall sit flat
 * cut-outs at their own depths (a sofa, a table and chairs, a kitchen, a
 * desk; a pendant shade or a floor lamp; hanging laundry, a house plant,
 * now and then someone crossing the room), so everything shifts in correct
 * parallax as you walk past. The opening has a shallow reveal, and
 * curtains, lace, shoji or a blind hang just inside it.
 *
 * The room is lit as a room: the lamp's light falls off with distance and
 * with the angle of each surface, corners are occluded, a ceiling over a
 * flush fitting is darker than the walls, and anything between the lamp
 * and the glass stands in silhouette. Levels are linear HDR and kept well
 * under the signs: walls and curtains 0.05 to 0.5, a lamp diffuser about
 * 1.4, only a bare bulb above that.
 *
 * The glass itself is wet: beads of rain, heavier towards the sill, a few
 * drops sliding down in fits and starts and leaving trails, each one a tiny
 * lens that bends the room behind it and catches the street light. The
 * pane reflects the street (the scene's prefiltered environment capture)
 * with a Fresnel term, so it is a faint sheen head-on and a mirror along
 * the lane; the two sashes are never quite coplanar, so their reflections
 * break at the meeting stile. It carries a little grime, and in warm rooms
 * mists over on the inside. Some cool rooms have the dim figured (and
 * sometimes wired) glass of a bathroom.
 *
 * Three moods, as the old painted windows had: warm with curtains or shoji,
 * cool fluorescent behind a blind, and dark with a television flickering.
 * Everything is procedural; the only inputs that change are `time` and the
 * scene's environment map. */
import { Color, Matrix3, Matrix4, ShaderMaterial, UniformsLib, UniformsUtils, Vector3, type Scene, type Texture } from "three";

// ---- Tuning knobs -------------------------------------------------------
/** Life events are drawn per window per time slot (50 to 90 s long). */
const WALK_CHANCE = 0.16; // chance someone crosses the room in a slot
const SWITCH_CHANCE = 0.07; // chance the light goes off for a while in a slot
const TV_CUT_RATE = 0.18; // television scene cuts per second, roughly
/** Room light, linear. */
const ROOM_LIGHT = 0.45; // lamp power into the room (wall radiance ~0.15-0.45)
const LAMP_DISC = 1.15; // radiance of a ceiling diffuser, times the lamp colour
const BULB = 3.0; // a bare bulb glimpsed under a shade: the one hot spot
const CURTAIN_GLOW = 0.9; // how much lamp light passes through drapes
/** Glass. */
const RAIN = 1.0; // overall amount of water on the panes
const DROP_REFRACT = 0.45; // how strongly a drop bends the view through it
const DROP_GLINT = 0.55; // brightness of the street light caught in drops
const FOG_MIX = 0.5; // how far condensation pulls the room to a soft glow
const DIRT = 1.0; // grime and smudges on the glass
const REFLECT = 1.0; // reflection of the street, on top of Fresnel
const GLASS_ROUGH = 0.06; // roughness of the reflection (float glass, wet)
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
    // world-space view ray back into the pane's own frame, and its columns
    // take a reflected ray out again.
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

  #define JAMB 0.07
  #define CURTAIN_Z 0.14
  // Where the sash rails and stiles (facade.ts slidingWindow) stop and the
  // clear glass begins, in pane coordinates.
  #define GLASS_TOP 0.055
  #define GLASS_BOT 0.065
  #define STILE 0.03
  #define SIDE 0.02

  // Per-frame state of the room, set once in main.
  vec3 gLampPos;
  float gLamp;
  float gLampKind; // 0 flush ceiling light, 1 pendant shade, 2 floor lamp
  vec3 gTvPos;
  vec3 gTvCol;
  float gWalk;
  float gWalkX;
  float gWalkZ;
  float gWalkPh;
  float gWalkDir;
  float gFurn; // which furniture stands in the room; 9 for none
  float gFurnX;
  float gFurnZ;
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

  // Light reaching a point with normal n in the room: the lamp (falling off
  // with distance and angle, held back above a shade), what bounces about,
  // the television, and a little street glow coming in through the window.
  vec3 lightAt(vec3 h, vec3 n) {
    vec3 l = vec3(0.008, 0.01, 0.016);
    vec3 dl = gLampPos - h;
    float d2 = max(dot(dl, dl), 0.02);
    vec3 ld = dl * inversesqrt(d2);
    float lam = max(dot(n, ld), 0.0);
    float shade = gLampKind > 0.5 ? mix(0.3, 1.0, smoothstep(-0.25, 0.25, ld.y)) : 1.0;
    float gain = gLampKind > 1.5 ? 0.7 : 1.0;
    l += lampColor * (gLamp * gain * ${f(ROOM_LIGHT)}) * (0.16 + 2.2 * lam * shade / (0.5 + d2));
    if (mode > 1.5) {
      vec3 dt = gTvPos - h;
      float t2 = max(dot(dt, dt), 0.02);
      l += gTvCol * (0.03 + 0.3 * max(dot(n, dt * inversesqrt(t2)), 0.0) / (0.3 + t2));
    }
    return l;
  }

  // Corners and edges of the room box are darker. face: 0 back wall,
  // 1 floor or ceiling, 2 side wall.
  float occl(vec3 h, float face) {
    float dx = roomW * 0.5 - abs(h.x);
    float dy = min(h.y - floorY, ceilY - h.y);
    float dz = min(depth + h.z, -h.z);
    float d = face < 0.5 ? min(dx, dy) : face < 1.5 ? min(dx, dz) : min(dy, dz);
    return 0.5 + 0.5 * smoothstep(0.0, 0.45, d);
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

  // Furniture standing on the floor partway into the room, seen from the
  // window side: r is metres from its centre at floor level.
  float furniture(vec2 r, out vec3 alb, out vec3 emit) {
    alb = vec3(0.25, 0.17, 0.11);
    emit = vec3(0.0);
    float d = 1e3;
    if (gFurn < 0.5) {
      // A sofa with its back to the window, on short legs.
      float w = 0.75 + 0.3 * hash(73.0);
      d = sdBox(r - vec2(0.0, 0.47), vec2(w, 0.33)) - 0.05;
      d = min(d, sdBox(vec2(abs(r.x) - w - 0.08, r.y - 0.36), vec2(0.1, 0.26)) - 0.05);
      d = max(d, 0.09 - r.y);
      d = min(d, sdBox(vec2(abs(r.x) - w, r.y - 0.045), vec2(0.02, 0.045)));
      alb = CLOTH[int(hash(74.0) * 5.99)] * 0.4;
      if (hash(75.0) > 0.45) {
        // Someone sitting on it: a head and shoulders above the back.
        vec2 hp = r - vec2((hash(76.0) - 0.5) * w, 0.0);
        float s = (length((hp - vec2(0.0, 1.08)) / vec2(0.09, 0.11)) - 1.0) * 0.09;
        s = min(s, sdBox(hp - vec2(0.0, 0.88), vec2(0.15, 0.05)) - 0.05);
        if (s < d) alb = vec3(0.05, 0.045, 0.05);
        d = min(d, s);
      }
    } else if (gFurn < 1.5) {
      // A dining table, two chairs pulled up on this side.
      d = sdBox(r - vec2(0.0, 0.72), vec2(0.62, 0.022));
      d = min(d, sdBox(vec2(abs(r.x) - 0.55, r.y - 0.36), vec2(0.025, 0.36)));
      vec2 c = vec2(abs(r.x) - 0.3, r.y);
      float ch = sdBox(c - vec2(0.0, 0.86), vec2(0.18, 0.05));
      ch = min(ch, sdBox(vec2(abs(c.x) - 0.165, c.y - 0.45), vec2(0.016, 0.45)));
      ch = min(ch, sdBox(c - vec2(0.0, 0.45), vec2(0.19, 0.022)));
      d = min(d, ch);
      alb = mix(vec3(0.22, 0.13, 0.07), vec3(0.5, 0.36, 0.22), hash(77.0));
      // Something on the table: a rice cooker, a vase.
      float o = sdBox(r - vec2(0.3 - 0.6 * hash(78.5), 0.84), vec2(0.1, 0.1)) - 0.03;
      if (o < d) alb = vec3(0.6, 0.6, 0.58);
      d = min(d, o);
    } else if (gFurn < 2.5) {
      if (hash(78.0) > 0.5) {
        // A kotatsu: a quilt thrown over a low table.
        d = sdBox(r - vec2(0.0, 0.2), vec2(0.58, 0.18)) - 0.03 + 0.01 * sin(r.x * 23.0);
        d = min(d, sdBox(r - vec2(0.0, 0.42), vec2(0.45, 0.02)));
        alb = r.y > 0.4 ? vec3(0.3, 0.2, 0.12) : CLOTH[int(hash(79.0) * 5.99)] * 0.5;
      } else {
        // A low table with a floor cushion and a chest of drawers beyond.
        d = sdBox(r - vec2(0.0, 0.36), vec2(0.5, 0.025));
        d = min(d, sdBox(vec2(abs(r.x) - 0.42, r.y - 0.17), vec2(0.03, 0.17)));
        float cu = sdBox(r - vec2(0.62, 0.06), vec2(0.24, 0.04)) - 0.02;
        float ch = sdBox(r - vec2(-0.9, 0.5), vec2(0.4, 0.5));
        if (cu < d) alb = CLOTH[int(hash(79.0) * 5.99)] * 0.45;
        d = min(d, cu);
        if (ch < d) alb = vec3(0.4, 0.29, 0.18) * (0.75 + 0.25 * step(0.025, fract(r.y / 0.25)));
        d = min(d, ch);
      }
    } else if (gFurn < 3.5) {
      // A kitchen: a fridge beside a counter, a kettle on the hob.
      float side = hash(80.0) < 0.5 ? -1.0 : 1.0;
      vec2 fr = r - vec2(side * 0.75, 0.0);
      float fd = sdBox(fr - vec2(0.0, 0.85), vec2(0.3, 0.85));
      float cd = sdBox(r - vec2(-side * 0.25, 0.43), vec2(0.7, 0.43));
      float kd = (length((r - vec2(-side * 0.5, 0.95)) / vec2(0.1, 0.09)) - 1.0) * 0.09;
      d = min(min(fd, cd), kd);
      alb = d == fd ? vec3(0.72, 0.73, 0.72) * (abs(fr.y - 1.15) < 0.008 ? 0.35 : 1.0)
        : d == cd ? vec3(0.45, 0.44, 0.42) * (abs(r.y - 0.84) < 0.02 ? 1.3 : 1.0)
        : vec3(0.55, 0.56, 0.58);
    } else {
      // A desk with a monitor, an office chair pulled out in front.
      d = sdBox(r - vec2(0.0, 0.72), vec2(0.6, 0.02));
      d = min(d, sdBox(vec2(abs(r.x) - 0.56, r.y - 0.36), vec2(0.02, 0.36)));
      float mon = sdBox(r - vec2(0.15, 1.02), vec2(0.27, 0.17));
      d = min(d, min(mon, sdBox(r - vec2(0.15, 0.8), vec2(0.02, 0.08))));
      vec2 cr = r - vec2(-0.1, 0.0);
      float ch = sdBox(cr - vec2(0.0, 0.92), vec2(0.18, 0.22)) - 0.05;
      ch = min(ch, sdBox(cr - vec2(0.0, 0.5), vec2(0.02, 0.2)));
      ch = min(ch, sdBox(cr - vec2(0.0, 0.06), vec2(0.28, 0.015)));
      d = min(d, ch);
      alb = vec3(0.16, 0.16, 0.18);
      if (mon < -0.012 && ch > 0.0 && hash(81.0) > 0.35) {
        float u = floor(time * 0.05 + hash(82.0) * 9.0);
        emit = mix(vec3(0.3, 0.38, 0.55), vec3(0.5, 0.5, 0.48), h21(vec2(u, 3.1))) * 0.35;
      }
    }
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
      col = vec3(0.8, 0.81, 0.79) * (h.y < ac.y - 0.08 ? 0.6 : 1.0);
    }
    // A wardrobe, or open shelves of books.
    float fx = (hash(3.0) - 0.5) * roomW * 0.5;
    float fw = 0.35 + hash(4.0) * 0.35;
    float fh = 0.9 + hash(5.0) * 1.0;
    if (abs(h.x - fx) < fw && h.y < floorY + fh) {
      col = mix(vec3(0.26, 0.17, 0.1), vec3(0.65, 0.64, 0.6), step(0.5, hash(6.0)));
      if (hash(7.0) > 0.4) {
        float row = (h.y - floorY) / 0.38;
        float fr = fract(row);
        col *= 0.75 + 0.25 * step(0.06, fr);
        float bu = h.x / 0.042 + floor(row) * 0.37;
        vec2 bk = vec2(floor(bu), floor(row));
        float bh = 0.45 + 0.4 * h21(bk);
        if (fr > 0.08 && fr < 0.08 + bh && h21(bk + 50.0) > 0.2) {
          col = mix(vec3(0.14, 0.11, 0.09), CLOTH[int(h21(bk + 70.0) * 5.99)] * 0.7, h21(bk + 90.0));
          col *= 0.8 + 0.2 * step(0.12, fract(bu));
        }
        // The shelf's own shadow under each board.
        col *= 0.65 + 0.35 * smoothstep(0.0, 0.3, fr);
      }
      // A dark line round the unit, where it stands off the wall.
      col *= 0.6 + 0.4 * smoothstep(0.0, 0.03, fw - abs(h.x - fx));
    }
    vec2 pic = vec2(fx + (hash(8.0) > 0.5 ? 1.0 : -1.0) * (fw + 0.5), floorY + 1.55);
    if (abs(h.x - pic.x) < 0.22 && abs(h.y - pic.y) < 0.16) col = vec3(0.2 + 0.4 * hash(9.0), 0.28, 0.3 + 0.35 * hash(10.0));
    return col;
  }

  // Drapes drawn back to leave a gap from gapL to gapR (overlapping when
  // shut), lit from behind: thinner where the cloth faces the lamp, darker
  // where it folds, a dark turn at each leading edge.
  vec3 drape(vec2 c, vec3 back, float gapL, float gapR, vec3 col) {
    float wob = 0.012 * sin(c.y * 6.0 + seed);
    float m = max(cover(c.x - (gapL + wob)), cover((gapR - wob) - c.x));
    if (m <= 0.0) return col;
    float ph = c.x * 70.0 + sin(c.x * 13.0) * 2.0;
    float fold = 0.5 + 0.5 * sin(ph);
    vec3 cc = curtainColor * back * (0.45 + 0.4 * fold) * ${f(CURTAIN_GLOW)};
    float lead = min(abs(c.x - gapL - wob), abs(c.x - gapR + wob));
    cc *= 0.6 + 0.4 * smoothstep(0.0, 0.06, lead);
    return mix(col, cc, m);
  }

  // Shoji: paper on a kumiko lattice, one panel slid part open.
  vec3 shoji(vec2 c, vec3 back, vec3 col) {
    float o0 = (hash(18.0) - 0.5) * halfW;
    float o1 = o0 + (hash(18.5) > 0.4 ? 0.12 + 0.35 * hash(18.7) : 0.0);
    float open = cover(c.x - o1) * cover(o0 - c.x);
    vec2 cell = vec2(0.19, 0.27);
    vec2 g = c / cell + vec2(o0 / cell.x, 0.3);
    vec2 cid = floor(g);
    // Paper glowing with the room light, some squares re-papered whiter.
    vec3 paper = vec3(0.93, 0.9, 0.82) * back * (0.42 + 0.06 * h21(cid + 17.0));
    vec2 e = abs(fract(g) - 0.5) * cell;
    float bar = cover(min(cell.x * 0.5 - e.x, cell.y * 0.5 - e.y) - 0.007);
    vec3 s = mix(paper, vec3(0.2, 0.14, 0.09) * back * 0.15, bar);
    // The stiles of each panel.
    float st = min(abs(c.x - o0), abs(c.x - o1));
    s = mix(s, vec3(0.2, 0.14, 0.09) * back * 0.1, cover(st - 0.018));
    return mix(s, col, open * (1.0 - cover(st - 0.018)));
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
      return wallColor * 0.8 * lightAt(hj + vec3(0.0, 0.0, -0.25), vec3(0.0, 0.0, 1.0)) * (0.45 + 0.3 * smoothstep(0.0, JAMB, -hj.z));
    }

    float tx = ((v.x > 0.0 ? roomW * 0.5 : -roomW * 0.5) - p.x) * inv.x;
    float ty = ((v.y > 0.0 ? ceilY : floorY) - p.y) * inv.y;
    float tz = (-depth - p.z) * inv.z;
    float t = min(min(tx, ty), tz);
    vec3 h = p + v * t;

    vec3 col;
    vec3 n;
    vec3 emit = vec3(0.0);
    float face;
    bool screen = false;
    if (t == tz) {
      n = vec3(0.0, 0.0, 1.0);
      face = 0.0;
      col = backWall(h);
      screen = mode > 1.5 && abs(h.x - gTvPos.x) < 0.32 && abs(h.y - gTvPos.y - 0.1) < 0.2;
    } else if (t == ty) {
      face = 1.0;
      if (v.y > 0.0) {
        n = vec3(0.0, -1.0, 0.0);
        col = wallColor * 1.02;
        float d = length(h.xz - gLampPos.xz);
        if (gLampKind < 0.5) {
          // The round ceiling fitting: an opal diffuser, a ring for a tube.
          float disc = 1.0 - smoothstep(0.2, 0.24, d);
          float ring = coolLamp > 0.5 ? 0.8 + 0.2 * (1.0 - smoothstep(0.0, 0.04, abs(d - 0.15))) : 1.0 - 0.2 * smoothstep(0.0, 0.2, d);
          emit = lampColor * gLamp * (${f(LAMP_DISC)} * disc * ring + 0.08 * exp(-d * d * 4.0));
          col = mix(col, vec3(0.7), disc);
        } else if (gLampKind < 1.5) {
          col *= 1.0 - 0.6 * (1.0 - smoothstep(0.05, 0.06, d));
        }
      } else {
        n = vec3(0.0, 1.0, 0.0);
        // Wooden flooring, or tatami in a warm room, and perhaps a rug.
        float plank = fract(h.x / 0.14);
        col = mix(vec3(0.2, 0.12, 0.07), vec3(0.3, 0.19, 0.11), hash(floor(h.x / 0.14)));
        col *= 0.85 + 0.15 * smoothstep(0.0, 0.06, plank);
        if (mode < 0.5 && hash(11.0) > 0.5) col = vec3(0.42, 0.4, 0.22) * (0.9 + 0.1 * step(0.5, fract(h.z / 0.9)));
        if (hash(26.0) > 0.5 && abs(h.x - (hash(27.0) - 0.5) * roomW * 0.4) < 0.7 && abs(h.z + depth * 0.55) < 0.5) {
          col = CLOTH[int(hash(28.0) * 5.99)] * 0.5;
        }
        // The furniture's contact shadow.
        if (gFurn < 4.5 && abs(h.z + gFurnZ) < 0.6) {
          vec3 a;
          vec3 e;
          float df = furniture(vec2(h.x - gFurnX, 0.04), a, e);
          col *= 1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.3, df)) * (1.0 - smoothstep(0.15, 0.6, abs(h.z + gFurnZ)));
        }
      }
    } else {
      face = 2.0;
      n = vec3(-sign(h.x), 0.0, 0.0);
      col = wallColor * 0.92;
      // A door in one side wall, a calendar on the other.
      float side = sign(h.x);
      if (hash(50.0) > 0.45 && side * (hash(51.0) - 0.5) > 0.0) {
        float dz = -depth * (0.45 + 0.25 * hash(52.0));
        if (abs(h.z - dz) < 0.42 && h.y < floorY + 2.0) {
          col = mix(vec3(0.32, 0.22, 0.14), vec3(0.7, 0.68, 0.64), step(0.5, hash(53.0)));
          col *= 0.9 + 0.1 * step(0.03, 0.42 - abs(h.z - dz));
        }
      } else if (hash(54.0) > 0.5 && abs(h.z + depth * 0.5) < 0.15 && abs(h.y - floorY - 1.5) < 0.22) {
        col = vec3(0.82, 0.82, 0.8) * (abs(h.y - floorY - 1.62) < 0.08 ? vec3(0.6, 0.65, 0.8) : vec3(1.0));
      }
    }

    col = col * lightAt(h, n) * occl(h, face) + emit;
    if (screen) {
      float band = 0.85 + 0.15 * sin(h.y * 90.0 + time * 3.0);
      col = gTvCol * 0.9 * band;
    }

    // Furniture, in silhouette where the lamp is beyond it.
    if (gFurn < 4.5) {
      float tp = gFurnZ * -inv.z;
      if (tp < t) {
        vec3 hp = p + v * tp;
        vec3 alb;
        vec3 fe;
        float m = cover(furniture(vec2(hp.x - gFurnX, hp.y - floorY), alb, fe));
        if (m > 0.0) {
          float low = 0.7 + 0.3 * smoothstep(0.0, 0.9, hp.y - floorY);
          col = mix(col, alb * lightAt(hp, vec3(0.0, 0.3, 0.95)) * low + fe, m);
          if (m > 0.5) t = tp;
        }
      }
    }
    // Someone crossing the room.
    if (gWalk > 0.5) {
      float tp = gWalkZ * -inv.z;
      if (tp < t) {
        vec3 hp = p + v * tp;
        float m = cover(person(vec2(hp.x - gWalkX, hp.y - floorY), gWalkPh, gWalkDir));
        col = mix(col, vec3(0.1, 0.09, 0.1) * lightAt(hp, vec3(0.0, 0.0, 1.0)), m);
        gShadow = m;
        if (m > 0.5) t = tp;
      }
    }
    // The lamp itself, when it is a shade rather than a ceiling fitting.
    if (gLampKind > 0.5) {
      float tp = gLampPos.z * inv.z;
      vec3 lc = lampColor * gLamp;
      float tBefore = t;
      if (tp < t) {
        vec3 hp = p + v * tp;
        vec2 r = hp.xy - gLampPos.xy;
        float m;
        vec3 sc;
        if (gLampKind < 1.5) {
          // A pendant: a cone of paper or cloth on a flex from the ceiling.
          float yy = clamp((0.1 - r.y) / 0.2, 0.0, 1.0);
          m = cover(max(abs(r.x) - mix(0.08, 0.21, yy), abs(r.y) - 0.1));
          float flex = cover(max(abs(r.x) - 0.004, 0.1 - r.y)) * step(r.y, ceilY - gLampPos.y);
          col = mix(col, vec3(0.01), flex);
          sc = lc * (0.15 + 0.3 * yy) * (hash(19.5) > 0.5 ? vec3(1.0, 0.95, 0.85) : curtainColor * 1.3);
        } else {
          // A floor lamp: a drum shade on a thin stand.
          m = cover(sdBox(r, vec2(0.15 + 0.02 * clamp(-r.y / 0.15, -1.0, 1.0), 0.15)));
          float stand = cover(max(abs(r.x) - 0.008, max(r.y + 0.15, floorY - gLampPos.y - r.y)));
          stand = max(stand, cover(sdBox(r - vec2(0.0, floorY - gLampPos.y + 0.015), vec2(0.13, 0.015))));
          col = mix(col, vec3(0.02) * lightAt(hp, vec3(0.0, 0.0, 1.0)), stand);
          sc = lc * 0.5 * vec3(1.0, 0.93, 0.8);
        }
        col = mix(col, sc, m);
        if (m > 0.5) t = tp;
      }
      // From below: the lit inside of the shade and the bare bulb.
      if (v.y > 0.0) {
        float rim = gLampKind < 1.5 ? 0.1 : 0.15;
        float tr = (gLampPos.y - rim - p.y) * inv.y;
        vec3 hr = p + v * tr;
        float dr = length(hr.xz - gLampPos.xz);
        float rad = gLampKind < 1.5 ? 0.21 : 0.16;
        if (tr > 0.0 && tr < tBefore && dr < rad) {
          col = lc * (0.5 + 0.3 * smoothstep(rad, 0.0, dr));
          col = mix(col, lc * ${f(BULB)}, 1.0 - smoothstep(0.035, 0.045, dr));
          t = tr;
        }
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
        col = mix(col, tint * lightAt(hp, vec3(0.0, 0.0, -1.0)) * 0.45, m);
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
        vec3 pc = r.y < 0.31 ? mix(vec3(0.35, 0.18, 0.1), vec3(0.7), step(0.5, hash(46.0))) : vec3(0.06, 0.11, 0.04);
        col = mix(col, pc * lightAt(hp, vec3(0.0, 0.0, 1.0)) * 0.7, m);
      }
    }

    // Just inside the glass: curtains, lace, shoji, or a blind, all lit
    // from the room side.
    vec2 c = (p + v * (CURTAIN_Z * -inv.z)).xy;
    vec3 back = lightAt(vec3(c, -CURTAIN_Z - 0.05), vec3(0.0, 0.0, -1.0)) * (1.0 - 0.45 * gShadow);
    if (mode < 0.5) {
      float style = hash(17.0);
      if (style < 0.22) {
        col = shoji(c, back, col);
      } else {
        float gapL = (hash(13.0) - 0.5) * halfW * 0.8 - 0.12;
        float gapR = gapL + 0.15 + hash(14.0) * halfW * 0.9;
        if (style < 0.34) {
          gapL = 0.02;
          gapR = -0.02;
        }
        // Lace on the inner track, nearer the glass than the drapes.
        if (hash(16.0) > 0.45) {
          float lace = 0.5 + 0.5 * sin(c.x * 160.0) * sin(c.y * 160.0 + sin(c.x * 40.0));
          lace = mix(0.5, lace, 1.0 - smoothstep(0.003, 0.008, gAA));
          col = mix(col, vec3(0.88, 0.88, 0.84) * back * 0.35, 0.45 + 0.15 * lace);
        }
        col = drape(c, back, gapL, gapR, col);
      }
    } else if (mode < 1.5) {
      float down = halfH - (0.3 + hash(15.0) * 1.2) * halfH;
      if (hash(18.2) < 0.35) {
        // A roller blind of translucent cloth, part way down.
        float m = cover(down - c.y);
        float weave = 0.96 + 0.04 * sin(c.x * 400.0) * sin(c.y * 380.0);
        vec3 bl = vec3(0.86, 0.84, 0.78) * back * 0.4 * weave;
        bl = mix(bl, vec3(0.6, 0.62, 0.64) * back * 0.1, cover(abs(c.y - down - 0.012) - 0.012));
        col = mix(col, bl, m);
      } else if (c.y > down) {
        // A venetian blind: the gaps open and close as the view angle
        // meets or crosses the tilt of the slats; a few slats hang bent.
        float pitch = 0.025;
        float sid = floor(c.y / pitch);
        float bend = h21(vec2(sid, 61.0)) > 0.94 ? 0.3 * sin(c.x * 5.0 + sid) : 0.0;
        float fs = fract(c.y / pitch + bend);
        float tilt = (hash(18.6) - 0.5) * 1.2;
        float gap = clamp(0.5 - 0.6 * abs(v.y / max(-v.z, 0.05) - tilt), 0.04, 0.5);
        float slat = 0.75 + 0.25 * sin(fs * 3.14159);
        vec3 sc = vec3(0.8, 0.83, 0.86) * back * 0.3 * slat;
        float see = cover((fs - gap) * pitch);
        see = mix(see, gap, smoothstep(0.3, 1.0, gAA / pitch));
        col = mix(sc, col * 0.85, see);
        // The ladder cords and the bottom rail.
        float cord = cover(abs(abs(c.x) - halfW * 0.6) - 0.0015);
        col = mix(col, sc * 0.6, cord * 0.6);
        col = mix(col, vec3(0.7, 0.72, 0.74) * back * 0.22, cover(abs(c.y - down - 0.01) - 0.01));
      }
    } else if (hash(17.0) > 0.5) {
      float gapL = (hash(13.0) - 0.5) * halfW * 0.6 - 0.2;
      col = drape(c, back, gapL, gapL + 0.25 + hash(14.0) * halfW, col);
    }
    return col;
  }

  // Figured bathroom glass: the room behind is lost in a soft glow with
  // the lamp a brighter blur that drifts as you move, bottles on the inner
  // sill pressed close enough to show, a fine pebbled pattern that swims,
  // and in some a square mesh of wire set into the glass.
  vec3 frostedGlass(vec2 q, vec3 v, float px) {
    vec3 b = lightAt(vec3(q * 0.6, -depth * 0.9), vec3(0.0, 0.0, 1.0)) * wallColor * 0.8;
    vec2 lampAt = gLampPos.xy - v.xy * (gLampPos.z / v.z);
    vec2 dl = (q - lampAt) / vec2(0.5, 0.4);
    b += lampColor * gLamp * ${f(ROOM_LIGHT)} * 0.3 * exp(-dot(dl, dl));
    float glassB = -halfH + GLASS_BOT;
    float bd = 1e3;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float bh = 0.1 + 0.14 * hash(86.0 + fi);
      vec2 br = q - vec2((hash(82.0 + fi) - 0.5) * halfW * 1.6, glassB + bh * 0.5 - 0.02);
      bd = min(bd, sdBox(br, vec2(0.022 + 0.02 * hash(90.0 + fi), bh * 0.5)) - 0.012);
    }
    float bm = (1.0 - smoothstep(-0.012, 0.02, bd)) * step(0.35, hash(94.0));
    b = mix(b, b * mix(vec3(0.3, 0.38, 0.45), vec3(0.55, 0.42, 0.3), hash(95.0)), bm);
    float td = sdBox(q - vec2((hash(96.0) - 0.5) * halfW, halfH * 0.15), vec2(0.15, 0.25));
    b *= 1.0 - 0.35 * (1.0 - smoothstep(-0.05, 0.14, td)) * step(0.5, hash(97.0));
    vec2 pq = q * 85.0 + v.xy / max(-v.z, 0.2) * 3.0;
    float pat = 0.6 * vnoise(pq) + 0.4 * vnoise(pq * 2.1 + 5.0);
    b *= mix(1.0, 0.65 + 0.7 * pat, 1.0 - smoothstep(0.003, 0.01, px));
    if (hash(98.0) > 0.45) {
      vec2 g = abs(fract(q / 0.025) - 0.5) * 0.025;
      float wire = 1.0 - smoothstep(0.0005, 0.0005 + px * 1.2, min(g.x, g.y));
      wire = mix(wire, 0.08, smoothstep(0.004, 0.01, px));
      b *= 1.0 - 0.6 * wire;
    }
    return b;
  }

  // Fallback for the reflection before the street has been captured: a
  // dull city sky, the dark wet street, the lit windows of the far side.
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
    float sill = q.y + halfH - GLASS_BOT;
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
    // both thicker low down and collecting along the bottom rail.
    float far = 0.0;
    for (int i = 0; i < 2; i++) {
      float cell = i == 0 ? 0.024 : 0.011;
      float dens = (i == 0 ? mix(0.15, 0.6, low * low) : mix(0.25, 0.55, low)) * wet;
      dens = min(dens + 0.5 * (1.0 - smoothstep(0.0, 0.03, sill)), 0.95);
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

    // The lamp: a flush ceiling fitting, or in a warm room now and then a
    // pendant shade, or only a floor lamp in a corner.
    gLampKind = 0.0;
    if (mode < 0.5) {
      float lk = hash(19.0);
      gLampKind = lk < 0.3 ? 1.0 : lk < 0.48 ? 2.0 : 0.0;
    }
    gLampPos = vec3((hash(1.0) - 0.5) * roomW * 0.3, ceilY - 0.05, -depth * (0.35 + 0.3 * hash(2.0)));
    if (gLampKind > 1.5) {
      gLampPos = vec3((hash(29.0) < 0.5 ? -1.0 : 1.0) * (roomW * 0.5 - 0.45), floorY + 1.4, -depth * (0.55 + 0.3 * hash(2.0)));
    } else if (gLampKind > 0.5) {
      gLampPos.y = ceilY - 0.55 - 0.25 * hash(29.0);
    }
    gTvPos = vec3((hash(12.0) - 0.5) * roomW * 0.5, floorY + 0.7, -depth * 0.8);

    // Furniture to suit the room.
    float fk = hash(70.0);
    gFurn = 9.0;
    if (mode < 0.5) gFurn = fk < 0.3 ? 0.0 : fk < 0.55 ? 1.0 : fk < 0.8 ? 2.0 : 9.0;
    else if (mode < 1.5) gFurn = fk < 0.4 ? 3.0 : fk < 0.75 ? 4.0 : 9.0;
    else gFurn = fk < 0.65 ? 0.0 : fk < 0.85 ? 2.0 : 9.0;
    gFurnZ = depth * (0.5 + 0.2 * hash(71.0));
    gFurnX = mode > 1.5 ? gTvPos.x : (hash(72.0) - 0.5) * roomW * 0.35;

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

    // The wet outer surface bends the view; condensation scatters it.
    vec4 r = rain(q, px) * vec4(vec3(${f(RAIN)}), 1.0);
    float low = 1.0 - smoothstep(-halfH, halfH, q.y);
    // Distance to the edge of the clear glass, inside the sash members.
    float edgeD = min(min(halfW - SIDE - abs(q.x), abs(q.x) - STILE), min(halfH - GLASS_TOP - q.y, q.y + halfH - GLASS_BOT));
    float fog = fogAmt * (0.45 + 0.55 * vnoise(q * 6.0 + 3.0)) * (0.6 + 0.5 * low + 0.6 * (1.0 - smoothstep(0.0, 0.15, edgeD)));
    fog = clamp(fog, 0.0, 1.0);
    vec3 v = v0;
    v.xy -= r.xy * ${f(DROP_REFRACT)};
    v.xy += (vec2(vnoise(q * 55.0), vnoise(q * 55.0 + 7.3)) - 0.5) * 0.08 * fog;
    v = normalize(v);
    v.z = min(v.z, -0.02);
    vec3 col = frosted > 0.5 ? frostedGlass(q, v, px) : room(q, v);

    // Mist on the inside: the room softens into its own glow.
    vec3 haze = lampColor * gLamp * ${f(ROOM_LIGHT)} * 0.45 + gTvCol * 0.05 + vec3(0.01, 0.012, 0.018);
    col = mix(col, haze, fog * ${f(FOG_MIX)});

    // The sash throws a soft shadow just inside the glass, and a black
    // rubber glazing bead runs round each pane.
    col *= 0.65 + 0.35 * smoothstep(0.0, 0.06, edgeD);
    col *= 1.0 - 0.85 * (1.0 - smoothstep(0.004, 0.004 + px, edgeD));

    // Grime: blotches, a wiped smear, dirt gathered in the corners and
    // along the bottom. It dims the view and scatters a little light.
    float dirt = smoothstep(0.45, 0.9, vnoise(q * vec2(4.0, 9.0) + 11.0)) * 0.5;
    dirt += 0.25 * smoothstep(0.7, 1.0, sin(length(q - vec2(hash(60.0) - 0.5, -halfH)) * 30.0) * vnoise(q * 3.0 + 5.0));
    dirt += 0.6 * (1.0 - smoothstep(0.0, 0.08, edgeD)) + 0.3 * (1.0 - smoothstep(0.0, 0.2, q.y + halfH - GLASS_BOT));
    dirt = clamp(dirt * ${f(DIRT)}, 0.0, 1.0);
    col *= 1.0 - 0.15 * dirt;
    col += dirt * (vec3(0.008, 0.009, 0.011) + lampColor * gLamp * 0.012 + gTvCol * 0.01);

    // Drops: dark rims where they mirror the street, a fleck of the room
    // light gathered low in each, and a glint of the street lamp.
    float slope = length(r.xy);
    col *= 1.0 - 0.5 * r.z * smoothstep(0.55, 1.0, slope);
    col += lampColor * gLamp * ${f(ROOM_LIGHT * 0.25)} * r.z * smoothstep(0.2, 0.8, -r.y);
    // The two sashes sit on different tracks and neither pane is quite
    // flat, so their reflections break at the meeting stile.
    vec2 tilt = (q.x < 0.0 ? vec2(hash(85.0), hash(86.0)) : vec2(hash(87.0), hash(88.0))) - 0.5;
    tilt = tilt * 0.025 + (vec2(vnoise(q * 2.5 + 40.0), vnoise(q * 2.5 + 47.0)) - 0.5) * 0.012;
    vec3 nrm = normalize(vec3(r.xy * 0.8 + tilt, 1.0));
    vec3 hv = normalize(normalize(vec3(-0.3, 0.7, 0.65)) - v0);
    col += vec3(1.0, 0.88, 0.7) * pow(max(dot(nrm, hv), 0.0), 80.0) * r.z * ${f(DROP_GLINT)};
    // Water too fine to resolve from here: a faint grey veil.
    col = mix(col, col * 0.85 + vec3(0.012, 0.014, 0.02), r.w * 0.5);
    // A bead of water along the bottom rail.
    col += vec3(0.03, 0.033, 0.04) * wet * (1.0 - smoothstep(0.003, 0.01, q.y + halfH - GLASS_BOT));

    // And the glass reflects the street, by Fresnel: a faint sheen seen
    // square-on, nearly a mirror looking along the lane. Water and grime
    // blur it.
    vec3 rd = reflect(v0, nrm);
    float cosT = clamp(-dot(v0, nrm), 0.0, 1.0);
    float fres = 0.04 + 0.96 * pow(1.0 - cosT, 5.0);
    fres = min(fres * ${f(REFLECT)} * (1.0 + 0.6 * r.z), 1.0);
    vec3 env;
    if (hasEnv > 0.5) {
      vec3 wd = vRight * rd.x + vUp * rd.y + vOut * rd.z;
      env = textureLod(envTex, envRot * wd, envLod * (1.0 + 2.5 * dirt + 3.0 * r.w)).rgb * envAmt;
    } else {
      env = street(rd);
    }
    col = col * (1.0 - fres) + env * fres * (1.0 - 0.3 * dirt);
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

/** Point the glass at whatever prefiltered environment the scene has now:
 * the sky at first, then the captures of the lit street. */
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

/** Advance the television flicker, and everything else that lives. */
export function tickInteriors(t: number): void {
  shared.time.value = t;
}

/** Lamp colours by colour temperature. Warm bulbs (about 2700 K) and the
 * cool daylight or neutral-white fluorescents (5000 to 6500 K) that light
 * most Japanese apartments, plus the odd greenish old tube. */
const WARM = ["#ffbf73", "#ffbf73", "#ffcb8a"];
const COOL = ["#dbe8ff", "#eef0f2", "#f3efe6", "#e2f1e4"];

/** The balcony's borrowed light follows the same room as the glass. Keep
 * the dark threshold fixed: the building layout consumes an extra draw
 * for occupied windows. */
export function roomLighting(seed: number) {
  let s = seed * 7919 + 104729;
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const kind = rand();
  if (kind < 0.32) return null;
  const mode = kind < 0.74 ? 0 : kind < 0.88 ? 1 : 2;
  const cool = mode === 1 || (mode === 0 && rand() < 0.1);
  const palette = cool ? COOL : WARM;
  const lamp = mode === 2 ? "#dbe8ff" : palette[Math.floor(rand() * palette.length)];
  return { mode, cool, lamp, rand };
}

/** A room behind a window of size w x h, or null for a dark window. */
export function roomWindow(seed: number, w: number, h: number, floorBelow: number): ShaderMaterial | null {
  const room = roomLighting(seed);
  if (!room) return null;
  const { mode, cool, rand } = room;
  const walls = ["#d8d0bf", "#c9c4b8", "#e2ddd2", "#bfb6a3", "#e6dfcb", "#d3d8cc", "#ddd2c2", "#cdd3d8"];
  const curtains = ["#c9a06a", "#8a9c7a", "#b98b7a", "#d9cfb8", "#6f7f99"];
  const shaderSeed = rand() * 100;
  const depth = 2.8 + rand() * 1.4;
  const wall = new Color(walls[Math.floor(rand() * walls.length)]);
  const curtain = new Color(curtains[Math.floor(rand() * curtains.length)]);
  wall.multiplyScalar(0.9 + rand() * 0.15);

  const lamp = new Color(room.lamp);
  if (!cool && mode === 0) lamp.multiplyScalar(1.5);
  const fogAmt = mode === 0 ? (rand() < 0.7 ? 0.25 + rand() * 0.55 : 0) : rand() * (mode === 1 ? 0.15 : 0.1);
  const frosted = mode === 1 && rand() < 0.22 ? 1 : 0;
  const wet = 0.55 + rand() * 0.45;

  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    fog: true,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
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
      envTex: shared.envTex,
      envRot: shared.envRot,
      envLod: shared.envLod,
      envAmt: shared.envAmt,
      hasEnv: shared.hasEnv,
    },
  });
  material.onBeforeRender = (_renderer, scene) => syncEnvironment(scene);
  // Roughly the mean radiance the window shows, for the light bake.
  const glow = mode === 2 ? 0.03 : mode === 1 ? (frosted ? 0.14 : 0.2) : 0.18;
  material.userData.emit = [lamp.r * glow, lamp.g * glow, lamp.b * glow];
  return material;
}
