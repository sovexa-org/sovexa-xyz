<script lang="ts">
  import { T, useTask, useThrelte } from "@threlte/core";
  import { onMount, untrack } from "svelte";
  import { CanvasTexture, OrthographicCamera, Vector2 } from "three";
  import type { WebGPURenderer } from "three/webgpu";
  import { createGlassMaterial } from "./crt-shaders.svelte";
  import { clearDebugHook, installDebugHook } from "./debug-hooks.svelte";
  import type { StageProps } from "./scene-view.svelte";

  let { grid, screen, onReady, onError, onBackendReady }: StageProps = $props();
  const { renderer: rawRenderer, scene } = useThrelte();
  const renderer = rawRenderer as unknown as WebGPURenderer;
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const size = new Vector2();
  let dirty = true;

  // A grid has a fixed canvas size. Swap only its texture when the grid changes.
  const texture = $derived.by(() => {
    const source = new CanvasTexture(grid.canvas);
    source.flipY = false;
    return source;
  });
  const glass = createGlassMaterial(untrack(() => texture));

  $effect(() => {
    const current = texture;
    glass.uTerminal.value = current;
    return () => current.dispose();
  });

  $effect(() => {
    void grid.paintCount;
    texture.needsUpdate = true;
    dirty = true;
  });

  $effect(() => {
    const palette = screen.palette;
    glass.uPhosphor.value.set(...palette.rgb);
    glass.uBleed.value.set(...palette.bleed);
    glass.uHaze.value.set(...palette.haze);
    glass.uCurvature.value = screen.lens;
    glass.uGlow.value = screen.glow;
    glass.uGain.value = screen.gain;
    glass.uCRT.value = screen.crt ? 1 : 0;
    glass.uBoot.value = screen.boot;
    dirty = true;
  });

  $effect(() => {
    glass.uPointer.value.set(screen.pointerX, screen.pointerY);
    glass.uTime.value = screen.crtTime;
    dirty = true;
  });

  // Threlte owns the drawing buffer. A resize needs a fresh frame even if
  // the character cells have not changed and reduced motion is enabled.
  useTask(() => {
    if (!renderer.initialized) return;
    renderer.getDrawingBufferSize(size);
    if (!size.x || !size.y || (!dirty && size.equals(glass.uResolution.value))) return;
    glass.uResolution.value.copy(size);
    renderer.render(scene, camera);
    dirty = false;
  });

  onMount(() => {
    let active = true;
    const canvas = renderer.domElement;
    renderer.setClearColor(0x000000, 1);
    const fail = (reason: string) => {
      if (!active) return;
      active = false;
      onError(reason);
    };
    renderer.onDeviceLost = (info) => fail(`${info.api} device lost: ${info.message}`);
    renderer.onError = (err: unknown) => {
      const info = err as { api?: string; type?: string; message?: string };
      fail(typeof err === "string" ? err : `${info.api ?? "GPU"} ${info.type ?? "error"}: ${info.message ?? "Unknown error"}`);
    };
    const lost = (event: Event) => {
      event.preventDefault();
      fail("WebGL2 context lost");
    };
    canvas.addEventListener("webglcontextlost", lost);
    void renderer.init().then(() => {
      if (!active) return;
      const gpu = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend;
      onBackendReady(gpu ? "webgpu" : "webgl2");
      onReady(canvas);
      dirty = true;
    }).catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));

    installDebugHook("scene", { renderer, scene, camera, glass });
    return () => {
      active = false;
      canvas.removeEventListener("webglcontextlost", lost);
      clearDebugHook("scene");
    };
  });
</script>

<T.Mesh frustumCulled={false}>
  <T.PlaneGeometry args={[2, 2]} />
  <T is={glass.material} attach="material" />
</T.Mesh>
