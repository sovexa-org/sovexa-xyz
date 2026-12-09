<script lang="ts">
  import { onMount } from "svelte";
  import { clearDebugHook, installFallbackSceneHook } from "../lib/debug-hooks.svelte";
  import { WebGL1TerminalRenderer } from "../lib/gpu/webgl1-renderer";
  import { toStageFrameState, type StageProps } from "../lib/scene-view.svelte";

  let props: StageProps = $props();
  let canvas = $state<HTMLCanvasElement | null>(null);
  let engine = $state<WebGL1TerminalRenderer | null>(null);

  onMount(() => {
    if (!canvas) {
      props.onError?.("WebGL 1 canvas missing");
      return;
    }
    try {
      const instance = new WebGL1TerminalRenderer(
        canvas,
        toStageFrameState(props),
        (reason) => props.onError?.(reason),
      );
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
