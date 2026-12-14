<script lang="ts">
  import { useThrelte } from "@threlte/core";
  import { onMount, type Snippet } from "svelte";
  import type { WebGLRenderer } from "three";
  import type { Assets } from "./assets";
  import { watchContext } from "./safe";
  import { generateSurfaces } from "./surfaces";

  let { surfaces, children, onError }: {
    surfaces: Assets["surfaces"];
    children: Snippet;
    onError: (message: string) => void;
  } = $props();
  const { renderer } = useThrelte();
  let ready = $state(false);

  // World clones the maps and reads their mean colours during construction.
  onMount(() => {
    const setup = new AbortController();
    watchContext(renderer.domElement, () => "surface generation", setup.signal);
    void generateSurfaces(renderer as WebGLRenderer, surfaces, setup.signal).then(
      ({ ms, bytes }) => {
        if (setup.signal.aborted) return;
        setup.abort();
        console.info(`walk: surfaces generated in ${ms.toFixed(0)} ms, ${(bytes / 2 ** 20).toFixed(1)} MB`);
        ready = true;
      },
      (error: unknown) => {
        if (!setup.signal.aborted) onError(error instanceof Error ? error.message : String(error));
      },
    );
    return () => setup.abort();
  });
</script>

{#if ready}
  {@render children()}
{/if}
