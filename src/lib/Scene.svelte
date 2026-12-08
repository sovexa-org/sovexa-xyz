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
  import { scanUniform, disposeToneMaterials } from "./world/tone-shader.svelte";
  import type { GlyphMatrix } from "./glyph-matrix.svelte";
  import { CELL_HEIGHT, CELL_WIDTH } from "./glyphs.svelte";
  import type { ModeId, Phosphor } from "./content.svelte";
  import type { SceneView } from "./scene-view.svelte";
  import { installDebugHook } from "./debug-hooks.svelte";

  interface Props {
    grid: GlyphMatrix;
    mode: ModeId;
    palette: Phosphor;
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
    /** Reported when the WebGL context is lost, so the app can surface the
     * reference's reconnect panel instead of leaving a blank screen. */
    onError?: () => void;
  }

  let {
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
    onError,
  }: Props = $props();

  const { renderer, scene } = useThrelte();

  const worldCamera = new PerspectiveCamera(32, 2, 0.1, 80);
  const quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const initial = untrack(() => ({
    grid,
    rotation,
    rect: { ...worldRect },
  }));

  // The world buffer covers the embedded viewport only, so it is sized to the
  // world rect. The camera aspect is derived from that same rect, so buffer and
  // camera describe one shape; sizing the buffer to the full grid instead left
  // the two disagreeing and spread the wireframe thin across the cells.
  const worldTarget = new WebGLRenderTarget(
    initial.rect.w * CELL_WIDTH,
    initial.rect.h * CELL_HEIGHT,
    {
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: false,
      depthBuffer: true,
    },
  );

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
    setPointer: (u: number, v: number) => {
      glass?.setPointer(u, v);
    },
    setRotation: (value: number) => {
      rotationValue = value;
    },
    zoom: (direction: number) => {
      zoomTarget = Math.max(8, Math.min(23, zoomTarget + direction * 0.65));
      hasZoomed = true;
    },
    resetView: () => {
      zoomTarget = baseDistanceValue;
      rotationValue = 0;
      hasZoomed = false;
    },
    reflow: (cols: number, rows: number, rect: { x: number; y: number; w: number; h: number }) => {
      // The terminal buffer spans the whole grid; the world buffer covers only
      // the embedded viewport, matching the camera aspect set just below.
      worldTarget.setSize(rect.w * CELL_WIDTH, rect.h * CELL_HEIGHT);
      terminal.setSize(cols * CELL_WIDTH, rows * CELL_HEIGHT);
      worldCamera.aspect = (rect.w * CELL_WIDTH) / (rect.h * CELL_HEIGHT);
      worldCamera.updateProjectionMatrix();
      // Narrow viewports get a longer default distance so the scene still fits
      // across, and an explicit zoom is left alone once the user has chosen one.
      const baseDistance = rect.w * CELL_WIDTH < 500 ? 14.3 : 13.2;
      baseDistanceValue = baseDistance;
      if (!hasZoomed) zoomTarget = baseDistance;
    },
    setScan: (y: number) => {
      // Every world solid shares this uniform, so one write moves the lit band
      // across all of them at once.
      scanUniform.value = y;
    },
  };

  let rotationValue = $state(initial.rotation);
  let zoomTarget = $state(13.2);
  let baseDistanceValue = $state(13.2);
  let hasZoomed = $state(false);
  let groupSpin = $state(0);

  $effect(() => {
    onReady(view);
    installDebugHook("scene", {
      renderer,
      scene,
      worldTarget,
      terminal,
      worldCamera,
      quadCamera,
      composite: () => composite,
      glass: () => glass,
    });
  });

  // A lost WebGL context would otherwise leave a silent black screen. The
  // reference reports it so the app can show its reconnect panel; restore
  // reloads, which is also what the reference does.
  $effect(() => {
    const canvas = renderer.domElement;
    const lost = (event: Event): void => {
      event.preventDefault();
      onError?.();
    };
    const restored = (): void => location.reload();
    canvas.addEventListener("webglcontextlost", lost);
    canvas.addEventListener("webglcontextrestored", restored);
    return () => {
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
    };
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

  // The reference completes one revolution every 28 seconds, (Math.PI * 2) / 28.
  // Drifting from that rate changes how much of the orbit any observation window
  // covers, which makes side-by-side comparisons disagree on composition.
  const SPIN_RATE = (Math.PI * 2) / 28;

  // The reference eases the world reveal and the raster crossfade rather than
  // switching them, so a dialog opening or a raster toggle glides. The rates are
  // its own: 1 - exp(-delta * 12) for visibility, 1 - exp(-delta * 7) for mosaic.
  let easedVisibility = $state(0);
  let easedMosaic = $state(0);

  useTask((delta) => {
    // The scene spins beneath a fixed camera, matching how the reference
    // animates this view, so the auto-orbit advances the group rather than
    // the camera angle.
    if (auto && !reduced) groupSpin += delta * SPIN_RATE;
    if (worldGroup) worldGroup.rotation.y = groupSpin;

    // Reduced motion jumps straight to the target; the reference skips easing
    // there for the same reason.
    if (reduced) {
      easedVisibility = worldVisibility;
      easedMosaic = mosaic;
    } else {
      easedVisibility += (worldVisibility - easedVisibility) * (1 - Math.exp(-delta * 12));
      easedMosaic += (mosaic - easedMosaic) * (1 - Math.exp(-delta * 7));
    }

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
  });

  $effect(() => () => {
    worldTarget.dispose();
    terminal.dispose();
    // Scene owns the whole world graph, so it is the right place to release the
    // module-scoped tone materials that graph was drawn with.
    disposeToneMaterials();
  });
</script>

<WorldCamera {worldCamera} {mode} rotation={rotationValue} distance={zoomTarget} />
<T.Group bind:ref={worldGroup}>
  {#if mode === "cloud"}
    <CloudWorld {reduced} />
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
    visibility={easedVisibility}
    mosaic={easedMosaic}
    {scan}
    {intro}
  />
</T.Group>

<T.Group bind:ref={glassGroup} visible={false}>
  <GlassPass
    bind:this={glass}
    terminalTexture={terminal.texture}
    {palette}
    {reduced}
    {curvature}
    {glow}
    {gain}
    crt={crt ? 1 : 0}
    {boot}
  />
</T.Group>
