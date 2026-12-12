/** GLSL ES 1.00 shader sources for the WebGL 1 fallback GPU pipeline. */

const PRECISION_HEADER = /* glsl */ `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

export const WGL1_TONE_VERTEX = /* glsl */ `
attribute vec3 aPosition;
attribute vec3 aNormal;
uniform mat4 uModel;
uniform mat4 uViewProj;
varying vec3 vNormal;
varying vec3 vWorldPos;
void main() {
  vec4 world = uModel * vec4(aPosition, 1.0);
  vWorldPos = world.xyz;
  vNormal = mat3(uModel) * aNormal;
  gl_Position = uViewProj * world;
}
`;

export const WGL1_TONE_FRAGMENT = PRECISION_HEADER + /* glsl */ `
uniform float uTone;
uniform float uScan;
varying vec3 vNormal;
varying vec3 vWorldPos;
void main() {
  float diffuse = max(dot(normalize(vNormal), normalize(vec3(-0.4, 0.8, 1.3))), 0.0);
  float light = uTone * (0.35 + 0.65 * diffuse);
  if (uScan >= 0.0) {
    light += 0.45 * (1.0 - smoothstep(0.015, 0.22, abs(vWorldPos.y - uScan)));
  }
  gl_FragColor = vec4(vec3(light), 1.0);
}
`;

export const WGL1_FLAT_VERTEX = /* glsl */ `
attribute vec3 aPosition;
uniform mat4 uMvp;
void main() {
  gl_Position = uMvp * vec4(aPosition, 1.0);
}
`;

export const WGL1_FLAT_FRAGMENT = PRECISION_HEADER + /* glsl */ `
uniform vec3 uColor;
void main() {
  gl_FragColor = vec4(uColor, 1.0);
}
`;

export const WGL1_QUAD_VERTEX = /* glsl */ `
attribute vec2 aPosition;
varying vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

export const WGL1_COMPOSITE_FRAGMENT = PRECISION_HEADER + /* glsl */ `
uniform sampler2D uUI;
uniform sampler2D uWorld;
uniform sampler2D uGlyphs;
uniform vec2 uGrid;
uniform vec2 uSourceSize;
uniform vec4 uRect;
uniform float uVisibility;
uniform float uMosaic;
uniform float uScan;
varying vec2 vUv;
float intensity(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec2 cell = vec2(vUv.x, 1.0 - vUv.y) * uGrid;
  vec3 ui = texture2D(uUI, vUv).rgb;
  vec3 outputColor = ui;
  if (
    uVisibility > 0.001 &&
    cell.x >= uRect.x &&
    cell.x < uRect.x + uRect.z &&
    cell.y >= uRect.y &&
    cell.y < uRect.y + uRect.w
  ) {
    vec2 index = floor(cell) - uRect.xy;
    vec2 uv = (index + 0.5) / uRect.zw;
    uv.y = 1.0 - uv.y;
    vec2 d = 1.0 / max(uSourceSize, vec2(1.0));
    vec3 s = texture2D(uWorld, uv).rgb;
    s = max(s, texture2D(uWorld, uv + vec2(d.x * 3.0, 0.0)).rgb);
    s = max(s, texture2D(uWorld, uv - vec2(d.x * 3.0, 0.0)).rgb);
    s = max(s, texture2D(uWorld, uv + vec2(0.0, d.y * 4.0)).rgb);
    s = max(s, texture2D(uWorld, uv - vec2(0.0, d.y * 4.0)).rgb);
    float raw = intensity(s);
    float lum = clamp(pow(max(raw * 2.25, 0.0), 0.7), 0.0, 1.0);
    if (uScan >= 0.0 && raw > 0.008) {
      lum = min(1.0, lum + 0.45 * (1.0 - smoothstep(0.0, 1.3, abs(cell.y - (uRect.y + uScan * uRect.w)))));
    }
    float glyphIndex = floor(lum * 15.99);
    vec2 within = fract(cell);
    float glyph = texture2D(uGlyphs, vec2((glyphIndex + within.x) / 16.0, 1.0 - within.y)).r;
    float mosaic = step(0.1, lum) * (0.35 + 0.65 * step(0.5, lum));
    mosaic *= step(0.1, within.x) * step(within.x, 0.9) * step(0.05, within.y) * step(within.y, 0.95);
    float ink = mix(glyph, mosaic, uMosaic);
    vec3 projected = vec3(0.91) * ink * (0.28 + lum * 0.85);
    outputColor = max(ui, projected * uVisibility);
  }
  gl_FragColor = vec4(outputColor, 1.0);
}
`;

export const WGL1_DOWNSAMPLE_FRAGMENT = PRECISION_HEADER + /* glsl */ `
uniform sampler2D uSource;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec4 acc = texture2D(uSource, vUv) * 0.4;
  acc += texture2D(uSource, clamp(vUv + uTexel, 0.0, 1.0)) * 0.15;
  acc += texture2D(uSource, clamp(vUv - uTexel, 0.0, 1.0)) * 0.15;
  acc += texture2D(uSource, clamp(vUv + vec2(uTexel.x, -uTexel.y), 0.0, 1.0)) * 0.15;
  acc += texture2D(uSource, clamp(vUv + vec2(-uTexel.x, uTexel.y), 0.0, 1.0)) * 0.15;
  gl_FragColor = acc;
}
`;

export const WGL1_GLASS_FRAGMENT = PRECISION_HEADER + /* glsl */ `
uniform sampler2D uTerminal;
uniform sampler2D uBloom1;
uniform sampler2D uBloom2;
uniform sampler2D uBloom3;
uniform sampler2D uBloom4;
uniform vec3 uPhosphor;
uniform vec3 uBleed;
uniform vec3 uHaze;
uniform vec2 uResolution;
uniform vec2 uTerminalSize;
uniform vec2 uPointer;
uniform float uTime;
uniform float uCurvature;
uniform float uGlow;
uniform float uGain;
uniform float uCRT;
uniform float uBoot;
varying vec2 vUv;

float bloomTap(sampler2D tex, vec2 uv, vec2 o) {
  float s = texture2D(tex, uv).r * 0.4;
  s += texture2D(tex, uv + o).r * 0.15;
  s += texture2D(tex, uv - o).r * 0.15;
  s += texture2D(tex, uv + vec2(o.x, -o.y)).r * 0.15;
  s += texture2D(tex, uv + vec2(-o.x, o.y)).r * 0.15;
  return s;
}

vec3 shoulder(vec3 x) {
  return mix(x, 0.8 + 0.2 * (1.0 - exp(-(x - 0.8) / 0.2)), step(0.8, x));
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  vec2 lens = p;
  lens.x *= 1.0 + p.y * p.y * uCurvature;
  lens.y *= 1.0 + p.x * p.x * uCurvature * 0.72;
  lens += uPointer * 0.009 * (1.0 - min(dot(p, p) * 0.45, 1.0));
  vec2 uv = lens * 0.5 + 0.5;
  vec2 texel = 1.0 / max(uTerminalSize, vec2(1.0));
  vec3 sampled = (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0)
    ? vec3(0.0)
    : texture2D(uTerminal, uv).rgb;
  vec2 bleedShift = vec2(texel.x * 5.0, 0.0);
  vec2 hazeShift = vec2(texel.x * 44.0, 0.0);
  float soft = texture2D(uBloom1, uv).r;
  float near = bloomTap(uBloom2, uv - bleedShift, texel * 3.2);
  float mid = bloomTap(uBloom3, uv - bleedShift, texel * 9.0);
  float far = bloomTap(uBloom4, uv + hazeShift, texel * 25.6);
  float core = mix(sampled.r, soft, 0.2 * min(uGlow, 1.0));
  vec3 bleed = near * mix(uPhosphor, uBleed, 0.5) * 0.38 + mid * uBleed * 0.72;
  vec3 haze = far * uHaze * 0.6;
  vec3 c = (sampled - sampled.r + core) * uPhosphor * (1.0 + 0.3 * uGlow);
  c += bleed * uGlow * (1.0 - smoothstep(0.0, 0.8, core) * 0.2);
  c += haze * uGlow * (1.0 - smoothstep(0.0, 0.8, core) * 0.9);
  c = shoulder(c);
  float lineY = uv.y * min(0.5 / texel.y, uResolution.y / 2.6);
  float field = mod(floor(uTime * 30.0), 2.0);
  float stale = mod(floor(lineY) + field, 2.0);
  float beam = sin(fract(lineY) * 3.14159265);
  float scan = (1.0 - uCRT * (0.16 * (1.0 - beam) + 0.08 * stale)) * (1.0 + 0.12 * uCRT);
  float grain = fract(sin(dot(floor(uv * uResolution), vec2(12.9898, 78.233)) + floor(uTime * 12.0)) * 43758.5453);
  c *= scan;
  c *= 1.0 + (grain - 0.5) * 0.04 * uCRT;
  float edge = clamp((1.0 - pow(abs(lens.x), 7.0)) * (1.0 - pow(abs(lens.y), 7.0)), 0.0, 1.0);
  c *= pow(edge, 0.27) * uGain;
  float aperture = smoothstep(0.0, 0.035, uBoot - abs(vUv.y - 0.5) * 2.0);
  c *= aperture;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) c = vec3(0.0);
  gl_FragColor = vec4(c, 1.0);
}
`;
