<script lang="ts">
  import { T, useTask } from "@threlte/core";
  import { untrack } from "svelte";
  import {
    BufferGeometry,
    CatmullRomCurve3,
    Line,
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

  const initial = untrack(() => ({ points, packetSize }));
  const curve = new CatmullRomCurve3(initial.points.map(([x, y, z]) => new Vector3(x, y, z)));

  // The reference draws each cable as a stroked polyline through the sampled
  // curve rather than as a swept tube: a tube floods cells a one-pixel stroke
  // leaves mostly empty once the frame is downsampled for the ASCII pass.
  const cableGeometry = new BufferGeometry().setFromPoints(curve.getPoints(44));
  const cable = new Line(cableGeometry, new LineBasicMaterial({ color: greyTone(0.34) }));

  // Default tessellation, matching the reference's sphere built from radius
  // alone. The lit surface's shading gradient depends on segment count, and the
  // ASCII sampler reads that gradient as glyph density.
  const packetGeometry = new SphereGeometry(initial.packetSize);
  let packetMaterial = $derived(toneMaterial(0.95));

  let packetMesh = $state<Mesh | undefined>(undefined);
  let elapsed = $state(0);
  let packet = $state<[number, number, number]>([0, 0, 0]);
  let packetRotY = $state(0);

  useTask((delta) => {
    if (reduced) return;
    elapsed += delta;
    const point = curve.getPoint((elapsed * 0.19 + phase) % 1);
    packet = [point.x, point.y, point.z];
    packetRotY = elapsed;
  });

  $effect(() => {
    if (packetMesh) packetMesh.geometry = packetGeometry;
  });

  $effect(() => {
    if (!packetMesh) return;
    packetMesh.position.set(...packet);
    packetMesh.rotation.set(0, packetRotY, 0);
  });

  $effect(() => () => {
    cableGeometry.dispose();
    cable.material.dispose();
    packetGeometry.dispose();
  });
</script>

<T is={cable} />

<T.Mesh bind:ref={packetMesh} material={packetMaterial} frustumCulled={false} />
