<script lang="ts">
  import { T, useTask, useThrelte } from "@threlte/core";
  import { N8AOPostPass } from "n8ao";
  import {
    BloomEffect,
    EffectComposer,
    EffectPass,
    RenderPass,
    SMAAEffect,
    SMAAPreset,
  } from "postprocessing";
  import { onMount, untrack } from "svelte";
  import { CubeCamera, FogExp2, HalfFloatType, PerspectiveCamera, PMREMGenerator, Raycaster, Vector3, WebGLCubeRenderTarget, WebGLRenderTarget, type Mesh, type Object3D, type Texture, type WebGLRenderer } from "three";
  import type { Assets } from "./assets";
  import { installProbes, probeUniforms, useProbeTexture } from "./probes";
  import { PathTracer } from "./gpt";
  import { galleryDetail } from "./gallery";
  import { FilmEffect } from "./film";
  import { HaloEffect, MotionBlurEffect } from "./lens";
  import { MistEffect } from "./mist";
  import { ContactShadowEffect } from "./contact";
  import { cloudSky } from "./sky";
  import { citySkyline } from "./skyline";
  import { junctions } from "./junction";
  import { lanePeople } from "./pedestrians";
  import { SanitizeEffect } from "./sanitize";
  import { buildStreet } from "./street";
  import { rainControl } from "./rain";
  import { setDripLights } from "./drips";
  import { reflectionControl } from "./reflector";
  import { DetailCull, LightBudget } from "./budget";
  import { giEnabled, safeLevel, watchContext } from "./safe";
  import { detectTier, gpuName, GpuTimer, pinnedTier, QualityMonitor, tierSettings, type Tier } from "./quality";
  import type { Terminal } from "./layout";
  import type { Player } from "./player.svelte";

  interface Props {
    assets: Assets;
    player: Player;
    /** Whether the player has entered (pointer lock or touch). Input is ignored otherwise. */
    active: boolean;
    intensity: number;
    onFocus: (terminal: Terminal | null) => void;
    /** Called once the scene's shaders are compiled and it can be shown. */
    onReady?: () => void;
  }
  let { assets: assetProp, player, active, intensity, onFocus, onReady }: Props = $props();
  // Assets are loaded once before this component mounts and never change.
  const assets = untrack(() => assetProp);

  const { renderer: raw, scene, size, renderStage } = useThrelte();
  const renderer = raw as WebGLRenderer;
  // What the page is doing, for the log if the driver loses the context
  // (safe.ts reloads one step safer then).
  let stage = "start-up";
  watchContext(renderer.domElement, () => stage);
  if (safeLevel > 0) console.info(`walk: safe level ${safeLevel}`);

  const camera = new PerspectiveCamera(68, 1, 0.03, 120);
  /** Vertical FOV for an aspect: 68° on landscape screens, widened on portrait
   * phones so the lane is not a tunnel (horizontal FOV at least 58°), narrowed
   * on ultrawide ones so near walls do not stretch (horizontal FOV at most 104°). */
  const fitFov = (aspect: number) => {
    const half = Math.atan(Math.tan((68 / 360) * Math.PI) * aspect);
    const clamped = Math.min(Math.max(half, (58 / 360) * Math.PI), (104 / 360) * Math.PI);
    return (360 / Math.PI) * Math.atan(Math.tan(clamped) / aspect);
  };
  camera.rotation.order = "YXZ";

  // The night sky (sky.ts): a rain-cloud deck lit from below by the city.
  // Its dome is the visible backdrop (it covers every pixel, so the scene
  // needs no background texture). Rendered once into a cube map and
  // prefiltered, the same sky is the ambient light and reflections until the
  // street captures land; rendered to an equirect, it is the GI tracer's sky.
  const sky = cloudSky();
  // The sky's ambient weight relative to the dome's own radiance. Chosen so
  // the fill keeps the luminance the former dusk HDR gave (0.16 and 0.2
  // times that map), so exposure and the bounce light's balance are unchanged
  // (checked with a full offline bake: mean probe radiance within 1%).
  const SKY_ENV = 14;
  const SKY_BAKE = 17.5;
  const pmrem = new PMREMGenerator(renderer);
  const skyCube = sky.renderCube(renderer);
  const envTarget = pmrem.fromCubemap(skyCube.texture);
  skyCube.dispose();
  scene.environment = envTarget.texture;
  scene.environmentIntensity = SKY_ENV;

  // Rain haze: distant lamps and signs soften into the blue-hour air.
  scene.fog = new FogExp2("#141a25", 0.011);

  const lab = buildStreet(assets, scene);
  scene.add(lab.root);

  // Distant blocks, rooftop signs and aviation lights beyond the street ends.
  const skyline = citySkyline();
  // Cross streets past both ends of the lane, with signals and traffic.
  const junction = junctions();
  // A few people under umbrellas running errands along the lane.
  const people = lanePeople();
  scene.add(sky.mesh, skyline.group, junction.group, people.group);
  let skyClock = 0;

  // Bounce light, path-traced into the probes with WebGPU over the first
  // seconds (gpt.ts), replaces the flat sky fill wherever it can run; a
  // browser without WebGPU (or without an adapter) keeps the fill. The
  // tracer reads the scene and its lights now, as designed, before the light
  // and detail budgets below change them.
  installProbes(lab.root);
  const gi = giEnabled && PathTracer.available()
    ? new PathTracer(renderer, lab.root, { skip: lab.transient, sky: { texture: sky.renderEquirect(renderer), turn: 0, scale: SKY_BAKE } })
    : null;
  if (gi) {
    // Kept for a tracer that cannot run (then the flat fill returns).
    const fill = lab.fill.intensity;
    lab.fill.intensity = 0;
    // A little under unity: the traced light is the only ambient, and the
    // lane should fall to near black away from its lamps and signs.
    probeUniforms.probeGain.value = 0.75;
    void gi.firstLight.then((ok) => {
      if (ok) useProbeTexture(gi.atlas);
      else {
        lab.fill.intensity = fill;
        probeUniforms.probeGain.value = 1;
      }
    });
  }

  // Only the camera changes between views. Traverse the street once for a
  // main/reflection pair or the six faces of a single environment capture.
  function renderViews(draw: () => void): void {
    const auto = scene.matrixWorldAutoUpdate;
    if (auto) scene.updateMatrixWorld();
    scene.matrixWorldAutoUpdate = false;
    try {
      draw();
    } finally {
      scene.matrixWorldAutoUpdate = auto;
    }
  }

  // Reflections of the street itself: once everything is on the GPU, render
  // the lit lane into cube maps at three points along it and prefilter them.
  // Glass, metal and wet paint then mirror the signs and lamps around them
  // rather than an empty sky. The nearest capture follows the player.
  // One capture (six faces) per frame, so the start does not stall; they are
  // published together once all three are done.
  const captures: { z: number; texture: Texture }[] = [];
  let disposed = false;
  const contextLost = () => renderer.getContext().isContextLost();
  function captureStreet(): void {
    const cube = new WebGLCubeRenderTarget(256, { type: HalfFloatType });
    const eye = new CubeCamera(0.05, 120, cube);
    const hidden = [...lab.transient, ...junction.transient, ...people.transient];
    const done: { z: number; texture: Texture }[] = [];
    const spots = [2, -16, -34];
    const next = () => {
      if (disposed) {
        cube.dispose();
        for (const c of done) c.texture.dispose();
        return;
      }
      const z = spots[done.length];
      scene.add(eye);
      const shown = hidden.map((o) => o.visible);
      hidden.forEach((o) => (o.visible = false));
      const autoClear = renderer.autoClear;
      renderer.autoClear = true;
      eye.position.set(0, 1.7, z);
      try {
        renderViews(() => eye.update(renderer, scene));
        done.push({ z, texture: pmrem.fromCubemap(cube.texture).texture });
      } finally {
        renderer.autoClear = autoClear;
        hidden.forEach((o, i) => (o.visible = shown[i]));
        scene.remove(eye);
      }
      if (done.length < spots.length) return void requestAnimationFrame(next);
      cube.dispose();
      // A retake (once the light has converged) swaps the set in place. The
      // map and its intensity change together: the sky map is weighted for
      // SKY_ENV, a capture for 0.7, and one frame with the capture's weight on
      // the sky map renders the whole lane wrongly lit.
      const old = captures.splice(0, captures.length, ...done);
      let best = done[0];
      for (const c of done) if (Math.abs(c.z - player.z) < Math.abs(best.z - player.z)) best = c;
      scene.environment = best.texture;
      for (const c of old) c.texture.dispose();
      scene.environmentRotation.set(0, 0, 0);
      scene.environmentIntensity = 0.7;
    };
    next();
  }
  function startCaptures(): void {
    let frames = 0;
    const start = () => {
      if (disposed) return;
      if (++frames < 8) return void requestAnimationFrame(start);
      captureStreet();
    };
    requestAnimationFrame(start);
  }

  // ---- quality ---------------------------------------------------------------
  // High is the scene as designed.
  const pinned = pinnedTier();
  let tier: Tier = pinned ?? (safeLevel >= 2 ? "low" : detectTier(renderer));
  let settings = tierSettings(tier);
  const reflection = lab.transient.map(reflectionControl).find((c) => c !== undefined);
  const rain = lab.transient.map(rainControl).find((c) => c !== undefined);
  console.info(`walk: quality ${tier}${pinned ? " (pinned)" : ""}`, gpuName(renderer));

  // Post: ambient occlusion, a restrained bloom, AgX tone mapping, a little
  // vignette and film grain, and SMAA on the tiers without MSAA.
  const composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType, multisampling: settings.msaa });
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
  const contact = new ContactShadowEffect(camera);
  const mist = new MistEffect(camera, lab.halos);
  const normalDensity = mist.density;
  $effect(() => {
    lab.setWeather(intensity);
    mist.density = normalDensity * intensity;
  });
  const halo = new HaloEffect(camera, lab.halos);
  // Left out at safe level 2 (safe.ts): the driver lost the context with them.
  if (safeLevel < 2) composer.addPass(new EffectPass(camera, contact, mist, halo));
  const filmPass = new EffectPass(
    camera,
    // Restrained, as tokyo-platform's ~0.1 weight: only HDR sources bloom.
    new BloomEffect({ intensity: 0.22, luminanceThreshold: 1.0, luminanceSmoothing: 0.25, mipmapBlur: true, radius: 0.6 }),
    // Tone curve, grade, lens and grain, after tokyo-platform's film pass.
    new FilmEffect({ exposure: 1.0, saturation: 0.88 }),
  );
  composer.addPass(filmPass);
  // Anti-aliasing for the tiers without MSAA, on the tone-mapped image (the
  // low preset's edge threshold sits above the grain). Off, the film pass
  // draws to the screen itself.
  const smaaPass = new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.LOW }));
  composer.addPass(smaaPass);

  // Light and detail budgets (budget.ts): area lights and fills, small
  // meshes far away, and what the floor reflection bothers to mirror.
  const lights = new LightBudget(lab.root);
  const look = new Vector3();
  const detail = new DetailCull(lab.root, lab.transient, 1);

  /** Set every knob for a tier. Uniforms, instance counts and visibility,
   * apart from MSAA and the reflection size, which reallocate their targets,
   * SMAA, and the light budget (see the monitor below). */
  function applyTier(next: Tier): void {
    tier = next;
    settings = tierSettings(next);
    composer.multisampling = settings.msaa;
    reflection?.setResolution(settings.reflection);
    reflection?.setInterval(settings.reflectionEvery);
    // Rain, splashes, drips and steam: only faint glints in the blurred road.
    const particles = settings.reflectParticles ? [] : lab.transient;
    reflection?.hideInReflection(settings.reflectMinRadius > 0 ? [...particles, ...detail.smallerThan(settings.reflectMinRadius)] : particles);
    rain?.setCounts(settings.rain, settings.splashes);
    rain?.setMaxLights(settings.rainLights);
    rain?.setPixelFloor(settings.rainPixelFloor);
    for (const o of lab.transient) setDripLights(o, settings.rainLights);
    mist.steps = settings.mistSteps;
    mist.octaves = settings.mistOctaves;
    contact.taps = settings.contactTaps;
    halo.starTaps = settings.starTaps;
    halo.maxHalos = settings.halos;
    ao.enabled = settings.ao;
    junction.setLightBudget(settings.junctionLights, settings.junctionRange);
    galleryDetail.value = settings.galleryDetail ? 1 : 0;
    lights.configure(settings.rectLights, settings.rectStandIns, settings.minorLights);
    lights.update(camera.position, camera.getWorldDirection(look));
    detail.configure(settings.detailRadius, settings.detailFar);
    smaaPass.enabled = settings.smaa;
    smaaPass.renderToScreen = settings.smaa;
    filmPass.renderToScreen = !settings.smaa;
  }
  applyTier(tier);
  const monitor = new QualityMonitor(tier, pinned !== null, (next, from) => {
    // A lost context cannot compile; the page reloads or stays stopped.
    if (contextLost()) return;
    console.info(`walk: quality ${from} -> ${next}`);
    // The light budget changes how many lights the lit materials are built
    // for. Compile the new tier's programs in the background with its lights
    // set, keep drawing the old tier meanwhile, then switch.
    const lit = tierSettings(next);
    lights.configure(lit.rectLights, lit.rectStandIns, lit.minorLights);
    lights.update(camera.position, camera.getWorldDirection(look));
    const compiled = warm(scene);
    lights.configure(settings.rectLights, settings.rectStandIns, settings.minorLights);
    lights.update(camera.position, camera.getWorldDirection(look));
    void compiled
      .catch((error: unknown) => console.warn(error))
      .finally(() => {
        if (disposed || contextLost() || monitor.tier !== next) return;
        applyTier(next);
        const clamped = Math.min(settings.ratioMax, Math.max(settings.ratioMin, ratio));
        if (clamped !== ratio) {
          ratio = clamped;
          renderer.setPixelRatio(ratio);
          composer.setSize($size.width, $size.height);
        }
      });
  });
  const gpuTimer = new GpuTimer(renderer);

  // Compile every program the scene needs before the first frame, in
  // parallel where the browser can (KHR_parallel_shader_compile), instead of
  // one by one inside the first render.
  // A program depends on what it draws into: the scene is only ever drawn
  // into render targets (the composer's buffers, the reflection, the
  // captures), which take linear colour, so compile with one bound. With
  // none bound (the canvas, sRGB) every program compiled here went unused
  // and the first frame compiled them all again.
  async function warm(object: Object3D): Promise<void> {
    const bound = renderer.getRenderTarget();
    const target = new WebGLRenderTarget(1, 1);
    const first = renderer.info.programs?.length ?? 0;
    renderer.setRenderTarget(target);
    let compiled;
    try {
      compiled = renderer.compileAsync(object, camera, scene);
    } finally {
      renderer.setRenderTarget(bound);
      target.dispose();
    }
    // Three defers link diagnostics and uniform discovery until first use.
    // Resolve only this batch's new programs, yielding between expensive links.
    const programs = renderer.info.programs?.slice(first) ?? [];
    await compiled;
    let start = performance.now();
    for (const program of programs) {
      if (disposed || contextLost()) return;
      if (!program.program) continue;
      program.getUniforms();
      if (performance.now() - start > 6) {
        await new Promise(requestAnimationFrame);
        start = performance.now();
      }
    }
  }
  let warming = true;
  {
    // The street shows once its programs are compiled and the light tracer
    // has given every probe a first ray (which it does meanwhile), or after a
    // few seconds at most.
    stage = gi ? "shader compile and light transport" : "shader compile";
    const firstLight = gi ? Promise.race([gi.firstLight, new Promise((r) => setTimeout(r, 5000))]) : null;
    // Even after its fence signals, getBufferSubData waits behind commands
    // already queued on WebGL. Finish that copy before queuing shader links.
    const skyRead = gi?.skyRead ?? Promise.resolve();
    skyRead.then(() => {
      if (!disposed && !contextLost()) return warm(scene);
    })
      .catch((error: unknown) => console.warn(error))
      .then(() => firstLight)
      .finally(() => {
        if (disposed) return;
        warming = false;
        stage = gi && !gi.converged ? "light transport" : "walking";
        startCaptures();
        onReady?.();
      });
    // The people's model arrives after that compile, and their bodies (skin,
    // clothes, hair, eyes...) would otherwise compile in the frame the first
    // of them fades in. Compile them as soon as it loads. compile() walks
    // hidden objects too, so the bodies need not be shown for it.
    void Promise.all([skyRead, people.group.userData.ready as Promise<void>]).then(() => {
      if (!disposed && !contextLost()) warm(people.group).catch((error: unknown) => console.warn(error));
    });
  }

  let previewElapsed = 0;
  let frameDelta = 0;
  let refresh = true;
  $effect(() => {
    // Never leave a resized drawing buffer blank or delay a menu change.
    void intensity;
    void active;
    refresh = true;
  });
  $effect(() => {
    const { width, height } = $size;
    refresh = true;
    camera.aspect = width / height;
    camera.fov = fitFov(camera.aspect);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(ratio);
    composer.setSize(width, height);
  });

  onMount(() => {
    return () => {
      disposed = true;
      gpuTimer.dispose();
      scene.remove(lab.root);
      composer.dispose();
      sky.dispose();
      scene.remove(skyline.group, junction.group, people.group);
      skyline.dispose();
      envTarget.dispose();
      gi?.dispose();
      for (const c of captures) c.texture.dispose();
      pmrem.dispose();
    };
  });

  const ray = new Raycaster();
  const forward = new Vector3();
  const targets = [...lab.screens.keys()];
  let focused: Terminal | null = null;

  useTask((delta) => {
    // The blurred menu preview needs neither full-rate simulation nor post.
    // Keep the tracer running in the render stage even on skipped frames.
    previewElapsed += delta;
    if (!active && !refresh && previewElapsed < 1 / 15 - 0.001) {
      frameDelta = 0;
      return;
    }
    frameDelta = active ? delta : previewElapsed;
    previewElapsed = 0;
    refresh = false;
    const dt = Math.min(frameDelta, active ? 0.05 : 0.1);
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
    lights.update(camera.position, forward);
    detail.update(camera.position);
    skyClock += dt;
    sky.update(skyClock);
    skyline.update(skyClock);
    junction.tick(skyClock, dt, camera.position);
    people.tick(skyClock, dt, player.x, player.z);
    if (captures.length) {
      let best = captures[0];
      for (const c of captures) if (Math.abs(c.z - player.z) < Math.abs(best.z - player.z)) best = c;
      if (scene.environment !== best.texture) scene.environment = best.texture;
    }
  });

  // Adaptive resolution: if frames run long for a couple of seconds, render
  // fewer pixels; if there is headroom, claw some back, within the tier's
  // bounds. With vsync a frame never reports under ~16 ms, so where the GPU
  // can be timed, a GPU frame well under budget also counts as headroom.
  // When the resolution has nothing left to give, the monitor drops a tier.
  let ratio = settings.ratioStart;
  let spent = 0;
  let frames = 0;
  let gpuSpent = 0;
  let gpuFrames = 0;
  let steady = 0;
  let ceiling = Number.POSITIVE_INFINITY;
  function drawStreet(): void {
    reflection?.tick(frameDelta);
    composer.render(frameDelta);
  }
  useTask(
    (delta) => {
      // Light transport first, outside the frame's GPU timing: step() only
      // queues WebGPU work on a device of its own (never waiting on it) and
      // uploads a finished readback of the atlas. It has its own budget and
      // stops once converged. Its result goes into the street captures, so
      // they are taken again then. The GPU it shares still slows this
      // frame's wall time (delta), so the resolution scaler and the tier
      // monitor below sit out until it has converged: otherwise the tracer's
      // frames read as a slow GPU and the lane stays at the lowest pixel
      // ratio (a soft, washed-out frame), with no GPU timer to bring it back.
      // After a lost context nothing draws or compiles: every call would
      // fail, and the monitor would read the stalled frames as a slow GPU.
      if (contextLost()) return;
      const tracing = gi !== null && !gi.converged;
      if (gi && tracing) {
        gi.step(settings.gi);
        if (gi.converged) {
          stage = "walking";
          if (captures.length) captureStreet();
        }
      }
      if (warming || !frameDelta) return;
      gpuTimer.begin();
      renderViews(drawStreet);
      gpuTimer.end();
      const gpuMs = gpuTimer.ms;
      if (Number.isFinite(gpuMs)) {
        gpuSpent += gpuMs;
        gpuFrames++;
      }
      if (tracing || !active) {
        spent = frames = gpuSpent = gpuFrames = 0;
        return;
      }
      monitor.sample(delta, gpuMs, ratio <= settings.ratioMin + 1e-6, ratio >= settings.ratioMax - 1e-6);
      spent += delta;
      frames++;
      if (spent < 2) return;
      const ms = (spent / frames) * 1000;
      const gpu = gpuFrames ? gpuSpent / gpuFrames : Number.NaN;
      spent = frames = gpuSpent = gpuFrames = 0;
      // The display's pixel ratio can change (a window moved between screens).
      settings = tierSettings(tier);
      // Without a GPU timer, a vsync-locked 60 Hz display never reports a
      // frame under ~16.7 ms, so `ms < 13` alone would never undo a drop.
      // Holding the refresh rate for a few windows counts as headroom
      // instead, but only up to just below the last ratio that ran slow;
      // that ceiling lifts after half a minute of steady frames, so a
      // transient stall (a tab switch, a compile) cannot cap it for good.
      steady = ms < 18 ? steady + 1 : 0;
      if (steady >= 15) ceiling = Number.POSITIVE_INFINITY;
      const vsyncHeadroom = !Number.isFinite(gpu) && steady >= 3 && ratio + 0.1 < ceiling - 1e-6;
      const next = ms > 24 ? Math.max(settings.ratioMin, ratio - 0.15) : ms < 13 || gpu < 9 || vsyncHeadroom ? Math.min(settings.ratioMax, ratio + 0.1) : ratio;
      if (next < ratio) {
        ceiling = ratio;
        steady = 0;
      }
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
