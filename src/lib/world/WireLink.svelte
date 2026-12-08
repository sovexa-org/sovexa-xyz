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

  interface Props {
    points: Array<[number, number, number]>;
    phase?: number;
    reduced?: boolean;
    radius?: number;
    packetSize?: number;
  }

  let { points, phase = 0, reduced = false, radius = 0.34, packetSize = 0.085 }: Props = $props();

  /** Maps a 0-1 tone to a greyscale colour for the cable stroke.
   * @param value number 0-1 tone
   * @returns number packed RGB colour
   */
  function grey(value: number): number {
    const channel = Math.round(Math.max(0, Math.min(1, value)) * 255);
    return (channel << 16) | (channel << 8) | channel;
  }

  const initial = untrack(() => ({ points, radius, packetSize }));
  const curve = new CatmullRomCurve3(initial.points.map(([x, y, z]) => new Vector3(x, y, z)));

  // The reference draws each cable as a stroked polyline through the sampled
  // curve, not as a swept tube. A tube of this radius is far thicker than a
  // one-pixel stroke, so it floods cells the reference leaves mostly empty.
  const cableGeometry = new BufferGeometry().setFromPoints(curve.getPoints(44));
  const cable = new Line(cableGeometry, new LineBasicMaterial({ color: grey(0.34) }));

  const packetGeometry = new SphereGeometry(initial.packetSize, 10, 8);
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
