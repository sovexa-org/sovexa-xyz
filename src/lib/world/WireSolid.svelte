<script lang="ts">
  import { T } from "@threlte/core";
  import { EdgesGeometry, LineBasicMaterial, MeshBasicMaterial, type BufferGeometry } from "three";

  interface Props {
    geometry: BufferGeometry;
    tone?: number;
    edge?: number;
    position?: [number, number, number];
    rotation?: [number, number, number];
  }

  let { geometry, tone = 0.24, edge = 0.62, position, rotation }: Props = $props();

  /** Maps a 0-1 tone to a greyscale colour the ASCII shader reads as luminance.
   * @param value number 0-1 tone
   * @returns number packed RGB colour
   */
  function grey(value: number): number {
    const channel = Math.round(Math.max(0, Math.min(1, value)) * 255);
    return (channel << 16) | (channel << 8) | channel;
  }

  let edges = $derived(edge ? new EdgesGeometry(geometry, 28) : null);

  $effect(() => () => edges?.dispose());
</script>

<T.Mesh {geometry} {position} {rotation}>
  <T.MeshBasicMaterial color={grey(tone)} />
</T.Mesh>

{#if edges}
  <T.LineSegments geometry={edges} {position} {rotation}>
    <T.LineBasicMaterial color={grey(edge)} />
  </T.LineSegments>
{/if}

<script lang="ts" module>
  export { LineBasicMaterial, MeshBasicMaterial };
</script>
