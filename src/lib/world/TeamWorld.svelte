<script lang="ts">
  import { T, useTask } from "@threlte/core";
  import {
    BufferGeometry,
    ExtrudeGeometry,
    LineBasicMaterial,
    LineLoop,
    Shape,
    SphereGeometry,
    Vector3,
  } from "three";
  import WireLink from "./WireLink.svelte";
  import WireShape from "./WireShape.svelte";
  import { toneMaterial } from "./tone-shader.svelte";

  interface Props {
    reduced: boolean;
  }

  let { reduced }: Props = $props();

  const people: Array<[number, number, number]> = [
    [-3.35, 0.45, 1.55],
    [3.35, 0.45, 1.55],
    [0, -0.85, 2.2],
  ];

  const headGeometry = new SphereGeometry(0.32, 16, 12);
  const torsoGeometry = new SphereGeometry(1, 16, 10);

  // Each avatar stands on a ring drawn as one closed polyline. A closed loop
  // covers every cell it passes through, where a swept tube of the same radius
  // covers a fraction of them once the ASCII sampler downsamples the frame.
  const ringPoints = Array.from({ length: 44 }, (_, index) => {
    const angle = (index / 44) * Math.PI * 2;
    return new Vector3(Math.cos(angle) * 0.86, -1.03, Math.sin(angle) * 0.54);
  });
  const ringGeometry = new BufferGeometry().setFromPoints(ringPoints);
  const ringMaterial = new LineBasicMaterial({ color: 0x4a4a4a });
  // One ring per avatar. A single LineLoop instance cannot be placed three
  // times: adding an object3D to a new parent moves it rather than cloning it,
  // so sharing one instance leaves only the last avatar with a ring. Geometry
  // and material are shared, which is what actually needs to be reused.
  const rings = people.map(() => new LineLoop(ringGeometry, ringMaterial));

  // The two collaborator cursors are extruded arrowheads lying on the panel.
  const arrowShape = new Shape();
  arrowShape.moveTo(0, 0.35);
  arrowShape.lineTo(0, -0.28);
  arrowShape.lineTo(0.23, -0.07);
  arrowShape.lineTo(0.41, -0.06);
  arrowShape.closePath();
  const cursorGeometry = new ExtrudeGeometry(arrowShape, {
    depth: 0.03,
    bevelEnabled: false,
  });

  const links: Array<{ points: Array<[number, number, number]>; phase: number }> = [
    { points: [[-3.2, 0.65, 1.3], [-2.7, 1.8, 0.55], [-1.8, 2.2, -0.4]], phase: 0.1 },
    { points: [[3.2, 0.65, 1.3], [2.7, 1.7, 0.55], [1.8, 2.2, -0.4]], phase: 0.5 },
    { points: [[0, -0.55, 1.9], [0.2, 0.2, 0.55], [0, 0.3, -0.4]], phase: 0.8 },
  ];

  /** Window panes across the shared app, positioned left to right. */
  const panes = [0, 1, 2].map((row) => ({
    x: -1.45 + row * 1.42,
    tone: 0.17 + row * 0.05,
  }));

  /** Taskbar items along the bottom edge of the shared app. */
  const taskbar = [0, 1, 2].map((row) => ({ x: -1.4 + row * 1.4 }));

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
    ringMaterial.dispose();
    cursorGeometry.dispose();
  });
</script>

<T.Group name="Three collaborators, shared app and private workspace lock">
  <T.Group position={[0, 1.5, -0.65]}>
    <WireShape kind="slab" size={[4.7, 3.1, 0.2]} radius={0.17} tone={0.1} edge={0.82} />
    <WireShape kind="box" size={[4.26, 0.43, 0.025]} position={[0, 1.13, 0.15]} tone={0.22} edge={0} />
    {#each panes as pane}
      <WireShape
        kind="box"
        size={[1.02, 1.28, 0.025]}
        position={[pane.x, 0.02, 0.15]}
        tone={pane.tone}
        edge={0.39}
      />
    {/each}
    {#each taskbar as item}
      <WireShape kind="box" size={[0.91, 0.17, 0.025]} position={[item.x, -1.07, 0.17]} tone={0.45} edge={0} />
    {/each}
    {#each cursors as cursor}
      <T.Mesh geometry={cursorGeometry} position={cursor} material={toneMaterial(0.9)} />
    {/each}
  </T.Group>

  {#each people as [x, y, z], index}
    <T.Group position={[x, bob[index] ?? y, z]}>
      <T.Mesh geometry={headGeometry} material={toneMaterial(0.63)} />
      <T.Mesh
        geometry={torsoGeometry}
        position={[0, -0.58, 0]}
        scale={[0.6, 0.38, 0.28]}
        material={toneMaterial(0.31)}
      />
      <T is={rings[index]} />
    </T.Group>
  {/each}

  <T.Group position={[2, 3.36, -0.34]}>
    <WireShape kind="box" size={[0.83, 0.67, 0.23]} tone={0.45} edge={0.82} />
    <WireShape kind="torus" size={[0.27, 0.075, Math.PI]} position={[0, 0.33, 0]} tone={0.6} edge={0} />
    <WireShape kind="box" size={[0.1, 0.24, 0.018]} position={[0, -0.01, 0.15]} tone={0.04} edge={0} />
  </T.Group>

  {#each links as link}
    <WireLink points={link.points} phase={link.phase} {reduced} />
  {/each}
</T.Group>
