<script lang="ts">
  import { useThrelte } from "@threlte/core";
  import { onMount, type Snippet } from "svelte";
  import type { WebGLRenderer } from "three";
  import type { Assets } from "./assets";
  import { watchContext } from "./safe";
  import { buildStreet, type Street } from "./street";
  import { generateSurfaces } from "./surfaces";

  let { assets, children, onError }: {
    assets: Assets;
    children: Snippet<[Street]>;
    onError: (message: string) => void;
  } = $props();
  const { renderer, scene } = useThrelte();
  let street = $state.raw<Street>();

  // Street construction clones the maps and reads their mean colours.
  onMount(() => {
    const setup = new AbortController();
    const { signal } = setup;
    let stage = "surface generation";
    watchContext(renderer.domElement, () => stage, signal);
    async function prepare(): Promise<void> {
      const { ms, bytes } = await generateSurfaces(renderer as WebGLRenderer, assets.surfaces, signal);
      signal.throwIfAborted();
      console.info(`walk: surfaces generated in ${ms.toFixed(0)} ms, ${(bytes / 2 ** 20).toFixed(1)} MB`);
      stage = "street construction";
      const built = await buildStreet(assets, scene, signal);
      signal.throwIfAborted();
      setup.abort();
      street = built;
    }
    void prepare().catch((error: unknown) => {
      if (!signal.aborted) onError(error instanceof Error ? error.message : String(error));
    });
    return () => setup.abort();
  });
</script>

{#if street}
  {@render children(street)}
{/if}
