/** Procedural ageing for the street, after the way real Tokyo backstreets wear:
 * rain streaks run down from every ledge and sill, grime collects at the foot
 * of each wall, and no two stretches of plaster or tile weather alike.
 *
 * Everything keys off world position, so it needs no extra UVs and tiles of
 * one texture never repeat their dirt. */
import { DataTexture, LinearMipmapLinearFilter, RepeatWrapping, type MeshStandardMaterial } from "three";

/** Seamless value noise, several octaves, in the red channel; a vertically
 * smeared copy (for streaks) in green. */
function noiseTexture(): DataTexture {
  const n = 256;
  let seed = 4242;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const sum = new Float32Array(n * n);
  for (let o = 0; o < 6; o++) {
    const k = 4 << o, step = n / k;
    const field = Float32Array.from({ length: k * k }, () => rng() - 0.5);
    const w = Math.pow(0.6, o);
    for (let y = 0; y < n; y++) {
      const y0 = Math.floor(y / step), y1 = (y0 + 1) % k, v = y / step - y0;
      const sv = v * v * (3 - 2 * v);
      for (let x = 0; x < n; x++) {
        const x0 = Math.floor(x / step), x1 = (x0 + 1) % k, u = x / step - x0;
        const su = u * u * (3 - 2 * u);
        const a = field[y0 * k + x0] + (field[y0 * k + x1] - field[y0 * k + x0]) * su;
        const b = field[y1 * k + x0] + (field[y1 * k + x1] - field[y1 * k + x0]) * su;
        sum[y * n + x] += w * (a + (b - a) * sv);
      }
    }
  }
  const data = new Uint8Array(n * n * 4);
  for (let x = 0; x < n; x++) {
    // Streaks: integrate down each column so marks run vertically.
    let run = 0;
    for (let y = 0; y < n; y++) {
      const i = y * n + x;
      run = run * 0.93 + sum[i] * 0.07;
      data[i * 4] = Math.max(0, Math.min(255, 128 + sum[i] * 160));
      data[i * 4 + 1] = Math.max(0, Math.min(255, 128 + run * 900));
      data[i * 4 + 2] = Math.floor(rng() * 255);
      data[i * 4 + 3] = 255;
    }
  }
  const tex = new DataTexture(data, n, n);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

let shared: DataTexture | null = null;
export function grimeNoise(): DataTexture {
  return (shared ??= noiseTexture());
}

export interface Weather {
  /** Height of each floor line, where ledges shed water. */
  floor: number;
  /** 0..1, how heavily this surface is stained. */
  amount: number;
}

/** Add rain streaks, base grime and patchy discolouration to a wall material. */
export function weathered(material: MeshStandardMaterial, w: Weather): void {
  const noise = grimeNoise();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grime = { value: noise };
    shader.uniforms.floorH = { value: w.floor };
    shader.uniforms.amount = { value: w.amount };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWorldPos;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform sampler2D grime;\nuniform float floorH;\nuniform float amount;\nvarying vec3 vWorldPos;\nfloat wetness = 0.0;",
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        {
          // Facades run along z (the lane) or x (the shop at the end).
          float h = vWorldPos.z + vWorldPos.x;
          float y = vWorldPos.y;
          float blotch = texture2D(grime, vec2(h, y) * 0.045).r;
          float fine = texture2D(grime, vec2(h, y) * 0.31).r;
          // Rain runs from each floor line downward, fading as it goes.
          float below = fract(y / floorH);
          float streak = texture2D(grime, vec2(h * 0.55, y * 0.035)).g;
          float runs = smoothstep(0.48, 0.75, streak) * (1.0 - below) * 0.9;
          float base = 1.0 - smoothstep(0.0, 0.9, y);
          float dirt = clamp(runs * 0.55 + base * 0.45 + (blotch - 0.5) * 0.5 + (fine - 0.5) * 0.25, 0.0, 1.0);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.58, 0.56, 0.52), dirt * amount);
          diffuseColor.rgb *= 0.92 + 0.16 * blotch;
          // Wet: the splash zone at the foot of every wall soaks dark and
          // glossy, with a ragged top edge; fresh runs below the ledges
          // are damp too. Water darkens a surface by filling its pores.
          float splash = 1.0 - smoothstep(0.18, 0.42, y + (fine - 0.5) * 0.35 + (blotch - 0.5) * 0.2);
          wetness = clamp(max(splash, runs * 0.55), 0.0, 1.0);
          diffuseColor.rgb *= mix(1.0, 0.62, wetness);
        }`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor * (0.9 + 0.2 * texture2D(grime, vWorldPos.zy * 0.2).r), 0.05, 1.0);
        roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.22), wetness);`,
      );
  };
  material.customProgramCacheKey = () => `weathered-${w.floor}-${w.amount}`;
}
