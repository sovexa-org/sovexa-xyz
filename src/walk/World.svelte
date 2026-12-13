<script lang="ts">
  import { T, useTask, useThrelte } from "@threlte/core";
  import { onMount } from "svelte";
  import {
    BoxGeometry,
    Color,
    FogExp2,
    InstancedMesh,
    Matrix4,
    MeshBasicMaterial,
    MeshStandardMaterial,
    PerspectiveCamera,
    PMREMGenerator,
    Raycaster,
    Vector2,
    Vector3,
    type Mesh,
    type WebGLRenderer,
  } from "three";
  import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
  import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
  import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
  import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
  import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
  import { EMBLEM_CELLS } from "../lib/emblem";
  import { BLOCKS, EDGES, HALL, PILLARS, SPECIMENS, TERMINALS, type Terminal } from "./layout";
  import type { Player } from "./player.svelte";
  import { helix, sponge, trefoil } from "./specimens";
  import { blockTile, glyph, placard, terminalScreen, wordmark } from "./textures";

  interface Props {
    player: Player;
    /** Whether the player has entered (pointer lock or touch). Input is ignored otherwise. */
    active: boolean;
    onFocus: (terminal: Terminal | null) => void;
  }
  let { player, active, onFocus }: Props = $props();

  const { renderer: raw, scene, size, renderStage, autoRender } = useThrelte();
  const renderer = raw as WebGLRenderer;

  const camera = new PerspectiveCamera(72, 1, 0.05, 90);
  camera.rotation.order = "YXZ";

  scene.background = new Color("#040506");
  scene.fog = new FogExp2("#040506", 0.038);
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.16;

  // Bloom gives the emissive strips, screens and the travelling packet their glow.
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new Vector2(256, 256), 0.6, 0.35, 0.92);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  $effect(() => {
    const { width, height } = $size;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(width, height);
  });

  onMount(() => {
    autoRender.set(false);
    return () => {
      autoRender.set(true);
      composer.dispose();
      pmrem.dispose();
    };
  });

  // ---- materials -----------------------------------------------------------
  const wall = new MeshStandardMaterial({ color: "#0b0c10", roughness: 0.85, metalness: 0.1 });
  const floor = new MeshStandardMaterial({ color: "#0c0d11", roughness: 0.32, metalness: 0.6 });
  const steel = new MeshStandardMaterial({ color: "#e7e7eb", roughness: 0.22, metalness: 1 });
  const plinth = new MeshStandardMaterial({ color: "#14151b", roughness: 0.5, metalness: 0.4 });
  const strip = new MeshBasicMaterial({ color: new Color("#c9ceff").multiplyScalar(1.5) });
  const seam = new MeshBasicMaterial({ color: new Color("#5a6cf2").multiplyScalar(1.6) });
  const trace = new MeshBasicMaterial({ color: new Color("#6b6c78") });
  const packetInk = new MeshBasicMaterial({ color: new Color("#ffffff").multiplyScalar(6) });
  const ink = new MeshBasicMaterial({ color: new Color("#e7e7eb").multiplyScalar(3) });

  const length = HALL.maxZ - HALL.minZ;
  const centerZ = (HALL.maxZ + HALL.minZ) / 2;
  const width = HALL.maxX - HALL.minX;

  // ---- the emblem, from the same half-block cells the terminal draws -------
  const voxel = 0.24;
  const emblemCells: [number, number][] = [];
  EMBLEM_CELLS.forEach((line, row) => {
    [...line].forEach((ch, col) => {
      if (ch === "▀" || ch === "█") emblemCells.push([col, row * 2]);
      if (ch === "▄" || ch === "█") emblemCells.push([col, row * 2 + 1]);
    });
  });
  const emblem = new InstancedMesh(new BoxGeometry(voxel * 0.94, voxel * 0.94, voxel * 0.94), ink, emblemCells.length);
  {
    const m = new Matrix4();
    emblemCells.forEach(([col, row], i) => {
      m.makeTranslation((col - 6.5) * voxel, (2.5 - row) * voxel, 0);
      emblem.setMatrixAt(i, m);
    });
  }

  // ---- specimens -----------------------------------------------------------
  const spongeMesh = sponge(steel, 1.3);
  const trefoilGeometry = trefoil();
  const helixGeometry = helix();
  const placards = SPECIMENS.map((s, i) =>
    placard(
      `SPECIMEN 0${i + 1}`,
      s.title,
      s.id === "trefoil" ? "SWEPT TUBE / 400 SAMPLES" : s.id === "sponge" ? "LEVEL 2 / 400 CELLS" : "TWO STRANDS / 25 RUNGS",
    ),
  );
  let spin = $state(0);

  // ---- floor graph ---------------------------------------------------------
  const tiles = BLOCKS.map((b) => blockTile(b.address, b.instruction));
  const branchGlyphs = { T: glyph("T"), F: glyph("F") };
  const segments = EDGES.flatMap((edge) =>
    edge.points.slice(1).map((p, i) => {
      const [ax, az] = edge.points[i];
      const [bx, bz] = p;
      return { x: (ax + bx) / 2, z: (az + bz) / 2, w: Math.abs(bx - ax) + 0.06, d: Math.abs(bz - az) + 0.06 };
    }),
  );
  // The packet runs entry -> test -> jz, then alternates the taken branch.
  const routes = [
    [...EDGES[0].points, ...EDGES[1].points.slice(1), ...EDGES[2].points.slice(1), ...EDGES[3].points.slice(1)],
    [...EDGES[0].points, ...EDGES[1].points.slice(1), ...EDGES[2].points.slice(1), ...EDGES[4].points.slice(1)],
  ];
  const routeLength = (r: [number, number][]) =>
    r.slice(1).reduce((sum, [x, z], i) => sum + Math.hypot(x - r[i][0], z - r[i][1]), 0);
  let packet = $state({ x: 0, z: 4 });
  let travel = 0;
  let route = 0;

  function along(r: [number, number][], distance: number) {
    for (let i = 1; i < r.length; i++) {
      const [ax, az] = r[i - 1], [bx, bz] = r[i];
      const seg = Math.hypot(bx - ax, bz - az);
      if (distance <= seg) return { x: ax + ((bx - ax) * distance) / seg, z: az + ((bz - az) * distance) / seg };
      distance -= seg;
    }
    const [x, z] = r[r.length - 1];
    return { x, z };
  }

  // ---- terminals -----------------------------------------------------------
  const screens = TERMINALS.map((t) => ({ terminal: t, ...terminalScreen(t), clock: 0 }));
  const screenOwners = new Map<Mesh, Terminal>();
  const ray = new Raycaster();
  const forward = new Vector3();
  let focused: Terminal | null = null;

  const backTitle = placard("HALL 01", "SOVEXA LAB", "FOLLOW THE GRAPH ON THE FLOOR");
  const mark = wordmark();

  useTask((delta) => {
    const dt = Math.min(delta, 0.05);
    if (active) player.update(dt);
    camera.position.set(player.x, player.y, player.z);
    camera.rotation.set(player.pitch, player.yaw, 0);

    spin += dt;
    travel += dt * 4.5;
    const r = routes[route];
    if (travel > routeLength(r) + 1.5) {
      travel = 0;
      route = (route + 1) % routes.length;
    }
    packet = along(routes[route], travel);

    camera.getWorldDirection(forward);
    ray.set(camera.position, forward);
    ray.far = 3.6;
    const hit = active ? ray.intersectObjects([...screenOwners.keys()], false)[0] : undefined;
    const next = hit ? (screenOwners.get(hit.object as Mesh) ?? null) : null;
    if (next !== focused) {
      focused = next;
      onFocus(next);
    }

    for (const s of screens) {
      // Each terminal boots once the player is close enough to read it.
      const near = Math.hypot(player.x - s.terminal.x, player.z - s.terminal.z) < 12;
      if (near || s.clock > 0) s.clock += dt;
      s.paint(s.clock, focused === s.terminal);
    }
  });

  useTask(() => composer.render(), { stage: renderStage, autoInvalidate: false });
</script>

<T is={camera} makeDefault />

<T.AmbientLight intensity={0.08} />
<T.HemisphereLight args={["#9aa4ff", "#05060a", 0.25]} />

<!-- Shell -->
<T.Mesh rotation.x={-Math.PI / 2} position={[0, 0, centerZ]} material={floor}>
  <T.PlaneGeometry args={[width, length]} />
</T.Mesh>
<T.GridHelper args={[36, 36, "#1c1d26", "#121319"]} position={[0, 0.003, centerZ]} scale={[0.5, 1, 1.03]} />
<T.Mesh rotation.x={Math.PI / 2} position={[0, HALL.height, centerZ]} material={wall}>
  <T.PlaneGeometry args={[width, length]} />
</T.Mesh>
{#each [-1, 1] as side (side)}
  <T.Mesh rotation.y={(-side * Math.PI) / 2} position={[side * HALL.maxX, HALL.height / 2, centerZ]} material={wall}>
    <T.PlaneGeometry args={[length, HALL.height]} />
  </T.Mesh>
  <T.Mesh position={[side * (HALL.maxX - 0.02), 0.09, centerZ]} material={seam}>
    <T.BoxGeometry args={[0.02, 0.04, length]} />
  </T.Mesh>
{/each}
<T.Mesh position={[0, HALL.height / 2, HALL.minZ]} material={wall}>
  <T.PlaneGeometry args={[width, HALL.height]} />
</T.Mesh>
<T.Mesh rotation.y={Math.PI} position={[0, HALL.height / 2, HALL.maxZ]} material={wall}>
  <T.PlaneGeometry args={[width, HALL.height]} />
</T.Mesh>

<!-- Ceiling light strips -->
{#each [-4, 0, 4] as x (x)}
  <T.Mesh position={[x, HALL.height - 0.03, centerZ]} material={strip}>
    <T.BoxGeometry args={[0.1, 0.03, length - 2]} />
  </T.Mesh>
{/each}
{#each [-2, -14, -26] as z (z)}
  <T.PointLight position={[0, HALL.height - 0.6, z]} color="#c9ceff" intensity={7} distance={14} decay={1.6} />
{/each}

<!-- Pillars -->
{#each PILLARS as [x, z] (`${x},${z}`)}
  <T.Mesh position={[x, HALL.height / 2, z]} material={wall}>
    <T.BoxGeometry args={[0.9, HALL.height, 0.9]} />
  </T.Mesh>
  <T.Mesh position={[x - Math.sign(x) * 0.452, HALL.height / 2, z]} material={seam}>
    <T.BoxGeometry args={[0.01, HALL.height - 0.6, 0.04]} />
  </T.Mesh>
{/each}

<!-- Door wall title -->
<T.Mesh rotation.y={Math.PI} position={[0, 2.6, HALL.maxZ - 0.02]}>
  <T.PlaneGeometry args={[2.4, 1.2]} />
  <T.MeshBasicMaterial map={backTitle} toneMapped={false} />
</T.Mesh>

<!-- Far wall: emblem and wordmark -->
<T is={emblem} position={[0, 4.7, HALL.minZ + 0.4]} rotation.y={Math.sin(spin * 0.4) * 0.12} />
<T.Mesh position={[0, 3.25, HALL.minZ + 0.03]}>
  <T.PlaneGeometry args={[4.8, 1.2]} />
  <T.MeshBasicMaterial map={mark} color={new Color(1.6, 1.6, 1.6)} />
</T.Mesh>

<!-- Control-flow graph on the floor -->
{#each segments as s, i (i)}
  <T.Mesh position={[s.x, 0.006, s.z]} material={trace}>
    <T.BoxGeometry args={[s.w, 0.004, s.d]} />
  </T.Mesh>
{/each}
{#each BLOCKS as b, i (b.address)}
  <T.Mesh rotation.x={-Math.PI / 2} position={[b.x, 0.01, b.z]}>
    <T.PlaneGeometry args={[3.2, 1.2]} />
    <T.MeshBasicMaterial map={tiles[i]} color={new Color(1.3, 1.3, 1.3)} />
  </T.Mesh>
{/each}
<T.Mesh rotation.x={-Math.PI / 2} position={[-1.6, 0.01, -21.6]}>
  <T.PlaneGeometry args={[0.6, 0.6]} />
  <T.MeshBasicMaterial map={branchGlyphs.T} />
</T.Mesh>
<T.Mesh rotation.x={-Math.PI / 2} position={[1.6, 0.01, -21.6]}>
  <T.PlaneGeometry args={[0.6, 0.6]} />
  <T.MeshBasicMaterial map={branchGlyphs.F} />
</T.Mesh>
<T.Mesh position={[packet.x, 0.06, packet.z]} material={packetInk}>
  <T.SphereGeometry args={[0.07, 16, 12]} />
</T.Mesh>
<T.PointLight position={[packet.x, 0.4, packet.z]} color="#c9ceff" intensity={3} distance={4} />

<!-- Specimens -->
{#each SPECIMENS as s, i (s.id)}
  {#if s.id === "helix"}
    <T.Mesh geometry={helixGeometry} material={steel} position={[s.x, 3.7, s.z]} rotation.x={spin * 0.5} />
    <T.Mesh position={[s.x, 2.4, s.z]}>
      <T.PlaneGeometry args={[1.6, 0.8]} />
      <T.MeshBasicMaterial map={placards[i]} />
    </T.Mesh>
    <T.PointLight position={[s.x, 5.2, s.z + 1]} color="#e7e7eb" intensity={5} distance={6} />
  {:else}
    <T.Group position={[s.x, 0, s.z]}>
      <T.Mesh position.y={0.5} material={plinth}>
        <T.BoxGeometry args={[1.3, 1, 1.3]} />
      </T.Mesh>
      <T.Mesh position.y={1.01} material={seam}>
        <T.BoxGeometry args={[1.32, 0.02, 1.32]} />
      </T.Mesh>
      <T.Mesh
        position={[-Math.sign(s.x) * 0.66, 0.6, 0]}
        rotation.y={(-Math.sign(s.x) * Math.PI) / 2}
      >
        <T.PlaneGeometry args={[1.1, 0.55]} />
        <T.MeshBasicMaterial map={placards[i]} />
      </T.Mesh>
      {#if s.id === "trefoil"}
        <T.Mesh geometry={trefoilGeometry} material={steel} position.y={2.1} rotation={[spin * 0.3, spin * 0.6, 0]} />
      {:else}
        <T is={spongeMesh} position.y={2.1} rotation={[-0.39, spin * 0.32 + 0.54, 0]} />
      {/if}
      <T.PointLight position={[-Math.sign(s.x) * 1.2, 3.6, 0.8]} color="#dfe2ff" intensity={4} distance={5} />
    </T.Group>
  {/if}
{/each}

<!-- Terminals -->
{#each screens as s (s.terminal.tool.id)}
  {@const t = s.terminal}
  <T.Group position={[t.x, 0, t.z]}>
    <T.Mesh position.y={0.38} material={plinth}>
      <T.BoxGeometry args={[2, 0.76, 1.1]} />
    </T.Mesh>
    <T.Mesh position={[0, 1.18, -0.12]} material={wall}>
      <T.BoxGeometry args={[1.05, 0.84, 0.75]} />
    </T.Mesh>
    <T.Mesh
      position={[0, 1.18, 0.257]}
      oncreate={(mesh) => {
        screenOwners.set(mesh, t);
        return () => screenOwners.delete(mesh);
      }}
    >
      <T.PlaneGeometry args={[0.92, 0.69]} />
      <T.MeshBasicMaterial map={s.texture} toneMapped={false} />
    </T.Mesh>
    <T.Mesh position={[0, 0.775, 0.3]} rotation.x={-0.08} material={wall}>
      <T.BoxGeometry args={[0.8, 0.03, 0.26]} />
    </T.Mesh>
    <T.PointLight position={[0, 1.2, 1.0]} color={t.glow} intensity={4} distance={4.5} />
  </T.Group>
{/each}
