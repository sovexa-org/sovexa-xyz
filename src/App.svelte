<script lang="ts">
  import { onMount } from "svelte";
  import { phosphors } from "./lib/content";
  import { CrtScreen, type LocateResult } from "./lib/crt-screen";
  import { regionStep, regionToward } from "./lib/regions";
  import { TerminalRuntime } from "./lib/runtime";

  let host: HTMLDivElement;
  let screenHost: HTMLDivElement;
  let statusNode: HTMLDivElement;
  let copyNode: HTMLDivElement;
  let controlsNode: HTMLDivElement;
  let commandInput = $state<HTMLInputElement | null>(null);
  let runtime = $state<TerminalRuntime | null>(null);
  let sceneRotation = $state(0);
  let dragging = false;
  let dragX = 0;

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
        host.focus();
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
      if (event.key === "ArrowLeft") sceneRotation += 0.16;
      if (event.key === "ArrowRight") sceneRotation -= 0.16;
      if (event.key === "ArrowUp") sceneRotation = Math.max(-0.9, sceneRotation - 0.08);
      if (event.key === "ArrowDown") sceneRotation = Math.min(0.9, sceneRotation + 0.08);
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
      r: () => instance.screen?.resetView(),
      "+": () => instance.screen?.zoom(-1),
      "-": () => instance.screen?.zoom(1),
      "/": () => commandInput?.focus(),
    };
    if (state.dialog && !["config", "rickroll", "colors"].includes(state.dialog)) return;
    hotkeys[key]?.();
  }

  /** Converts a pointer event into a grid coordinate and normalised device position.
   * @param event PointerEvent pointer over the CRT canvas
   * @returns LocateResult | null grid coordinate plus NDC
   */
  function gridPoint(event: PointerEvent): LocateResult | null {
    if (!runtime?.screen) return null;
    return runtime.screen.locate(event.clientX, event.clientY);
  }

  /** Updates hover, live colour preview and drag rotation from pointer movement.
   * @param event PointerEvent pointer movement
   * @returns void
   */
  function handlePointerMove(event: PointerEvent): void {
    const instance = runtime;
    if (!instance?.screen) return;
    const point = gridPoint(event);
    if (!point) return;
    instance.screen.setPointer(point.u, point.v);
    if (dragging) {
      const delta = event.clientX - dragX;
      if (Math.abs(delta) > 2)
        instance.screen.world.setRotation(
          Math.max(-0.9, Math.min(0.9, instance.screen.world.rotation - delta * 0.008)),
        );
      dragX = event.clientX;
      return;
    }
    const region = instance.regions.find(
      (entry) =>
        point.x >= entry.x &&
        point.x < entry.x + entry.w &&
        point.y >= entry.y - 0.2 &&
        point.y < entry.y + entry.h + 0.2,
    );
    instance.hoverRegion(region?.id ?? null);
    if (instance.state.dialog === "colors" && region?.id.startsWith("color-")) {
      instance.previewColor(region.id.slice(6));
    }
  }

  /** Begins a click or orbit drag over the CRT canvas.
   * @param event PointerEvent pointer press
   * @returns void
   */
  function handlePointerDown(event: PointerEvent): void {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    host.focus();
    const instance = runtime;
    if (!instance?.screen) return;
    dragX = event.clientX;
    dragging = true;
    const point = gridPoint(event);
    if (point && instance.activateAt(point)) dragging = false;
  }

  /** Ends a pointer gesture.
   * @returns void
   */
  function handlePointerUp(): void {
    dragging = false;
  }

  /** Zooms the world camera while the terminal layout stays fixed.
   * @param event WheelEvent wheel input
   * @returns void
   */
  function handleWheel(event: WheelEvent): void {
    runtime?.screen?.zoom(Math.sign(event.deltaY));
  }

  /** Resizes the CRT grid and world target after a viewport change.
   * @returns void
   */
  function resize(): void {
    runtime?.resize();
  }

  onMount(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mobile = innerWidth < 700;
    const instance = new TerminalRuntime({ reduced });
    const screen = new CrtScreen({
      cols: mobile ? 40 : 84,
      rows: mobile ? 56 : 46,
      worldRect: mobile ? { x: 2, y: 14, w: 36, h: 17 } : { x: 3, y: 14, w: 54, h: 18 },
      palette: phosphors[2],
      reducedMotion: reduced,
    });
    screenHost.append(screen.canvas);
    instance.attach(screen, { status: statusNode, copy: copyNode, controls: controlsNode });
    instance.setCommandFocus(() => commandInput?.focus());
    runtime = instance;
    instance.start();
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    window.addEventListener("resize", resize);
    window.addEventListener("keydown", handleKeyDown);
    void document.fonts.load("24px Terminal");
    void document.fonts.ready.then(() => instance.resize());
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", handleKeyDown);
      instance.dispose();
    };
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
    role="application"
    tabindex="0"
    aria-label="Ardor character terminal. Arrow keys select controls; Enter opens them. Keys 1, 2 and 3 explore cloud work, private team collaboration and real serverless apps. C chooses a color. U opens the current story. K opens a secret ASCII signal. Shift with arrow keys rotates the 3D image. Press question mark for all shortcuts. Enter or Escape skips the introduction."
    onpointermove={handlePointerMove}
    onpointerdown={handlePointerDown}
    onpointerup={handlePointerUp}
    onpointercancel={handlePointerUp}
    onwheel={handleWheel}
  >
    <div bind:this={screenHost} class="crt-surface"></div>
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
