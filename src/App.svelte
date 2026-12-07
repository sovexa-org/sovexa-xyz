<script lang="ts">
  import { Canvas } from "@threlte/core";
  import { onMount } from "svelte";
  import { WebGLRenderer } from "three";
  import Scene from "./lib/Scene.svelte";
  import { display, syncDisplay } from "./lib/display.svelte";
  import { regionStep, regionToward } from "./lib/regions";
  import { TerminalRuntime } from "./lib/runtime";

  let host: HTMLDivElement;
  let statusNode: HTMLDivElement;
  let copyNode: HTMLDivElement;
  let controlsNode: HTMLDivElement;
  let commandInput = $state<HTMLInputElement | null>(null);
  let runtime = $state<TerminalRuntime | null>(null);
  let grid = $state.raw<TerminalRuntime["grid"] | null>(null);
  let gridVersion = $state(0);
  let hostSize = $state({ width: 300, height: 150 });

  const CELL_WIDTH = 12;
  const CELL_HEIGHT = 18;

  /** Creates the single WebGL renderer that every pass shares.
   * @param canvas HTMLCanvasElement supplied by Threlte
   * @returns WebGLRenderer configured for multi-pass compositing
   */
  function createRenderer(canvas: HTMLCanvasElement): WebGLRenderer {
    return new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
  }

  /** Routes keyboard input into terminal commands, dialog navigation and focus moves.
   * @param event KeyboardEvent browser key event
   * @returns void
   */
  function handleKeyDown(event: KeyboardEvent): void {
    const instance = runtime;
    if (!instance) return;
    const state = instance.state;
    const target = event.target as HTMLElement;
    if (target === commandInput && commandInput) {
      const input = commandInput;
      if (event.key === "Enter") {
        event.preventDefault();
        instance.runCommand(input.value);
        if (input.value.trim()) {
          input.value = "";
          instance.setCommand("");
        }
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        input.value = instance.recall(-1);
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        input.value = instance.recall(1);
        return;
      }
      if (event.key === "Escape") {
        input.blur();
        state.commandFocused = false;
        state.focus = null;
        host.querySelector("canvas")?.focus();
        return;
      }
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (state.phase !== "ready" && ["Enter", " ", "Escape"].includes(event.key)) {
      instance.skipIntro();
      event.preventDefault();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (state.dialog) instance.close();
      else {
        state.focus = state.mode;
        state.keyboard = true;
      }
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      const id = regionStep(instance.regions, state.focus ?? state.mode, event.shiftKey);
      if (id) instance.focusRegion(id);
      return;
    }
    if (event.shiftKey && event.key.startsWith("Arrow")) {
      const step = 0.16;
      if (event.key === "ArrowLeft") display.rotation += step;
      if (event.key === "ArrowRight") display.rotation -= step;
      if (event.key === "ArrowUp") display.rotation = Math.max(-0.9, display.rotation - 0.08);
      if (event.key === "ArrowDown") display.rotation = Math.min(0.9, display.rotation + 0.08);
      event.preventDefault();
      return;
    }
    if (event.key.startsWith("Arrow")) {
      event.preventDefault();
      state.keyboard = true;
      const id = regionToward(instance.regions, state.focus ?? state.mode, event.key);
      if (id) instance.focusRegion(id);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      const region = instance.regions.find((entry) => entry.id === state.focus);
      if (region) {
        event.preventDefault();
        region.callback();
      }
      return;
    }
    const key = event.key.toLowerCase();
    const hotkeys: Record<string, () => void> = {
      "1": () => instance.setMode("cloud"),
      "2": () => instance.setMode("team"),
      "3": () => instance.setMode("apps"),
      "4": () => instance.open("free"),
      "5": () => instance.open("config"),
      "?": () => instance.open("help"),
      f1: () => instance.open("help"),
      c: () => instance.openColors(),
      u: () => instance.openStory(),
      e: () => instance.open("list"),
      a: () => instance.open("overview"),
      g: () => instance.link("start"),
      k: () => instance.open("rickroll"),
      p: () => {
        if (state.dialog === "rickroll") instance.toggleRick();
      },
      "0": () => {
        if (state.dialog === "rickroll") instance.replayRick();
      },
      m: () => void instance.toggleSound(),
      t: () => instance.toggleMosaic(),
      b: () => instance.replayIntro(),
      s: () => instance.startScan(),
      r: () => {
        display.rotation = 0;
        display.curvature = 0.11;
      },
      "+": () => {
        display.curvature = Math.max(0.02, display.curvature - 0.02);
      },
      "-": () => {
        display.curvature = Math.min(0.24, display.curvature + 0.02);
      },
      "/": () => commandInput?.focus(),
    };
    if (state.dialog && !["config", "rickroll", "colors"].includes(state.dialog)) return;
    hotkeys[key]?.();
  }

  /** Resizes the terminal grid and fits the CRT canvas to the viewport.
   * Mirrors the reference: scale so the whole grid fits, capped at 1.72x.
   * @returns void
   */
  function resize(): void {
    runtime?.resize();
    if (!runtime) return;
    const cols = runtime.grid.cols;
    const rows = runtime.grid.rows;
    const margin = innerWidth < 650 ? 8 : 30;
    const scale = Math.min(
      (innerWidth - margin) / (cols * CELL_WIDTH),
      (innerHeight - margin) / (rows * CELL_HEIGHT),
      1.72,
    );
    hostSize = {
      width: Math.floor(cols * CELL_WIDTH * scale),
      height: Math.floor(rows * CELL_HEIGHT * scale),
    };
    if (runtime.grid !== grid) {
      grid = runtime.grid;
    }
    gridVersion = runtime.gridGeneration();
    display.cols = cols;
    display.rows = rows;
    display.worldRect = { ...runtime.worldRect };
  }

  onMount(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const instance = new TerminalRuntime({ reduced });
    runtime = instance;
    grid = instance.grid;
    instance.attach({ status: statusNode, copy: copyNode, controls: controlsNode });
    instance.setCommandFocus(() => commandInput?.focus());
    const canvas = host.querySelector("canvas");
    if (canvas) {
      canvas.tabIndex = 0;
      canvas.setAttribute("role", "application");
      canvas.setAttribute(
        "aria-label",
        "Ardor character terminal. Arrow keys select controls; Enter opens them.",
      );
      instance.bindCanvas(canvas);
    }
    instance.start();
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    window.addEventListener("resize", resize);
    window.addEventListener("keydown", handleKeyDown);
    void document.fonts.load("24px Terminal");
    void document.fonts.ready.then(resize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", handleKeyDown);
      instance.dispose();
    };
  });

  $effect(() => {
    if (!runtime) return;
    // The runtime calls this from its own frame loop, outside reactive scope,
    // so writing display runes here cannot self-invalidate the effect.
    const instance = runtime;
    instance.onFrame((state) => {
      syncDisplay({
        mode: state.mode,
        palette: state.palette,
        auto: state.auto,
        reduced: instance.reduced,
        curvature: state.lens,
        glow: state.glow,
        gain: state.gain,
        crt: state.crt,
        boot: state.boot,
        worldVisibility: state.worldVisibility,
        mosaic: state.mosaic ? 1 : 0,
        scan: state.scanning ? state.scanProgress : -1,
        intro: state.introMark,
        cols: instance.grid.cols,
        rows: instance.grid.rows,
        worldRect: { ...instance.worldRect },
      });
    });
  });
</script>

<svelte:head>
  <title>Ardor Retro Computer — Explore Ardor on a Phosphor CRT</title>
  <meta
    name="description"
    content="Explore Ardor on a 1980s phosphor terminal: animated ASCII worlds, eight CRT colors and a live command line."
  />
</svelte:head>

<main class="screen-holder" aria-label="Ardor interactive product explorer">
  <div
    bind:this={host}
    class="crt-host"
    style={`width:${hostSize.width}px;height:${hostSize.height}px`}
  >
    {#if grid}
      {#key gridVersion}
      <Canvas {createRenderer} autoRender={false} dpr={[0.7, 1.6]}>
        <Scene
          {grid}
          mode={display.mode}
          palette={display.palette}
          auto={display.auto}
          reduced={display.reduced}
          rotation={display.rotation}
          curvature={display.curvature}
          glow={display.glow}
          gain={display.gain}
          crt={display.crt}
          boot={display.boot}
          worldVisibility={display.worldVisibility}
          mosaic={display.mosaic}
          scan={display.scan}
          intro={display.intro}
          worldRect={display.worldRect}
          liveGlass={() => ({
            boot: runtime?.state.boot ?? 0,
            gain: runtime?.state.gain ?? 1,
            glow: runtime?.state.glow ?? 0.9,
            crt: runtime?.state.crt ? 1 : 0,
            curvature: runtime?.state.lens ?? 0.11,
            time: performance.now() / 1000,
          })}
          live={() => ({
            visibility: runtime?.state.worldVisibility ?? 0,
            mosaic: runtime?.state.mosaic ? 1 : 0,
            scan: runtime?.state.scanning ? runtime.state.scanProgress : -1,
            intro: runtime?.state.introMark ?? null,
          })}
          onReady={(handle) => runtime?.setSceneHandle(handle)}
        />
      </Canvas>
      {/key}
    {/if}
  </div>
  <div bind:this={copyNode} class="accessible" role="document" aria-label="Current product content"></div>
  <div bind:this={controlsNode} class="accessible" aria-label="Terminal controls"></div>
  <div bind:this={statusNode} class="accessible" role="status" aria-live="polite"></div>
  <label for="terminal-input" class="accessible">Ardor explorer command</label>
  <input
    bind:this={commandInput}
    id="terminal-input"
    autocomplete="off"
    autocapitalize="characters"
    spellcheck="false"
    maxlength="64"
    aria-label="Terminal command. Press Enter to send."
    oninput={(event) => {
      runtime?.setCommand((event.currentTarget as HTMLInputElement).value);
    }}
    onfocus={() => {
      if (runtime) {
        runtime.state.commandFocused = true;
        runtime.state.focus = "command";
      }
    }}
    onblur={() => {
      if (runtime) runtime.state.commandFocused = false;
    }}
  />
</main>
