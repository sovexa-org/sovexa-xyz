<script lang="ts">
  import { Canvas } from "@threlte/core";
  import { LinearSRGBColorSpace, NoToneMapping } from "three";
  import { WebGPURenderer } from "three/webgpu";
  import Scene from "../lib/Scene.svelte";
  import type { GraphicsBackendId } from "../lib/gpu/capabilities";
  import type { StageProps } from "../lib/scene-view.svelte";

  interface Props extends StageProps {
    preferredBackend: "webgpu" | "webgl2";
    onBackendReady?: (backend: GraphicsBackendId) => void;
  }

  let { preferredBackend, onBackendReady, ...sceneProps }: Props = $props();

  /** Creates a unified WebGPURenderer targeting WebGPU with WebGL 2 backend fallback.
   * Passing `forceWebGL` when probing already selected WebGL 2 avoids redundant
   * adapter requests and console warnings on WebGL 2 only browsers.
   * @param canvas HTMLCanvasElement supplied by Threlte
   * @returns WebGPURenderer configured for explicit linear sRGB multi-pass CRT output
   */
  function createRenderer(canvas: HTMLCanvasElement): WebGPURenderer {
    return new WebGPURenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
      forceWebGL: preferredBackend === "webgl2",
    });
  }
</script>

<Canvas
  {createRenderer}
  autoRender={false}
  dpr={[0.7, 1.6]}
  toneMapping={NoToneMapping}
  colorSpace={LinearSRGBColorSpace}
  shadows={false}
>
  <Scene {...sceneProps} {onBackendReady} />
</Canvas>
