<script lang="ts">
  import { Canvas } from "@threlte/core";
  import { onMount } from "svelte";
  import { WebGLRenderer } from "three";
  import Scene from "./lib/Scene.svelte";
  import { regionStep, regionToward } from "./lib/regions.svelte";
  import { phosphors, freePlan } from "./lib/content.svelte";
  import { TerminalRuntime } from "./lib/runtime.svelte";

  let host: HTMLDivElement;
  let statusNode: HTMLDivElement;
  let copyNode: HTMLDivElement;
  let controlsNode: HTMLDivElement;
  let commandInput = $state<HTMLInputElement | null>(null);
  let runtime = $state<TerminalRuntime | null>(null);
  let hostSize = $state({ width: 300, height: 150 });
  /** Set when the 3D scene reports an error or initialisation throws. The
   * reference surfaces a reconnect panel in that case rather than leaving a
   * blank screen, so a WebGL failure is visible and recoverable. */
  let failed = $state(false);

  const CELL_WIDTH = 12;
  const CELL_HEIGHT = 18;
  /** Pending debounced resize, cancelled on teardown. */
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  /** The canvas Threlte is currently rendering into. Published by
   * createRenderer, which is the only callback guaranteed to see it. */
  let canvasElement = $state<HTMLCanvasElement | null>(null);
  /** Where the plain 2D render is mounted when WebGL is unavailable. */
  let plainHost = $state<HTMLDivElement | null>(null);

  /** Creates the single WebGL renderer that every pass shares.
   *
   * `preserveDrawingBuffer` is deliberately absent: the reference does not set
   * it, and it forces the browser to keep a copy of every frame rather than
   * discarding it after compositing. Nothing here reads the canvas back, so the
   * copy would be pure overhead.
   *
   * This is also the one callback guaranteed to receive the canvas element:
   * Threlte calls it when the Canvas mounts, and again with a fresh element
   * whenever a grid change remounts it. Publishing it here is what lets the
   * binding effect below run at the right moment - querying the DOM in onMount
   * finds nothing, because the canvas is created after the parent mounts.
   *
   * @param canvas HTMLCanvasElement supplied by Threlte
   * @returns WebGLRenderer configured for multi-pass compositing
   */
  function createRenderer(canvas: HTMLCanvasElement): WebGLRenderer {
    canvasElement = canvas;
    return new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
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
      if (event.key === "Tab") {
        // Tab leaves the command line and steps to the next control rather than
        // tabbing into the hidden mirror, which is what the reference does.
        event.preventDefault();
        state.keyboard = true;
        const next = regionStep(instance.regions, "command", event.shiftKey);
        input.blur();
        state.commandFocused = false;
        if (next) instance.focusRegion(next);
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
      // The reference marks the interaction as keyboard-driven before skipping,
      // which is what makes the focused control paint its `>` marker as soon as
      // the terminal appears. Without it the ready screen opens with no visible
      // focus even though the keyboard is what dismissed the introduction.
      event.preventDefault();
      state.keyboard = true;
      instance.skipIntro();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      // Escape is advertised as CANCEL in the colour picker, and a preview writes
      // both the preview id and the live palette. The generic close left the
      // previewed colour on screen after the dialog was gone, so the picker's own
      // restoring path is used when it is the one open.
      if (state.dialog === "colors") instance.returnFromColors();
      else if (state.dialog) instance.close();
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
      const current = instance.state.rotation;
      if (event.key === "ArrowLeft") instance.setRotation(current + step);
      if (event.key === "ArrowRight") instance.setRotation(current - step);
      if (event.key === "ArrowUp") instance.setRotation(current - 0.08);
      if (event.key === "ArrowDown") instance.setRotation(current + 0.08);
      event.preventDefault();
      return;
    }
    if (event.key.startsWith("Arrow") && state.dialog === "tutorial") {
      // In the SOVA tour, Left walks one step back and Right advances; the
      // other arrow keys are swallowed so a tour reader cannot accidentally
      // move focus behind the dialog to the covered terminal.
      event.preventDefault();
      state.keyboard = true;
      if (event.key === "ArrowRight") instance.nextTutorialStep();
      else if (event.key === "ArrowLeft") instance.prevTutorialStep();
      return;
    }
    if (event.key.startsWith("Arrow")) {
      event.preventDefault();
      state.keyboard = true;
      // A focused slider consumes Left/Right to change its own value; every
      // other control uses the arrow to move focus spatially, as the reference
      // does. Without this a range is focusable but cannot be adjusted.
      const slider = instance.regions.find((entry) => entry.id === state.focus);
      if (
        slider?.range &&
        slider.onChange &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight")
      ) {
        const next = Math.max(
          0,
          Math.min(1, (slider.value ?? 0) + (event.key === "ArrowRight" ? 0.05 : -0.05)),
        );
        slider.onChange(next);
        return;
      }
      const id = regionToward(instance.regions, state.focus ?? state.mode, event.key);
      if (id) instance.focusRegion(id);
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      state.keyboard = true;
      // A focused slider jumps to its own extreme; otherwise Home and End
      // select the first and last control, as the reference does.
      const focused = instance.regions.find((entry) => entry.id === state.focus);
      if (focused?.range && focused.onChange) {
        focused.onChange(event.key === "Home" ? 0 : 1);
      } else {
        const target =
          event.key === "Home"
            ? instance.regions[0]
            : instance.regions[instance.regions.length - 1];
        if (target) instance.focusRegion(target.id);
      }
      return;
    }
    if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      const step = event.key === "PageDown" ? 1 : -1;
      // Page keys move through a paged dialog: the story dialogs page their
      // body, the example lists page their selection.
      const dialog = state.dialog;
      if (dialog && ["message", "overview", "usp", "free"].includes(dialog)) {
        instance.pageDetail(step);
      } else if (dialog === "list" || dialog === "saved") {
        instance.pageList(step);
      }
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      // The reference marks the interaction as keyboard-driven here too, and
      // falls back to the current world's own control when nothing is focused.
      // Without both, dismissing the introduction with Enter leaves the ready
      // screen with no visible focus marker even though a key opened it.
      event.preventDefault();
      state.keyboard = true;
      if (event.repeat) return;
      const region =
        instance.regions.find((entry) => entry.id === state.focus) ??
        instance.regions.find((entry) => entry.id === state.mode) ??
        instance.regions[0];
      region?.callback();
      return;
    }
    const key = event.key.toLowerCase();
    // Inside the colour picker a digit selects that palette directly. This has
    // to run before the general hotkey map, which binds 1-5 to the worlds and
    // dialogs, so the same keys mean something different while the picker is up.
    if (state.dialog === "colors" && /^[1-9]$/.test(event.key)) {
      const chosen = phosphors[Number(event.key) - 1];
      if (chosen) {
        event.preventDefault();
        instance.setColor(chosen.id);
        return;
      }
    }
    const hotkeys: Record<string, () => void> = {
      // A world key both switches the world and moves focus to that world's own
      // control, which is what paints its `>` marker. Switching the mode alone
      // leaves the marker on whichever control was focused before, so the bar
      // you just selected is the one that does not look selected.
      "1": () => instance.selectWorld("cloud"),
      "2": () => instance.selectWorld("team"),
      "3": () => instance.selectWorld("apps"),
      "4": () => instance.open("free", freePlan),
      "5": () => instance.open("config"),
      "?": () => instance.open("help"),
      f1: () => instance.open("help"),
      c: () => instance.openColors(),
      u: () => instance.openStory(),
      e: () => instance.open("list"),
      a: () => instance.open("overview"),
      g: () => instance.link("start"),
      k: () => instance.open("signal"),
      w: () => instance.open("team"),
      h: () => instance.openTutorial(),
      p: () => {
        if (state.dialog === "signal") instance.toggleSignal();
      },
      "0": () => {
        if (state.dialog === "signal") instance.replaySignal();
      },
      m: () => void instance.toggleSound(),
      t: () => instance.toggleMosaic(),
      b: () => instance.replayIntro(),
      s: () => instance.startScan(),
      r: () => instance.resetView(),
      "+": () => instance.zoomView(-1),
      "=": () => instance.zoomView(-1),
      "-": () => instance.zoomView(1),
      "/": () => commandInput?.focus(),
    };
    if (state.dialog && !["config", "signal", "colors", "team"].includes(state.dialog)) return;
    const action = hotkeys[key];
    if (!action) return;
    // The reference claims the key and marks the interaction as keyboard-driven
    // before running it, and ignores auto-repeat so holding a key does not fire
    // the action dozens of times.
    event.preventDefault();
    state.keyboard = true;
    if (!event.repeat) action();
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
  }

  /** Debounced resize, matching the reference's 100ms settle.
   *
   * Two behaviours live here rather than in `resize` because they are about
   * *when* a reflow may run, not how it is computed:
   *
   *   1. A drag-resize fires continuously; the reference waits for a 100ms gap
   *      so the grid reflows once at the final size instead of on every frame.
   *   2. A focused command line on a narrow screen means the on-screen keyboard
   *      just opened. Reflowing there steals the grid out from under the user
   *      mid-word, so the reference deliberately skips it.
   *
   * @returns void
   */
  function scheduleResize(): void {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (runtime?.state.commandFocused && innerWidth < 700) return;
      resize();
    }, 100);
  }

  /** Applies the terminal semantics to a freshly created canvas and binds its
   * input handlers.
   * @param canvas HTMLCanvasElement the Threlte renderer draws into
   * @returns void
   */
  function prepareCanvas(canvas: HTMLCanvasElement): void {
    const instance = runtime;
    if (!instance) return;
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "application");
    canvas.setAttribute(
      "aria-label",
      "Sovexa character terminal. Arrow keys select controls; Enter opens them. " +
        "Keys 1, 2 and 3 explore the agent surface, the lab method and the analysis " +
        "output. C chooses a color. U opens the current story. K opens a secret ASCII " +
        "signal. Shift with arrow keys rotates the 3D image. Press question mark for " +
        "all shortcuts. Enter or Escape skips the introduction.",
    );
    instance.bindCanvas(canvas);
  }

  onMount(() => {
    // Probe WebGL before Threlte ever mounts: where no context can be had, the
    // plain 2D render below is the whole UI, and skipping the Canvas keeps
    // Three from logging its own context error on the way down. The boundary
    // around the Canvas still covers the cases a probe cannot predict
    // (context limit reached later, GPU process gone).
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2") ?? probe.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    if (!gl) failed = true;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const instance = new TerminalRuntime({ reduced });
    runtime = instance;
    instance.attach({ status: statusNode, copy: copyNode, controls: controlsNode });
    instance.setCommandFocus(() => commandInput?.focus());
    instance.start();
    resize();
    const observer = new ResizeObserver(scheduleResize);
    observer.observe(host);
    window.addEventListener("resize", scheduleResize);
    window.addEventListener("keydown", handleKeyDown);
    void document.fonts.load("24px Terminal");
    void document.fonts.ready.then(resize);
    return () => {
      clearTimeout(resizeTimer);
      observer.disconnect();
      window.removeEventListener("resize", scheduleResize);
      window.removeEventListener("keydown", handleKeyDown);
      instance.dispose();
    };
  });

  // Binding follows the canvas element itself rather than the grid generation.
  // Threlte publishes the element through createRenderer, so this runs the first
  // time a canvas exists and again whenever a remount replaces it. bindCanvas
  // detaches any previous handlers, so re-running is safe.
  $effect(() => {
    const canvas = canvasElement;
    if (!canvas || !runtime) return;
    prepareCanvas(canvas);
    // A context that was created can still be lost later (GPU reset, context
    // limit, driver hiccup on a remount). THREE's own handler calls
    // preventDefault and logs, but nothing would switch the app to the plain
    // render, so the terminal would sit on a dead canvas. Treat a loss like a
    // create failure: flip the same flag, unmount the Canvas and show the 2D
    // render of the same session.
    const onContextLost = (event: Event): void => {
      event.preventDefault();
      failed = true;
    };
    canvas.addEventListener("webglcontextlost", onContextLost, false);
    return () => canvas.removeEventListener("webglcontextlost", onContextLost, false);
  });

  // WebGL unavailable: the terminal's own 2D glyph canvas is the whole UI, so
  // showing it keeps every dialog, command and graph usable without the CRT
  // shader or the 3D world. Re-runs on gridGeneration because a resize builds
  // a new canvas.
  $effect(() => {
    if (!failed || !runtime || !plainHost) return;
    void runtime.gridGeneration;
    plainHost.replaceChildren(runtime.grid.canvas);
  });

</script>

<!-- Document metadata is static in index.html so crawlers see it without
     executing JavaScript. Svelte would inject these at runtime instead, which
     link previews never observe. -->

<main class="screen-holder" aria-label="Sovexa interactive lab explorer">
  <div
    bind:this={host}
    class="crt-host"
    style={`width:${hostSize.width}px;height:${hostSize.height}px`}
  >
    {#if runtime && !failed}
      <!-- A throw while mounting the Canvas (WebGL unavailable, context
           limit, GPU process gone) used to take the whole app down:
           createRenderer constructs the WebGLRenderer inside the mount, so
           the error escaped before the fallback below could ever render.
           The boundary contains it to this subtree and flips the same
           failed flag the Scene's own onError uses. -->
      <svelte:boundary onerror={() => (failed = true)}>
          {#key runtime.gridGeneration}
          <Canvas {createRenderer} autoRender={false} dpr={[0.7, 1.6]}>
            <Scene
              grid={runtime.grid}
              mode={runtime.state.mode}
              palette={runtime.state.palette}
              auto={runtime.state.auto}
              reduced={runtime.reduced}
              rotation={runtime.state.rotation}
              curvature={runtime.state.lens}
              glow={runtime.state.glow}
              gain={runtime.state.gain}
              crt={runtime.state.crt}
              boot={runtime.state.boot}
              worldVisibility={runtime.state.worldVisibility}
              mosaic={runtime.state.mosaic ? 1 : 0}
              scan={runtime.state.scanning ? runtime.state.scanProgress : -1}
              worldRect={runtime.worldRect}
              onReady={(handle) => runtime?.setSceneHandle(handle)}
              onError={() => (failed = true)}
            />
          </Canvas>
          {/key}
      </svelte:boundary>
    {/if}
  </div>
  <div bind:this={copyNode} class="accessible" role="document" aria-label="Current product content"></div>
  <div bind:this={controlsNode} class="accessible" aria-label="Terminal controls"></div>
  <div bind:this={statusNode} class="accessible" role="status" aria-live="polite"></div>
  <label for="terminal-input" class="accessible">Sovexa explorer command</label>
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
  {#if failed}
    <div id="fallback">
      <p class="plain-note">
        GPU LINK DOWN. PLAIN RENDER.
        <button onclick={() => location.reload()}>RECONNECT ↵</button>
        <a href="https://github.com/sovexa-org" target="_blank" rel="noopener noreferrer">SOVEXA ON GITHUB ↗</a>
      </p>
      <div bind:this={plainHost} class="plain-host"></div>
    </div>
  {/if}
</main>
