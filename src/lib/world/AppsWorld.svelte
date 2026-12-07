<script lang="ts">
  import { T, useTask } from "@threlte/core";
  import { CatmullRomCurve3, SphereGeometry, TubeGeometry, Vector3 } from "three";
  import WireLink from "./WireLink.svelte";
  import WireShape from "./WireShape.svelte";

  interface Props {
    reduced: boolean;
  }

  let { reduced }: Props = $props();

  /** Maps a 0-1 tone to a greyscale colour the ASCII shader reads as luminance.
   * @param value number 0-1 tone
   * @returns number packed RGB colour
   */
  function grey(value: number): number {
    const channel = Math.round(Math.max(0, Math.min(1, value)) * 255);
    return (channel << 16) | (channel << 8) | channel;
  }

  const bars = [0, 1, 2, 3].map((index) => ({
    x: -1.7 + index * 0.49,
    base: 0.72 + index * 0.19,
    tone: 0.35 + index * 0.09,
    phase: index * 0.8,
  }));

  const slabLayers = [2, 1, 0].map((layer) => ({
    offset: [layer * 0.22, layer * 0.17, -layer * 0.43] as [number, number, number],
    tone: layer === 0 ? 0.1 : 0.07,
    edge: layer === 0 ? 0.85 : 0.31,
  }));

  const cellGeometry = new SphereGeometry(0.27, 6, 5);
  const cells = [0, 1, 2, 3, 4].map((index) => ({
    x: -2.65 + index * 1.31,
    z: 1.43 + (index % 2) * 0.17,
    phase: index * 1.25,
  }));

  const ringCurve = new CatmullRomCurve3(
    Array.from({ length: 64 }, (_, index) => {
      const angle = (index / 64) * Math.PI * 2;
      return new Vector3(Math.cos(angle) * 3.9, -1.37, Math.sin(angle) * 1.3 + 0.8);
    }),
    true,
  );
  const ringGeometry = new TubeGeometry(ringCurve, 64, 0.15, 6, true);

  const cellLinks = cells.map((cell) => ({
    points: [
      [cell.x, -0.85, cell.z],
      [cell.x * 0.85, -0.2, 0.6],
      [cell.x * 0.7, 0.5, -0.22],
    ] as Array<[number, number, number]>,
    phase: (cell.x + 2.65) * 0.0725,
  }));

  let elapsed = $state(0);
  let barScale = $state([1, 1, 1, 1]);
  let cellScale = $state([1, 1, 1, 1, 1]);

  useTask((delta) => {
    if (reduced) return;
    elapsed += delta;
    barScale = bars.map((bar) => 0.84 + Math.sin(elapsed * 0.65 + bar.phase) * 0.16);
    cellScale = cells.map(
      (cell) => 0.7 + Math.pow((Math.sin(elapsed * 1.7 - cell.phase) + 1) * 0.5, 2) * 0.72,
    );
  });

  $effect(() => () => {
    cellGeometry.dispose();
    ringGeometry.dispose();
  });
</script>

<T.Group name="Production application and elastic serverless compute">
  <T.Group position={[0, 1.92, -0.45]}>
    {#each slabLayers as layer}
      <WireShape kind="box" size={[5.15, 3.15, 0.13]} position={layer.offset} tone={layer.tone} edge={layer.edge} />
    {/each}
    <WireShape kind="box" size={[4.73, 0.36, 0.027]} position={[0, 1.17, 0.11]} tone={0.22} edge={0} />
    {#each [0, 1, 2] as index}
      <WireShape
        kind="box"
        size={[0.09, 0.09, 0.02]}
        position={[-2.07 + index * 0.28, 1.17, 0.14]}
        tone={0.65}
        edge={0}
      />
    {/each}
    {#each bars as bar, index}
      <T.Group position={[bar.x, -0.12, 0.14]} scale={[1, barScale[index] ?? 1, 1]}>
        <WireShape kind="box" size={[0.27, bar.base, 0.04]} tone={bar.tone} edge={0.31} />
      </T.Group>
    {/each}
    {#each [0, 1, 2, 3] as row}
      <WireShape
        kind="box"
        size={[1.45 - (row % 2) * 0.35, 0.12, 0.028]}
        position={[1.2, 0.55 - row * 0.4, 0.14]}
        tone={0.39}
        edge={0}
      />
    {/each}
    <WireShape kind="box" size={[1.43, 0.3, 0.035]} position={[1.1, -1.09, 0.14]} tone={0.59} edge={0} />
  </T.Group>

  {#each cells as cell, cellIndex}
    <T.Group position={[cell.x, -1.12, cell.z]} scale={[1, cellScale[cellIndex] ?? 1, 1]}>
      <T.Mesh geometry={cellGeometry}>
        <T.MeshBasicMaterial color={grey(0.27)} />
      </T.Mesh>
    </T.Group>
  {/each}

  {#each cellLinks as link}
    <WireLink points={link.points} phase={link.phase} {reduced} />
  {/each}

  <T.Mesh geometry={ringGeometry}>
    <T.MeshBasicMaterial color={grey(0.2)} />
  </T.Mesh>
</T.Group>
