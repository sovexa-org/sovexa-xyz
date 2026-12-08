<script lang="ts">
  import { T, useTask } from "@threlte/core";
  import { CatmullRomCurve3, SphereGeometry, TubeGeometry, Vector3 } from "three";
  import WireLink from "./WireLink.svelte";
  import WireShape from "./WireShape.svelte";
  import { toneMaterial } from "./tone-shader.svelte";

  interface Props {
    reduced: boolean;
  }

  let { reduced }: Props = $props();

  const people: Array<[number, number, number, number]> = [
    [-3.35, 0.45, 1.55, 0],
    [3.35, 0.45, 1.55, 1],
    [0, -0.85, 2.2, 2],
  ];

  const headGeometry = new SphereGeometry(0.32, 16, 12);
  const torsoGeometry = new SphereGeometry(1, 16, 10);

  const ringCurve = new CatmullRomCurve3(
    Array.from({ length: 44 }, (_, index) => {
      const angle = (index / 44) * Math.PI * 2;
      return new Vector3(Math.cos(angle) * 0.86, -1.03, Math.sin(angle) * 0.54);
    }),
    true,
  );
  const ringGeometry = new TubeGeometry(ringCurve, 44, 0.29, 6, true);

  const links: Array<{ points: Array<[number, number, number]>; phase: number }> = [
    { points: [[-3.2, 0.65, 1.3], [-2.7, 1.8, 0.55], [-1.8, 2.2, -0.4]], phase: 0.1 },
    { points: [[3.2, 0.65, 1.3], [2.7, 1.7, 0.55], [1.8, 2.2, -0.4]], phase: 0.5 },
    { points: [[0, -0.55, 1.9], [0.2, 0.2, 0.55], [0, 0.3, -0.4]], phase: 0.8 },
  ];

  const cursorGeometry = new SphereGeometry(0.2, 6, 5);

  let elapsed = $state(0);
  let bob = $state<[number, number, number]>([0.45, 0.45, -0.85]);
  let cursors = $state<Array<[number, number, number]>>([
    [0, 0, 0.25],
    [0, 0, 0.25],
  ]);

  useTask((delta) => {
    if (reduced) return;
    elapsed += delta;
    bob = people.map(
      (person, index) => person[1] + Math.sin(elapsed * 0.7 + index) * 0.06,
    ) as [number, number, number];
    cursors = [0, 1].map((index) => [
      Math.sin(elapsed * 0.5 + index * 2.5) * 1.25,
      Math.cos(elapsed * 0.62 + index * 2.2) * 0.54,
      0.25,
    ]) as Array<[number, number, number]>;
  });

  $effect(() => () => {
    headGeometry.dispose();
    torsoGeometry.dispose();
    ringGeometry.dispose();
    cursorGeometry.dispose();
  });
</script>

<T.Group name="Private team workspace">
  {#each people as [x, y, z], index}
    <T.Group position={[x, bob[index] ?? y, z]}>
      <T.Mesh geometry={headGeometry} material={toneMaterial(0.63)} />
      <T.Mesh geometry={torsoGeometry} position={[0, -0.58, 0]} scale={[0.6, 0.38, 0.28]} material={toneMaterial(0.31)} />
      <T.Mesh geometry={ringGeometry} material={toneMaterial(0.2)} />
    </T.Group>
  {/each}

  {#each cursors as cursor}
    <T.Mesh geometry={cursorGeometry} position={cursor} scale={[0.3, 1.1, 0.3]} material={toneMaterial(0.9)} />
  {/each}

  <T.Group position={[2, 3.36, -0.34]}>
    <WireShape kind="box" size={[0.83, 0.67, 0.23]} tone={0.45} edge={0.82} />
    <WireShape kind="sphere" size={[0.27, 12, 8]} position={[0, 0.33, 0]} tone={0.6} edge={0} />
    <WireShape kind="box" size={[0.1, 0.24, 0.018]} position={[0, -0.01, 0.15]} tone={0.04} edge={0} />
  </T.Group>

  {#each links as link}
    <WireLink points={link.points} phase={link.phase} {reduced} />
  {/each}
</T.Group>
