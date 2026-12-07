<script lang="ts">
  import { T, useTask, useThrelte } from "@threlte/core";
  import { untrack } from "svelte";
  import {
    LinearFilter,
    LinearMipmapLinearFilter,
    OrthographicCamera,
    PerspectiveCamera,
    WebGLRenderTarget,
    Vector2,
    type Group,
  } from "three";
  import GlassPass from "./passes/GlassPass.svelte";
  import TerminalComposite from "./passes/TerminalComposite.svelte";
  import CloudWorld from "./world/CloudWorld.svelte";
  import TeamWorld from "./world/TeamWorld.svelte";
  import AppsWorld from "./world/AppsWorld.svelte";
  import WorldCamera from "./world/WorldCamera.svelte";
  import type { CrtPalette } from "./palette";
  import type { GlyphMatrix } from "./glyph-matrix";
  import { CELL_HEIGHT, CELL_WIDTH } from "./glyphs";
  import type { ModeId } from "./content";
  import type { SceneView } from "./scene-view";
  import { installDebugHook } from "./debug-hooks";

  interface Props {
    grid: GlyphMatrix;
    mode: ModeId;
    palette: CrtPalette;
    auto: boolean;
    reduced: boolean;
    rotation: number;
    curvature: number;
    glow: number;
    gain: number;
    crt: boolean;
    boot: number;
    worldVisibility: number;
    mosaic: number;
    scan: number;
    intro: { x: number; y: number; opacity: number } | null;
    worldRect: { x: number; y: number; w: number; h: number };
    onReady: (handle: SceneView) => void;
    liveGlass: () => {
      boot: number;
      gain: number;
      glow: number;
      crt: number;
      curvature: number;
      time: number;
    };
    live: () => {
      visibility: number;
      mosaic: number;
      scan: number;
      intro: { x: number; y: number; opacity: number } | null;
    };
  }

  let {
    liveGlass,
    live,
    grid,
    mode,
    palette,
    auto,
    reduced,
    rotation,
    curvature,
    glow,
    gain,
    crt,
    boot,
    worldVisibility,
    mosaic,
    scan,
    intro,
    worldRect,
    onReady,
  }: Props = $props();

  const { renderer, scene } = useThrelte();

  const worldCamera = new PerspectiveCamera(32, 2, 0.1, 80);
  const quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const initial = untrack(() => ({ grid, rotation }));

  const worldTarget = new WebGLRenderTarget(
    initial.grid.cols * CELL_WIDTH,
    initial.grid.rows * CELL_HEIGHT,
    {
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: true,
    depthBuffer: true,
  });

  const terminal = new WebGLRenderTarget(
    initial.grid.cols * CELL_WIDTH,
    initial.grid.rows * CELL_HEIGHT,
    {
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
      depthBuffer: false,
    },
  );

  const pointer = new Vector2();
  const resolution = new Vector2(1, 1);

  let worldGroup = $state<Group>();
  let compositeGroup = $state<Group>();
  let glassGroup = $state<Group>();

  let composite = $state<ReturnType<typeof TerminalComposite> | null>(null);
  let glass = $state<ReturnType<typeof GlassPass> | null>(null);

  $effect(() => {
    worldCamera.aspect = (worldRect.w * CELL_WIDTH) / (worldRect.h * CELL_HEIGHT);
    worldCamera.updateProjectionMatrix();
  });

  /** Public handle the runtime calls into. */
  const view: SceneView = {
    syncGrid: () => composite?.syncGrid(),
    syncLive: () => {
      composite?.syncLive(live());
    },
    setPointer: (u: number, v: number) => {
      pointer.set(u, v);
      glass?.setPointer(u, v);
    },
    setRotation: (value: number) => {
      rotationValue = value;
    },
    zoom: (direction: number) => {
      zoomTarget = Math.max(8, Math.min(23, zoomTarget + direction * 0.65));
    },
    resetView: () => {
      zoomTarget = CAMERA.distance;
      rotationValue = 0;
    },
    reflow: (cols: number, rows: number, rect: { x: number; y: number; w: number; h: number }) => {
      worldTarget.setSize(cols * CELL_WIDTH, rows * CELL_HEIGHT);
      terminal.setSize(cols * CELL_WIDTH, rows * CELL_HEIGHT);
      worldCamera.aspect = (rect.w * CELL_WIDTH) / (rect.h * CELL_HEIGHT);
      worldCamera.updateProjectionMatrix();
      composite?.syncGrid();
    },
  };

  let rotationValue = $state(initial.rotation);
  let zoomTarget = $state(13.2);
  const CAMERA = { yaw: 0.3, pitch: 0.22, distance: 13.2 };

  $effect(() => {
    onReady(view);
    installDebugHook("scene" as never, {
      renderer,
      scene,
      worldTarget,
      terminal,
      worldCamera,
      quadCamera,
      composite: () => composite,
      glass: () => glass,
    } as never);
  });

  /** Swaps all three pass groups so exactly one is visible per render.
   * @param active "world" | "composite" | "glass" group to render this pass
   * @returns void
   */
  function only(active: "world" | "composite" | "glass"): void {
    if (worldGroup) worldGroup.visible = active === "world";
    if (compositeGroup) compositeGroup.visible = active === "composite";
    if (glassGroup) glassGroup.visible = active === "glass";
  }

  useTask((delta) => {
    composite?.syncLive(live());
    glass?.syncLive({
      boot: liveGlass().boot,
      gain: liveGlass().gain,
      glow: liveGlass().glow,
      crt: liveGlass().crt,
      curvature: liveGlass().curvature,
      time: liveGlass().time,
      resolution,
    });
    only("world");
    renderer.setRenderTarget(worldTarget);
    renderer.clear();
    renderer.render(scene, worldCamera);

    only("composite");
    renderer.setRenderTarget(terminal);
    renderer.clear();
    renderer.render(scene, quadCamera);

    only("glass");
    renderer.setRenderTarget(null);
    renderer.render(scene, quadCamera);

    resolution.set(renderer.domElement.width, renderer.domElement.height);
    void delta;
  });

  $effect(() => () => {
    worldTarget.dispose();
    terminal.dispose();
  });
</script>

<T.Group bind:ref={worldGroup}>
  <WorldCamera {worldCamera} {mode} {auto} {reduced} rotation={rotationValue + rotation} />
  {#if mode === "cloud"}
    <CloudWorld {reduced} {auto} />
  {:else if mode === "team"}
    <TeamWorld {reduced} />
  {:else}
    <AppsWorld {reduced} />
  {/if}
</T.Group>

<T.Group bind:ref={compositeGroup} visible={false}>
  <TerminalComposite
    bind:this={composite}
    {grid}
    worldTexture={worldTarget.texture}
    introTexture={null}
    {worldRect}
    visibility={worldVisibility}
    {mosaic}
    {scan}
    {intro}
  />
</T.Group>

<T.Group bind:ref={glassGroup} visible={false}>
  <GlassPass
    bind:this={glass}
    terminalTexture={terminal.texture}
    {palette}
    {resolution}
    {curvature}
    {glow}
    {gain}
    crt={crt ? 1 : 0}
    {boot}
  />
</T.Group>
