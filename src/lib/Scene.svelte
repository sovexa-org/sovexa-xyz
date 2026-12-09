<script lang="ts">
  import { T, useTask, useThrelte } from "@threlte/core";
  import { onDestroy, untrack } from "svelte";
  import {
    LinearFilter,
    LinearMipmapLinearFilter,
    OrthographicCamera,
    PerspectiveCamera,
    RenderTarget,
    type Group,
  } from "three";
  import type { WebGPURenderer } from "three/webgpu";
  import GlassPass from "./passes/GlassPass.svelte";
  import TerminalComposite from "./passes/TerminalComposite.svelte";
  import ControlFlow from "./world/ControlFlow.svelte";
  import WorldCamera from "./world/WorldCamera.svelte";
  import { WORLD_GRAPHS } from "./world/control-flow-graph";
  import { scanUniform, disposeToneMaterials } from "./world/tone-shader.svelte";
  import {
    baseDistanceForRect,
    clampZoomDistance,
    SPIN_RATE,
    stepEase,
    WORLD_CAMERA_SPEC,
  } from "./world/stage-math";
  import { CELL_HEIGHT, CELL_WIDTH } from "./glyphs.svelte";
  import type { StageProps, SceneView } from "./scene-view.svelte";
  import type { GraphicsBackendId } from "./gpu/capabilities";
  import { clearDebugHook, installDebugHook } from "./debug-hooks.svelte";

  interface Props extends StageProps {
    onBackendReady?: (backend: GraphicsBackendId) => void;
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
    worldRect,
    onReady,
    onError,
    onBackendReady,
  }: Props = $props();

  const { renderer: rawRenderer, scene } = useThrelte();
  const renderer = rawRenderer as unknown as WebGPURenderer;

  const worldCamera = new PerspectiveCamera(
    WORLD_CAMERA_SPEC.fov,
    2,
    WORLD_CAMERA_SPEC.near,
    WORLD_CAMERA_SPEC.far,
  );
  const quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const initial = untrack(() => ({
    grid,
    rect: { ...worldRect },
  }));

  const worldTarget = new RenderTarget(
    initial.rect.w * CELL_WIDTH,
    initial.rect.h * CELL_HEIGHT,
    {
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: false,
      depthBuffer: true,
    },
  );

  const terminal = new RenderTarget(
    initial.grid.cols * CELL_WIDTH,
    initial.grid.rows * CELL_HEIGHT,
    {
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
      depthBuffer: false,
    },
  );

  let worldGroup = $state<Group>();
  let compositeGroup = $state<Group>();
  let glassGroup = $state<Group>();

  let composite = $state<ReturnType<typeof TerminalComposite> | null>(null);
  let glass = $state<ReturnType<typeof GlassPass> | null>(null);

  $effect(() => {
    worldCamera.aspect = (worldRect.w * CELL_WIDTH) / (worldRect.h * CELL_HEIGHT);
    worldCamera.updateProjectionMatrix();
  });

  let zoomTarget = $state(13.2);
  let baseDistanceValue = $state(13.2);
  let hasZoomed = $state(false);
  let groupSpin = 0;

  /** Public handle the runtime calls into. */
  const view: SceneView = {
    setPointer: (u: number, v: number) => {
      glass?.setPointer(u, v);
    },
    zoom: (direction: number) => {
      zoomTarget = clampZoomDistance(zoomTarget + direction * WORLD_CAMERA_SPEC.zoomStep);
      hasZoomed = true;
    },
    zoomPercent: () => Math.round((baseDistanceValue / zoomTarget) * 100),
    resetView: () => {
      zoomTarget = baseDistanceValue;
      hasZoomed = false;
    },
    reflow: (cols: number, rows: number, rect: { x: number; y: number; w: number; h: number }) => {
      worldTarget.setSize(rect.w * CELL_WIDTH, rect.h * CELL_HEIGHT);
      terminal.setSize(cols * CELL_WIDTH, rows * CELL_HEIGHT);
      worldCamera.aspect = (rect.w * CELL_WIDTH) / (rect.h * CELL_HEIGHT);
      worldCamera.updateProjectionMatrix();
      const baseDistance = baseDistanceForRect(rect.w);
      baseDistanceValue = baseDistance;
      if (!hasZoomed) zoomTarget = baseDistance;
    },
    setScan: (y: number) => {
      scanUniform.value = y;
    },
  };

  $effect(() => {
    let active = true;
    const canvas = renderer.domElement;

    renderer.setClearColor(0x000000, 1);
    onReady(view, canvas);

    renderer.onDeviceLost = (info) => {
      if (!active) return;
      onError?.(`${info.api} device lost: ${info.message}`);
    };
    renderer.onError = (err: unknown) => {
      if (!active) return;
      if (typeof err === "string") {
        onError?.(err);
      } else {
        const info = err as { api?: string; type?: string; message?: string };
        onError?.(`${info.api ?? "GPU"} ${info.type ?? "Error"}: ${info.message ?? "Unknown error"}`);
      }
    };

    const lost = (event: Event): void => {
      event.preventDefault();
      if (!active) return;
      onError?.("WebGL2 context lost");
    };
    const restored = (): void => location.reload();
    canvas.addEventListener("webglcontextlost", lost);
    canvas.addEventListener("webglcontextrestored", restored);

    void renderer
      .init()
      .then(() => {
        if (!active) return;
        const resolvedBackend: GraphicsBackendId = (
          renderer.backend as { isWebGPUBackend?: boolean }
        ).isWebGPUBackend
          ? "webgpu"
          : "webgl2";
        onBackendReady?.(resolvedBackend);
      })
      .catch((error: unknown) => {
        if (!active) return;
        onError?.(error instanceof Error ? error.message : String(error));
      });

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

    return () => {
      active = false;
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

  let easedVisibility = $state(0);
  let easedMosaic = $state(0);

  useTask((delta) => {
    if (!renderer.initialized) return;

    if (auto && !reduced) groupSpin += delta * SPIN_RATE;
    if (worldGroup) worldGroup.rotation.y = groupSpin;

    easedVisibility = stepEase(easedVisibility, worldVisibility, 12, delta, reduced);
    easedMosaic = stepEase(easedMosaic, mosaic, 7, delta, reduced);

    if (easedVisibility > 0.001) {
      only("world");
      renderer.setRenderTarget(worldTarget);
      renderer.clear();
      renderer.render(scene, worldCamera);
    }

    only("composite");
    renderer.setRenderTarget(terminal);
    renderer.clear();
    renderer.render(scene, quadCamera);

    only("glass");
    renderer.setRenderTarget(null);
    renderer.render(scene, quadCamera);
  });

  onDestroy(() => {
    clearDebugHook("scene");
    worldTarget.dispose();
    terminal.dispose();
    disposeToneMaterials();
  });
</script>

<WorldCamera {worldCamera} {mode} {rotation} distance={zoomTarget} {reduced} />
<T.Group bind:ref={worldGroup}>
  <ControlFlow variant={WORLD_GRAPHS[mode]} {reduced} />
</T.Group>

<T.Group bind:ref={compositeGroup} visible={false}>
  <TerminalComposite
    bind:this={composite}
    {grid}
    worldTexture={worldTarget.texture}
    {worldRect}
    visibility={easedVisibility}
    mosaic={easedMosaic}
    {scan}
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
