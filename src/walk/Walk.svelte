<script lang="ts">
  import { Canvas } from "@threlte/core";
  import { NoToneMapping, PCFShadowMap } from "three";
  import { onMount } from "svelte";
  import { prefersReducedMotion } from "svelte/motion";
  import { loadAssets, type Assets } from "./assets";
  import type { Terminal } from "./layout";
  import { Player } from "./player.svelte";
  import { StreetSound } from "./sound";
  import World from "./World.svelte";
  import { PathTracer } from "./gpt";
  import { giEnabled } from "./safe";

  const player = new Player();
  const sound = new StreetSound();
  player.onStep = () => sound.step();
  // ?view=x,z,yaw,pitch (degrees) opens the lab at a given spot, for sharing a viewpoint.
  const view = new URLSearchParams(location.search).get("view")?.split(",").map(Number);
  if (view && view.length >= 2 && view.every(Number.isFinite)) {
    [player.x, player.z] = view;
    // The camera reads the eye, which only follows x/z once the player moves.
    [player.eyeX, player.eyeZ] = view;
    player.yaw = ((view[2] ?? 0) * Math.PI) / 180;
    player.pitch = ((view[3] ?? 0) * Math.PI) / 180;
  }
  const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

  let assets = $state.raw<Assets | null>(null);
  let progress = $state(0);
  let loadError = $state("");
  // The light tracer's WebGPU device and pipelines get ready while the
  // assets download (gpt.ts); World makes the tracer once they are in.
  if (giEnabled) PathTracer.prepare();
  loadAssets((f) => (progress = f)).then(
    (a) => (assets = a),
    (e: unknown) => (loadError = e instanceof Error ? e.message : String(e)),
  );

  // The scene compiles its shaders after the assets load; ENTER waits for it.
  let ready = $state(false);
  let locked = $state(false);
  let touchActive = $state(false);
  let focus = $state<Terminal | null>(null);
  let surface: HTMLDivElement;

  const active = $derived(locked || touchActive);

  $effect(() => {
    player.bob = !prefersReducedMotion.current;
  });

  function enter(): void {
    if (!assets || !ready) return;
    sound.start();
    if (touch) {
      touchActive = true;
      return;
    }
    surface.requestPointerLock?.();
  }

  function open(terminal: Terminal | null): void {
    if (!terminal?.tool.href) return;
    document.exitPointerLock?.();
    window.open(terminal.tool.href, "_blank", "noopener");
  }

  onMount(() => {
    const onLock = () => {
      locked = document.pointerLockElement === surface;
      if (!locked) player.clearKeys();
      if (locked) sound.start();
    };
    const onMove = (e: MouseEvent) => {
      if (locked) player.look(e.movementX, e.movementY);
    };
    const onKey = (e: KeyboardEvent) => {
      if (!locked) return;
      if (e.type === "keydown" && e.code === "KeyE") open(focus);
      player.key(e.code, e.type === "keydown");
    };
    const onBlur = () => player.clearKeys();
    document.addEventListener("pointerlockchange", onLock);
    document.addEventListener("mousemove", onMove);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);
    // The soundscape follows the walker: panning, shelter under awnings, nearby hum.
    let raf = 0;
    const listen = () => {
      sound.update(player.x, player.z, player.yaw);
      raf = requestAnimationFrame(listen);
    };
    listen();
    return () => {
      cancelAnimationFrame(raf);
      sound.dispose();
      document.removeEventListener("pointerlockchange", onLock);
      document.removeEventListener("mousemove", onMove);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
    };
  });

  function onClick(): void {
    if (locked) open(focus);
    else if (!touch) enter();
  }

  // ---- touch: left half is a stick, right half drags the view -------------
  const fingers = new Map<number, { kind: "stick" | "look"; x0: number; y0: number; x: number; y: number }>();
  let stick = $state<{ x0: number; y0: number; x: number; y: number } | null>(null);

  function down(e: PointerEvent): void {
    if (e.pointerType !== "touch" || !touchActive) return;
    const kind = e.clientX < innerWidth / 2 && ![...fingers.values()].some((f) => f.kind === "stick") ? "stick" : "look";
    fingers.set(e.pointerId, { kind, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY });
    if (kind === "stick") stick = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
  }

  function move(e: PointerEvent): void {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    if (f.kind === "look") player.look(e.clientX - f.x, e.clientY - f.y, 1.6);
    f.x = e.clientX;
    f.y = e.clientY;
    if (f.kind === "stick") {
      const R = 60;
      const dx = Math.max(-R, Math.min(R, f.x - f.x0)), dy = Math.max(-R, Math.min(R, f.y - f.y0));
      player.stick.x = dx / R;
      player.stick.y = -dy / R;
      stick = { x0: f.x0, y0: f.y0, x: f.x0 + dx, y: f.y0 + dy };
    }
  }

  function up(e: PointerEvent): void {
    const f = fingers.get(e.pointerId);
    fingers.delete(e.pointerId);
    if (f?.kind === "stick") {
      player.stick.x = player.stick.y = 0;
      stick = null;
    }
  }
</script>

<div
  class="stage"
  bind:this={surface}
  role="presentation"
  onclick={onClick}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={up}
>
  {#if assets}
    <Canvas renderMode="always" dpr={[1, 1.5]} toneMapping={NoToneMapping} shadows={PCFShadowMap}>
      <World {assets} {player} {active} onFocus={(t) => (focus = t)} onReady={() => (ready = true)} />
    </Canvas>
  {/if}
</div>

{#if active}
  <div class="crosshair" class:hot={focus}></div>
  {#if focus}
    <div class="prompt">
      {#if touch}
        <button type="button" onclick={() => open(focus)}>OPEN {focus.tool.name}</button>
      {:else}
        <span>[E] OPEN {focus.tool.name}</span>
      {/if}
    </div>
  {/if}
  {#if stick}
    <div class="stick" style:left="{stick.x0}px" style:top="{stick.y0}px">
      <div class="knob" style:transform="translate({stick.x - stick.x0}px, {stick.y - stick.y0}px)"></div>
    </div>
  {/if}
  {#if touchActive}
    <button type="button" class="exit" onclick={() => (touchActive = false)}>PAUSE</button>
  {/if}
{:else}
  <div class="intro">
    <div class="card">
      <p class="dim">SOVEXA // 裏路地 BACKSTREET</p>
      <h1>WALK THE STREET</h1>
      <p>A Tokyo backstreet on a rainy night. Follow the control-flow graph painted on the road: it branches to the idamcp and modified-weights cabinets outside the Sovexa shop at the end of the lane.</p>
      <dl>
        {#if touch}
          <dt>LEFT THUMB</dt><dd>MOVE</dd>
          <dt>RIGHT THUMB</dt><dd>LOOK</dd>
          <dt>TAP BUTTON</dt><dd>OPEN A TERMINAL</dd>
        {:else}
          <dt>WASD</dt><dd>MOVE</dd>
          <dt>MOUSE</dt><dd>LOOK</dd>
          <dt>SHIFT</dt><dd>RUN</dd>
          <dt>E / CLICK</dt><dd>OPEN A TERMINAL</dd>
          <dt>ESC</dt><dd>PAUSE</dd>
        {/if}
      </dl>
      {#if loadError}
        <p class="error">COULD NOT LOAD THE LAB: {loadError}</p>
      {:else if !assets}
        <div class="bar"><div style:width="{Math.round(progress * 100)}%"></div></div>
        <p class="dim">LOADING {Math.round(progress * 100)}%</p>
      {:else if !ready}
        <div class="bar"><div style:width="100%"></div></div>
        <p class="dim">PREPARING THE STREET</p>
      {:else}
        <button type="button" class="go" onclick={(e) => { e.stopPropagation(); enter(); }}>ENTER</button>
      {/if}
      <a href="/" class="dim">&larr; BACK TO THE TERMINAL</a>
    </div>
  </div>
{/if}

<style>
  .stage {
    position: fixed;
    inset: 0;
    cursor: crosshair;
  }

  .crosshair {
    position: fixed;
    left: 50%;
    top: 50%;
    width: 6px;
    height: 6px;
    margin: -3px 0 0 -3px;
    border: 1px solid var(--ink);
    opacity: 0.7;
    pointer-events: none;
    transition: transform 120ms ease-out;
  }

  .crosshair.hot {
    transform: scale(2.2);
    opacity: 1;
  }

  .prompt {
    position: fixed;
    left: 50%;
    top: calc(50% + 34px);
    transform: translateX(-50%);
    letter-spacing: 0.12em;
    font-size: 15px;
    text-shadow: 0 0 8px rgba(90, 108, 242, 0.9);
  }

  .intro {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    background: rgba(4, 5, 6, 0.55);
    backdrop-filter: blur(6px);
  }

  .card {
    max-width: min(30rem, calc(100vw - 2rem));
    margin: 0 1rem;
    font-size: 16px;
    padding: 2rem 2.2rem;
    border: 1px solid #3a3b44;
    background: rgba(8, 9, 11, 0.9);
    letter-spacing: 0.06em;
    line-height: 1.5;
  }

  h1 {
    margin: 0.2rem 0 0.8rem;
    font-size: 2rem;
    font-weight: 500;
    letter-spacing: 0.2em;
  }

  .dim {
    color: var(--dim);
    font-size: 0.8rem;
  }

  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.25rem 1.2rem;
    margin: 1.2rem 0;
    font-size: 0.85rem;
  }

  dt {
    color: var(--ink);
  }

  dd {
    margin: 0;
    color: var(--dim);
  }

  button {
    font: inherit;
    color: var(--void);
    background: var(--ink);
    border: 0;
    padding: 0.55rem 1.2rem;
    letter-spacing: 0.18em;
    cursor: pointer;
  }

  .go {
    display: block;
    width: 100%;
    margin-bottom: 1rem;
  }

  a {
    text-decoration: none;
  }

  a:hover {
    color: var(--ink);
  }

  .bar {
    height: 2px;
    margin-bottom: 0.4rem;
    background: #24252c;
  }

  .bar div {
    height: 100%;
    background: var(--ink);
    transition: width 200ms linear;
  }

  .error {
    color: #ff8fb8;
    font-size: 0.85rem;
  }

  .exit {
    position: fixed;
    top: max(12px, env(safe-area-inset-top));
    right: 12px;
    padding: 0.35rem 0.8rem;
    font-size: 0.75rem;
  }

  .stick {
    position: fixed;
    width: 120px;
    height: 120px;
    margin: -60px 0 0 -60px;
    border: 1px solid rgba(231, 231, 235, 0.35);
    border-radius: 50%;
    pointer-events: none;
  }

  .knob {
    position: absolute;
    left: 40px;
    top: 40px;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: rgba(231, 231, 235, 0.5);
  }
</style>
