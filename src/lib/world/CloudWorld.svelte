<script lang="ts">
  import { T, useTask } from "@threlte/core";
  import {
    EdgesGeometry,
    ExtrudeGeometry,
    Shape,
    SphereGeometry,
  } from "three";
  import WireLink from "./WireLink.svelte";
  import WireShape from "./WireShape.svelte";
  import { toneMaterial } from "./tone-shader.svelte";
  import { strokeLine, greyTone } from "./wire-geometry.svelte";

  interface Props {
    reduced: boolean;
  }

  let { reduced }: Props = $props();

  const cloudOutline = new Shape();
  cloudOutline.moveTo(-1.8, 0);
  cloudOutline.bezierCurveTo(-3, 0, -3, 1.6, -1.75, 1.7);
  cloudOutline.bezierCurveTo(-1.9, 3.15, 0.6, 3.3, 0.9, 1.95);
  cloudOutline.bezierCurveTo(2.25, 2.6, 3.2, 0.35, 1.8, 0);
  cloudOutline.lineTo(-1.8, 0);
  const cloudGeometry = new ExtrudeGeometry(cloudOutline, {
    depth: 0.5,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: 0.09,
    bevelThickness: 0.08,
    curveSegments: 14,
    steps: 1,
  });
  cloudGeometry.translate(0, -0.8, -0.25);
  const cloudEdges = new EdgesGeometry(cloudGeometry, 28);

  // The reference builds this with the sphere's default tessellation (radius
  // only), which is 32x16. Fewer segments means fewer edges, and the wireframe
  // is what the ASCII sampler sees, so a reduced count reads as less ink.
  const coreGeometry = new SphereGeometry(0.42);
  const coreEdges = new EdgesGeometry(coreGeometry, 28);

  // The reference draws the laptop key rows and the screen text rows as
  // stroked lines that span the device, not as small solids. A line covers
  // every cell it crosses, so these read as the device's surface grain.
  const keyLines = [0, 1, 2].map((row) =>
    strokeLine(
      [
        [-1.15, 0.085, -0.61 + row * 0.21],
        [1.15, 0.085, -0.61 + row * 0.21],
      ],
      0.34,
    ),
  );
  const screenLines = [0, 1, 2].map((row) =>
    strokeLine(
      [
        [-0.91, 0.63 + row * 0.28, 0.107],
        [0.63 - (row % 2) * 0.32, 0.63 + row * 0.28, 0.107],
      ],
      0.5,
    ),
  );
  const groundLine = strokeLine(
    [
      [-4.8, -1.35, 1.9],
      [4.35, -1.35, 1.9],
    ],
    0.12,
  );

  /** Cable runs between the devices, with the phase each packet starts at. */
  const links: Array<{ points: Array<[number, number, number]>; phase: number }> = [
    { points: [[-2.1, 0.1, 0.7], [-2.5, 1, 0.2], [-1.1, 1.9, -0.5]], phase: 0 },
    { points: [[3.05, 1.3, 0.9], [2.85, 2.4, 0.1], [1.7, 2.7, -0.5]], phase: 0.4 },
  ];

  let elapsed = $state(0);
  let lidX = $state(0.1);
  let bodyY = $state(2.5);
  let coreRotY = $state(0);
  let coreRotZ = $state(0);

  useTask((delta) => {
    // Only reduced motion halts this. The reference keeps the cloud breathing,
    // the core turning and the lid cycling while auto-orbit is off; auto gates
    // the group spin alone, not the scene's own animation.
    if (reduced) return;
    elapsed += delta;
    bodyY = 2.5 + Math.sin(elapsed * 0.63) * 0.08;
    coreRotY = elapsed * 0.7;
    coreRotZ = elapsed * 0.25;
    const cycle = (elapsed % 12) / 12;
    const lidOpen = (1 - Math.cos(cycle * Math.PI * 2)) * 0.5;
    lidX = 0.1 + Math.pow(lidOpen, 0.62) * 1.43;
  });

  $effect(() => () => {
    cloudGeometry.dispose();
    cloudEdges.dispose();
    coreGeometry.dispose();
    coreEdges.dispose();
    for (const line of [...keyLines, ...screenLines, groundLine]) {
      line.geometry.dispose();
      const mat = line.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
    }
  });
</script>

<T.Group name="Cloud computer, closing laptop and phone">
  <T.Group position={[0, bodyY, -0.75]}>
    <T.Mesh geometry={cloudGeometry} material={toneMaterial(0.21)} />
    <T.LineSegments geometry={cloudEdges}>
      <T.LineBasicMaterial color={greyTone(0.78)} />
    </T.LineSegments>
  </T.Group>

  <T.Group position={[0, 2.6, -0.29]} rotation={[0, coreRotY, coreRotZ]}>
    <T.Mesh geometry={coreGeometry} material={toneMaterial(0.7)} />
    <T.LineSegments geometry={coreEdges}>
      <T.LineBasicMaterial color={greyTone(0.8)} />
    </T.LineSegments>
  </T.Group>

  <T.Group position={[-3, -1.05, 1.35]} rotation={[0, 0.1, 0]}>
    <WireShape kind="box" size={[3, 0.13, 1.85]} tone={0.18} edge={0.76} />
    <WireShape kind="box" size={[0.65, 0.015, 0.33]} position={[0, 0.083, 0.48]} tone={0.15} edge={0.43} />
    {#each keyLines as line}
      <T is={line} />
    {/each}

    <T.Group position={[0, 0.06, -0.85]} rotation={[lidX, 0, 0]}>
      <WireShape kind="slab" size={[3, 1.85, 0.13]} radius={0.1} position={[0, 0.94, 0]} tone={0.12} edge={0.85} />
      <WireShape kind="box" size={[2.6, 1.45, 0.018]} position={[0, 1, 0.087]} tone={0.065} edge={0.26} />
      {#each screenLines as line}
        <T is={line} />
      {/each}
    </T.Group>
  </T.Group>

  <T.Group position={[3.1, 0.08, 1.1]} rotation={[0, -0.12, -0.075]}>
    <WireShape kind="slab" size={[1.43, 2.65, 0.2]} radius={0.23} tone={0.19} edge={0.9} />
    <WireShape kind="box" size={[1.15, 2.1, 0.022]} position={[0, 0.06, 0.13]} tone={0.075} edge={0.38} />
    <WireShape kind="box" size={[0.65, 0.15, 0.02]} position={[0, 0.83, 0.16]} tone={0.6} edge={0} />
    {#each [0, 1, 2] as row}
      <WireShape
        kind="box"
        size={[0.82 - row * 0.1, 0.1, 0.02]}
        position={[-0.05, 0.38 - row * 0.38, 0.16]}
        tone={0.4}
        edge={0}
      />
    {/each}
    <WireShape kind="box" size={[0.42, 0.09, 0.02]} position={[0, -0.87, 0.16]} tone={0.72} edge={0} />
  </T.Group>

  {#each links as link}
    <WireLink points={link.points} phase={link.phase} {reduced} />
  {/each}

  <T is={groundLine} />
</T.Group>
