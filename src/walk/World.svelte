<script lang="ts">
  import { T, useTask, useThrelte } from "@threlte/core";
  import { N8AOPostPass } from "n8ao";
  import {
    BloomEffect,
    EffectComposer,
    EffectPass,
    NoiseEffect,
    RenderPass,
    SMAAEffect,
    ToneMappingEffect,
    ToneMappingMode,
    VignetteEffect,
    BlendFunction,
    BrightnessContrastEffect,
    HueSaturationEffect,
  } from "postprocessing";
  import { onMount, untrack } from "svelte";
  import { Euler, HalfFloatType, PerspectiveCamera, PMREMGenerator, Raycaster, Vector3, type Mesh, type WebGLRenderer } from "three";
  import type { Assets } from "./assets";
  import { bakeProbes, installProbes, probeUniforms, useProbeData } from "./probes";
  import { SanitizeEffect } from "./sanitize";
  import { buildStreet } from "./street";
  import type { Terminal } from "./layout";
  import type { Player } from "./player.svelte";

  interface Props {
    assets: Assets;
    player: Player;
    /** Whether the player has entered (pointer lock or touch). Input is ignored otherwise. */
    active: boolean;
    onFocus: (terminal: Terminal | null) => void;
  }
  let { assets: assetProp, player, active, onFocus }: Props = $props();
  // Assets are loaded once before this component mounts and never change.
  const assets = untrack(() => assetProp);

  const { renderer: raw, scene, size, renderStage, autoRender } = useThrelte();
  const renderer = raw as WebGLRenderer;

  const camera = new PerspectiveCamera(68, 1, 0.03, 120);
  camera.rotation.order = "YXZ";

  // Blue-hour sky over the rooftops; prefiltered, it is also the ambient light.
  // Turned so the last of the sunset glow sits at the far end of the lane.
  const skyTurn = new Euler(0, 0.6, 0);
  scene.background = assets.sky;
  scene.backgroundRotation.copy(skyTurn);
  scene.backgroundIntensity = 0.42;
  const pmrem = new PMREMGenerator(renderer);
  const envTarget = pmrem.fromEquirectangular(assets.skyHDR);
  scene.environment = envTarget.texture;
  scene.environmentRotation.copy(skyTurn);
  scene.environmentIntensity = 0.16;

  const lab = buildStreet(assets, scene);
  scene.add(lab.root);

  // Baked bounce light replaces the flat sky fill wherever it is available.
  installProbes(lab.root);
  if (assets.light) {
    try {
      useProbeData(assets.light);
      lab.fill.intensity = 0;
      probeUniforms.probeGain.value = 1;
    } catch (error) {
      console.warn(error);
    }
  }

  // ?bake renders the probes and leaves the result on window for the bake script.
  const baking = new URLSearchParams(location.search).has("bake");
  let paused = false;
  if (baking) {
    lab.fill.intensity = 0;
    let frames = 0;
    const start = () => {
      if (++frames < 20) return requestAnimationFrame(start);
      paused = true;
      bakeProbes(renderer, scene, lab.transient, 2, (done, total) => {
        (window as unknown as { __bakeProgress: string }).__bakeProgress = `${done}/${total}`;
      }).then((data) => {
        paused = false;
        (window as unknown as { __probeData: number[] }).__probeData = Array.from(data);
      });
    };
    requestAnimationFrame(start);
  }

  // Post: ambient occlusion, a restrained bloom, AgX tone mapping, SMAA,
  // a little vignette and film grain.
  const composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType });
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new EffectPass(camera, new SanitizeEffect()));
  const ao = new N8AOPostPass(scene, camera, 256, 256);
  ao.configuration.aoRadius = 0.9;
  ao.configuration.distanceFalloff = 0.35;
  ao.configuration.intensity = 2.2;
  ao.configuration.halfRes = true;
  ao.setQualityMode("Medium");
  composer.addPass(ao);
  const noise = new NoiseEffect({ blendFunction: BlendFunction.SOFT_LIGHT, premultiply: true });
  noise.blendMode.opacity.value = 0.18;
  composer.addPass(
    new EffectPass(
      camera,
      new BloomEffect({ intensity: 0.55, luminanceThreshold: 0.9, luminanceSmoothing: 0.2, mipmapBlur: true, radius: 0.72 }),
      new ToneMappingEffect({ mode: ToneMappingMode.AGX }),
      // A gentle grade: a touch more contrast and colour after AgX's flat roll-off.
      new BrightnessContrastEffect({ contrast: 0.12, brightness: 0.0 }),
      new HueSaturationEffect({ saturation: 0.14 }),
      new VignetteEffect({ darkness: 0.42, offset: 0.32 }),
      new SanitizeEffect("ClampBeforeGrain"),
      noise,
    ),
  );
  composer.addPass(new EffectPass(camera, new SMAAEffect()));

  $effect(() => {
    const { width, height } = $size;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(ratio);
    composer.setSize(width, height);
  });

  onMount(() => {
    autoRender.set(false);
    return () => {
      autoRender.set(true);
      scene.remove(lab.root);
      composer.dispose();
      envTarget.dispose();
      pmrem.dispose();
    };
  });

  const ray = new Raycaster();
  const forward = new Vector3();
  const targets = [...lab.screens.keys()];
  let focused: Terminal | null = null;

  useTask((delta) => {
    const dt = Math.min(delta, 0.05);
    if (active) player.update(dt);
    camera.position.set(player.x, player.y, player.z);
    camera.rotation.set(player.pitch, player.yaw, 0);
    camera.updateMatrixWorld();

    camera.getWorldDirection(forward);
    ray.set(camera.position, forward);
    ray.far = 2.6;
    const hit = active ? ray.intersectObjects(targets, false)[0] : undefined;
    const next = hit ? (lab.screens.get(hit.object as Mesh) ?? null) : null;
    if (next !== focused) {
      focused = next;
      onFocus(next);
    }
    lab.update(dt, player.x, player.z, focused);
  });

  // Adaptive resolution: if frames run long for a couple of seconds, render
  // fewer pixels; if there is headroom, claw some back.
  let ratio = Math.min(window.devicePixelRatio, 1.5);
  let spent = 0;
  let frames = 0;
  useTask(
    (delta) => {
      if (paused) return;
      composer.render(delta);
      spent += delta;
      frames++;
      if (spent < 2) return;
      const ms = (spent / frames) * 1000;
      spent = frames = 0;
      const next = ms > 24 ? Math.max(0.6, ratio - 0.15) : ms < 13 ? Math.min(window.devicePixelRatio, 1.5, ratio + 0.1) : ratio;
      if (next !== ratio) {
        ratio = next;
        renderer.setPixelRatio(ratio);
        composer.setSize($size.width, $size.height);
      }
    },
    { stage: renderStage, autoInvalidate: false },
  );
</script>

<T is={camera} makeDefault />
