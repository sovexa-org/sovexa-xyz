<script lang="ts">
  import { useThrelte } from "@threlte/core";
  import { onMount, type Snippet } from "svelte";
  import type { WebGLRenderer } from "three";
  import type { Assets } from "./assets";
  import { PathTracer } from "./gpt";
  import { bakedLight } from "./probes";
  import { giEnabled, watchContext } from "./safe";
  import { buildStreet, type Street } from "./street";
  import { generateSurfaces } from "./surfaces";

  let { assets, children, onError }: {
    assets: Assets;
    children: Snippet<[Street, Uint16Array | null]>;
    onError: (message: string) => void;
  } = $props();
  const { renderer, scene } = useThrelte();
  let ready = $state.raw<{ street: Street; light: Uint16Array | null }>();

  onMount(() => {
    const setup = new AbortController();
    const { signal } = setup;
    const stage = "surface generation and street construction";
    watchContext(renderer.domElement, () => stage, signal);
    async function prepare(): Promise<void> {
      // The scene only needs the maps' storage while the driver compiles
      // their generators. Wait for the pixels before tracing or drawing.
      let light: Uint16Array | null = null;
      if (giEnabled) void bakedLight(signal).then((atlas) => {
        if (!signal.aborted) {
          light = atlas;
          if (!atlas) PathTracer.prepare();
        }
      });
      const [{ ms, bytes }, built] = await Promise.all([
        generateSurfaces(renderer as WebGLRenderer, assets.surfaces, signal),
        buildStreet(assets, scene, signal),
      ]);
      signal.throwIfAborted();
      console.info(`walk: surfaces generated in ${ms.toFixed(0)} ms, ${(bytes / 2 ** 20).toFixed(1)} MB`);
      // A slow download must not delay scene compilation. Fall back to
      // the existing live tracer when the bake missed this window.
      setup.abort();
      ready = { street: built, light };
    }
    void prepare().catch((error: unknown) => {
      if (signal.aborted) return;
      setup.abort();
      onError(error instanceof Error ? error.message : String(error));
    });
    return () => setup.abort();
  });
</script>

{#if ready}
  {@render children(ready.street, ready.light)}
{/if}
