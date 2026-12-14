/** Worn thermoplastic road paint, and a 止まれ / stop-line marking built from it.
 *
 * `paintMaterial` patches a MeshStandardMaterial for the flat paint planes of
 * street.ts: with a map (stencils, lettering) the map's alpha is the paint; with
 * no map the whole plane is a stripe. Either way, in the shader:
 *  - chipped, broken edges and worn-through holes, from world-space noise, so
 *    neighbouring pieces of one line wear continuously;
 *  - grime ground into the paint, and asphalt stones poking through it;
 *  - glass-bead sparkle: tiny points that flash as the viewer moves, lit by
 *    whatever light falls on the paint;
 *  - wet but not mirror: glossier than the asphalt around it, rougher where worn;
 *  - a raised edge: thermoplastic is a few millimetres thick, and its rim
 *    catches the light up close;
 *  - optionally the road's puddle mask, so paint under standing water goes dark
 *    and glassy along with the tarmac.
 * One extra texture fetch with a map (a blurred alpha for the edge chipping),
 * one more with the puddle mask; nothing else is sampled.
 */
import {
  CanvasTexture,
  Group,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  PlaneGeometry,
  SRGBColorSpace,
  type ColorRepresentation,
  type Texture,
  type Vector4,
} from "three";

export interface PaintOptions {
  /** Paint colour (multiplies the map). Default off-white for bare stripes, white with a map. */
  color?: ColorRepresentation;
  /** Base roughness of wet paint; the asphalt around it is ~0.55 wet. */
  roughness?: number;
  /** How worn the paint is, 0..1: deeper edge chips, more holes and grime. */
  wear?: number;
  /** Seed for the wear pattern (world-space, so the same seed continues across pieces). */
  seed?: number;
  /** Decal depth bias against the road; street.ts uses -2 for stripes, -3 for decals. */
  polygonOffsetFactor?: number;
  /** The road's puddle mask and its world rectangle (as given to `reflective`). */
  wet?: { puddles: Texture; rect: Vector4 };
}

const PAINT_GLSL = /* glsl */ `
  float paintHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float paintNoise(vec2 p) {
    vec2 c = floor(p);
    vec2 f = p - c;
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(paintHash(c), paintHash(c + vec2(1.0, 0.0)), u.x),
               mix(paintHash(c + vec2(0.0, 1.0)), paintHash(c + vec2(1.0, 1.0)), u.x), u.y);
  }
  float paintFbm(vec2 p) {
    return 0.55 * paintNoise(p) + 0.3 * paintNoise(p * 2.3 + 7.1) + 0.15 * paintNoise(p * 5.1 + 3.7);
  }`;

/** Worn, wet thermoplastic. `map` may be null for a plain stripe (the plane is the paint). */
export function paintMaterial(map: Texture | null = null, options: PaintOptions = {}): MeshStandardMaterial {
  const wear = options.wear ?? 0.5;
  const material = new MeshStandardMaterial({
    map,
    color: options.color ?? (map ? "#ffffff" : "#e8e6dd"),
    roughness: options.roughness ?? 0.34,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: options.polygonOffsetFactor ?? (map ? -3 : -2),
  });
  const wet = options.wet;
  if (wet) wet.puddles.colorSpace = NoColorSpace;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.paintSeed = { value: options.seed ?? 0 };
    shader.uniforms.paintWear = { value: wear };
    if (wet) {
      shader.uniforms.paintPuddles = { value: wet.puddles };
      shader.uniforms.paintPuddleRect = { value: wet.rect };
      shader.defines = { ...shader.defines, PAINT_WET: "" };
    }
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec2 vPaintXZ;
        varying vec2 vPaintLocal;
        varying vec2 vPaintHalf;`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vPaintXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
        // A one-segment PlaneGeometry: every corner sits at (+-w/2, +-h/2), so
        // |position| is the half-size everywhere and the local position gives
        // the distance in metres to each edge.
        vPaintLocal = position.xy;
        vPaintHalf = abs(position.xy);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float paintSeed;
        uniform float paintWear;
        #ifdef PAINT_WET
          uniform sampler2D paintPuddles;
          uniform vec4 paintPuddleRect;
        #endif
        varying vec2 vPaintXZ;
        varying vec2 vPaintLocal;
        varying vec2 vPaintHalf;
        ${PAINT_GLSL}`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        float paintFoot = length(fwidth(vPaintXZ));
        vec2 pp = vPaintXZ + paintSeed * vec2(13.7, 7.3);
        float chipN = paintFbm(pp * 9.0);
        float chipFine = paintNoise(pp * 70.0);
        // Paint body: 1 well inside the paint, falling to 0 over ~1 cm at its edge.
        // Erosion eats into it where the noise says so: a ragged edge everywhere,
        // deeper bites here and there, holes where traffic wore it through.
        #ifdef USE_MAP
          // Mip-blurred coverage: lower near the stroke edges.
          float paintBody = texture2D(map, vMapUv, 3.0).a;
          float paintEdge = 0.18 + 0.5 * paintWear * smoothstep(0.45, 0.85, chipN) + 0.12 * chipFine;
          float paintKeep = smoothstep(paintEdge - 0.05, paintEdge + 0.05, paintBody);
        #else
          vec2 edgeDist = vPaintHalf - abs(vPaintLocal);
          float paintBody = smoothstep(0.0, 0.01, min(edgeDist.x, edgeDist.y));
          float bite = 0.003 + 0.006 * chipFine + 0.04 * paintWear * smoothstep(0.55, 0.85, chipN);
          float paintKeep = smoothstep(-0.5 * paintFoot, 0.5 * paintFoot + 0.001, min(edgeDist.x, edgeDist.y) - bite);
        #endif
        float holes = smoothstep(0.86 - 0.18 * paintWear, 0.9 - 0.18 * paintWear, paintFbm(pp * 4.3 + 21.0) + 0.08 * (chipFine - 0.5));
        paintKeep *= 1.0 - holes;
        diffuseColor.a *= paintKeep;
        // Grime ground in, streaky along the road, and dark stones through thin paint.
        float grime = smoothstep(0.25, 0.95, paintFbm(pp * vec2(3.0, 0.9) + 40.0)) * (0.35 + 0.5 * paintWear)
          + 0.15 * chipFine;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.6, 0.58, 0.53), saturate(grime));
        vec2 sc = floor(pp / 0.006);
        float stoneThrough = step(paintHash(sc + 3.0), 0.05 + 0.1 * paintWear)
          * (1.0 - smoothstep(0.4, 1.2, paintFoot / 0.006));
        diffuseColor.rgb *= 1.0 - 0.7 * stoneThrough;
        // Glass beads: one in some 3 mm cells, a facet that flashes with the view.
        vec2 bq = pp / 0.003;
        vec2 bc = floor(bq);
        float bh = paintHash(bc + 11.0);
        vec3 paintView = normalize(cameraPosition - vec3(vPaintXZ.x, 0.0, vPaintXZ.y));
        vec3 bdir = vec3(paintHash(bc + 5.0), paintHash(bc + 6.0), paintHash(bc + 7.0)) * 2.0 - 1.0;
        float bead = step(bh, 0.25) * (1.0 - smoothstep(0.2, 0.4, length(bq - bc - 0.5)));
        bead *= pow(saturate(cos(dot(paintView, bdir) * 45.0 + bh * 80.0)), 24.0);
        // Too small to resolve: fade them out so far paint doesn't fizz.
        bead *= 1.0 - smoothstep(0.5, 1.5, paintFoot / 0.003);
        bead *= paintKeep * (1.0 - saturate(grime));
        float paintWater = 0.0;
        #ifdef PAINT_WET
          paintWater = smoothstep(0.35, 0.6, texture2D(paintPuddles, (vPaintXZ - paintPuddleRect.xy) / paintPuddleRect.zw).r);
          diffuseColor.rgb *= 1.0 - 0.35 * paintWater;
        #endif`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.58, saturate(grime) * 0.6);
        roughnessFactor = mix(roughnessFactor, 0.08, bead);
        roughnessFactor = mix(roughnessFactor, 0.04, paintWater);
        // Raised edge: the paint stands ~2.5 mm proud; its height ramps up over the
        // body falloff, and the screen-space slope of that tilts the normal. Fades
        // out once a pixel is wider than the bevel.
        float paintH = 0.0025 * paintBody * paintKeep * (1.0 - smoothstep(0.003, 0.012, paintFoot)) * (1.0 - paintWater);
        float paintHx = dFdx(paintH);
        float paintHy = dFdy(paintH);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        {
          vec3 sx = dFdx(-vViewPosition);
          vec3 sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal);
          vec3 r2 = cross(normal, sx);
          float det = dot(sx, r1) * faceDirection;
          vec3 grad = sign(det) * (paintHx * r1 + paintHy * r2);
          normal = normalize(abs(det) * normal - grad);
        }`,
      )
      .replace(
        "#include <opaque_fragment>",
        `// Beads send back the light that falls on the paint, as tiny sparks.
        {
          vec3 paintIrr = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(diffuseColor.rgb, vec3(0.05));
          outgoingLight += paintIrr * bead * 1.6 * (1.0 - paintWater);
        }
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `road-paint${map ? "-map" : ""}${wet ? "-wet" : ""}`;
  return material;
}

const JP_FONT = '700 220px "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", "IPAGothic", sans-serif';

/** 止まれ, one character per square cell, top to bottom. Laid on a long plane
 * (see `stopMarking`) the characters come out stretched along the lane the way
 * road lettering is, so they read in proportion from a driver's eye height. The
 * top of the texture is the far end: 止 nearest the stop line, れ nearest you. */
export function tomareTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 768;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#ecebe4";
  ctx.font = JP_FONT;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ["止", "ま", "れ"].forEach((ch, i) => ctx.fillText(ch, 128, 128 + i * 256));
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export interface StopMarkingOptions {
  /** z of the stop line's centre. */
  z: number;
  /** Direction traffic approaches in: -1 travelling toward -z, +1 toward +z. */
  facing: -1 | 1;
  /** x extent of the stop line. */
  span: [number, number];
  /** Stop line depth along the lane, metres (Japanese practice 0.3-0.45). */
  lineDepth?: number;
  /** Centre x of the 止まれ lettering, its width and length, and its gap from the line. */
  textX: number;
  textWidth?: number;
  textLength?: number;
  textGap?: number;
  /** Road puddle mask, passed through to the paint. */
  wet?: PaintOptions["wet"];
}

/** A white stop line across the lane and 止まれ before it, on the approach side.
 * Returns a group to add to the street root; y matches street.ts's decals. */
export function stopMarking(o: StopMarkingOptions): Group {
  const group = new Group();
  group.name = "stopMarking";
  const lineDepth = o.lineDepth ?? 0.35;
  const textLength = o.textLength ?? 3.6;
  const lay = (mat: MeshStandardMaterial, w: number, d: number, x: number, z: number, y: number, flip: boolean) => {
    const m = new Mesh(new PlaneGeometry(w, d), mat);
    m.rotation.set(-Math.PI / 2, 0, flip ? Math.PI : 0);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const [x0, x1] = o.span;
  lay(paintMaterial(null, { wet: o.wet, seed: 3, wear: 0.6 }), Math.abs(x1 - x0), lineDepth, (x0 + x1) / 2, o.z, 0.0025, false);
  // The lettering sits on the approach side: behind the line as seen by traffic.
  const textZ = o.z - o.facing * (lineDepth / 2 + (o.textGap ?? 0.5) + textLength / 2);
  // Unrotated, the texture's top points to -z: right for traffic heading to -z.
  lay(paintMaterial(tomareTexture(), { wet: o.wet, seed: 5 }), o.textWidth ?? 0.8, textLength, o.textX, textZ, 0.003, o.facing > 0);
  return group;
}
