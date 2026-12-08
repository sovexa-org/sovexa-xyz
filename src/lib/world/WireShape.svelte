<script lang="ts">
  import { T } from "@threlte/core";
  import {
    BoxGeometry,
    CylinderGeometry,
    EdgesGeometry,
    SphereGeometry,
    TorusGeometry,
    type BufferGeometry,
    type LineSegments,
    type Mesh,
  } from "three";
  import { toneMaterial } from "./tone-shader.svelte";
  import { slabGeometry, greyTone } from "./wire-geometry.svelte";

  interface Props {
    kind: "box" | "sphere" | "slab" | "hex" | "torus";
    size: [number, number, number];
    position?: [number, number, number];
    rotation?: [number, number, number];
    tone?: number;
    edge?: number;
    radius?: number;
  }

  let { kind, size, position, rotation, tone = 0.2, edge = 0.6, radius = 0.13 }: Props = $props();

  let geometry = $derived<BufferGeometry>(
    kind === "box"
      ? new BoxGeometry(size[0], size[1], size[2])
      : kind === "slab"
        ? slabGeometry(size[0], size[1], radius, size[2])
        : kind === "hex"
          ? new CylinderGeometry(size[0], size[1], size[2], 6)
          : kind === "torus"
            ? new TorusGeometry(size[0], size[1], 7, 24, size[2])
            : new SphereGeometry(size[0], size[1], size[2]),
  );
  let edges = $derived(edge ? new EdgesGeometry(geometry, 28) : null);

  // The solid surface is lit by the shared tone shader rather than filled flat,
  // so each face carries a gradient the ASCII sampler reads as varied density.
  let material = $derived(toneMaterial(tone));

  let mesh = $state<Mesh | undefined>(undefined);
  let lines = $state<LineSegments | undefined>(undefined);

  $effect(() => {
    if (mesh) mesh.geometry = geometry;
    if (lines && edges) lines.geometry = edges;
  });

  $effect(() => {
    if (!mesh) return;
    mesh.position.set(...(position ?? [0, 0, 0]));
    mesh.rotation.set(...(rotation ?? [0, 0, 0]));
    if (lines) {
      lines.position.copy(mesh.position);
      lines.rotation.copy(mesh.rotation);
    }
  });

  $effect(() => {
    // Read the current geometry and edges during setup so this effect tracks
    // them. With only a cleanup body the effect never registers a dependency,
    // so a replaced geometry would be swapped in but never disposed.
    const currentGeometry = geometry;
    const currentEdges = edges;
    return () => {
      currentGeometry.dispose();
      currentEdges?.dispose();
    };
  });
</script>

<T.Mesh bind:ref={mesh} {geometry} {material} frustumCulled={false} />

{#if edges}
  <T.LineSegments bind:ref={lines} frustumCulled={false}>
    <T.LineBasicMaterial color={greyTone(edge)} />
  </T.LineSegments>
{/if}
