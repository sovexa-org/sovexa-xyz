<script lang="ts">
  import { onMount, untrack, type Component } from "svelte";
  import { prefersReducedMotion } from "svelte/motion";
  import { freePlan, phosphors } from "./lib/content.svelte";
  import { installDebugHook } from "./lib/debug-hooks.svelte";
  import {
    cycleSupportedBackend,
    detectGraphicsCapabilities,
    formatBackendLabel,
    nextFallbackBackend,
    parseRequestedBackend,
    type GraphicsBackendId,
    type GraphicsCapabilities,
  } from "./lib/gpu/capabilities";
  import { resolveLayout } from "./lib/layout.svelte";
  import { regionStep, regionToward } from "./lib/regions.svelte";
  import { TerminalRuntime } from "./lib/runtime.svelte";
  import type { StageProps } from "./lib/scene-view.svelte";

  let host: HTMLDivElement;
  let commandInput = $state<HTMLInputElement | null>(null);
  let runtime = $state<TerminalRuntime | null>(null);
  let hostSize = $state.raw({ width: 300, height: 150 });
  /** Set only when every graphics backend including 2D canvas fails. */
  let failed = $state(false);

  let capabilities: GraphicsCapabilities | null = null;
  let stage = $state.raw<{ backend: GraphicsBackendId; component: Component<StageProps> } | null>(null);
  let loadToken = 0;
  let suppressSlashUntil = 0;

  const CELL_WIDTH = 12;
  const CELL_HEIGHT = 18;
  let resizeFrame = 0;
  let lastViewportWidth = 0;
  let plainHost = $state<HTMLDivElement | null>(null);

  /** Updates runtime UI, body data attribute and debug telemetry for the current graphics tier.
   * @param backend GraphicsBackendId active graphics tier
   * @returns void
   */
  function publishBackend(backend: GraphicsBackendId): void {
    document.body.dataset.gpuBackend = backend;
    if (capabilities) {
      capabilities = {
        ...capabilities,
        active: backend,
        hardwareAccelerated: backend !== "canvas2d",
      };
      installDebugHook("gpu", capabilities);
      runtime?.setGraphicsContext(backend, capabilities.supported, selectGraphicsBackend);
    }
  }

  /** Lazily imports only the stage module matching the active browser tier.
   * @param backend GraphicsBackendId backend tier to load
   * @returns Promise<boolean> true when this load completed as the active tier
   */
  async function activateStage(backend: GraphicsBackendId): Promise<boolean> {
    const token = ++loadToken;
    try {
      const mod = backend === "webgpu" || backend === "webgl2"
        ? await import("./components/ThrelteStage.svelte")
        : await import("./components/FallbackStage.svelte");
      if (token !== loadToken) return false;
      stage = { backend, component: mod.default };
      publishBackend(backend);
      return true;
    } catch (error) {
      if (token === loadToken) handleStageError(String(error), backend);
      return false;
    }
  }

  /** Switches explicitly or cycles through the browser's supported graphics backends.
   * @param target GraphicsBackendId | undefined optional backend id; omits to cycle
   * @returns void
   */
  function selectGraphicsBackend(target?: GraphicsBackendId): void {
    if (!capabilities) return;
    const activeBackend = capabilities.active;
    const next = target ?? cycleSupportedBackend(activeBackend, capabilities.supported);
    if (!capabilities.supported.includes(next)) {
      runtime?.setStatus(`${formatBackendLabel(next)} is unavailable in this browser.`);
      return;
    }
    if (next === activeBackend && stage?.backend === next) {
      runtime?.setStatus(`GPU: ${formatBackendLabel(next)} already active.`);
      return;
    }
    void activateStage(next).then((activated) => {
      if (activated) runtime?.setStatus(`Graphics switched to ${formatBackendLabel(next)}.`);
    });
  }

  /** Handles unexpected initialization or device-loss failure by stepping down the backend ladder.
   * @param reason string | undefined failure diagnostic from the active stage
   * @returns void
   */
  function handleStageError(reason?: string, failingTier = stage?.backend): void {
    if (!capabilities || !failingTier) {
      failed = true;
      return;
    }
    capabilities = {
      ...capabilities,
      reasons: {
        ...capabilities.reasons,
        [failingTier]: reason ?? "initialization failed",
      },
    };
    const next = nextFallbackBackend(failingTier, capabilities.supported);
    if (!next) {
      failed = true;
      return;
    }
    void activateStage(next).then((activated) => {
      if (activated) runtime?.setStatus(`Graphics fallback: ${formatBackendLabel(next)} active.`);
    });
  }

  /** Receives the resolved internal backend once WebGPURenderer finishes init().
   * Updates telemetry in place without remounting the canvas when WebGPURenderer
   * fell back to WebGLBackend internally.
   * @param resolved GraphicsBackendId active internal backend ("webgpu" | "webgl2")
   * @returns void
   */
  function handleBackendReady(resolved: GraphicsBackendId): void {
    if (capabilities?.active !== resolved) {
      publishBackend(resolved);
    }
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
        if (input.value.trim()) instance.setCommand("");
        input.blur();
        state.commandFocused = false;
        if (instance.state.dialog) state.focus = null;
        else if (state.focus === "command") state.focus = state.mode;
        host.querySelector("canvas")?.focus();
        return;
      }
      if (event.key === "/" && input.value === "") {
        event.preventDefault();
        suppressSlashUntil = performance.now() + 250;
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        instance.setCommand(instance.recall(-1));
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        instance.setCommand(instance.recall(1));
        return;
      }
      if (event.key === "Tab") {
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
    if (state.phase !== "ready") {
      if (["Enter", " ", "Escape"].includes(event.key)) {
        event.preventDefault();
        state.keyboard = true;
        instance.skipIntro();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (state.dialog === "colors") instance.returnFromColors();
      else if (state.dialog) instance.close();
      else if (state.expanded) instance.toggleExpanded();
      else if (state.coachActive) instance.endCoach();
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
      if (event.key === "ArrowLeft") instance.setRotation(current - step);
      if (event.key === "ArrowRight") instance.setRotation(current + step);
      if (event.key === "ArrowUp") instance.setPitch(state.pitch + step);
      if (event.key === "ArrowDown") instance.setPitch(state.pitch - step);
      event.preventDefault();
      return;
    }
    if (event.key.startsWith("Arrow")) {
      event.preventDefault();
      state.keyboard = true;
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
      const focused = instance.regions.find((entry) => entry.id === state.focus);
      if (focused?.range && focused.onChange) {
        focused.onChange(event.key === "Home" ? 0 : 1);
      } else {
        const bound =
          event.key === "Home"
            ? instance.regions[0]
            : instance.regions[instance.regions.length - 1];
        if (bound) instance.focusRegion(bound.id);
      }
      return;
    }
    if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      const step = event.key === "PageDown" ? 1 : -1;
      const dialog = state.dialog;
      if (dialog && ["message", "overview", "usp", "free"].includes(dialog)) {
        instance.pageDetail(step);
      } else if (dialog === "list" || dialog === "saved") {
        instance.pageList(step);
      }
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      if (
        target instanceof HTMLElement &&
        target.hasAttribute("data-action") &&
        (target.tagName === "BUTTON" || (target.tagName === "A" && event.key === "Enter"))
      ) {
        state.keyboard = true;
        return;
      }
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
    if (state.dialog === "colors" && /^[1-9]$/.test(event.key)) {
      const chosen = phosphors[Number(event.key) - 1];
      if (chosen) {
        event.preventDefault();
        instance.setColor(chosen.id);
        return;
      }
    }
    const hotkeys: Record<string, () => void> = {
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
      h: () => instance.startCoach(),
      f: () => instance.toggleExpanded(),
      v: () => instance.toggleDiagram(),
      p: () => {
        if (state.dialog === "signal") instance.toggleSignal();
        else if (!state.dialog) instance.toggleAuto();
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
      "/": () => {
        suppressSlashUntil = performance.now() + 250;
        instance.focusCommand();
      },
    };
    if (state.dialog && !["config", "signal", "colors", "team"].includes(state.dialog)) return;
    const action = hotkeys[key];
    if (!action) return;
    event.preventDefault();
    state.keyboard = true;
    if (!event.repeat) action();
  }

  // On rotation, innerWidth can include the old overflowing canvas. Measure
  // the layout viewport so the terminal reaches its new size in one step.
  function viewportLayout() {
    const root = document.documentElement;
    return resolveLayout(root.clientWidth, root.clientHeight);
  }

  function resize(): void {
    if (!runtime) return;
    const root = document.documentElement;
    const viewportWidth = root.clientWidth;
    // Keep a phone's terminal stable when the keyboard opens. A change in
    // width still needs a layout pass even while the input has focus.
    if (runtime.state.commandFocused && lastViewportWidth === viewportWidth &&
        window.matchMedia("(pointer: coarse)").matches) return;
    lastViewportWidth = viewportWidth;
    const layout = viewportLayout();
    runtime.resize(layout);
    const { cols, rows } = layout;
    const insets = getComputedStyle(document.body);
    const insetX = (Number.parseFloat(insets.paddingLeft) || 0) + (Number.parseFloat(insets.paddingRight) || 0);
    const insetY = (Number.parseFloat(insets.paddingTop) || 0) + (Number.parseFloat(insets.paddingBottom) || 0);
    const availableWidth = Math.max(1, viewportWidth - insetX);
    const viewportHeight = Math.min(root.clientHeight, window.visualViewport?.height ?? root.clientHeight);
    const availableHeight = Math.max(1, viewportHeight - insetY);
    const margin = availableWidth < 650 ? 8 : 30;
    const scale = Math.min(
      (availableWidth - margin) / (cols * CELL_WIDTH),
      (availableHeight - margin) / (rows * CELL_HEIGHT),
      1.72,
    );
    const width = Math.max(1, Math.floor(cols * CELL_WIDTH * scale));
    const height = Math.max(1, Math.floor(rows * CELL_HEIGHT * scale));
    if (width !== hostSize.width || height !== hostSize.height) hostSize = { width, height };
  }

  /** Coalesce viewport and browser chrome events into a single layout per frame. */
  function scheduleResize(): void {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      resize();
    });
  }

  /** Applies terminal accessibility attributes and binds pointer/wheel listeners onto the stage canvas.
   * @param canvas HTMLCanvasElement active rendering surface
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
        "Keys 1, 2 and 3 explore the lab overview, the library and the method. " +
        "C chooses a color. U opens the current story. K opens a secret ASCII " +
        "signal. Shift with arrow keys rotates the 3D image. Press question mark for " +
        "all shortcuts. Touch drag rotates the 3D model and pinch zooms. " +
        "Enter or Escape skips the introduction.",
    );
    instance.bindCanvas(canvas);
    instance.start();
  }

  onMount(() => {
    let alive = true;
    const instance = new TerminalRuntime({ reduced: prefersReducedMotion.current, layout: viewportLayout() });
    runtime = instance;
    instance.setCommandFocus(() => commandInput?.focus());
    // The canvas caches its glyph atlas on first paint. Load the embedded
    // face before either the painter or a graphics stage can build an atlas.
    const font = document.fonts.load("500 17px Terminal").catch(() => []);
    resize();

    const graphics = detectGraphicsCapabilities(parseRequestedBackend(window.location.search));
    void Promise.all([graphics, font]).then(
      ([probed]) => {
        if (!alive) return;
        capabilities = probed;
        if (probed.supported.length === 0) {
          failed = true;
          return;
        }
        void activateStage(probed.active);
      },
    );

    const observer = new ResizeObserver(scheduleResize);
    observer.observe(document.documentElement);
    window.visualViewport?.addEventListener("resize", scheduleResize);
    return () => {
      alive = false;
      loadToken++;
      cancelAnimationFrame(resizeFrame);
      window.visualViewport?.removeEventListener("resize", scheduleResize);
      observer.disconnect();
      instance.dispose();
    };
  });

  $effect(() => {
    const instance = runtime;
    const reduced = prefersReducedMotion.current;
    // Only changes to the media preference should interrupt an active animation.
    untrack(() => instance?.setReduced(reduced));
  });

  $effect(() => {
    // Reduced motion starts in the ready phase while the stage is still loading.
    document.body.dataset.ready = String(!!runtime?.state.ready && runtime.regions.length > 0);
  });

  $effect(() => {
    if (!failed || !runtime || !plainHost) return;
    const canvas = runtime.grid.canvas;
    plainHost.replaceChildren(canvas);
    untrack(() => prepareCanvas(canvas));
  });
</script>

<svelte:window onresize={scheduleResize} onkeydown={handleKeyDown} />

<!-- Document metadata is static in index.html so crawlers see it without
     executing JavaScript. Svelte would inject these at runtime instead, which
     link previews never observe. -->

<main class="screen-holder" aria-label="Sovexa interactive lab explorer">
  <div
    bind:this={host}
    class="crt-host"
    style:cursor={runtime?.state.dragging ? "grabbing" : runtime?.state.hover === "command" ? "text"
      : runtime?.state.hover ? "pointer" : runtime?.state.overScene && !runtime.state.dialog && !runtime.state.diagram ? "grab" : "default"}
    style:width={`${hostSize.width}px`}
    style:height={`${hostSize.height}px`}
  >
    {#if runtime && !failed && stage}
      {@const ActiveStage = stage.component}
      {#key stage.backend}
        <svelte:boundary onerror={(err) => handleStageError(err instanceof Error ? err.message : String(err))}>
          <ActiveStage
            backend={stage.backend}
            grid={runtime.grid}
            screen={runtime.state}
            onReady={prepareCanvas}
            onBackendReady={handleBackendReady}
            onError={handleStageError}
          />
        </svelte:boundary>
      {/key}
    {/if}
  </div>
  <div class="accessible" role="document" aria-label="Current product content">
    {runtime?.screenDescription ?? ""}
  </div>
  <div class="accessible" aria-label="Terminal controls">
    {#if runtime}
      {#each runtime.regions as region (region.id)}
        {#if region.href}
          <a
            data-action={region.id}
            href={region.href}
            onclick={(event) => {
              event.preventDefault();
              if (event.detail === 0 && runtime) runtime.state.keyboard = true;
              region.callback();
            }}
            onfocus={() => runtime?.focusRegion(region.id)}
            onmouseenter={() => runtime?.hoverRegion(region.id)}
            onmouseleave={() => runtime?.hoverRegion(null)}
          >
            {region.label}
          </a>
        {:else}
          <button
            type="button"
            data-action={region.id}
            role={region.range ? "slider" : undefined}
            aria-valuemin={region.range ? 0 : undefined}
            aria-valuemax={region.range ? 100 : undefined}
            aria-valuenow={region.range ? Math.round((region.value ?? 0) * 100) : undefined}
            onclick={(event) => {
              event.preventDefault();
              if (event.detail === 0 && runtime) runtime.state.keyboard = true;
              region.callback();
            }}
            onfocus={() => runtime?.focusRegion(region.id)}
            onmouseenter={() => runtime?.hoverRegion(region.id)}
            onmouseleave={() => runtime?.hoverRegion(null)}
          >
            {region.label}
          </button>
        {/if}
      {/each}
    {/if}
  </div>
  <div class="accessible" role="status" aria-live="polite">{runtime?.state.statusText ?? ""}</div>
  <label for="terminal-input" class="accessible">Sovexa explorer command</label>
  <input
    bind:this={commandInput}
    id="terminal-input"
    value={runtime?.state.command ?? ""}
    autocomplete="off"
    autocapitalize="characters"
    spellcheck="false"
    maxlength="64"
    aria-label="Terminal command. Press Enter to send."
    oninput={(event) => {
      const target = event.currentTarget as HTMLInputElement;
      if (performance.now() <= suppressSlashUntil) {
        suppressSlashUntil = 0;
        if (target.value.startsWith("/")) {
          target.value = target.value.slice(1);
        }
      } else {
        suppressSlashUntil = 0;
      }
      runtime?.setCommand(target.value);
    }}
    onfocus={() => {
      if (runtime) {
        runtime.state.commandFocused = true;
        runtime.state.focus = "command";
      }
    }}
    onblur={() => {
      if (runtime) runtime.state.commandFocused = false;
      scheduleResize();
    }}
  />
  {#if failed}
    <div id="fallback">
      <p class="plain-note">
        GPU LINK DOWN. PLAIN RENDER.
        <button type="button" onclick={() => location.reload()}>RECONNECT ↵</button>
        <a href="https://github.com/sovexa-org" target="_blank" rel="noopener noreferrer">SOVEXA ON GITHUB ↗</a>
      </p>
      <div bind:this={plainHost} class="plain-host"></div>
    </div>
  {/if}
</main>
