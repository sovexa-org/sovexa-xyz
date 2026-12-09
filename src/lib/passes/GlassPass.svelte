<script lang="ts">
  import { T, useTask, useThrelte } from "@threlte/core";
  import { untrack } from "svelte";
  import type { Texture } from "three";
  import { createGlassMaterial } from "../crt-shaders.svelte";
  import type { Phosphor } from "../content.svelte";

  interface Props {
    terminalTexture: Texture;
    palette: Phosphor;
    curvature?: number;
    glow?: number;
    gain?: number;
    crt?: number;
    boot?: number;
    reduced?: boolean;
  }

  let {
    terminalTexture,
    palette,
    curvature = 0.085,
    glow = 0.9,
    gain = 1,
    crt = 1,
    boot = 0,
    reduced = false,
  }: Props = $props();

  const { renderer } = useThrelte();
  const initial = untrack(() => ({ terminalTexture }));
  const handle = createGlassMaterial(initial.terminalTexture);

  let elapsed = 0;

  /** Owns the animation clock and drawing-buffer size so the CRT grain and
   * scanline phase stay self-contained; reduced motion freezes the clock.
   * @param delta number seconds since the previous frame
   * @returns void
   */
  useTask((delta) => {
    if (!reduced) elapsed += delta;
    handle.uTime.value = elapsed;
    renderer.getDrawingBufferSize(handle.uResolution.value);
  });

  $effect(() => {
    handle.uTerminal.value = terminalTexture;
    handle.uPhosphor.value.set(...palette.rgb);
    handle.uBleed.value.set(...palette.bleed);
    handle.uHaze.value.set(...palette.haze);
    handle.uCurvature.value = curvature;
    handle.uGlow.value = glow;
    handle.uGain.value = gain;
    handle.uCRT.value = crt;
    handle.uBoot.value = boot;
  });

  /** Updates the pointer-driven glass distortion.
   * @param u number normalised x in device space
   * @param v number normalised y in device space
   * @returns void
   */
  export function setPointer(u: number, v: number): void {
    handle.uPointer.value.set(u, v);
  }
</script>

<T.Mesh frustumCulled={false}>
  <T.PlaneGeometry args={[2, 2]} />
  <T is={handle.material} attach="material" />
</T.Mesh>
