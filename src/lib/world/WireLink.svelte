<script lang="ts">
  import { T, useTask } from "@threlte/core";
  import { untrack } from "svelte";
  import {
    CatmullRomCurve3,
    SphereGeometry,
    TubeGeometry,
    Vector3,
    type Mesh,
  } from "three";

  interface Props {
    points: Array<[number, number, number]>;
    phase?: number;
    reduced?: boolean;
    radius?: number;
    packetSize?: number;
  }

  let { points, phase = 0, reduced = false, radius = 0.34, packetSize = 0.085 }: Props = $props();

  /** Maps a 0-1 tone to a greyscale colour the ASCII shader reads as luminance.
   * @param value number 0-1 tone
   * @returns number packed RGB colour
   */
  function grey(value: number): number {
    const channel = Math.round(Math.max(0, Math.min(1, value)) * 255);
    return (channel << 16) | (channel << 8) | channel;
  }

  const initial = untrack(() => ({ points, radius, packetSize }));
  const curve = new CatmullRomCurve3(initial.points.map(([x, y, z]) => new Vector3(x, y, z)));
  const tube = new TubeGeometry(curve, 44, initial.radius, 6, false);
  const packetGeometry = new SphereGeometry(initial.packetSize, 10, 8);

  let tubeMesh = $state<Mesh | undefined>(undefined);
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
    if (tubeMesh) tubeMesh.geometry = tube;
    if (packetMesh) packetMesh.geometry = packetGeometry;
  });

  $effect(() => {
    if (!packetMesh) return;
    packetMesh.position.set(...packet);
    packetMesh.rotation.set(0, packetRotY, 0);
  });

  $effect(() => () => {
    tube.dispose();
    packetGeometry.dispose();
  });
</script>

<T.Mesh bind:ref={tubeMesh} frustumCulled={false}>
  <T.MeshBasicMaterial color={grey(0.18)} />
</T.Mesh>

<T.Mesh bind:ref={packetMesh} frustumCulled={false}>
  <T.MeshBasicMaterial color={grey(0.95)} />
</T.Mesh>
