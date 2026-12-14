/** The two shopfronts in the back half of the lane, seen through wet glass:
 * the coin laundry on the left (z -28 to -35) and the Sovexa lab that closes
 * the lane. Each is one quad whose shader casts the view ray into a room of
 * boxes behind the pane, as shopfront.ts does for the eateries, so the room
 * shifts in parallax as you walk past and costs one draw call.
 *
 * The coin laundry: a white-tiled room under six cool fluorescent panels.
 * Big front-loading washers stand along the far side wall, two stacked rows
 * of dryers fill the back wall, a change machine and a detergent vendor sit
 * in the corner, a bench with a laundry basket runs down the near wall. The
 * machines are real boxes in the trace, and their round doors are portholes
 * with a chrome bezel, the panels caught in the glass dome, and the drum
 * behind it at its own depth (perforated back, receding wall), so they read
 * as machines from any angle. Some are running: clothes tumble, water and
 * foam slosh in the washers, a dryer glows amber inside. The vinyl floor is
 * glossy and mirrors the panels. Levels stay under the signs: walls and
 * machine fronts 0.3 to 0.6, the panels themselves about 2.
 *
 * The lab: a dark workshop with lit pockets. A track spot pools on the
 * workbench, a desk lamp, three monitors of disassembly, an oscilloscope, a
 * rack of blinking servers, shelving of parts bins, a whiteboard with a
 * control-flow graph under its own wash, a pegboard of tools.
 *
 * Both panes are wet float glass: drops on the outside that bend the view
 * and catch the room light, splash grime along the foot, smudges at hand
 * height by the doors, vinyl lettering, and the street reflected by Fresnel
 * from the scene's prefiltered environment, broken slightly per panel.
 *
 * Coordinates are the pane's own: x along the shop, y up from the pavement,
 * z out to the lane (the room is z < 0). Nothing here draws from the
 * street's seeded random stream. */
import {
  CanvasTexture,
  Color,
  Matrix3,
  Matrix4,
  ShaderMaterial,
  SRGBColorSpace,
  UniformsLib,
  UniformsUtils,
  type Scene,
  type Texture,
} from "three";

const f = (x: number) => x.toFixed(4);
const JP = '"Hiragino Kaku Gothic ProN", "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic", "Meiryo", "IPAGothic", sans-serif';

// ---- Tuning knobs -------------------------------------------------------
/** Coin laundry light, linear. */
const LAUNDRY_POWER = 1.0; // per fluorescent panel, into the room
const LAUNDRY_AMBIENT = 0.07; // white room bounce
const LAUNDRY_PANEL = 2.1; // radiance of a panel diffuser
/** Lab light. */
const LAB_SPOT = 2.4; // the track spot over the bench
const LAB_SCREEN = 0.9; // monitor radiance
const LAB_PENDANT = 0.3; // each opal pendant, into the room
const LAB_GLOBE = 1.5; // and its glass, as seen
/** Glass. */
const DROP_DENSITY = 0.3; // share of drop cells holding a drop
const GRIME = 1.0; // splash dirt and smudges
const REFLECT = 1.4; // reflection of the street, on top of Fresnel
const GLASS_ROUGH = 0.07;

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

/** Uniforms, helpers and the glass layer shared by both shops. */
const COMMON = /* glsl */ `
  uniform float time;
  uniform float halfW;
  uniform float halfH;
  uniform float sill;
  uniform float seed;
  uniform sampler2D decal;
  uniform sampler2D atlas;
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

  float gAA;
  float gPx;

  float h21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031 + seed * 0.0173);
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
  float cover(float d) { return 1.0 - smoothstep(-gAA, gAA, d); }
  float seam(float x, float p) { return (0.5 - abs(fract(x / p) - 0.5)) * p; }
  // A fine detail that fades to its average once smaller than a pixel.
  float detail(float scale) { return 1.0 - smoothstep(0.25, 1.0, gPx * 3.0 / scale); }

  // Entry into an axis-aligned box from outside, if nearer than t.
  bool boxHit(vec3 ro, vec3 inv, vec3 bmin, vec3 bmax, inout float t, out vec3 n) {
    vec3 t0 = (bmin - ro) * inv;
    vec3 t1 = (bmax - ro) * inv;
    vec3 tn3 = min(t0, t1);
    vec3 tf3 = max(t0, t1);
    float tn = max(max(tn3.x, tn3.y), tn3.z);
    float tf = min(min(tf3.x, tf3.y), tf3.z);
    n = vec3(0.0);
    if (tn > tf || tn <= 0.0 || tn >= t) return false;
    t = tn;
    if (tn == tn3.x) n = vec3(-sign(inv.x), 0.0, 0.0);
    else if (tn == tn3.y) n = vec3(0.0, -sign(inv.y), 0.0);
    else n = vec3(0.0, 0.0, -sign(inv.z));
    return true;
  }

  // The street, reflected: the scene's prefiltered environment.
  vec3 envAt(vec3 rd, float blur) {
    if (hasEnv > 0.5) {
      vec3 wd = vRight * rd.x + vUp * rd.y + vOut * rd.z;
      return textureLod(envTex, envRot * wd, envLod * blur).rgb * envAmt;
    }
    return rd.y > 0.0 ? vec3(0.04, 0.045, 0.07) : vec3(0.02, 0.025, 0.035);
  }

  // A drop on the outside of the pane: coverage, and its outward slope.
  float dropAt(vec2 q, out vec2 dn) {
    dn = vec2(0.0);
    float cell = 0.03;
    vec2 g = q / cell;
    vec2 id = floor(g);
    vec2 fr = fract(g) - 0.5;
    if (h21(id + 17.0) > ${f(DROP_DENSITY)}) return 0.0;
    vec2 c = (vec2(h21(id + 3.1), h21(id + 5.7)) - 0.5) * 0.3;
    float r = 0.1 + 0.22 * h21(id + 9.3);
    vec2 d = (fr - c) / vec2(1.0, 1.3);
    float l = length(d) / r;
    dn = d / r;
    return 1.0 - smoothstep(0.85, 1.0, l);
  }

  // The pane over the room: drops, grime, then the street by Fresnel.
  // hz: the room light just behind the glass (what the film scatters).
  vec3 pane(vec3 col, vec3 hz, vec2 q, float y, vec3 v0, float drop, vec2 dn, float panel, float doorX, float doorW) {
    // Drops gather the room light at their foot and are dark at the rim.
    float rim = smoothstep(0.55, 1.0, length(dn));
    col = mix(col, col * 0.6 + hz * 0.08, drop * rim);
    col += drop * hz * 0.06 * smoothstep(0.2, -0.6, dn.y);

    // Splash dirt along the foot, a streaky film, smudges at hand height by the door.
    float foot = 1.0 - smoothstep(0.0, 0.32 + 0.12 * vnoise(vec2(q.x * 3.0, 1.0)), y - sill);
    float spots = smoothstep(0.55, 0.8, vnoise(q * vec2(22.0, 30.0))) * (1.0 - smoothstep(0.0, 0.7, y - sill));
    float film = smoothstep(0.35, 0.9, vnoise(vec2(q.x * 7.0, y * 1.3) + 31.0)) * 0.5;
    float hands = smoothstep(0.62, 0.85, vnoise(q * 9.0 + 5.0)) * step(abs(q.x - doorX), doorW * 0.5 + 0.1) * smoothstep(0.35, 0.0, abs(y - 1.15));
    float dirt = clamp((foot * 0.8 + spots * 0.6 + film * 0.35 + hands * 0.5) * ${f(GRIME)}, 0.0, 1.0);
    col = col * (1.0 - 0.42 * dirt) + hz * 0.1 * dirt + vec3(0.012, 0.011, 0.009) * foot;

    // The street, by Fresnel; panels never quite flat, so the reflection breaks between them.
    vec2 tilt = vec2(h21(vec2(panel, 80.0)), h21(vec2(panel, 81.0))) - 0.5;
    tilt = tilt * 0.016 + (vec2(vnoise(q * 2.3 + 40.0), vnoise(q * 2.3 + 47.0)) - 0.5) * 0.008 + dn * drop * 0.35;
    vec3 nrm = normalize(vec3(tilt, 1.0));
    vec3 rd = reflect(v0, nrm);
    float cosT = clamp(-dot(v0, nrm), 0.0, 1.0);
    float fres = min((0.04 + 0.96 * pow(1.0 - cosT, 5.0)) * ${f(REFLECT)}, 1.0);
    fres *= 1.0 - 0.45 * dirt;
    vec3 env = envAt(rd, 1.0 + 3.0 * dirt + 2.0 * drop);
    return col * (1.0 - fres) + env * fres;
  }
`;

// ---- The coin laundry ----------------------------------------------------

/** Room layout, metres (room coordinates: floor y = 0, glass z = 0). */
const LW = 6.5; // room width
const LD = 4.2; // depth
const LC = 2.65; // ceiling
const DRY_X0 = -2.05; // dryer bank, back wall
const DRY_W = 0.75; // per dryer
const DRY_N = 6;
const DRY_DEPTH = 0.72;
const DRY_TOP = 1.92;
const WASH_D = 0.8; // washer bank depth from the far side wall
const WASH_Z0 = -0.45; // front end of the washer bank
const WASH_W = 0.75;
const WASH_N = 4;
const WASH_TOP = 1.25;

const laundryFragment = /* glsl */ `
  ${COMMON}
  #define W ${f(LW)}
  #define D ${f(LD)}
  #define C ${f(LC)}
  const vec3 LCOL = vec3(0.86, 0.94, 1.0);
  float gFlick;

  vec3 lampPos(int i) {
    return vec3(float(i - (i / 3) * 3 - 1) * 2.0, C - 0.03, i < 3 ? -1.05 : -2.85);
  }

  vec3 lightAt(vec3 h, vec3 n) {
    vec3 l = LCOL * ${f(LAUNDRY_AMBIENT)} * (0.75 + 0.25 * n.y) + vec3(0.006);
    for (int i = 0; i < 6; i++) {
      vec3 dl = lampPos(i) - h;
      float d2 = max(dot(dl, dl), 0.04);
      vec3 ld = dl * inversesqrt(d2);
      float lam = max(dot(n, ld), 0.0);
      float lv = i == 5 ? gFlick : 1.0;
      l += LCOL * (${f(LAUNDRY_POWER)} * lv) * lam * (0.25 + 0.75 * max(ld.y, 0.0)) / (0.3 + d2);
    }
    return l;
  }

  float occl(vec3 h) {
    float dx = W * 0.5 - abs(h.x);
    float dy = min(h.y, C - h.y);
    float dz = min(D + h.z, -h.z + 2.0);
    float d = min(min(dx, dy), dz);
    return 0.55 + 0.45 * smoothstep(0.0, 0.45, d);
  }

  vec4 atlasAt(vec2 uv, vec4 rect) {
    return texture(atlas, rect.xy + clamp(uv, 0.0, 1.0) * rect.zw);
  }

  // The load, as separate pieces rather than a mottle: each cell of a jittered
  // grid (about a hand across) is one garment with its own colour from a
  // laundry palette and its own weave (plain, stripes, check, towel pile).
  // Folds run across each piece, and the edges where pieces overlap fall into
  // dark creases. rp: the drum's turning frame (m).
  vec3 garment(vec2 rp, float id) {
    // Warped, so the pieces' edges curve like draped cloth, not shards.
    vec2 gq = rp * 10.0 + id * 5.3 + 0.7 * (vec2(vnoise(rp * 13.0 + 3.0), vnoise(rp * 13.0 + 11.0)) - 0.5);
    vec2 gi = floor(gq);
    vec2 gf = fract(gq);
    float d1 = 9.0;
    float d2 = 9.0;
    vec2 best = gi;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 o = vec2(float(x), float(y));
        vec2 pt = o + 0.15 + 0.7 * vec2(h21(gi + o), h21(gi + o + 19.1)) - gf;
        // Stretched cells: pieces lie bunched and elongated, not round.
        float dd = dot(pt * vec2(1.0, 1.6), pt * vec2(1.0, 1.6));
        if (dd < d1) {
          d2 = d1;
          d1 = dd;
          best = gi + o;
        } else if (dd < d2) {
          d2 = dd;
        }
      }
    }
    float edge = sqrt(d2) - sqrt(d1);
    float g = h21(best + 41.0);
    float kind = h21(best + 3.3);
    vec3 c = g < 0.16 ? vec3(0.62, 0.61, 0.58) : g < 0.3 ? vec3(0.05, 0.07, 0.16) : g < 0.42 ? vec3(0.33, 0.33, 0.34)
      : g < 0.54 ? vec3(0.04, 0.04, 0.045) : g < 0.66 ? vec3(0.13, 0.2, 0.33) : g < 0.74 ? vec3(0.42, 0.08, 0.07)
      : g < 0.82 ? vec3(0.2, 0.22, 0.13) : g < 0.9 ? vec3(0.55, 0.36, 0.38) : vec3(0.52, 0.41, 0.16);
    float a = h21(best + 7.0) * 6.2832;
    vec2 dir = vec2(cos(a), sin(a));
    float u = dot(rp, dir);
    float v = dot(rp, vec2(-dir.y, dir.x));
    if (kind < 0.22) {
      // Stripes (a T-shirt, a rugby top).
      c = mix(c, vec3(0.6, 0.59, 0.55), 0.8 * smoothstep(0.5, 0.6, fract(v * 55.0)) * detail(0.02));
    } else if (kind < 0.34) {
      // Check (a shirt, a tea towel).
      float ch = abs(step(0.5, fract(u * 35.0)) - step(0.5, fract(v * 35.0)));
      c *= mix(1.0, 0.65 + 0.45 * ch, detail(0.03));
    } else if (kind < 0.5) {
      // Towel pile: a grainy loop texture.
      c *= mix(1.0, 0.8 + 0.4 * vnoise(rp * 260.0), detail(0.004));
    }
    // Folds across the piece, warped, and the weave.
    float fold = 0.5 + 0.5 * sin(v * 70.0 + 3.0 * vnoise(rp * 18.0 + best));
    float shade = mix(0.75, 0.5 + 0.55 * fold, detail(0.015));
    shade *= 0.35 + 0.65 * smoothstep(0.0, 0.16, edge);
    return c * shade;
  }

  // A round machine door. d: offset from its centre on the face (m); vf: the
  // view ray in face coordinates (along, up, into the machine).
  vec3 porthole(vec2 d, vec3 vf, float R, vec3 lit, bool run, bool dryer, float id) {
    float r = length(d);
    if (r > R) {
      // The chrome bezel: bright where it faces the panels, dark below.
      vec2 nn = d / max(r, 1e-4);
      float b = clamp((r - R) / 0.045, 0.0, 1.0);
      float up = 0.5 + 0.5 * nn.y;
      vec3 c = vec3(0.5, 0.52, 0.55) * lit * (0.25 + 0.9 * up * up) * (0.7 + 0.3 * sin(b * 3.1416));
      c += LCOL * 0.55 * smoothstep(0.75, 1.0, nn.y) * (1.0 - abs(b - 0.45) * 1.8);
      return c;
    }
    // The drum behind the glass, at its own depth.
    vec2 pin = d + vf.xy * (0.36 / max(vf.z, 0.25));
    float rin = length(pin);
    float rd = R * 0.9;
    vec3 drum;
    if (rin < rd) {
      float hole = smoothstep(0.34, 0.2, length(fract(pin / 0.024) - 0.5));
      drum = vec3(0.42, 0.44, 0.46) * (1.0 - 0.45 * hole * detail(0.024));
    } else {
      drum = vec3(0.3, 0.31, 0.33) * (0.45 + 0.55 * smoothstep(rd * 1.7, rd, rin));
    }
    vec3 inner = lit * 0.3;
    if (dryer && run) inner += vec3(1.0, 0.68, 0.36) * 0.32;
    drum *= inner;
    if (run) {
      float dir = mod(floor(time / 7.0 + id * 3.0), 2.0) < 0.5 ? 1.0 : -1.0;
      float ang = time * (dryer ? 3.2 : 1.6) * dir;
      float cs = cos(ang);
      float sn = sin(ang);
      vec2 rp = mat2(cs, -sn, sn, cs) * pin;
      // The top of the load is lumpy: one garment rides over the next.
      float surface = -0.03 + 0.05 * sin(pin.x * 14.0 + ang * 1.5) + (dryer ? 0.03 * sin(ang * 2.0 + pin.x * 6.0) : 0.0) + 0.03 * (vnoise(vec2(pin.x * 16.0 + ang * 2.0, id * 3.0)) - 0.5);
      float pile = smoothstep(surface + 0.012, surface - 0.012, pin.y) * step(rin, rd);
      vec3 cloth = garment(rp, id);
      // A few things carried up the drum wall and falling back.
      float lift = smoothstep(0.62, 0.7, vnoise(rp * 7.0 + 13.0)) * step(rin, rd) * step(surface, pin.y);
      drum = mix(drum, cloth * inner * 1.6, max(pile, lift * 0.9));
      if (!dryer) {
        // Grey water and suds over the bottom of the washer's load.
        float wl = -0.08 + 0.025 * sin(pin.x * 9.0 - ang * 2.0);
        float water = smoothstep(wl + 0.01, wl - 0.01, pin.y) * step(rin, rd);
        float foam = smoothstep(0.55, 0.75, vnoise(rp * 24.0)) * smoothstep(wl - 0.06, wl, pin.y) * water;
        drum = mix(drum, mix(drum * 0.6 + vec3(0.02, 0.03, 0.04), lit * 0.55, foam), water * 0.85);
      }
    }
    // The glass dome: tinted, the panels caught in it.
    vec3 c = drum * 0.8 + vec3(0.004, 0.005, 0.006);
    vec2 hl = (d - vec2(-0.3, 0.42) * R) / (R * vec2(0.48, 0.2));
    c += LCOL * 0.42 * (1.0 - smoothstep(0.5, 1.0, length(hl)));
    c += lit * 0.05 * smoothstep(R * 0.75, R, r);
    return c;
  }

  // The washer bank's front (along: distance from its front end, metres).
  vec3 washerFront(vec2 a, vec3 vf, vec3 lit, out vec3 emit) {
    emit = vec3(0.0);
    float i = clamp(floor(a.x / ${f(WASH_W)}), 0.0, ${f(WASH_N - 1)});
    vec2 c = vec2(a.x - (i + 0.5) * ${f(WASH_W)}, a.y);
    float k = h21(vec2(i, 51.0));
    bool run = k < 0.55;
    vec3 body = vec3(0.6, 0.61, 0.6) * (0.92 + 0.08 * vnoise(c * 6.0 + i));
    // Dirt: drips under the door, a scuffed kick, darker at the foot.
    body *= 1.0 - 0.25 * smoothstep(0.3, 0.0, a.y) - 0.12 * smoothstep(0.6, 0.85, vnoise(vec2(c.x * 30.0, a.y * 3.0) + i * 9.0)) * step(a.y, 0.45);
    vec3 col = body * lit;
    // Gaps between machines.
    float gap = abs(abs(c.x) - ${f(WASH_W * 0.5)});
    col *= mix(1.0, 0.25 + 0.75 * smoothstep(0.004, 0.009, gap), detail(0.01));
    if (a.y < 0.09) col = vec3(0.05) * lit;
    // Control panel across the top: dark glass, a timer and a coin slot.
    if (a.y > 1.0 && a.y < 1.21 && abs(c.x) < 0.34) {
      col = vec3(0.035, 0.04, 0.055) * lit + LCOL * 0.04 * smoothstep(1.17, 1.21, a.y);
      vec2 dsp = c - vec2(-0.14, 1.12);
      if (abs(dsp.x) < 0.075 && abs(dsp.y) < 0.03) {
        float seg = step(0.3, fract(dsp.x * 60.0)) * step(abs(dsp.y), 0.02);
        emit = (run ? vec3(0.2, 1.0, 0.45) : vec3(1.0, 0.25, 0.15)) * 0.9 * mix(0.6, seg, detail(0.01));
      }
      if (abs(c.x - 0.12) < 0.035 && abs(a.y - 1.11) < 0.05) col = vec3(0.55, 0.56, 0.58) * lit * (0.6 + 0.6 * step(abs(c.x - 0.12), 0.006));
      if (abs(c.x - 0.25) < 0.025 && abs(a.y - 1.11) < 0.025) col = vec3(0.7, 0.12, 0.08) * lit;
    }
    // A numbered sticker.
    if (abs(c.x + 0.24) < 0.04 && abs(a.y - 0.92) < 0.03) col = vec3(0.75, 0.73, 0.66) * lit * (1.0 - 0.7 * step(abs(c.x + 0.24), 0.008) * detail(0.01));
    // The door.
    vec2 d = c - vec2(0.0, 0.56);
    float R = 0.25;
    if (length(d) < R + 0.045) col = porthole(d, vf, R, lit, run, false, i);
    // Its handle, on the right of the bezel.
    if (abs(c.x - 0.31) < 0.012 && abs(a.y - 0.56) < 0.08) col = vec3(0.08) * lit;
    return col;
  }

  // The dryer bank's front, two machines high.
  vec3 dryerFront(vec2 a, vec3 vf, vec3 lit, out vec3 emit) {
    emit = vec3(0.0);
    float i = clamp(floor(a.x / ${f(DRY_W)}), 0.0, ${f(DRY_N - 1)});
    float row = a.y > 0.99 ? 1.0 : 0.0;
    float y0 = row > 0.5 ? 1.0 : 0.08;
    vec2 c = vec2(a.x - (i + 0.5) * ${f(DRY_W)}, a.y - y0);
    float id = i + row * 6.0;
    float k = h21(vec2(id, 61.0));
    bool run = k < 0.4;
    vec3 body = vec3(0.64, 0.64, 0.61) * (0.92 + 0.08 * vnoise(c * 5.0 + id));
    body *= 1.0 - 0.18 * smoothstep(0.25, 0.0, a.y);
    vec3 col = body * lit;
    float gx = abs(abs(c.x) - ${f(DRY_W * 0.5)});
    float gy = min(abs(a.y - 0.99), abs(a.y - ${f(DRY_TOP)}));
    col *= mix(1.0, 0.25 + 0.75 * smoothstep(0.004, 0.009, min(gx, gy)), detail(0.01));
    if (a.y < 0.08) return vec3(0.05) * lit;
    // The coin box and timer along the top of each dryer.
    if (c.y > 0.72 && c.y < 0.89) {
      col = vec3(0.1, 0.11, 0.13) * lit;
      if (abs(c.x + 0.16) < 0.09 && abs(c.y - 0.805) < 0.045) {
        float seg = step(0.3, fract(c.x * 55.0)) * step(abs(c.y - 0.805), 0.028);
        emit = (run ? vec3(1.0, 0.3, 0.12) : vec3(0.25, 0.08, 0.04)) * mix(0.6, seg, detail(0.01));
      }
      if (abs(c.x - 0.14) < 0.07 && abs(c.y - 0.8) < 0.06) col = vec3(0.6, 0.6, 0.62) * lit * (0.8 + 0.3 * step(0.5, fract(c.y * 40.0)));
    }
    vec2 d = c - vec2(0.0, 0.37);
    float R = 0.27;
    if (length(d) < R + 0.045) col = porthole(d, vf, R, lit, run, true, i);
    if (abs(c.x + 0.33) < 0.012 && abs(c.y - 0.37) < 0.1) col = vec3(0.07) * lit;
    return col;
  }

  vec3 room(vec3 p, vec3 v) {
    if (abs(v.x) < 1e-4) v.x = 1e-4;
    if (abs(v.y) < 1e-4) v.y = 1e-4;
    vec3 inv = 1.0 / v;
    float tx = ((v.x > 0.0 ? W * 0.5 : -W * 0.5) - p.x) * inv.x;
    float ty = ((v.y > 0.0 ? C : 0.0) - p.y) * inv.y;
    float tz = (-D - p.z) * inv.z;
    float t = min(min(tx, ty), tz);
    vec3 n = t == tx ? vec3(-sign(v.x), 0.0, 0.0) : t == ty ? vec3(0.0, -sign(v.y), 0.0) : vec3(0.0, 0.0, 1.0);
    int obj = 0;
    vec3 bn;
    if (boxHit(p, inv, vec3(W * 0.5 - ${f(WASH_D)}, 0.0, ${f(WASH_Z0 - WASH_W * WASH_N)}), vec3(W * 0.5, ${f(WASH_TOP)}, ${f(WASH_Z0)}), t, bn)) { obj = 1; n = bn; }
    if (boxHit(p, inv, vec3(${f(DRY_X0)}, 0.0, -D), vec3(${f(DRY_X0 + DRY_W * DRY_N)}, ${f(DRY_TOP)}, ${f(-LD + DRY_DEPTH)}), t, bn)) { obj = 2; n = bn; }
    if (boxHit(p, inv, vec3(-W * 0.5, 0.0, -D), vec3(${f(DRY_X0 - 0.08)}, 1.62, -D + 0.6), t, bn)) { obj = 3; n = bn; }
    if (boxHit(p, inv, vec3(-W * 0.5, 0.0, -3.0), vec3(-W * 0.5 + 0.42, 0.44, -0.8), t, bn)) { obj = 4; n = bn; }
    if (boxHit(p, inv, vec3(-W * 0.5 + 0.04, 0.44, -1.95), vec3(-W * 0.5 + 0.4, 0.7, -1.45), t, bn)) { obj = 5; n = bn; }
    vec3 h = p + v * t;
    vec3 lit = lightAt(h, n) * occl(h);
    vec3 emit = vec3(0.0);
    vec3 col;

    if (obj == 1) {
      if (n.x < -0.5) {
        vec3 vf = vec3(-v.z, v.y, v.x);
        col = washerFront(vec2(${f(WASH_Z0)} - h.z, h.y), vf, lit, emit);
      } else if (n.y > 0.5) {
        // The tops: a bottle of softener, a forgotten sock, scuffs.
        col = vec3(0.58, 0.59, 0.58) * lit * (0.85 + 0.15 * vnoise(h.xz * 9.0));
        if (length((h.xz - vec2(W * 0.5 - 0.3, -1.5)) / vec2(0.05, 0.07)) < 1.0) col = vec3(0.1, 0.35, 0.6) * lit;
        if (length((h.xz - vec2(W * 0.5 - 0.5, -2.9)) / vec2(0.09, 0.03)) < 1.0) col = vec3(0.6, 0.15, 0.12) * lit;
      } else {
        col = vec3(0.55, 0.56, 0.55) * lit;
      }
    } else if (obj == 2) {
      if (n.z > 0.5) {
        vec3 vf = vec3(v.x, v.y, -v.z);
        col = dryerFront(vec2(h.x - ${f(DRY_X0)}, h.y), vf, lit, emit);
      } else {
        col = vec3(0.5, 0.5, 0.48) * lit;
      }
    } else if (obj == 3) {
      // The change machine and the detergent vendor in the corner.
      col = vec3(0.12, 0.13, 0.15) * lit;
      if (n.z > 0.5) {
        float u = h.x + W * 0.5;
        if (u < 0.5) {
          col = vec3(0.62, 0.6, 0.55) * lit;
          if (h.y > 1.38 && h.y < 1.56 && abs(u - 0.25) < 0.2) {
            vec4 s = atlasAt(vec2((u - 0.05) / 0.4, (h.y - 1.38) / 0.18), vec4(0.0, 0.25, 0.25, 0.125));
            col = s.rgb * 0.35;
            emit = s.rgb * 0.5;
          }
          if (abs(u - 0.25) < 0.12 && abs(h.y - 1.05) < 0.03) col = vec3(0.02) * lit;
          if (abs(u - 0.25) < 0.06 && abs(h.y - 0.82) < 0.04) col = vec3(0.7) * lit;
          if (abs(u - 0.25) < 0.09 && abs(h.y - 0.45) < 0.05) col = vec3(0.05) * lit;
        } else {
          col = vec3(0.1, 0.22, 0.45) * lit;
          if (h.y > 0.75 && h.y < 1.5 && u > 0.56 && u < 1.04) {
            // Boxes of detergent behind the window, lit from inside.
            vec2 g = vec2((u - 0.56) / 0.12, (h.y - 0.75) / 0.25);
            vec2 gi = floor(g);
            vec2 gf = fract(g);
            float kk = h21(gi + 7.0);
            vec3 pk = kk < 0.33 ? vec3(0.85, 0.5, 0.1) : kk < 0.66 ? vec3(0.2, 0.55, 0.85) : vec3(0.85, 0.85, 0.8);
            col = mix(vec3(0.05), pk, step(0.12, gf.x) * step(gf.x, 0.88) * step(0.1, gf.y) * step(gf.y, 0.7)) * (0.35 + lit * 0.4);
            emit = vec3(0.06, 0.07, 0.08);
          }
          if (abs(u - 0.8) < 0.22 && abs(h.y - 0.55) < 0.04) col = vec3(0.02) * lit;
        }
      }
    } else if (obj == 4) {
      // The bench: a worn timber seat on steel legs.
      col = n.y > 0.5 ? vec3(0.34, 0.22, 0.13) * (0.8 + 0.2 * vnoise(vec2(h.z * 3.0, h.x * 40.0))) * lit : vec3(0.06, 0.06, 0.065) * lit;
      if (n.y < 0.5 && h.y < 0.4 && fract((h.z + 3.0) / 1.1) > 0.06) col = vec3(0.02) * lit * 0.6;
    } else if (obj == 5) {
      // A blue plastic basket, slotted.
      col = vec3(0.08, 0.28, 0.55) * lit;
      float slot = step(0.5, fract(h.y * 28.0)) * step(0.3, fract((h.x + h.z) * 18.0));
      col *= 1.0 - 0.6 * slot * detail(0.02);
      if (n.y > 0.5) col = mix(vec3(0.5, 0.48, 0.45), vec3(0.25, 0.3, 0.45), vnoise(h.xz * 20.0)) * lit;
    } else if (n.y < -0.5) {
      // The ceiling: tiles, the fluorescent panels, an air-conditioner cassette.
      float g = min(seam(h.x, 0.6), seam(h.z, 0.6));
      // The white room throws the panels' light back up at the ceiling.
      vec3 up = lit + LCOL * 0.22 * occl(h);
      col = vec3(0.62, 0.63, 0.62) * up * mix(0.95, 0.75 + 0.25 * smoothstep(0.003, 0.008, g), detail(0.05));
      for (int i = 0; i < 6; i++) {
        vec2 dd = abs(h.xz - lampPos(i).xz);
        if (dd.x < 0.62 && dd.y < 0.17) {
          float lv = i == 5 ? gFlick : 1.0;
          float edge = smoothstep(0.62, 0.58, dd.x) * smoothstep(0.17, 0.14, dd.y);
          col = vec3(0.3) * up;
          emit = LCOL * ${f(LAUNDRY_PANEL)} * lv * edge * (0.88 + 0.12 * smoothstep(0.14, 0.0, dd.y));
        }
      }
      vec2 ac = abs(h.xz - vec2(1.0, -1.95));
      if (max(ac.x, ac.y) < 0.42) {
        col = vec3(0.6) * up * (max(ac.x, ac.y) > 0.3 && min(ac.x, ac.y) < 0.3 ? 0.55 : 1.0);
      }
    } else if (n.y > 0.5) {
      // Vinyl tiles, speckled, glossy: the panels mirrored in them.
      vec2 tile = floor(h.xz / 0.3);
      float g = min(seam(h.x, 0.3), seam(h.z, 0.3));
      vec3 base = vec3(0.3, 0.3, 0.29) * (0.88 + 0.12 * h21(tile + 2.0));
      base *= mix(1.0, 0.8 + 0.2 * step(0.6, h21(floor(h.xz / 0.012))), detail(0.012));
      base *= mix(0.95, 0.8 + 0.2 * smoothstep(0.002, 0.004, g), detail(0.03));
      // Scuffed by the door, darker where people stand at the machines.
      base *= 1.0 - 0.2 * smoothstep(0.5, 0.0, abs(h.x)) * smoothstep(-1.5, 0.0, h.z);
      col = base * lit;
      vec3 r = vec3(v.x, -v.y, v.z);
      float tr = (C - h.y) / max(r.y, 1e-3);
      vec3 hp = h + r * tr;
      float blur = 0.04 + 0.05 * tr;
      float m = 0.0;
      for (int i = 0; i < 6; i++) {
        vec2 dd = abs(hp.xz - lampPos(i).xz);
        m += (1.0 - smoothstep(0.62 - blur, 0.62 + blur, dd.x)) * (1.0 - smoothstep(0.17 - blur, 0.17 + blur, dd.y));
      }
      float fres = 0.05 + 0.3 * pow(1.0 - abs(v.y), 4.0);
      emit = LCOL * ${f(LAUNDRY_PANEL)} * m * fres * (0.85 + 0.15 * vnoise(h.xz * 4.0));
    } else {
      // Walls: white tile on the back, painted render above blue panels on the sides.
      if (n.z > 0.5) {
        float g = min(seam(h.x, 0.15), seam(h.y, 0.15));
        col = vec3(0.6, 0.62, 0.62) * mix(0.95, 0.72 + 0.28 * smoothstep(0.002, 0.004, g), detail(0.03));
        col *= 0.9 + 0.1 * vnoise(h.xy * 3.0);
        // The banner over the dryers.
        if (h.y > 2.05 && h.y < 2.45 && h.x > ${f(DRY_X0 + 0.8)} && h.x < ${f(DRY_X0 + 2.4)}) {
          col = atlasAt(vec2((h.x - ${f(DRY_X0 + 0.8)}) / 1.6, (h.y - 2.05) / 0.4), vec4(0.5, 0.75, 0.5, 0.25)).rgb;
        }
        col *= lit;
      } else {
        float side = sign(h.x);
        float u = -h.z;
        col = vec3(0.6, 0.6, 0.57) * (0.88 + 0.12 * vnoise(vec2(u, h.y) * 2.5));
        if (h.y < 1.0) col = vec3(0.22, 0.32, 0.42) * (0.9 + 0.1 * vnoise(vec2(u * 8.0, h.y)));
        if (abs(h.y - 1.0) < 0.02) col = vec3(0.5, 0.52, 0.55);
        if (side > 0.0) {
          // Over the washers: how to use the machines, prices, a clock.
          if (u > 0.7 && u < 1.3 && h.y > 1.55 && h.y < 2.15) col = atlasAt(vec2((u - 0.7) / 0.6, (h.y - 1.55) / 0.6), vec4(0.0, 0.5, 0.25, 0.5)).rgb;
          if (u > 1.6 && u < 2.3 && h.y > 1.7 && h.y < 2.05) col = atlasAt(vec2((u - 1.6) / 0.7, (h.y - 1.7) / 0.35), vec4(0.25, 0.75, 0.25, 0.25)).rgb;
          if (length(vec2(u - 2.9, h.y - 2.05)) < 0.16) col = atlasAt(vec2((u - 2.74) / 0.32, (h.y - 1.89) / 0.32), vec4(0.25, 0.5, 0.125, 0.25)).rgb;
          if (u > 3.3 && u < 3.8 && h.y > 1.5 && h.y < 1.9) col = atlasAt(vec2((u - 3.3) / 0.5, (h.y - 1.5) / 0.4), vec4(0.375, 0.5, 0.125, 0.25)).rgb;
        } else {
          // A notice board of flyers, and a mirror.
          if (u > 1.2 && u < 2.4 && h.y > 1.35 && h.y < 1.8) col = atlasAt(vec2((u - 1.2) / 1.2, (h.y - 1.35) / 0.45), vec4(0.5, 0.375, 0.5, 0.375)).rgb;
        }
        col *= lit;
      }
    }
    return col + emit;
  }

  void main() {
    vec2 q = vLocal.xy;
    vec3 v0 = normalize(vDir);
    float px = max(length(fwidth(q)), 1e-5);
    gAA = 0.004 + 1.5 * px;
    gPx = px;
    // One tube near its end: a faint shimmer, now and then a stutter.
    float st = step(0.93, fract(sin(floor(time * 3.0) * 12.9898) * 43758.5453));
    gFlick = 0.9 + 0.06 * sin(time * 37.0) - 0.4 * st;

    float y = q.y + halfH + sill;
    vec2 uv = q / vec2(2.0 * halfW, 2.0 * halfH) + 0.5;
    vec2 dn;
    float drop = dropAt(q, dn) * detail(0.01);
    vec3 v = v0;
    v.xy += dn * 0.18 * drop;
    v = normalize(v);
    v.z = min(v.z, -0.02);
    vec3 col = room(vec3(q.x, y, 0.0), v);

    vec3 hz = lightAt(vec3(0.0, 1.3, -0.3), vec3(0.0, 0.0, -1.0)) * 0.4;
    // Vinyl lettering and a frosted privacy band, lit through from inside.
    vec4 dc = texture(decal, uv);
    col = mix(col, dc.rgb * (hz * 0.9 + 0.03), dc.a);

    float panel = floor((q.x + halfW) / (halfW * 0.5));
    col = pane(col, hz, q, y, v0, drop, dn, panel, 0.0, 1.6);
    gl_FragColor = vec4(min(col, vec3(8.0)), 1.0);
    #include <fog_fragment>
  }
`;

// ---- The lab at the end of the lane --------------------------------------

const BW = 6.0; // room width
const BD = 4.6;
const BC = 2.8;

const labFragment = /* glsl */ `
  ${COMMON}
  #define W ${f(BW)}
  #define D ${f(BD)}
  #define C ${f(BC)}
  const vec3 SPOT = vec3(1.0, 0.8, 0.58);
  const vec3 SCREEN = vec3(0.45, 0.6, 1.0);
  const vec3 PEND[2] = vec3[2](vec3(-1.85, 2.2, -1.4), vec3(1.85, 2.25, -1.7));

  vec3 lightAt(vec3 h, vec3 n) {
    vec3 l = vec3(0.02, 0.022, 0.032);
    // Two opal pendants over the side windows.
    for (int i = 0; i < 2; i++) {
      vec3 dp = PEND[i] - h;
      float p2 = max(dot(dp, dp), 0.02);
      l += vec3(1.0, 0.76, 0.48) * ${f(LAB_PENDANT)} * (0.15 + max(dot(n, dp * inversesqrt(p2)), 0.0)) / (0.12 + p2);
    }
    // The track spot over the bench: a tight warm cone.
    vec3 dl = vec3(0.0, C - 0.2, -2.75) - h;
    float d2 = max(dot(dl, dl), 0.04);
    vec3 ld = dl * inversesqrt(d2);
    l += SPOT * ${f(LAB_SPOT)} * max(dot(n, ld), 0.0) * smoothstep(0.82, 0.95, ld.y) / (0.3 + d2);
    // A second over the whiteboard, washing the back wall.
    dl = vec3(-0.4, C - 0.15, -3.6) - h;
    d2 = max(dot(dl, dl), 0.04);
    ld = dl * inversesqrt(d2);
    l += vec3(0.95, 0.92, 0.85) * 1.0 * max(dot(n, ld), 0.0) * smoothstep(0.5, 0.75, dot(ld, normalize(vec3(-0.0, 0.8, 0.6)))) / (0.3 + d2);
    // The desk lamp.
    dl = vec3(-1.25, 1.38, -2.7) - h;
    d2 = max(dot(dl, dl), 0.01);
    ld = dl * inversesqrt(d2);
    l += vec3(1.0, 0.72, 0.42) * 0.22 * max(dot(n, ld), 0.0) * smoothstep(0.3, 0.7, ld.y) / (0.05 + d2);
    // The monitors' cool glow.
    dl = vec3(0.0, 1.18, -2.9) - h;
    d2 = max(dot(dl, dl), 0.02);
    ld = dl * inversesqrt(d2);
    l += SCREEN * 0.16 * max(dot(n, ld), 0.0) * smoothstep(-0.2, 0.3, -ld.z) / (0.2 + d2);
    // A cool strip light over the shelving, and a downlight by the rack.
    dl = vec3(-1.95, C - 0.1, -2.9) - h;
    d2 = max(dot(dl, dl), 0.04);
    ld = dl * inversesqrt(d2);
    l += vec3(0.75, 0.85, 1.0) * 0.45 * max(dot(n, ld), 0.0) * (0.2 + 0.8 * max(ld.y, 0.0)) / (0.4 + d2);
    dl = vec3(2.3, C - 0.15, -3.0) - h;
    d2 = max(dot(dl, dl), 0.04);
    ld = dl * inversesqrt(d2);
    l += vec3(1.0, 0.85, 0.65) * 0.5 * max(dot(n, ld), 0.0) * smoothstep(0.6, 0.85, ld.y) / (0.3 + d2);
    // The rack's LEDs.
    dl = vec3(2.55, 1.1, -3.6) - h;
    d2 = max(dot(dl, dl), 0.02);
    l += vec3(0.25, 0.9, 0.6) * 0.03 * max(dot(n, dl * inversesqrt(d2)), 0.0) / (0.1 + d2);
    return l;
  }

  float occl(vec3 h) {
    float dx = W * 0.5 - abs(h.x);
    float dy = min(h.y, C - h.y);
    float dz = D + h.z;
    return 0.5 + 0.5 * smoothstep(0.0, 0.5, min(min(dx, dy), dz));
  }

  // Lines of disassembly on a screen: u, v in 0..1.
  vec3 screen(vec2 s, float id) {
    vec3 bg = id < 0.5 ? vec3(0.02, 0.03, 0.08) : id < 1.5 ? vec3(0.015, 0.02, 0.03) : vec3(0.01, 0.03, 0.02);
    vec3 ink = id < 0.5 ? vec3(0.7, 0.8, 1.0) : id < 1.5 ? vec3(0.9, 0.9, 0.85) : vec3(0.35, 1.0, 0.55);
    float row = floor(s.y * 22.0);
    float len = 0.25 + 0.65 * h21(vec2(row, id * 7.0 + floor(time * 0.25 + id)));
    float ln = step(0.25, fract(s.y * 22.0)) * step(s.x, len) * step(0.05, s.x);
    float ch = step(0.35, h21(floor(vec2(s.x * 60.0, row)) + id));
    float hot = step(abs(row - mod(floor(time * 1.3 + id * 5.0), 22.0)), 0.5);
    vec3 c = bg + ink * ln * mix(0.55, ch, detail(0.004)) * 0.7;
    c += vec3(0.25, 0.3, 0.5) * hot * 0.25;
    if (id > 0.5 && id < 1.5) {
      // A control-flow graph: blocks and their edges.
      vec2 g = s - vec2(0.5, 0.5);
      float b = min(min(sdBox(g - vec2(0.0, 0.3), vec2(0.18, 0.07)), sdBox(g - vec2(-0.22, 0.0), vec2(0.15, 0.07))), min(sdBox(g - vec2(0.22, 0.0), vec2(0.15, 0.07)), sdBox(g - vec2(0.0, -0.3), vec2(0.18, 0.07))));
      float e = (1.0 - smoothstep(0.0, 0.008, abs(abs(g.x) - 0.12))) * step(0.07, abs(g.y)) * step(abs(g.y), 0.23);
      c = bg + vec3(0.1, 0.12, 0.2) * step(b, 0.0) + vec3(0.6, 0.7, 1.0) * (1.0 - smoothstep(0.0, 0.008, abs(b))) * 0.8;
      c += (g.x < 0.0 ? vec3(0.3, 0.9, 0.5) : vec3(0.95, 0.35, 0.3)) * 0.6 * e;
    }
    // Scanlines and a vignette.
    c *= 0.85 + 0.15 * sin(s.y * 600.0);
    c *= 1.0 - 0.5 * length(s - 0.5) * length(s - 0.5);
    return c * ${f(LAB_SCREEN)};
  }

  vec3 room(vec3 p, vec3 v) {
    if (abs(v.x) < 1e-4) v.x = 1e-4;
    if (abs(v.y) < 1e-4) v.y = 1e-4;
    vec3 inv = 1.0 / v;
    float tx = ((v.x > 0.0 ? W * 0.5 : -W * 0.5) - p.x) * inv.x;
    float ty = ((v.y > 0.0 ? C : 0.0) - p.y) * inv.y;
    float tz = (-D - p.z) * inv.z;
    float t = min(min(tx, ty), tz);
    vec3 n = t == tx ? vec3(-sign(v.x), 0.0, 0.0) : t == ty ? vec3(0.0, -sign(v.y), 0.0) : vec3(0.0, 0.0, 1.0);
    int obj = 0;
    vec3 bn;
    if (boxHit(p, inv, vec3(-1.7, 0.0, -3.3), vec3(1.5, 0.92, -2.3), t, bn)) { obj = 1; n = bn; }
    if (boxHit(p, inv, vec3(-1.15, 0.95, -3.08), vec3(1.15, 1.42, -3.0), t, bn)) { obj = 2; n = bn; }
    if (boxHit(p, inv, vec3(0.55, 0.92, -2.95), vec3(1.05, 1.2, -2.55), t, bn)) { obj = 3; n = bn; }
    if (boxHit(p, inv, vec3(2.15, 0.0, -4.6), vec3(2.95, 2.05, -3.8), t, bn)) { obj = 4; n = bn; }
    if (boxHit(p, inv, vec3(-3.0, 0.0, -4.6), vec3(-2.5, 2.25, -1.3), t, bn)) { obj = 5; n = bn; }
    if (boxHit(p, inv, vec3(1.55, 0.0, -1.7), vec3(2.45, 0.42, -0.95), t, bn)) { obj = 6; n = bn; }
    if (boxHit(p, inv, vec3(1.75, 0.42, -1.55), vec3(2.25, 0.7, -1.1), t, bn)) { obj = 6; n = bn; }
    // The pendants' opal globes, and their cords.
    for (int i = 0; i < 2; i++) {
      vec3 oc = p - PEND[i];
      float b = dot(oc, v);
      float cc = dot(oc, oc) - 0.0144;
      float disc = b * b - cc;
      if (disc > 0.0) {
        float ts = -b - sqrt(disc);
        if (ts > 0.0 && ts < t) {
          vec3 sn = normalize(p + v * ts - PEND[i]);
          return vec3(1.0, 0.8, 0.55) * ${f(LAB_GLOBE)} * (0.75 + 0.25 * sn.y) * (0.85 + 0.15 * max(-dot(sn, v), 0.0));
        }
      }
      // The cord: a thin vertical line from the globe to the ceiling.
      vec2 cd = p.xz - PEND[i].xz;
      vec2 vd = v.xz;
      float tc = -dot(cd, vd) / max(dot(vd, vd), 1e-6);
      vec3 pc = p + v * tc;
      if (tc > 0.0 && tc < t && pc.y > PEND[i].y + 0.1 && length(pc.xz - PEND[i].xz) < 0.004 + gPx * (1.0 + tc)) return vec3(0.01);
    }
    vec3 h = p + v * t;
    vec3 lit = lightAt(h, n) * occl(h);
    vec3 emit = vec3(0.0);
    vec3 col;

    if (obj == 1) {
      if (n.y > 0.5) {
        // The bench top: a scarred dark laminate, boards and cables on it.
        col = vec3(0.12, 0.1, 0.085) * (0.8 + 0.2 * vnoise(h.xz * 14.0));
        vec2 b = h.xz - vec2(-0.35, -2.6);
        if (abs(b.x) < 0.22 && abs(b.y) < 0.15) {
          col = vec3(0.03, 0.18, 0.08) * (0.8 + 0.4 * step(0.6, h21(floor(h.xz / 0.02))));
          if (abs(b.x - 0.05) < 0.05 && abs(b.y) < 0.05) col = vec3(0.04);
        }
        float cable = abs(h.z + 2.55 + 0.08 * sin(h.x * 4.0)) - 0.006;
        col = mix(col, vec3(0.02), cover(cable));
        // Its own lamp's pool and a warm sheen.
        col *= lit;
        col += SPOT * 0.04 * pow(max(lit.r - 0.2, 0.0), 1.5);
      } else {
        // Steel drawers.
        col = vec3(0.16, 0.17, 0.18) * lit;
        float dr = abs(fract(h.y / 0.3) - 0.5);
        col *= mix(1.0, 0.4 + 0.6 * smoothstep(0.47, 0.44, dr), detail(0.01));
        if (abs(fract(h.y / 0.3) - 0.75) < 0.03 && abs(fract(h.x / 0.6) - 0.5) < 0.1) col = vec3(0.5) * lit;
      }
    } else if (obj == 2) {
      // Three monitors in black bezels.
      col = vec3(0.02) * lit;
      if (n.z > 0.5) {
        float i = floor((h.x + 1.15) / 0.7667);
        float cx = -1.15 + (i + 0.5) * 0.7667;
        vec2 s = vec2((h.x - cx) / 0.68 + 0.5, (h.y - 0.98) / 0.41);
        if (s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0) emit = screen(s, i);
      }
    } else if (obj == 3) {
      // An oscilloscope: a grid and a trace.
      col = vec3(0.2, 0.21, 0.22) * lit;
      if (n.z > 0.5) {
        vec2 s = vec2((h.x - 0.6) / 0.24, (h.y - 0.96) / 0.2);
        if (s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0) {
          float grid = step(0.94, fract(s.x * 8.0)) + step(0.92, fract(s.y * 6.0));
          float tr = abs(s.y - 0.5 - 0.3 * sin(s.x * 18.0 - time * 3.0) * exp(-s.x * 1.5)) - 0.012;
          emit = vec3(0.02, 0.06, 0.04) + vec3(0.1, 0.3, 0.2) * min(grid, 1.0) * 0.4 + vec3(0.3, 1.0, 0.6) * cover(tr) * 0.8;
        }
        for (int k = 0; k < 4; k++) {
          if (length(h.xy - vec2(0.9 + float(k / 2) * 0.07, 1.0 + float(k - (k / 2) * 2) * 0.08)) < 0.018) col = vec3(0.5) * lit;
        }
      }
    } else if (obj == 4) {
      // A server rack: units, vents and blinking LEDs.
      col = vec3(0.025, 0.026, 0.03) * lit;
      if (n.z > 0.5) {
        float u = floor(h.y / 0.088);
        float fy = fract(h.y / 0.088);
        col *= mix(1.0, 0.3 + 0.7 * step(0.08, fy), detail(0.01));
        col += vec3(0.04) * lit * step(0.5, fract(h.x * 70.0)) * step(0.3, fy) * step(fy, 0.7) * step(2.5, h.x) * detail(0.01);
        for (int k = 0; k < 3; k++) {
          vec2 lp = vec2(2.25 + float(k) * 0.035, (u + 0.5) * 0.088);
          float on = step(0.45, h21(vec2(u * 3.0 + float(k), floor(time * (2.0 + float(k)) + u))));
          vec3 lc = k == 2 ? vec3(1.0, 0.6, 0.1) : vec3(0.2, 1.0, 0.4);
          emit += lc * on * 1.2 * (1.0 - smoothstep(0.004, 0.008, length(h.xy - lp))) * step(u, 21.0);
        }
      }
    } else if (obj == 5) {
      // Steel shelving of parts bins along the left wall.
      col = vec3(0.05, 0.05, 0.055) * lit;
      if (n.x > 0.5) {
        float shelf = fract(h.y / 0.45);
        if (shelf < 0.05) col = vec3(0.3, 0.31, 0.33) * lit;
        else {
          vec2 g = vec2(-h.z / 0.18, h.y / 0.45);
          vec2 gi = floor(g);
          vec2 gf = fract(g);
          float kk = h21(gi + 30.0);
          vec3 bin = kk < 0.5 ? vec3(0.18, 0.25, 0.4) : kk < 0.8 ? vec3(0.42, 0.42, 0.4) : vec3(0.5, 0.32, 0.08);
          float inBin = step(0.06, gf.x) * step(gf.x, 0.94) * step(0.11, gf.y) * step(gf.y, 0.55 + 0.3 * h21(gi + 31.0));
          col = mix(vec3(0.015), bin, inBin) * lit;
          if (inBin > 0.5 && abs(gf.x - 0.5) < 0.25 && abs(gf.y - 0.3) < 0.06) col = vec3(0.7, 0.68, 0.6) * lit;
        }
      }
    } else if (obj == 6) {
      // Cardboard boxes, taped.
      col = vec3(0.36, 0.25, 0.14) * (0.85 + 0.15 * vnoise(h.xz * 8.0 + h.y)) * lit;
      if (n.y > 0.5 && abs(h.x - 1.98) < 0.03) col = vec3(0.45, 0.4, 0.3) * lit;
      if (n.z > 0.5 && abs(h.x - 2.0) < 0.12 && abs(h.y - 0.25) < 0.06) col = vec3(0.7, 0.68, 0.62) * lit;
    } else if (n.y < -0.5) {
      // Exposed slab, a cable tray, the track and its spot heads.
      col = vec3(0.07, 0.07, 0.075) * lit;
      if (abs(h.x + 1.8) < 0.15) col = vec3(0.14) * lit * (0.6 + 0.4 * step(0.5, fract(h.z * 10.0)));
      if (abs(h.x + 0.2) < 0.02) col = vec3(0.02);
      if (length(h.xz - vec2(0.0, -2.75)) < 0.05) emit = SPOT * 2.2;
      if (length(h.xz - vec2(-0.4, -3.6)) < 0.05) emit = vec3(0.95, 0.92, 0.85) * 1.6;
      if (length(h.xz - vec2(2.3, -3.0)) < 0.05) emit = vec3(1.0, 0.85, 0.65) * 1.6;
      if (abs(h.x + 1.95) < 0.05 && abs(h.z + 2.9) < 0.6) emit = vec3(0.75, 0.85, 1.0) * 1.3;
    } else if (n.y > 0.5) {
      // Polished concrete, the pools of light caught in it.
      col = vec3(0.17, 0.17, 0.18) * (0.85 + 0.15 * vnoise(h.xz * 2.0)) * (0.92 + 0.08 * vnoise(h.xz * 25.0));
      col *= lit;
      float fres = 0.04 + 0.4 * pow(1.0 - abs(v.y), 5.0);
      vec3 r = vec3(v.x, -v.y, v.z);
      // The monitors, smeared in the floor.
      float tm = (-3.0 - h.z) / min(r.z, -1e-3);
      vec3 mp = h + r * tm;
      float mon = step(abs(mp.x), 1.15) * smoothstep(0.85, 1.0, mp.y) * smoothstep(1.55, 1.4, mp.y) * step(0.0, tm);
      emit = SCREEN * 0.25 * mon * fres * 2.0;
    } else if (n.z > 0.5) {
      // The back wall: dark render, a whiteboard with a graph, a pegboard of tools.
      col = vec3(0.14, 0.14, 0.15) * (0.85 + 0.15 * vnoise(h.xy * 3.0));
      vec2 wb = h.xy - vec2(-0.5, 1.72);
      if (abs(wb.x) < 1.0 && abs(wb.y) < 0.46) {
        col = vec3(0.62, 0.63, 0.62) * (0.9 + 0.1 * vnoise(h.xy * 6.0));
        // Ghosts of old drawings, then today's graph in blue and red.
        col *= 1.0 - 0.08 * smoothstep(0.5, 0.8, vnoise(h.xy * 5.0 + 3.0));
        vec2 g = wb;
        float bx = min(min(sdBox(g - vec2(-0.35, 0.28), vec2(0.2, 0.07)), sdBox(g - vec2(-0.65, 0.0), vec2(0.17, 0.06))), min(sdBox(g - vec2(-0.05, 0.0), vec2(0.17, 0.06)), sdBox(g - vec2(-0.35, -0.28), vec2(0.2, 0.07))));
        float edge = 1.0 - smoothstep(0.0, 0.006, abs(bx));
        float link = (1.0 - smoothstep(0.0, 0.005, min(abs(g.x + 0.5), abs(g.x + 0.2)))) * step(abs(g.y), 0.21) * step(0.07, abs(g.y));
        col = mix(col, vec3(0.05, 0.1, 0.35), clamp(edge + link * (g.x < -0.35 ? 1.0 : 0.0) , 0.0, 1.0) * detail(0.01));
        col = mix(col, vec3(0.45, 0.06, 0.05), link * (g.x > -0.35 ? 1.0 : 0.0) * detail(0.01));
        float txt = step(0.5, fract(g.y * 60.0)) * step(0.4, h21(floor(vec2(g.x * 50.0, g.y * 30.0)))) * step(bx, -0.015);
        col = mix(col, vec3(0.1, 0.12, 0.3), txt * 0.6 * detail(0.006));
        float note = step(0.35, g.x) * step(g.x, 0.9) * step(0.5, fract(g.y * 14.0)) * step(h21(vec2(floor(g.y * 14.0), 3.0)), 0.7) * step(g.x - 0.35, 0.55 * h21(vec2(floor(g.y * 14.0), 5.0)));
        col = mix(col, vec3(0.45, 0.06, 0.05), note * 0.8 * detail(0.008));
        if (abs(wb.y + 0.47) < 0.012) col = vec3(0.4, 0.4, 0.42);
      }
      vec2 pb = h.xy - vec2(1.4, 1.5);
      if (abs(pb.x) < 0.55 && abs(pb.y) < 0.5) {
        col = vec3(0.22, 0.2, 0.17);
        float hole = 1.0 - smoothstep(0.003, 0.006, length(fract(pb / 0.025) - 0.5) * 0.025);
        col *= 1.0 - 0.5 * hole * detail(0.025);
        for (int k = 0; k < 6; k++) {
          float kx = -0.42 + float(k) * 0.17;
          float tl = sdBox(pb - vec2(kx, 0.05 + 0.1 * h21(vec2(float(k), 9.0))), vec2(0.018 + 0.02 * h21(vec2(float(k), 4.0)), 0.16 + 0.1 * h21(vec2(float(k), 2.0))));
          col = mix(col, k == 2 ? vec3(0.5, 0.08, 0.05) : vec3(0.28, 0.29, 0.3), cover(tl));
        }
      }
      col *= lit;
    } else {
      // Side walls: dark render, a framed print on the right.
      col = vec3(0.13, 0.13, 0.14) * (0.85 + 0.15 * vnoise(vec2(h.z, h.y) * 3.0));
      if (h.x > 0.0 && abs(h.z + 2.3) < 0.35 && abs(h.y - 1.65) < 0.45) {
        col = abs(h.z + 2.3) > 0.32 || abs(h.y - 1.65) > 0.42 ? vec3(0.03) : vec3(0.5, 0.48, 0.44) * (0.5 + 0.5 * step(0.5, vnoise(vec2(h.z, h.y) * 12.0)));
      }
      col *= lit;
    }
    return col + emit;
  }

  void main() {
    vec2 q = vLocal.xy;
    vec3 v0 = normalize(vDir);
    float px = max(length(fwidth(q)), 1e-5);
    gAA = 0.004 + 1.5 * px;
    gPx = px;
    float y = q.y + halfH + sill;
    vec2 uv = q / vec2(2.0 * halfW, 2.0 * halfH) + 0.5;
    vec2 dn;
    float drop = dropAt(q, dn) * detail(0.01);
    vec3 v = v0;
    v.xy += dn * 0.18 * drop;
    v = normalize(v);
    v.z = min(v.z, -0.02);
    vec3 col = room(vec3(q.x, y, 0.0), v);
    vec3 hz = lightAt(vec3(0.0, 1.2, -0.4), vec3(0.0, 0.0, -1.0)) * 0.5 + vec3(0.02, 0.025, 0.04);
    vec4 dc = texture(decal, uv);
    col = mix(col, dc.rgb * (hz * 0.6 + 0.06), dc.a);
    float panel = q.x < -1.0 ? 0.0 : q.x < 1.0 ? 1.0 : 2.0;
    col = pane(col, hz, q, y, v0, drop, dn, panel, 0.0, 2.0);
    gl_FragColor = vec4(min(col, vec3(8.0)), 1.0);
    #include <fog_fragment>
  }
`;

// ---- shared state ----------------------------------------------------------

const shared = {
  time: { value: 0 },
  envTex: { value: null as Texture | null },
  envRot: { value: new Matrix3() },
  envLod: { value: 0 },
  envAmt: { value: 1 },
  hasEnv: { value: 0 },
};
const rotation = new Matrix4();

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

/** Advance the drums, the flickering tube, the screens and the LEDs. */
export function tickBackShops(t: number): void {
  shared.time.value = t;
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function texture(c: HTMLCanvasElement, srgb = true): CanvasTexture {
  const t = new CanvasTexture(c);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** The laundry's wall graphics, in one 1024 x 512 atlas (v up, as sampled):
 * usage poster, price card, clock, flyer, the dryer banner, a notice board,
 * and the change machine's lit header. */
function laundryAtlas(): CanvasTexture {
  const [c, x] = canvas(1024, 512);
  x.fillStyle = "#777";
  x.fillRect(0, 0, 1024, 512);
  const font = (px: number, w = 700) => (x.font = `${w} ${px}px ${JP}`);
  x.textAlign = "center";
  x.textBaseline = "middle";
  // Usage poster: rect (0, 0.5)-(0.25, 1) in uv = canvas (0,0)-(256,256).
  x.fillStyle = "#e9ecef";
  x.fillRect(0, 0, 256, 256);
  x.fillStyle = "#1d4fa8";
  x.fillRect(0, 0, 256, 40);
  x.fillStyle = "#fff";
  font(24);
  x.fillText("ご利用方法", 128, 21);
  for (let i = 0; i < 4; i++) {
    const y = 52 + i * 50;
    x.fillStyle = "#1d4fa8";
    x.beginPath();
    x.arc(24, y + 18, 13, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = "#fff";
    font(16);
    x.fillText(`${i + 1}`, 24, y + 19);
    x.fillStyle = "#c9d3de";
    x.fillRect(46, y + 2, 56, 34);
    x.strokeStyle = "#5a6878";
    x.lineWidth = 3;
    x.beginPath();
    x.arc(74, y + 19, 11, 0, Math.PI * 2);
    x.stroke();
    x.fillStyle = "#333";
    font(15, 500);
    x.textAlign = "left";
    x.fillText(["洗濯物を入れる", "ドアを閉める", "コインを入れる", "スタートを押す"][i], 112, y + 19);
    x.textAlign = "center";
  }
  // Price card: (256,0)-(512,128).
  x.fillStyle = "#fbf6e4";
  x.fillRect(256, 0, 256, 128);
  x.fillStyle = "#c4161c";
  font(26);
  x.fillText("洗濯 ¥400", 384, 38);
  x.fillStyle = "#1d4fa8";
  x.fillText("乾燥 10分 ¥100", 384, 88);
  // Clock: (256,128)-(384,256).
  x.fillStyle = "#f2f2ee";
  x.beginPath();
  x.arc(320, 192, 60, 0, Math.PI * 2);
  x.fill();
  x.strokeStyle = "#222";
  x.lineWidth = 6;
  x.stroke();
  x.lineWidth = 5;
  x.beginPath();
  x.moveTo(320, 192);
  x.lineTo(320 + 26, 192 - 22);
  x.moveTo(320, 192);
  x.lineTo(320 - 8, 192 - 46);
  x.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    x.fillStyle = "#222";
    x.fillRect(320 + Math.sin(a) * 50 - 2, 192 - Math.cos(a) * 50 - 2, 4, 4);
  }
  // A flyer: (384,128)-(512,256).
  x.fillStyle = "#f4e04d";
  x.fillRect(388, 132, 120, 120);
  x.fillStyle = "#222";
  font(17);
  x.fillText("お忘れ物に", 448, 168);
  x.fillText("ご注意", 448, 196);
  x.fillText("ください", 448, 224);
  // Dryer banner: (512,0)-(1024,128).
  x.fillStyle = "#1d4fa8";
  x.fillRect(512, 0, 512, 128);
  x.fillStyle = "#fff";
  font(52);
  x.fillText("乾燥機 10分 ¥100", 768, 52);
  font(24, 500);
  x.fillText("ふんわり仕上げ・大型対応", 768, 104);
  // Notice board: (512,128)-(1024,320).
  x.fillStyle = "#8a6a44";
  x.fillRect(512, 128, 512, 192);
  const flyers = ["#f2efe6", "#f7d6d0", "#d8ecf7", "#f4e9b8", "#e2f1e4", "#f2efe6"];
  for (let i = 0; i < 6; i++) {
    const fx = 530 + (i % 3) * 160 + ((i * 37) % 20);
    const fy = 140 + Math.floor(i / 3) * 90 + ((i * 53) % 14);
    x.fillStyle = flyers[i];
    x.fillRect(fx, fy, 120, 78);
    x.fillStyle = "#444";
    for (let l = 0; l < 4; l++) x.fillRect(fx + 10, fy + 14 + l * 15, 60 + ((i * 13 + l * 29) % 45), 5);
    x.fillStyle = "#c4161c";
    x.beginPath();
    x.arc(fx + 60, fy + 5, 4, 0, Math.PI * 2);
    x.fill();
  }
  // Change machine header: (0,320)-(256,384).
  x.fillStyle = "#127a3e";
  x.fillRect(0, 320, 256, 64);
  x.fillStyle = "#fff";
  font(36);
  x.fillText("両替機", 128, 353);
  return texture(c);
}

/** Vinyl on the laundry's glass (6 x 2.33 m at 340 px per metre): a frosted
 * privacy band with cut lettering, the opening hours, the door sticker. */
function laundryDecal(w: number, h: number, doorW: number): CanvasTexture {
  const ppm = 256;
  const [c, x] = canvas(Math.round(w * ppm), Math.round(h * ppm));
  const X = (m: number) => (m + w / 2) * ppm;
  const Y = (m: number) => c.height - m * ppm; // m above the pane's foot
  x.clearRect(0, 0, c.width, c.height);
  // Frosted band at about waist height on the fixed panels.
  for (const [a, b] of [[-w / 2, -doorW / 2], [doorW / 2, w / 2]]) {
    x.fillStyle = "rgba(235,240,245,0.55)";
    x.fillRect(X(a), Y(1.02), (b - a) * ppm, 0.2 * ppm);
    x.globalCompositeOperation = "destination-out";
    x.fillStyle = "#000";
    x.font = `700 ${0.13 * ppm}px ${JP}`;
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText("洗濯 ・ 乾燥 ・ スニーカー ・ 布団", X((a + b) / 2), Y(0.92));
    x.globalCompositeOperation = "source-over";
  }
  // Opening hours, small, bottom left.
  x.fillStyle = "rgba(245,245,240,0.95)";
  x.textAlign = "left";
  x.font = `600 ${0.05 * ppm}px ${JP}`;
  x.fillText("営業時間 24時間 年中無休", X(-w / 2 + 0.15), Y(0.36));
  x.fillText("防犯カメラ作動中", X(-w / 2 + 0.15), Y(0.29));
  // The automatic door's sticker, and its leaves' meeting line markers.
  x.fillStyle = "rgba(250,250,245,0.95)";
  x.fillRect(X(-0.32), Y(1.33), 0.64 * ppm, 0.1 * ppm);
  x.fillStyle = "#1d4fa8";
  x.textAlign = "center";
  x.font = `700 ${0.07 * ppm}px ${JP}`;
  x.fillText("自動ドア", X(0), Y(1.28));
  // Safety dots across the door at eye level.
  x.fillStyle = "rgba(245,245,240,0.9)";
  for (let m = -doorW / 2 + 0.05; m < doorW / 2; m += 0.08) {
    x.beginPath();
    x.arc(X(m), Y(1.55), 0.012 * ppm, 0, Math.PI * 2);
    x.fill();
  }
  return texture(c);
}

/** The lab's door lettering (gold leaf, small) and hours. */
function labDecal(w: number, h: number): CanvasTexture {
  const ppm = 170;
  const [c, x] = canvas(Math.round(w * ppm), Math.round(h * ppm));
  const X = (m: number) => (m + w / 2) * ppm;
  const Y = (m: number) => c.height - m * ppm;
  x.clearRect(0, 0, c.width, c.height);
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillStyle = "rgba(214,178,104,0.95)";
  x.font = `700 ${0.1 * ppm}px ${JP}`;
  x.fillText("SOVEXA", X(0), Y(1.62));
  x.font = `600 ${0.06 * ppm}px ${JP}`;
  x.fillText("研究所 ・ LAB", X(0), Y(1.5));
  x.fillRect(X(-0.32), Y(1.43), 0.64 * ppm, 0.006 * ppm);
  x.fillStyle = "rgba(235,235,230,0.9)";
  x.font = `500 ${0.045 * ppm}px ${JP}`;
  x.fillText("OPEN 22:00 — 05:00", X(0), Y(1.36));
  x.textAlign = "left";
  x.fillText("修理 ・ 解析 ・ 改造", X(-w / 2 + 0.2), Y(0.4));
  // Safety band on the door.
  x.fillStyle = "rgba(240,240,236,0.5)";
  x.fillRect(X(-0.98), Y(1.05), 1.96 * ppm, 0.025 * ppm);
  return texture(c);
}

function base(fragment: string, w: number, h: number, sill: number, decal: Texture, atlas: Texture | null, seed: number): ShaderMaterial {
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    fog: true,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      time: shared.time,
      halfW: { value: w / 2 },
      halfH: { value: h / 2 },
      sill: { value: sill },
      seed: { value: seed },
      decal: { value: decal },
      atlas: { value: atlas ?? decal },
      envTex: shared.envTex,
      envRot: shared.envRot,
      envLod: shared.envLod,
      envAmt: shared.envAmt,
      hasEnv: shared.hasEnv,
    },
  });
  material.onBeforeRender = (_renderer, scene) => syncEnvironment(scene);
  return material;
}

/** The coin laundry's glass, `w` x `h`, its foot `sill` above the pavement;
 * the automatic door of width `doorW` in the middle. */
export function laundryGlass(w: number, h: number, sill: number, doorW: number): ShaderMaterial {
  const m = base(laundryFragment, w, h, sill, laundryDecal(w, h, doorW), laundryAtlas(), 31.7);
  // Roughly the mean radiance the glass shows, for the light bake.
  const glow = new Color(0.86, 0.94, 1.0).multiplyScalar(0.45);
  m.userData.emit = [glow.r, glow.g, glow.b];
  return m;
}

/** The lab's storefront glass, `w` x `h`, its foot `sill` above the pavement. */
export function labGlass(w: number, h: number, sill: number): ShaderMaterial {
  const m = base(labFragment, w, h, sill, labDecal(w, h), null, 12.3);
  // Its mean radiance for the light bake: the warm room with its monitors.
  m.userData.emit = [0.08, 0.068, 0.058];
  return m;
}

/** The coin laundry's fascia: an original shop, a pictogram, 24H. Drawn at
 * the sign's own aspect so nothing is stretched. */
export function laundrySign(w: number, h: number): CanvasTexture {
  const ppm = 300;
  const [c, x] = canvas(Math.round(w * ppm), Math.round(h * ppm));
  const H = c.height;
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#2a63c9");
  g.addColorStop(1, "#163f8f");
  x.fillStyle = g;
  x.fillRect(0, 0, c.width, H);
  // A white band along the foot, as the acrylic's trim.
  x.fillStyle = "#e9eef5";
  x.fillRect(0, H * 0.86, c.width, H * 0.14);
  // The pictogram: a washer in a rounded white square.
  const s = H * 0.66, px = H * 0.18, py = H * 0.1;
  x.fillStyle = "#f4f7fb";
  x.beginPath();
  x.roundRect(px, py, s, s, s * 0.16);
  x.fill();
  x.strokeStyle = "#1d4fa8";
  x.lineWidth = s * 0.07;
  x.beginPath();
  x.arc(px + s / 2, py + s * 0.58, s * 0.27, 0, Math.PI * 2);
  x.stroke();
  x.fillStyle = "#1d4fa8";
  x.fillRect(px + s * 0.14, py + s * 0.12, s * 0.42, s * 0.08);
  x.beginPath();
  x.arc(px + s * 0.8, py + s * 0.16, s * 0.05, 0, Math.PI * 2);
  x.fill();
  // The name.
  x.fillStyle = "#ffffff";
  x.textAlign = "left";
  x.textBaseline = "middle";
  x.font = `700 ${H * 0.5}px ${JP}`;
  x.fillText("コインランドリー", px + s + H * 0.25, H * 0.42);
  const nameEnd = px + s + H * 0.25 + x.measureText("コインランドリー").width;
  x.font = `600 ${H * 0.24}px ${JP}`;
  x.fillText("あわゆき", nameEnd + H * 0.2, H * 0.5);
  // 24H in a yellow badge at the right.
  const bx = c.width - H * 1.25;
  x.fillStyle = "#f5c518";
  x.beginPath();
  x.roundRect(bx, H * 0.12, H * 1.0, H * 0.62, H * 0.1);
  x.fill();
  x.fillStyle = "#1a1a1a";
  x.textAlign = "center";
  x.font = `800 ${H * 0.42}px ${JP}`;
  x.fillText("24H", bx + H * 0.5, H * 0.44);
  x.fillStyle = "#1d3f80";
  x.font = `600 ${H * 0.1}px ${JP}`;
  x.textAlign = "left";
  x.fillText("洗濯 ・ 乾燥 ・ 大型洗濯機あり", px, H * 0.93);
  return texture(c);
}

/** A steel apartment door in a walnut wood-grain print: a satin finish worn
 * at the lever, scuffed and rust-stained at the foot, a sticker by the
 * peephole. Colour, and a roughness map in a second canvas. */
export function steelDoor(): { map: CanvasTexture; roughness: CanvasTexture; bump: CanvasTexture } {
  const W = 256, H = 560;
  const [c, x] = canvas(W, H);
  const [r, y] = canvas(W, H);
  const [b, z] = canvas(W, H);
  let s = 9127;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  // Base print: warm walnut with long vertical grain.
  x.fillStyle = "#4e3a2b";
  x.fillRect(0, 0, W, H);
  // Broad tonal bands of the print's planks, then the fine grain over them.
  for (let i = 0; i < 9; i++) {
    const bx = rnd() * W, bw = 15 + rnd() * 50;
    x.fillStyle = rnd() < 0.5 ? `rgba(28,18,10,${0.1 + rnd() * 0.15})` : `rgba(130,98,70,${0.06 + rnd() * 0.1})`;
    x.fillRect(bx, 0, bw, H);
  }
  for (let i = 0; i < 140; i++) {
    const gx = rnd() * W;
    const gw = 0.5 + rnd() * 2.5;
    x.fillStyle = rnd() < 0.5 ? `rgba(30,20,12,${0.15 + rnd() * 0.25})` : `rgba(120,90,62,${0.08 + rnd() * 0.15})`;
    x.beginPath();
    x.moveTo(gx, 0);
    for (let yy = 0; yy <= H; yy += 40) x.lineTo(gx + Math.sin(yy * 0.01 + i) * (2 + rnd() * 3), yy);
    x.lineTo(gx + gw, H);
    x.lineTo(gx + gw, 0);
    x.fill();
  }
  // Satin finish, a little rougher with dirt toward the foot.
  y.fillStyle = "#6e6e6e";
  y.fillRect(0, 0, W, H);
  z.fillStyle = "#808080";
  z.fillRect(0, 0, W, H);
  // Sun-faded at the top, grimy at the foot.
  const fade = x.createLinearGradient(0, 0, 0, H);
  fade.addColorStop(0, "rgba(150,130,110,0.12)");
  fade.addColorStop(0.7, "rgba(0,0,0,0)");
  fade.addColorStop(0.9, "rgba(20,16,12,0.25)");
  fade.addColorStop(1, "rgba(15,12,9,0.55)");
  x.fillStyle = fade;
  x.fillRect(0, 0, W, H);
  // Rain splash and rust at the foot: blooms bleeding up from the bottom edge.
  for (let i = 0; i < 26; i++) {
    const rx = rnd() * W, ry = H - rnd() * 40, rr = 3 + rnd() * 10;
    const gr = x.createRadialGradient(rx, ry, 0, rx, ry, rr);
    gr.addColorStop(0, "rgba(110,52,22,0.85)");
    gr.addColorStop(1, "rgba(110,52,22,0)");
    x.fillStyle = gr;
    x.fillRect(rx - rr, ry - rr, rr * 2, rr * 2);
    x.fillStyle = "rgba(110,52,22,0.25)";
    x.fillRect(rx - 0.8, ry - rr * 3, 1.6, rr * 3);
    y.fillStyle = "#c8c8c8";
    y.beginPath();
    y.arc(rx, ry, rr * 0.7, 0, Math.PI * 2);
    y.fill();
    z.fillStyle = "#6a6a6a";
    z.beginPath();
    z.arc(rx, ry, rr * 0.5, 0, Math.PI * 2);
    z.fill();
  }
  // Scratches and the polished patch where hands push, by the lever (left).
  for (let i = 0; i < 70; i++) {
    const sx = 10 + rnd() * 70, sy = H * 0.42 + (rnd() - 0.5) * 120;
    const len = 4 + rnd() * 18, a = rnd() * Math.PI;
    x.strokeStyle = `rgba(170,140,110,${0.15 + rnd() * 0.3})`;
    x.lineWidth = 0.7;
    x.beginPath();
    x.moveTo(sx, sy);
    x.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len);
    x.stroke();
    y.strokeStyle = "#a0a0a0";
    y.beginPath();
    y.moveTo(sx, sy);
    y.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len);
    y.stroke();
  }
  const hand = y.createRadialGradient(45, H * 0.52, 2, 45, H * 0.52, 45);
  hand.addColorStop(0, "#3a3a3a");
  hand.addColorStop(1, "rgba(110,110,110,0)");
  y.fillStyle = hand;
  y.fillRect(0, H * 0.52 - 45, 90, 90);
  // Kick marks low down.
  for (let i = 0; i < 12; i++) {
    x.fillStyle = `rgba(15,12,10,${0.2 + rnd() * 0.3})`;
    x.fillRect(W * 0.3 + rnd() * W * 0.5, H - 30 - rnd() * 50, 8 + rnd() * 20, 2 + rnd() * 3);
  }
  // Water runs from the top edge (the portal canopy drips on it).
  for (let i = 0; i < 18; i++) {
    const wx = rnd() * W, wl = 60 + rnd() * 260;
    x.fillStyle = "rgba(25,18,12,0.18)";
    x.fillRect(wx, 0, 1.5 + rnd() * 1.5, wl);
    y.fillStyle = "#3c3c3c";
    y.fillRect(wx, 0, 2, wl);
  }
  // A sticker under the peephole: a no-sales notice, faded.
  x.fillStyle = "#e8e2d2";
  x.fillRect(W / 2 - 22, H * 0.3, 44, 18);
  x.fillStyle = "#b02a20";
  x.fillRect(W / 2 - 20, H * 0.3 + 2, 40, 4);
  x.fillStyle = "#3a3a3a";
  for (let l = 0; l < 2; l++) x.fillRect(W / 2 - 18, H * 0.3 + 9 + l * 4, 30 - l * 8, 2);
  y.fillStyle = "#9a9a9a";
  y.fillRect(W / 2 - 22, H * 0.3, 44, 18);
  // A faint reinforcement panel line, pressed into the sheet.
  z.strokeStyle = "#6a6a6a";
  z.lineWidth = 2;
  z.strokeRect(18, 22, W - 36, H - 44);
  z.strokeStyle = "#969696";
  z.strokeRect(20, 24, W - 36, H - 44);
  const map = texture(c);
  const roughness = texture(r, false);
  const bump = texture(b, false);
  return { map, roughness, bump };
}
