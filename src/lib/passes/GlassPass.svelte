<script lang="ts">
  import { T } from "@threlte/core";
  import { untrack } from "svelte";
  import { Vector2, Vector3, type Texture } from "three";
  import type { CrtPalette } from "../palette";
  import { GLASS_FRAGMENT_SHADER, GLASS_VERTEX_SHADER } from "../crt-shaders";

  interface Props {
    terminalTexture: Texture;
    palette: CrtPalette;
    resolution: Vector2;
    curvature?: number;
    glow?: number;
    gain?: number;
    crt?: number;
    boot?: number;
    time?: number;
  }

  let {
    terminalTexture,
    palette,
    resolution,
    curvature = 0.11,
    glow = 0.9,
    gain = 1,
    crt = 1,
    boot = 0,
    time = 0,
  }: Props = $props();

  const initial = untrack(() => ({ terminalTexture, palette, resolution }));
  const uniforms = $state({
    uTerminal: { value: initial.terminalTexture },
    uPhosphor: { value: new Vector3(1, 1, 1) },
    uBleed: { value: new Vector3(1, 1, 1) },
    uHaze: { value: new Vector3(1, 1, 1) },
    uResolution: { value: new Vector2(1, 1) },
    uPointer: { value: new Vector2() },
    uTime: { value: 0 },
    uCurvature: { value: 0.11 },
    uGlow: { value: 0.9 },
    uGain: { value: 1 },
    uCRT: { value: 1 },
    uBoot: { value: 0 },
  });

  $effect(() => {
    uniforms.uTerminal.value = terminalTexture;
    uniforms.uPhosphor.value.set(...palette.rgb);
    uniforms.uBleed.value.set(...palette.bleed);
    uniforms.uHaze.value.set(...palette.haze);
    uniforms.uResolution.value = resolution;
    uniforms.uTime.value = time;
    uniforms.uCurvature.value = curvature;
    uniforms.uGlow.value = glow;
    uniforms.uGain.value = gain;
    uniforms.uCRT.value = crt;
    uniforms.uBoot.value = boot;
  });

  /** Writes every per-frame glass value, bypassing prop reactivity so a
   * 60fps-changing value cannot go stale between mount and first update.
   * @param live {boot,gain,glow,crt,curvature,time,resolution} current values
   * @returns void
   */
  export function syncLive(live: {
    boot: number;
    gain: number;
    glow: number;
    crt: number;
    curvature: number;
    time: number;
    resolution: Vector2;
  }): void {
    uniforms.uBoot.value = live.boot;
    uniforms.uGain.value = live.gain;
    uniforms.uGlow.value = live.glow;
    uniforms.uCRT.value = live.crt;
    uniforms.uCurvature.value = live.curvature;
    uniforms.uTime.value = live.time;
    uniforms.uResolution.value = live.resolution;
  }

  /** Updates the pointer-driven glass distortion.
   * @param u number normalised x in device space
   * @param v number normalised y in device space
   * @returns void
   */
  export function setPointer(u: number, v: number): void {
    uniforms.uPointer.value.set(u, v);
  }
</script>

<T.Mesh frustumCulled={false}>
  <T.PlaneGeometry args={[2, 2]} />
  <T.ShaderMaterial
    {uniforms}
    vertexShader={GLASS_VERTEX_SHADER}
    fragmentShader={GLASS_FRAGMENT_SHADER}
    depthTest={false}
    depthWrite={false}
  />
</T.Mesh>
