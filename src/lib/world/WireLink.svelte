<script lang="ts">
  import { T, useTask } from "@threlte/core";
  import { onDestroy } from "svelte";
  import {
    BufferGeometry,
    CatmullRomCurve3,
    LineBasicMaterial,
    SphereGeometry,
    Vector3,
    type Mesh,
  } from "three";
  import { toneMaterial } from "./tone-shader.svelte";
  import { greyTone } from "./wire-geometry.svelte";

  interface Props {
    points: Array<[number, number, number]>;
    phase?: number;
    reduced?: boolean;
    packetSize?: number;
  }

  let { points, phase = 0, reduced = false, packetSize = 0.085 }: Props = $props();

  const curve = $derived(new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z))));

  // The reference draws each cable as a stroked polyline through the sampled
  // curve rather than as a swept tube: a tube floods cells a one-pixel stroke
  // leaves mostly empty once the frame is downsampled for the ASCII pass.
  const cableGeometry = $derived(new BufferGeometry().setFromPoints(curve.getPoints(44)));
  const cableMaterial = new LineBasicMaterial({ color: greyTone(0.72) });

  // Default tessellation, matching the reference's sphere built from radius
  // alone. The lit surface's shading gradient depends on segment count, and the
  // ASCII sampler reads that gradient as glyph density.
  const packetGeometry = $derived(new SphereGeometry(packetSize));
  const packetMaterial = toneMaterial(0.95);

  let packetMesh = $state<Mesh | undefined>(undefined);
  let elapsed = 0;
  const scratchPoint = new Vector3();

  $effect(() => {
    if (!packetMesh) return;
    curve.getPoint(phase % 1, scratchPoint);
    packetMesh.position.copy(scratchPoint);
  });

  useTask((delta) => {
    if (reduced || !packetMesh) return;
    elapsed += delta;
    curve.getPoint((elapsed * 0.19 + phase) % 1, scratchPoint);
    packetMesh.position.copy(scratchPoint);
    packetMesh.rotation.set(0, elapsed, 0);
  });

  $effect(() => {
    const currentCable = cableGeometry;
    const currentPacket = packetGeometry;
    return () => {
      currentCable.dispose();
      currentPacket.dispose();
    };
  });

  onDestroy(() => {
    cableMaterial.dispose();
  });
</script>

<T.Line geometry={cableGeometry} material={cableMaterial} />

<T.Mesh bind:ref={packetMesh} geometry={packetGeometry} material={packetMaterial} frustumCulled={false} />
