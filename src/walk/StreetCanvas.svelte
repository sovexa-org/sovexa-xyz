<script lang="ts">
  import { Canvas } from "@threlte/core";
  import { NoToneMapping, PCFShadowMap } from "three";
  import { loadAssets, type Assets } from "./assets";
  import { PathTracer } from "./gpt";
  import type { Terminal } from "./layout";
  import type { Player } from "./player.svelte";
  import { giEnabled } from "./safe";
  import StreetSetup from "./StreetSetup.svelte";
  import World from "./World.svelte";

  let { player, active, intensity, onFocus, onReady, onProgress, onError }: {
    player: Player;
    active: boolean;
    intensity: number;
    onFocus: (terminal: Terminal | null) => void;
    onReady: () => void;
    onProgress: (fraction: number) => void;
    onError: (error: unknown) => void;
  } = $props();

  let assets = $state.raw<Assets | null>(null);
  if (giEnabled) PathTracer.prepare();
  loadAssets((fraction) => onProgress(fraction)).then((loaded) => {
    assets = loaded;
    onProgress(1);
  }, (error: unknown) => onError(error));
</script>

{#if assets}
  <Canvas renderMode="always" autoRender={false} dpr={[1, 1.5]} toneMapping={NoToneMapping} shadows={PCFShadowMap}>
    <StreetSetup {assets} {onError}>
      {#snippet children(street)}
        <World {street} {player} {active} {intensity} {onFocus} {onReady} />
      {/snippet}
    </StreetSetup>
  </Canvas>
{/if}
