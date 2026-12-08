<script lang="ts">
  import { T, useTask, useThrelte } from "@threlte/core";
  import { untrack } from "svelte";
  import { Vector2, Vector3, type Texture } from "three";
    import { GLASS_FRAGMENT_SHADER, GLASS_VERTEX_SHADER } from "../crt-shaders.svelte";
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

  const uniforms = $state({
    uTerminal: { value: initial.terminalTexture },
    uPhosphor: { value: new Vector3(1, 1, 1) },
    uBleed: { value: new Vector3(1, 1, 1) },
    uHaze: { value: new Vector3(1, 1, 1) },
    uResolution: { value: new Vector2(1, 1) },
    uPointer: { value: new Vector2() },
    uTime: { value: 0 },
    uCurvature: { value: 0.085 },
    uGlow: { value: 0.9 },
    uGain: { value: 1 },
    uCRT: { value: 1 },
    uBoot: { value: 0 },
  });

  let elapsed = 0;

  /** Owns the animation clock and drawing-buffer size, so no caller has to
   * supply a per-frame value. Reduced motion freezes the clock, leaving the
   * shader on a single scanline field exactly as the reference does.
   * @param delta number seconds since the previous frame
   * @returns void
   */
  useTask((delta) => {
    if (!reduced) elapsed += delta;
    uniforms.uTime.value = elapsed;
    uniforms.uResolution.value.copy(renderer.getDrawingBufferSize(new Vector2()));
  });

  $effect(() => {
    uniforms.uTerminal.value = terminalTexture;
    uniforms.uPhosphor.value.set(...palette.rgb);
    uniforms.uBleed.value.set(...palette.bleed);
    uniforms.uHaze.value.set(...palette.haze);
    uniforms.uCurvature.value = curvature;
    uniforms.uGlow.value = glow;
    uniforms.uGain.value = gain;
    uniforms.uCRT.value = crt;
    uniforms.uBoot.value = boot;
  });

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
