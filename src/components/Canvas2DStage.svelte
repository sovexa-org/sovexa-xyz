<script lang="ts">
  import { onMount } from "svelte";
  import { clearDebugHook, installFallbackSceneHook } from "../lib/debug-hooks.svelte";
  import { Canvas2DTerminalRenderer } from "../lib/gpu/canvas2d-renderer";
  import { toStageFrameState, type StageProps } from "../lib/scene-view.svelte";

  let props: StageProps = $props();
  let canvas = $state<HTMLCanvasElement | null>(null);
  let engine = $state<Canvas2DTerminalRenderer | null>(null);

  onMount(() => {
    if (!canvas) {
      props.onError?.("2D canvas unavailable");
      return;
    }
    try {
      const instance = new Canvas2DTerminalRenderer(canvas, toStageFrameState(props));
      engine = instance;
      props.onReady(instance.view, canvas);
      installFallbackSceneHook(canvas);
      return () => {
        clearDebugHook("scene");
        instance.dispose();
        engine = null;
      };
    } catch (error) {
      props.onError?.(error instanceof Error ? error.message : String(error));
      return;
    }
  });

  $effect(() => {
    engine?.update(toStageFrameState(props));
  });
</script>

<canvas bind:this={canvas} class="stage-canvas"></canvas>
