<script lang="ts">
  import { onMount } from "svelte";
  import { devicePixelRatio } from "svelte/reactivity/window";
  import { clearDebugHook, installDebugHook } from "../lib/debug-hooks.svelte";
  import { Canvas2DTerminalRenderer } from "../lib/gpu/canvas2d-renderer";
  import { WebGL1TerminalRenderer } from "../lib/gpu/webgl1-renderer";
  import type { StageProps } from "../lib/scene-view.svelte";

  let { backend, grid, screen, onReady, onError }: StageProps = $props();
  let canvas: HTMLCanvasElement;
  let bounds = $state<DOMRectReadOnly>();
  let engine = $state<WebGL1TerminalRenderer | Canvas2DTerminalRenderer>();

  onMount(() => {
    try {
      engine = backend === "webgl1"
        ? new WebGL1TerminalRenderer(canvas, onError)
        : new Canvas2DTerminalRenderer(canvas);
      onReady(canvas);
      installDebugHook("scene", { renderer: { domElement: canvas } });
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
    return () => {
      clearDebugHook("scene");
      engine?.dispose();
    };
  });

  // Svelte tracks the screen properties each renderer actually reads.
  // Only WebGL needs new frames for the moving scanlines and pointer.
  $effect(() => {
    if (!engine || !bounds?.width || !bounds.height) return;
    const dpr = Math.max(0.7, Math.min(1.6, devicePixelRatio.current ?? 1));
    const width = Math.max(1, Math.round(bounds.width * dpr));
    const height = Math.max(1, Math.round(bounds.height * dpr));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    engine.draw(grid, screen);
  });
</script>

<canvas bind:this={canvas} bind:contentRect={bounds} class="stage-canvas"></canvas>
