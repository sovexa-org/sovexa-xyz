<script lang="ts">
  import { T, useTask, useThrelte } from "@threlte/core";
  import { N8AOPostPass } from "n8ao";
  import {
    BloomEffect,
    EffectComposer,
    EffectPass,
    RenderPass,
  } from "postprocessing";
  import { onMount, untrack } from "svelte";
  import { CubeCamera, Euler, FogExp2, HalfFloatType, PerspectiveCamera, PMREMGenerator, Raycaster, Vector3, WebGLCubeRenderTarget, type DataTexture, type Mesh, type Texture, type WebGLRenderer } from "three";
  import type { Assets } from "./assets";
  import { installProbes, probeUniforms, useProbeData } from "./probes";
  import { FilmEffect } from "./film";
  import { HaloEffect, MotionBlurEffect } from "./lens";
  import { MistEffect } from "./mist";
  import { ContactShadowEffect } from "./contact";
  import { cloudSky } from "./sky";
  import { citySkyline } from "./skyline";
  import { junctions } from "./junction";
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

  // Rain haze: distant lamps and signs soften into the blue-hour air.
  scene.fog = new FogExp2("#1c2331", 0.016);

  const lab = buildStreet(assets, scene);
  scene.add(lab.root);

  // A low rain-cloud deck lit from below by the city, over the HDR sky.
  const sky = cloudSky();
  // Distant blocks, rooftop signs and aviation lights beyond the street ends.
  const skyline = citySkyline();
  // Cross streets past both ends of the lane, with signals and traffic.
  const junction = junctions();
  if (!new URLSearchParams(location.search).has("bake")) scene.add(sky.mesh, skyline.group, junction.group);
  let skyClock = 0;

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

  // ?bake path-traces the probes and leaves the result on window for the bake
  // script. The tracer is loaded only here, so it never ships to visitors.
  const baking = new URLSearchParams(location.search).has("bake");
  let paused = false;
  if (baking) {
    lab.fill.intensity = 0;
    let frames = 0;
    const start = async () => {
      if (++frames < 10) return void requestAnimationFrame(start);
      paused = true;
      const { pathBake } = await import("./pathbake");
      const data = await pathBake(lab.root, {
        rays: 256,
        bounces: 3,
        sky: { texture: assets.skyHDR as DataTexture, turn: skyTurn.y, scale: 0.2 },
        skip: lab.transient,
        onProgress: (done, total) => {
          (window as unknown as { __bakeProgress: string }).__bakeProgress = `${done}/${total}`;
        },
      });
      paused = false;
      (window as unknown as { __probeData: number[] }).__probeData = Array.from(data);
    };
    requestAnimationFrame(start);
  }

  // Reflections of the street itself: once everything is on the GPU, render
  // the lit lane into cube maps at three points along it and prefilter them.
  // Glass, metal and wet paint then mirror the signs and lamps around them
  // rather than an empty sky. The nearest capture follows the player.
  const captures: { z: number; texture: Texture }[] = [];
  function captureStreet(): void {
    const cube = new WebGLCubeRenderTarget(256, { type: HalfFloatType });
    const eye = new CubeCamera(0.05, 120, cube);
    scene.add(eye);
    const hidden = [...lab.transient, ...junction.transient];
    const shown = hidden.map((o) => o.visible);
    hidden.forEach((o) => (o.visible = false));
    const autoClear = renderer.autoClear;
    renderer.autoClear = true;
    for (const z of [2, -16, -34]) {
      eye.position.set(0, 1.7, z);
      eye.update(renderer, scene);
      captures.push({ z, texture: pmrem.fromCubemap(cube.texture).texture });
    }
    renderer.autoClear = autoClear;
    hidden.forEach((o, i) => (o.visible = shown[i]));
    scene.remove(eye);
    cube.dispose();
    scene.environmentRotation.set(0, 0, 0);
    scene.environmentIntensity = 0.85;
  }
  if (!baking) {
    let frames = 0;
    const start = () => {
      if (++frames < 8) return requestAnimationFrame(start);
      captureStreet();
    };
    requestAnimationFrame(start);
  }

  // Post: ambient occlusion, a restrained bloom, AgX tone mapping, SMAA,
  // a little vignette and film grain.
  const composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType, multisampling: 4 });
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new EffectPass(camera, new SanitizeEffect()));
  const ao = new N8AOPostPass(scene, camera, 256, 256);
  ao.configuration.aoRadius = 0.9;
  ao.configuration.distanceFalloff = 0.35;
  ao.configuration.intensity = 2.2;
  ao.configuration.halfRes = true;
  // Auto-detect would re-render the scene twice more each frame (rain, glass)
  // and refresh every shadow map again; AO through glass is an acceptable miss.
  ao.autoDetectTransparency = false;
  ao.configuration.transparencyAware = false;
  ao.setQualityMode("Medium");
  composer.addPass(ao);
  // Shutter smear and lens fringing first, in a pass of their own: they
  // resample the input image, which would drop any effect merged before them.
  composer.addPass(new EffectPass(camera, new MotionBlurEffect(camera)));
  // Then the wet air: drifting mist banks and the glow around each lamp.
  composer.addPass(new EffectPass(camera, new ContactShadowEffect(camera), new MistEffect(camera, lab.halos), new HaloEffect(camera, lab.halos)));
  composer.addPass(
    new EffectPass(
      camera,
      new BloomEffect({ intensity: 0.7, luminanceThreshold: 0.8, luminanceSmoothing: 0.2, mipmapBlur: true, radius: 0.72 }),
      // Tone curve, grade, lens and grain, after tokyo-platform's film pass.
      new FilmEffect({ exposure: 1.15, saturation: 1.05 }),
    ),
  );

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
      sky.dispose();
      scene.remove(skyline.group, junction.group);
      skyline.dispose();
      envTarget.dispose();
      for (const c of captures) c.texture.dispose();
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
    camera.position.set(player.eyeX, player.eyeY, player.eyeZ);
    camera.rotation.set(player.viewPitch, player.viewYaw, player.roll);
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
    skyClock += dt;
    sky.update(skyClock);
    skyline.update(skyClock);
    junction.tick(skyClock, dt);
    if (captures.length) {
      let best = captures[0];
      for (const c of captures) if (Math.abs(c.z - player.z) < Math.abs(best.z - player.z)) best = c;
      scene.environment = best.texture;
    }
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
