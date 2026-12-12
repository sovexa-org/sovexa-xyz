import { AmbientAudio } from "./audio.svelte";
import {
  categories,
  detailCopy,
  freePlan,
  LINKS,
  modes,
  overview,
  phosphors,
  cases,
  shortcuts,
  coachSteps,
  team,
  type CaseStudy,
  type CategoryId,
  type DialogId,
  type ModeId,
  type PaletteId,
  type Story,
} from "./content.svelte";
import { installDebugHook, clearDebugHook } from "./debug-hooks.svelte";
import {
  formatBackendLabel,
  normalizeBackendId,
  type GraphicsBackendId,
} from "./gpu/capabilities";
import { LabSurface, sceneRect, specimens } from "./world/lab-scene";
import { CELL_WIDTH, CELL_HEIGHT } from "./glyphs.svelte";
import { GlyphMatrix } from "./glyph-matrix.svelte";
import { IntroSequence } from "./intro.svelte";
import { resolveLayout } from "./layout.svelte";
import { regionAt, type Region } from "./regions.svelte";
import { SignalPlayer } from "./signal.svelte";
import type { SceneView } from "./scene-view.svelte";
import {
  DEFAULT_LENS,
  DEFAULT_GLOW,
  paintTerminal,
  TerminalState,
  wrapText,
  type PaintDeps,
} from "./terminal-paint.svelte";
import { worldFor } from "./stations";
import { TIMING } from "./timing";

const SAVED_KEY = "sovexa-saved-v1";

/** Extra URL fragments the reference accepts for each world.
 *
 * The canonical fragment is the mode's own slug; these are the friendlier words
 * the reference also answers to, so a link copied from its own docs or from an
 * old bookmark still lands on the right screen.
 */
const SLUG_ALIASES: Record<string, ModeId> = {
  // Current slugs - the fragments the strip and the site actually produce.
  overview: "cloud",
  library: "team",
  method: "apps",
  // Backwards compatible fragments from the first version of the terminal. A link
  // shared with any of these still lands on the right segment.
  agent: "cloud",
  ida: "cloud",
  idamcp: "cloud",
  mcp: "cloud",
  tool: "team",
  tools: "team",
  weights: "team",
  evidence: "apps",
  prove: "apps",
  binary: "apps",
};

/** Compares region lists so idle repaints do not re-trigger reactive DOM updates.
 * @param previous readonly Region[] previously published regions
 * @param next readonly Region[] freshly painted regions
 * @returns boolean whether geometry, labels, and control metadata are unchanged
 */
function sameRegions(previous: readonly Region[], next: readonly Region[]): boolean {
  if (previous.length !== next.length) return false;
  for (let index = 0; index < next.length; index += 1) {
    const a = previous[index];
    const b = next[index];
    if (
      a.id !== b.id ||
      a.x !== b.x ||
      a.y !== b.y ||
      a.w !== b.w ||
      a.h !== b.h ||
      a.label !== b.label ||
      a.href !== b.href ||
      a.range !== b.range ||
      a.value !== b.value
    ) {
      return false;
    }
  }
  return true;
}

/** Formats supported graphics backends concisely to fit single-line dock logs.
 * @param supported readonly GraphicsBackendId[] probed browser graphics tiers
 * @returns string compact slash-separated backend summary
 */
function formatSupportedGraphicsList(supported: readonly GraphicsBackendId[]): string {
  return supported
    .map((backend) => (backend === "canvas2d" ? "2D" : formatBackendLabel(backend)))
    .join("/");
}

/** Resolves a URL fragment to the world it names.
 * @param fragment string fragment without the leading '#'
 * @returns ModeId | null the world, or null when the fragment names none
 */
function modeForFragment(fragment: string): ModeId | null {
  if (!fragment) return null;
  const direct = (Object.keys(modes) as ModeId[]).find(
    (id) => id === fragment || modes[id].slug === fragment,
  );
  return direct ?? SLUG_ALIASES[fragment] ?? null;
}

/** Owns terminal state, input routing and the paint loop for the CRT explorer.
 *
 * `state` is a runes class, so the Threlte scene and the accessible mirror
 * read it directly through normal Svelte reactivity — the runtime never has to
 * push values anywhere. Everything else here (grid, players, DOM nodes, drag
 * scratch) is deliberately plain, because it is either a live object handle or
 * 60fps animation scratch that should not invalidate scene effects.
 */
export class TerminalRuntime {
  readonly state: TerminalState;
  reduced = $state(false);
  readonly signal: SignalPlayer;
  readonly audio = new AmbientAudio();
  /** The opening sequence: a byte field resolving into the lockup, drawn before the terminal. */
  readonly intro = new IntroSequence();
  regions = $state<Region[]>([]);
  grid = $state<GlyphMatrix>(new GlyphMatrix(1, 1));
  gridGeneration = $state(0);
  worldRect = $state({ ...worldFor(false) });
  get statusText(): string {
    return this.state.statusText;
  }
  readonly screenDescription = $derived.by(() => this.describeScreen());
  private view: SceneView | null = null;
  private frame = 0;
  private lastTime = 0;
  /** Set by any input that can change what is painted; cleared by a paint. */
  private dirty = true;
  /** Last 100ms cadence bucket painted while idle, for the stepped animations. */
  private lastIdleStep = -1;
  private commandHistory: string[] = [];
  private historyIndex = 0;
  private canvas: HTMLCanvasElement | null = null;
  /** Removes the canvas handlers installed by bindCanvas. */
  private canvasDetach: (() => void) | null = null;
  /** Removes the window and document listeners installed by start. */
  private windowDetach: (() => void) | null = null;
  private readonly lab = new LabSurface();
  private lastScenePaint = 0;
  private sceneZoom = 100;
  private dragY = 0;
  private dragX = 0;
  private dragPointerId: number | null = null;
  private touchPoints = new Map<number, { x: number; y: number }>();
  private pinchDistance = 0;
  private pinchRemainder = 0;
  private scanStartedAt = 0;
  /** Raw cursor position in normalised device space, which the smoothed
   * pointer eases toward. Kept separate from the smoothed value so a fast
   * flick still lands exactly under the cursor once the easing catches up. */
  private targetPointerX = 0;
  private targetPointerY = 0;
  /** Whether the next dialog should present as keyboard-driven. */
  private openFromKeyboard = true;
  private graphicsSupported: GraphicsBackendId[] = [];
  private graphicsSelector: ((target?: GraphicsBackendId) => void) | null = null;
  private readonly deps: PaintDeps;

  /** Creates the runtime with reduced-motion aware defaults.
   * @param options {reduced} motion preference resolved at boot
   */
  constructor(options: { reduced: boolean }) {
    this.reduced = options.reduced;
    this.signal = new SignalPlayer({ reduced: this.reduced });
    const layout = resolveLayout(innerWidth);
    this.state = new TerminalState({
      reduced: this.reduced,
      mobile: layout.mobile,
      saved: this.readSaved(),
    });
    this.grid = new GlyphMatrix(layout.cols, layout.rows);
    this.worldRect = { ...layout.worldRect };
    this.deps = {
      state: this.state,
      grid: this.grid,
      reduced: this.reduced,
      signal: this.signal,
      open: this.open,
      close: () => this.close(),
      link: this.link,
      openUrl: this.openUrl,
      setColor: this.setColor,
      previewColor: this.previewColor,
      toggleAuto: this.toggleAuto,
      toggleDiagram: this.toggleDiagram,
      toggleExpanded: this.toggleExpanded,
      zoomView: this.zoomView,
      resetView: this.resetView,
      startScan: this.startScan,
      endCoach: this.endCoach,
      toggleMosaic: this.toggleMosaic,
      toggleCrt: this.toggleCrt,
      cycleGraphics: () => this.graphicsSelector?.(),
      toggleSound: () => void this.toggleSound(),
      resetConfig: this.resetConfig,
      replayIntro: this.replayIntro,
      setMode: this.setMode,
      openStory: this.openStory,
      openColors: this.openColors,
      returnFromColors: this.returnFromColors,
      setCategory: this.setCategory,
      selectCase: this.selectCase,
      saveCase: this.saveCase,
      pageDetail: this.pageDetail,
      pageList: this.pageList,
      toggleSignal: this.toggleSignal,
      replaySignal: this.replaySignal,
      setGain: this.setGain,
      setLens: this.setLens,
      setGlow: this.setGlow,
      focusRegion: this.focusRegion,
      hoverRegion: this.hoverRegion,
      submitCommand: () => {
        const typed = this.state.command.trim();
        if (typed) this.runCommand(typed);
        else this.focusCommand();
      },
      focusCommand: this.focusCommand,
      audio: this.audio,
    };
  }

  /** Reads the saved idea list from local storage, discarding unknown ids.
   * @returns string[] validated saved example ids
   */
  private readSaved(): string[] {
    try {
      const raw: unknown = JSON.parse(localStorage.getItem(SAVED_KEY) ?? "[]");
      if (!Array.isArray(raw)) return [];
      return [...new Set(raw)].filter((id): id is string =>
        cases.some((study) => study.id === id),
      );
    } catch {
      localStorage.removeItem(SAVED_KEY);
      return [];
    }
  }


  /** Wires pointer, wheel and focus handling onto the WebGL canvas.
   * @param canvas HTMLCanvasElement the Threlte renderer draws into
   * @returns void
   */
  bindCanvas(canvas: HTMLCanvasElement): void {
    // Re-binding happens whenever the canvas is recreated (a breakpoint change
    // remounts the Canvas component), so detach any previous handlers first.
    this.canvasDetach?.();
    this.touchPoints.clear();
    this.dragPointerId = null;
    this.state.dragging = false;
    this.canvas = canvas;
    // Handlers are kept so dispose() can remove them. An inline arrow cannot be
    // removed later, which would leave the canvas holding a reference to a
    // runtime that has already been torn down.
    const onPointerMove = (event: PointerEvent): void => {
      this.dirty = true;
      this.handlePointerMove(event);
    };
    const onPointerDown = (event: PointerEvent): void => {
      this.dirty = true;
      this.handlePointerDown(event);
    };
    const onRelease = (event: PointerEvent): void => {
      if (event.pointerType === "touch") {
        this.releaseTouch(event);
        return;
      }
      if (!event.isPrimary) return;
      this.dirty = true;
      this.state.dragging = false;
      this.dragPointerId = null;
    };
    const onLeave = (): void => {
      this.dirty = true;
      // The reference recentres the lens when the cursor leaves the canvas, so
      // the glass settles instead of holding its last offset.
      this.hoverRegion(null);
      this.state.overScene = false;
      this.targetPointerX = 0;
      this.targetPointerY = 0;
    };
    const onWheel = (event: WheelEvent): void => {
      // The reference only claims the wheel when the cursor is over the 3D
      // field, the screen is ready and no dialog is open. Everywhere else the
      // event is left alone so the page scrolls normally; swallowing it
      // unconditionally would trap the wheel over the surrounding page.
      const point = this.locate(event.clientX, event.clientY);
      if (!this.wheelTargets(point)) return;
      event.preventDefault();
      this.dirty = true;
      this.view?.zoom(event.deltaY > 0 ? 1 : -1);
    };
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointerup", onRelease);
    canvas.addEventListener("pointercancel", onRelease);
    canvas.addEventListener("lostpointercapture", onRelease);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    this.canvasDetach = () => {
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onRelease);
      canvas.removeEventListener("pointercancel", onRelease);
      canvas.removeEventListener("lostpointercapture", onRelease);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("wheel", onWheel);
    };
  }

  /** Updates the reduced-motion preference live and settles any in-flight motion.
   * @param reduced boolean whether reduced motion is preferred
   * @returns void
   */
  setReduced(reduced: boolean): void {
    if (this.reduced === reduced) return;
    this.reduced = reduced;
    this.deps.reduced = reduced;
    this.signal.setReduced(reduced);
    this.state.auto = !reduced;
    this.dirty = true;
    if (reduced) {
      if (this.state.phase !== "ready") {
        this.state.phase = "ready";
        this.state.ready = true;
        this.state.boot = 1;
        this.state.worldVisibility = 0;
        this.state.pendingFocus ??= this.state.mode;
        document.body.dataset.ready = "true";
      }
      if (this.state.scanning) {
        this.state.scanning = false;
        this.view?.setScan(-1);
      }
      this.state.pointerX = 0;
      this.state.pointerY = 0;
      this.view?.setPointer(0, 0);
    }
  }

  /** Registers the Threlte scene so runtime actions can reach it.
   * @param view SceneView handle published by the scene
   * @returns void
   */
  setSceneView(view: SceneView): void {
    this.view = view;
  }

  /** Syncs the active and supported browser graphics backends with the UI.
   * @param active GraphicsBackendId active graphics tier
   * @param supported readonly GraphicsBackendId[] tiers available in this browser
   * @param onSelect (target?: GraphicsBackendId) => void switches or cycles backends
   * @returns void
   */
  setGraphicsContext(
    active: GraphicsBackendId,
    supported: readonly GraphicsBackendId[],
    onSelect: (target?: GraphicsBackendId) => void,
  ): void {
    this.state.graphicsLabel = formatBackendLabel(active);
    this.graphicsSupported = [...supported];
    this.graphicsSelector = onSelect;
    this.dirty = true;
  }

  /** Handles pointer movement over the canvas: hover, live preview and orbit.
   * @param event PointerEvent pointer movement
   * @returns void
   */
  private handlePointerMove(event: PointerEvent): void {
    const point = this.locate(event.clientX, event.clientY);
    // Record the raw position as the easing target. The frame loop moves the
    // smoothed pointer toward it and feeds that one value to both the glass
    // shader and hit-testing, which is how the reference keeps the lens, the
    // hover target and the click target in agreement.
    this.targetPointerX = point.u;
    this.targetPointerY = point.v;
    this.state.overScene = this.wheelTargets(point);
    if (event.pointerType === "touch" && this.touchPoints.has(event.pointerId)) {
      this.touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.touchPoints.size === 2) {
        const [first, second] = [...this.touchPoints.values()];
        const distance = Math.hypot(second.x - first.x, second.y - first.y);
        if (this.pinchDistance > 0) {
          const size = this.scenePixelSize();
          const step = Math.max(12, (size?.width ?? 200) * 0.06);
          this.pinchRemainder += distance - this.pinchDistance;
          const steps = Math.trunc(this.pinchRemainder / step);
          if (steps) {
            this.zoomView(-steps);
            this.pinchRemainder -= steps * step;
          }
        }
        this.pinchDistance = distance;
        this.state.dragging = false;
        return;
      }
      if (this.state.dragging && this.dragPointerId === event.pointerId) {
        this.rotateBy(event.clientX - this.dragX, event.clientY - this.dragY);
        this.dragX = event.clientX;
        this.dragY = event.clientY;
      }
      return;
    }
    if (this.state.dragging && event.isPrimary) {
      this.rotateBy(event.clientX - this.dragX, event.clientY - this.dragY);
      this.dragX = event.clientX;
      this.dragY = event.clientY;
      return;
    }
    const region = regionAt(this.regions, point);
    this.hoverRegion(region?.id ?? null);
    if (this.state.dialog === "colors" && region?.id.startsWith("color-")) {
      this.previewColor(region.id.slice(6));
    }
  }

  /** Handles a pointer press: focus the canvas, then activate or start a drag.
   * @param event PointerEvent pointer press
   * @returns void
   */
  private handlePointerDown(event: PointerEvent): void {
    if (event.pointerType === "touch") {
      if (event.button !== 0) return;
      const point = this.locate(event.clientX, event.clientY);
      if (!event.isPrimary) {
        if (this.touchPoints.size !== 1 || !this.wheelTargets(point)) return;
        this.canvas?.setPointerCapture(event.pointerId);
        this.touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const [first, second] = [...this.touchPoints.values()];
        this.pinchDistance = Math.hypot(second.x - first.x, second.y - first.y);
        this.pinchRemainder = 0;
        this.state.dragging = false;
        return;
      }
      this.canvas?.focus({ preventScroll: true });
      if (this.activateAt(point) || !this.wheelTargets(point)) return;
      this.canvas?.setPointerCapture(event.pointerId);
      this.touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
      this.dragPointerId = event.pointerId;
      this.dragX = event.clientX;
      this.dragY = event.clientY;
      this.state.dragging = true;
      return;
    }
    if (!event.isPrimary || event.button !== 0) return;
    this.canvas?.focus({ preventScroll: true });
    const point = this.locate(event.clientX, event.clientY);
    if (this.activateAt(point) || !this.wheelTargets(point)) return;
    this.canvas?.setPointerCapture(event.pointerId);
    this.dragPointerId = event.pointerId;
    this.dragX = event.clientX;
    this.dragY = event.clientY;
    this.state.dragging = true;
  }

  /** Scales drag movement to the 3D viewport so the same swipe turns by the
   * same angle on phones, tablets, and desktop screens. */
  private rotateBy(dx: number, dy: number): void {
    const size = this.scenePixelSize();
    if (!size) return;
    this.setRotation(this.state.rotation + (dx / size.width) * Math.PI * 2);
    this.setPitch(this.state.pitch - (dy / size.height) * Math.PI);
  }

  private scenePixelSize(): { width: number; height: number } | null {
    const bounds = this.canvas?.getBoundingClientRect();
    if (!bounds?.width || !bounds.height) return null;
    const rect = sceneRect(this.state.mobile, this.state.expanded);
    return {
      width: (bounds.width * rect.w) / this.grid.cols,
      height: (bounds.height * rect.h) / this.grid.rows,
    };
  }

  private releaseTouch(event: PointerEvent): void {
    if (!this.touchPoints.delete(event.pointerId)) return;
    this.dirty = true;
    this.pinchDistance = 0;
    this.pinchRemainder = 0;
    if (this.touchPoints.size === 1) {
      const [pointerId, point] = [...this.touchPoints.entries()][0];
      this.dragPointerId = pointerId;
      this.dragX = point.x;
      this.dragY = point.y;
      this.state.dragging = true;
    } else {
      this.dragPointerId = null;
      this.state.dragging = false;
    }
  }

  /** Recomputes grid size and world viewport for the current window size.
   * The grid is replaced only when the cell count actually changes.
   * @returns void
   */
  resize(): void {
    this.dirty = true;
    const layout = resolveLayout(innerWidth);
    this.state.mobile = layout.mobile;
    this.worldRect = { ...layout.worldRect };
    if (this.grid.cols !== layout.cols || this.grid.rows !== layout.rows) {
      this.grid = new GlyphMatrix(layout.cols, layout.rows);
      this.deps.grid = this.grid;
      this.gridGeneration += 1;
    }
    this.view?.reflow(layout.cols, layout.rows, layout.worldRect);
  }

  /** Publishes a status line to the terminal log and screen readers.
   * @param message string human readable status
   * @returns void
   */
  setStatus(message: string): void {
    this.dirty = true;
    this.state.log = message.toUpperCase();
    this.state.logAt = performance.now();
    this.state.statusText = message;
  }

  /** Opens a dialog, resetting its paging and choosing an initial focus.
   * The reference marks the focused control with a leading `>` only when the
   * dialog was opened from the keyboard; a command typed into the prompt opens
   * the same dialog without any marker, so the input source is explicit here.
   * @param dialog DialogId dialog to display
   * @param message Story | null optional copy for the message dialog
   * @param fromKeyboard boolean whether a key opened this dialog
   * @returns void
   */
  open = (dialog: DialogId, message: Story | null = null, fromKeyboard = this.openFromKeyboard): void => {
    if (!this.state.dialog) this.state.modalOrigin = this.state.focus ?? this.state.mode;
    if (this.state.dialog === "signal") this.signal.close();
    const now = performance.now();
    this.state.dialogFrom =
      this.state.dialogClosing > 0 && !this.reduced ? Math.max(1, this.state.dialogShown) : 1;
    this.state.hover = null;
    this.state.dialog = dialog;
    this.state.message = message;
    this.state.dialogStart = now;
    if (this.state.dialogFrom === 1) this.state.dialogShown = 0;
    this.state.detailStart = now;
    this.state.detailUntil = now + Math.max(TIMING.DIALOG_OPEN, TIMING.SHIMMER_REVEAL);
    this.state.dialogClosing = 0;
    this.dirty = true;
    this.state.selection = 0;
    this.state.listPage = 0;
    this.state.detailPage = 0;
    this.state.detailPages = 1;
    this.state.worldVisibility = 0;
    this.state.commandFocused = false;
    this.state.focus = null;
    this.state.keyboard = fromKeyboard;
    this.state.pendingFocus =
      dialog === "signal"
        ? "signal-play"
        : dialog === "team"
          ? "team-return"
          : dialog === "config"
            ? "gain"
            : dialog === "help"
              ? "guide-return"
              : dialog === "colors"
                ? `color-${this.state.color}`
                : dialog === "list" || dialog === "saved"
                  ? "@list"
                  : "@detail";
    if (dialog === "signal") {
      this.signal.open(this.state.dialogStart);
      this.setStatus(
        "Signal acquired. A hex dump resolves into its own message. P pauses, 0 replays, Escape returns.",
      );
    }
    this.audio.tick();
    if (dialog === "help") this.advanceCoach("help-open");
  };

  /** Closes the active dialog after its collapse animation.
   * @param then (() => void) | null optional follow-up action
   * @returns void
   */
  close = (then: (() => void) | null = null): void => {
    this.state.hover = null;
    const closing = this.state.dialog;
    if (!closing) return;
    this.dirty = true;
    if (closing === "signal") this.signal.close();
    if (this.reduced) {
      this.state.dialog = null;
      this.state.dialogClosing = 0;
      this.state.dialogFrom = 1;
      this.state.worldVisibility = 1;
      this.state.pendingFocus = this.state.modalOrigin;
      then?.();
    } else {
      this.pendingClose = then;
      this.state.dialogClosing = performance.now();
    }
    this.audio.tick();
    if (closing === "help") this.advanceCoach("help-close");
  };

  private pendingClose: (() => void) | null = null;

  /** Opens a supported Sovexa destination in a new tab.
   * @param key keyof typeof LINKS destination shortcut
   * @returns void
   */
  /** Opens any absolute URL in a new tab.
   *
   * `link` only knows the four keys in LINKS. Team members have their own profiles,
   * so this takes the URL itself rather than growing the key map per person.
   *
   * @param href string absolute URL to open
   * @param label string what to call it in the status line
   * @returns void
   */
  openUrl = (href: string, label: string): void => {
    window.open(href, "_blank", "noopener,noreferrer");
    this.setStatus(`${label} opens in a new tab.`);
  };

  link = (key: keyof typeof LINKS): void => {
    window.open(LINKS[key], "_blank", "noopener,noreferrer");
    this.setStatus(
      `${key === "start" ? "The Sovexa org" : key === "home" ? "Sovexa" : key} opens in a new tab.`,
    );
  };

  /** Switches the active product world and syncs the URL fragment.
   * @param mode ModeId world to display
   * @returns void
   */
  setMode = (mode: ModeId): void => {
    if (this.state.mode === mode) return;
    this.state.mode = mode;
    this.state.sceneStart = performance.now();
    this.restoreCamera();
    this.state.category = modes[mode].category;
    this.state.pageStart = this.state.sceneStart;

    try {
      history.replaceState(null, "", `#${modes[mode].slug}`);
    } catch {
      /* file:// and sandboxed frames reject replaceState; the fragment is cosmetic. */
    }
    this.setStatus(`${modes[mode].menu} / ${modes[mode].name}`);
    this.advanceCoach("mode-change");
  };

  /** Switches world and moves focus onto that world's own control.
   *
   * The reference runs its mode change and then its focus move, which is what
   * puts the `>` keyboard marker on the world you just selected. Calling
   * `setMode` alone leaves the marker wherever it was, so the bar that is now
   * active is the one that looks inactive.
   *
   * @param mode ModeId world to select and focus
   * @returns void
   */
  selectWorld = (mode: ModeId): void => {
    this.setMode(mode);
    this.focusRegion(mode);
  };

  /** Applies a phosphor palette immediately.
   * @param id PaletteId palette to activate
   * @returns void
   */
  setColor = (id: PaletteId): void => {
    const phosphor = phosphors.find((entry) => entry.id === id);
    if (!phosphor) return;
    this.state.color = id;
    this.state.colorPreview = null;
    this.state.palette = phosphor;
    this.setStatus(`${phosphor.label} phosphor selected.`);
    this.audio.tick();
  };

  /** Previews a palette without committing it.
   * @param id string palette id under the pointer, or null to clear
   * @returns void
   */
  previewColor = (id: string | null): void => {
    if (this.state.dialog !== "colors" || this.state.dialogClosing) return;
    if (!id) return;
    const phosphor = phosphors.find((entry) => entry.id === id);
    if (!phosphor || this.state.colorPreview === phosphor.id) return;
    this.state.colorPreview = phosphor.id;
    this.state.palette = phosphor;
    this.state.statusText = `${phosphor.label} live preview. Enter keeps it; Escape restores ${this.state.color}.`;
  };

  /** Opens the colour picker, remembering where it was opened from.
   * @returns void
   */
  openColors = (): void => {
    this.state.colorPreview = null;
    this.state.colorReturn = this.state.dialog;
    this.open("colors");
  };

  /** Cancels a colour preview and returns to the previous dialog.
   * @returns void
   */
  returnFromColors = (): void => {
    const previous = this.state.colorReturn;
    const origin = this.state.modalOrigin;
    this.state.colorReturn = null;
    this.state.colorPreview = null;
    const phosphor = phosphors.find((entry) => entry.id === this.state.color);
    if (phosphor) this.state.palette = phosphor;
    this.close(() => {
      if (!previous) return;
      this.open(previous);
      this.state.modalOrigin = origin;
      if (previous === "config") this.state.pendingFocus = "config-color";
    });
  };

  /** Opens the story dialog for the active world.
   * @returns void
   */
  openStory = (): void => {
    this.open("usp", modes[this.state.mode].story);
  };

  /** Switches the examples category tab.
   * @param category CategoryId tab to activate
   * @returns void
   */
  setCategory = (category: CategoryId): void => {
    // The three category tabs and the three segments are the same three things, now
    // that each segment names the category whose own description names it back.
    // Picking a tab is therefore picking a segment, and routing through setMode keeps
    // the strip and the dialog agreeing: setting only the category left the strip on
    // one segment while the tab highlighted another and the session bay listed a
    // third's operations. setMode returns early when the segment is already active,
    // so the category is written directly in that case rather than being lost.
    const mode = (Object.keys(modes) as ModeId[]).find((id) => modes[id].category === category);
    if (mode && mode !== this.state.mode) this.setMode(mode);
    else this.state.category = category;
    this.state.selection = 0;
    this.state.listPage = 0;
    this.state.pendingFocus = "@list";
    this.dirty = true;
    this.audio.tick();
  };

  /** Opens a case study's detail dialog.
   * @param study CaseStudy example selected from the list
   * @returns void
   */
  selectCase = (study: CaseStudy): void => {
    this.open("message", study);
    this.setStatus(`Open: ${study.title}.`);
  };

  /** Saves an example id to local storage.
   * @param study CaseStudy example to keep on this device
   * @returns void
   */
  saveCase = (study: CaseStudy): void => {
    if (this.state.saved.includes(study.id)) {
      this.setStatus("Already pinned. Type PINNED to find it.");
      return;
    }
    this.state.saved = [...this.state.saved, study.id];
    let persisted = true;
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(this.state.saved));
    } catch {
      persisted = false;
    }
    this.setStatus(
      persisted
        ? "Pinned on this device. Type PINNED to return to it."
        : "Pinned for this session.",
    );
    this.audio.tick();
  };

  /** Toggles model animation and graph traversal.
   * @returns void
   */
  toggleAuto = (): void => {
    if (this.reduced) {
      this.setStatus("Motion is off while reduced motion is enabled.");
      return;
    }
    this.state.auto = !this.state.auto;
    this.setStatus(this.state.auto ? "Motion on." : "Motion paused.");
    this.audio.tick();
  };

  /** Toggles between ASCII characters and character-block raster.
   * @returns void
   */
  toggleMosaic = (): void => {
    this.state.mosaic = !this.state.mosaic;
    this.setStatus(`Raster: ${this.state.mosaic ? "Unicode blocks" : "ASCII characters"}.`);
    this.audio.tick();
  };

  /** Toggles scanlines and their animated field.
   * @returns void
   */
  toggleCrt = (): void => {
    this.state.crt = !this.state.crt;
    this.setStatus(`Scanlines ${this.state.crt ? "on" : "off"}.`);
    this.audio.tick();
  };

  /** Toggles the ambient drone.
   * @returns Promise<void> audio state update
   */
  toggleSound = async (): Promise<void> => {
    try {
      const on = await this.audio.toggle();
      this.setStatus(on ? "Ambient audio on." : "Ambient audio off.");
    } catch {
      this.setStatus("Audio is unavailable in this browser.");
    }
  };

  /** Pauses or resumes the secret ASCII loop.
   * @returns void
   */
  toggleSignal = (): void => {
    const playing = this.signal.toggle(performance.now());
    this.setStatus(playing ? "Signal scrolling. P pauses." : "Signal held. P resumes.");
    this.audio.tick();
  };

  /** Restarts the secret ASCII loop from the first frame.
   * @returns void
   */
  replaySignal = (): void => {
    this.signal.replay(performance.now());
    this.setStatus("Replaying the signal.");
    this.audio.tick();
  };

  /** Restores every display setting to its original value.
   * @returns void
   */
  resetConfig = (): void => {
    this.state.gain = 1;
    this.state.lens = DEFAULT_LENS;
    this.state.glow = DEFAULT_GLOW;
    this.state.crt = true;
    this.state.mosaic = true;
    this.state.auto = !this.reduced;
    this.restoreCamera();
    // setColor already announces the palette and ticks; this overrides that
    // message with the fuller one, so no extra tick is needed here.
    this.setColor("silver");
    this.setStatus("Silver phosphor and original display settings restored.");
  };

  /** Restarts the intro/reveal sequence.
   * @returns void
   */
  replayIntro = (): void => {
    this.signal.close();
    this.state.dialog = null;
    this.state.dialogClosing = 0;
    this.state.dialogFrom = 1;
    this.pendingClose = null;
    this.state.commandFocused = false;
    this.state.expanded = false;
    this.state.phase = this.reduced ? "ready" : "intro";
    this.state.ready = this.reduced;
    document.body.dataset.ready = String(this.state.ready);
    this.state.boot = this.reduced ? 1 : 0;
    this.state.revealAt = 0;
    this.state.focus = null;
    this.state.pendingFocus = null;
    this.intro.reset();
    this.state.worldVisibility = 0;
    this.dirty = true;
    if (this.reduced) this.setStatus("Introduction is skipped because reduced motion is enabled.");
  };

  /** Starts the four-step SOVA coach - a non-blocking banner at the top of
   * the grid that advances when the user does each prompted action. Reached
   * from the H hotkey, the TOUR/TUTORIAL/GUIDE/HOW commands, and the first-
   * visit auto-open.
   * @returns void
   */
  startCoach = (): void => {
    if (this.state.expanded) this.toggleExpanded();
    this.state.coachStep = 0;
    this.state.coachActive = true;
    // The first step asks the reader to switch segments; the baseline is the
    // segment that was active the moment the tour began, so a switch in any
    // direction advances the step.
    this.state.coachBaselineMode = this.state.mode;
    this.setStatus("Sova is on. Press the highlighted keys to walk through.");
  };

  /** Ends the coach without walking further. Marks the tour seen so the
   * first-visit auto-open never re-fires; the H key still restarts it on
   * demand. Called by ESC when the banner is up and no dialog is open, by
   * the final step's own ESC, and by startCoach only if the previous
   * tour was never ended cleanly.
   * @returns void
   */
  endCoach = (): void => {
    if (!this.state.coachActive) return;
    this.state.coachActive = false;
    if (this.state.focus === "coach-dismiss") this.focusRegion(this.state.mode);
    this.markTourSeen();
    this.setStatus("Sova dismissed. Press H anytime to replay.");
  };

  /** Advances the coach if the current step's trigger matches the just-fired
   * event. The runtime calls this from setMode (mode-change), from open
   * (help-open) and from close (help-close); no-ops if the coach is off or
   * the triggers do not match.
   *
   * On the last step (trigger === "none") the coach stays until the user
   * dismisses it; on any earlier step a matching trigger increments the
   * step and resets the mode baseline for the next step.
   *
   * @param trigger CoachTrigger the event that just happened
   * @returns void
   */
  advanceCoach = (trigger: "mode-change" | "help-open" | "help-close"): void => {
    if (!this.state.coachActive) return;
    const current = coachSteps[this.state.coachStep];
    if (!current || current.trigger !== trigger) return;
    const nextIndex = this.state.coachStep + 1;
    if (nextIndex >= coachSteps.length) {
      this.endCoach();
      return;
    }
    this.state.coachStep = nextIndex;
    this.state.coachBaselineMode = this.state.mode;
  };

  /** Writes the 'tour seen' marker to localStorage so the auto-open never
   * re-fires on a return visit. Guarded against SSR and against storage
   * APIs blocked by private-mode or site data settings. */
  private markTourSeen(): void {
    try {
      window.localStorage?.setItem("sovexa-tour-seen", "1");
    } catch {
      // Storage blocked (private browsing, site data denied); the tour will
      // simply auto-open again next session, which is a harmless degradation.
    }
  }

  /** True if the tour has been shown to this visitor (via localStorage flag)
   * or if storage is unreadable. Guarded against SSR. */
  private tourSeen(): boolean {
    try {
      return window.localStorage?.getItem("sovexa-tour-seen") === "1";
    } catch {
      return true;
    }
  }

  /** Guard so `scheduleFirstVisitTour` fires its setTimeout exactly once per
   * mount; the first `state.ready` transition sets it true, later transitions
   * (an intro replay) skip the scheduling path. */
  private tourScheduled = false;

  /** Starts the coach ~1.6 s after the ready signal fires on a first visit.
   * Returning visitors (localStorage flag set) never see it; the H key or the
   * TOUR command still reach it on demand. The delay lets the reveal animation
   * settle so the opening frame reads as finished before the banner appears.
   * A dialog the visitor opens in that window suppresses the start; the timer
   * itself is not cleared, the callback checks state at fire time. */
  private scheduleFirstVisitTour(now: number): void {
    if (this.tourScheduled) return;
    if (this.tourSeen()) return;
    void now; // retained for symmetry with other tick-triggered helpers
    this.tourScheduled = true;
    setTimeout(() => {
      if (this.state.dialog !== null || this.state.expanded) return;
      if (this.tourSeen()) return;
      this.startCoach();
    }, 1600);
  }

  /** Skips the intro or jumps the reveal to its end.
   * @returns void
   */
  skipIntro = (): void => {
    if (this.state.phase === "intro") this.intro.skip(performance.now());
    else if (this.state.phase === "reveal") {
      this.state.revealAt = performance.now() - TIMING.REVEAL_DURATION;
      this.state.sceneStart = this.state.revealAt;
    }
    this.dirty = true;
  };

  /** Sets phosphor gain.
   * @param value number 0-1 track position
   * @returns void
   */
  setGain = (value: number): void => {
    this.state.gain = 0.6 + value * 1.2;
    this.dirty = true;
  };

  /** Sets lens curvature.
   * @param value number 0-1 track position
   * @returns void
   */
  setLens = (value: number): void => {
    this.state.lens = value * 0.18;
    this.dirty = true;
  };

  /** Sets glyph glow.
   * @param value number 0-1 track position
   * @returns void
   */
  setGlow = (value: number): void => {
    this.state.glow = value * 1.4;
    this.dirty = true;
  };

  /** Pages the detail dialog.
   * @param delta number page step
   * @returns void
   */
  pageDetail = (delta: number): void => {
    const now = performance.now();
    this.state.detailPage = Math.max(
      0,
      Math.min(this.state.detailPages - 1, this.state.detailPage + delta),
    );
    // Page turns start streaming immediately without re-running the initial open delay.
    this.state.detailStart = now - TIMING.DETAIL_DELAY;
    this.state.detailUntil = now + 2200;
    this.state.pendingFocus = "@detail";
    this.dirty = true;
    this.audio.tick();
  };

  /** Pages the examples list.
   * @param delta number page step
   * @returns void
   */
  pageList = (delta: number): void => {
    const pages = Math.max(
      1,
      Math.ceil(this.listFor(this.state.dialog === "saved").length / 4),
    );
    this.state.listPage = Math.max(0, Math.min(pages - 1, this.state.listPage + delta));
    this.state.selection = this.state.listPage * 4;
    this.dirty = true;
    this.audio.tick();
  };

  /** Resolves the list currently shown in the examples dialog.
   * @param savedOnly boolean whether the saved list is open
   * @returns CaseStudy[] ordered examples
   */
  listFor(savedOnly: boolean): CaseStudy[] {
    if (savedOnly)
      return this.state.saved
        .map((id) => cases.find((study) => study.id === id))
        .filter((study): study is CaseStudy => Boolean(study));
    return cases.filter((study) => study.category === this.state.category);
  }

  /** Moves focus into the terminal command line.
   * @returns void
   */
  focusCommand = (): void => {
    if (this.state.expanded) this.toggleExpanded();
    this.state.commandFocused = true;
    this.state.focus = "command";
    this.state.hoverStart = performance.now();
    this.onCommandFocus?.();
  };

  private onCommandFocus: (() => void) | null = null;

  /** Registers the callback that focuses the hidden command input element.
   * @param handler () => void focus handler
   * @returns void
   */
  setCommandFocus(handler: () => void): void {
    this.onCommandFocus = handler;
  }

  /** Sets the command text typed into the terminal line.
   * @param value string command text
   * @returns void
   */
  setCommand(value: string): void {
    this.dirty = true;
    this.state.command = value;
  }

  /** Moves logical focus to a region id.
   * @param id string region identifier
   * @returns void
   */
  focusRegion = (id: string): void => {
    if (!this.regions.some((region) => region.id === id)) return;
    this.state.focus = id;
    this.state.pendingFocus = null;
    this.state.keyboard = true;
    this.state.hover = null;
    this.state.hoverStart = performance.now();
    this.dirty = true;
    if (id.startsWith("case-") && (this.state.dialog === "list" || this.state.dialog === "saved")) {
      this.state.selection = Math.max(
        0,
        this.listFor(this.state.dialog === "saved").findIndex((study) => `case-${study.id}` === id),
      );
    }
    if (this.state.dialog === "colors" && id.startsWith("color-")) this.previewColor(id.slice(6));
  };

  /** Sets or clears the hovered region id.
   * @param id string | null region under the pointer
   * @returns void
   */
  hoverRegion = (id: string | null): void => {
    if (this.state.hover === id) return;
    this.state.hover = id;
    this.state.hoverStart = performance.now();
    this.dirty = true;
  };

  /** Whether a wheel event at this grid point should zoom the world.
   *
   * Mirrors the reference's `wl()` test: the screen must be ready, no dialog may
   * be open, and the point must fall inside the embedded 3D viewport. Anything
   * else leaves the wheel to the page.
   *
   * @param point {x,y} grid coordinate under the cursor
   * @returns boolean whether the wheel belongs to the world
   */
  private wheelTargets(point: { x: number; y: number }): boolean {
    if (this.state.phase !== "ready" || this.state.dialog || this.state.diagram) return false;
    const rect = sceneRect(this.state.mobile, this.state.expanded);
    return (
      point.x >= rect.x &&
      point.x < rect.x + rect.w &&
      point.y >= rect.y &&
      point.y < rect.y + rect.h
    );
  }

  /** Converts a client pointer position into a barrel-distorted grid cell.
   * @param clientX number pointer x in client space
   * @param clientY number pointer y in client space
   * @returns {x,y,u,v} grid coordinate plus normalised device position
   */
  locate(clientX: number, clientY: number): { x: number; y: number; u: number; v: number } {
    const bounds = this.canvas?.getBoundingClientRect();
    if (!bounds || !bounds.width || !bounds.height) return { x: 0, y: 0, u: 0, v: 0 };
    const s = (clientX - bounds.left) / bounds.width;
    const r = 1 - (clientY - bounds.top) / bounds.height;
    const a = s * 2 - 1;
    const o = r * 2 - 1;
    if (this.state.graphicsLabel === formatBackendLabel("canvas2d")) {
      return { x: s * this.grid.cols, y: (1 - r) * this.grid.rows, u: a, v: o };
    }
    const l = a * (1 + o * o * this.state.lens);
    const c = o * (1 + a * a * this.state.lens * 0.72);
    const u = 1 - Math.min((a * a + o * o) * 0.45, 1);
    return {
      x: ((l + this.state.pointerX * 0.009 * u) * 0.5 + 0.5) * this.grid.cols,
      y: (1 - ((c + this.state.pointerY * 0.009 * u) * 0.5 + 0.5)) * this.grid.rows,
      u: s * 2 - 1,
      v: r * 2 - 1,
    };
  }

  toggleDiagram = (): void => {
    const state = this.state;
    if (state.dialog) return;
    state.expanded = false;
    state.diagram = !state.diagram;
    state.sceneStart = performance.now();
    state.focus = "diagram";
    this.setStatus(state.diagram ? "Graph view. V returns to 3D." : specimens[state.mode]);
  };

  toggleExpanded = (): void => {
    const state = this.state;
    if (state.dialog) return;
    this.endCoach();
    state.diagram = false;
    state.expanded = !state.expanded;
    state.sceneStart = performance.now();
    state.focus = "expand";
    this.setStatus(state.expanded
      ? state.mobile
        ? "Drag to rotate. Pinch to zoom. Escape returns to the lab."
        : "Drag to rotate. Escape returns to the lab."
      : specimens[state.mode]);
  };

  setRotation(value: number): void {
    this.state.rotation = value;
    this.dirty = true;
  }

  setPitch(value: number): void {
    this.state.pitch = Math.max(-1.4, Math.min(1.4, value));
    this.dirty = true;
  }

  zoomView = (direction: number): void => {
    this.view?.zoom(direction);
    this.dirty = true;
  };

  private restoreCamera(): void {
    this.state.rotation = 0;
    this.state.pitch = 0;
    this.state.sceneTime = 0;
    this.sceneZoom = 100;
    this.view?.resetView();
    this.dirty = true;
  }

  resetView = (): void => {
    this.restoreCamera();
    this.setStatus("View reset. Drag or use Shift + arrows to rotate.");
    this.audio.tick();
  };

  /** Moves focus to the region nearest a pointer position.
   * @param point {x,y} grid coordinate
   * @returns void
   */
  focusAt(point: { x: number; y: number }): void {
    const region = regionAt(this.regions, point);
    if (region) this.state.focus = region.id;
  }

  /** Activates the region under a grid coordinate.
   * @param point {x,y} grid coordinate that was clicked
   * @returns boolean whether a region handled the click
   */
  activateAt(point: { x: number; y: number }): boolean {
    const region = regionAt(this.regions, point);
    if (!region) return false;
    this.state.focus = region.id;
    this.state.keyboard = false;
    region.callback();
    return true;
  }

  /** Runs a terminal command using the reference vocabulary.
   * @param raw string user-entered command line
   * @returns void
   */
  runCommand = (raw: string): void => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    this.state.command = "";
    this.commandHistory.push(trimmed);
    // Keep the history bounded; a long session would otherwise grow it forever.
    if (this.commandHistory.length > 100) this.commandHistory.shift();
    this.historyIndex = this.commandHistory.length;
    // A command typed into the prompt opens dialogs unmarked in the reference,
    // unlike the same dialog reached by a key. The flag makes every open()
    // inside this command inherit that input source.
    this.openFromKeyboard = false;
    try {
      this.dispatchCommand(trimmed);
    } finally {
      this.openFromKeyboard = true;
    }
  };

  /** Routes one trimmed command to its effect.
   * @param trimmed string upper-cased command without surrounding space
   * @returns void
   */
  private dispatchCommand(trimmed: string): void {
    const [word = "", argument = ""] = trimmed.toUpperCase().split(/\s+/);
    // The strip now reads OVERVIEW / LIBRARY / METHOD, and the prompt accepts those
    // words plus the earlier vocabulary - so existing muscle memory still lands.
    if (["OVERVIEW", "LAB", "AGENT", "IDA", "IDAMCP", "MCP", "1", "01"].includes(word)) this.setMode("cloud");
    else if (["LIBRARY", "TOOLS", "WEIGHTS", "RELEASES", "2", "02"].includes(word)) this.setMode("team");
    else if (["METHOD", "BINARY", "EVIDENCE", "PROVE", "OUTPUT", "ARTIFACTS", "SIGS", "DECOMPILE", "3", "03"].includes(word)) this.setMode("apps");
    else if (["CASES", "EXAMPLES", "TASKS", "READ"].includes(word)) this.open("list");
    else if (word === "PINNED" || word === "SAVED") this.open("saved");
    else if (["ABOUT", "SOVEXA", "LAB-STORY", "STORY"].includes(word)) this.open("overview");
    else if (["TEAM", "WHO", "PEOPLE", "FOUNDERS"].includes(word)) this.open("team");
    else if (word === "HELP" || word === "?") this.open("help");
    else if (["TOUR", "TUTORIAL", "GUIDE", "HOW"].includes(word)) this.startCoach();
    else if (["ACCESS", "LICENCE", "LICENSE", "REQUIRES", "4", "04"].includes(word)) this.open("free", freePlan);
    else if (["CONFIG", "DISPLAY", "THEME", "5", "05"].includes(word)) this.open("config");
    else if (word === "SOUND" || word === "MUTE") void this.toggleSound();
    else if (word === "COLOR") {
      const match = phosphors.find((entry) => entry.id === argument.toLowerCase());
      if (match) this.setColor(match.id);
      else if (argument) this.setStatus(`Colors: ${phosphors.map((entry) => entry.label).join(", ")}.`);
      else this.openColors();
    } else if (word === "STORY" || word === "USP") this.openStory();
    else if (word === "INTRO" || word === "BOOT") this.replayIntro();
    else if (word === "SIGNAL" || word === "SECRET") this.open("signal");
    else if (["START", "ORG", "REPO", "INSTALL"].includes(word))
      this.link(word.toLowerCase() as keyof typeof LINKS);
    else if (word === "SCAN") this.startScan();
    else if (word === "RESET") this.resetView();
    else if (word === "EXPAND") this.toggleExpanded();
    else if (word === "GRAPH" || word === "3D") {
      if ((word === "GRAPH") !== this.state.diagram) this.toggleDiagram();
    } else if (word === "CLEAR") this.setStatus("Open a binary. Ask the database.");
    else if (["ASCII", "UNICODE", "MOSAIC", "BLOCKS"].includes(word)) {
      if (this.state.diagram) this.toggleDiagram();
      this.state.mosaic = word !== "ASCII";
      this.setStatus(this.state.mosaic ? "Unicode 3D view on." : "ASCII 3D view on.");
    } else if (["GPU", "GRAPHICS", "RENDER", "BACKEND"].includes(word)) {
      const requested = argument ? normalizeBackendId(argument) : null;
      const available = formatSupportedGraphicsList(this.graphicsSupported);
      if (argument && !requested) {
        this.setStatus(`Try GPU: ${available}.`);
      } else if (requested) {
        if (!this.graphicsSupported.includes(requested)) {
          this.setStatus(`${formatBackendLabel(requested)} unavailable. Try ${available}.`);
        } else {
          this.graphicsSelector?.(requested);
        }
      } else {
        this.setStatus(`GPU: ${this.state.graphicsLabel} (${available}).`);
      }
    } else {
      // Any operation the EXAMPLES panel lists is reachable by typing its name. The
      // panel shows twelve, and eleven of them used to answer "unknown command" - the
      // prompt recognised DECOMPILE only because the segment switch claimed that word
      // first. Matching here rather than adding eleven branches keeps the prompt and
      // the panel reading from the same list, so a new example is typeable the moment
      // it appears.
      const operation = cases.find(
        (entry) => entry.id.toUpperCase() === word || entry.title.split(" ")[0] === word,
      );
      if (operation) this.selectCase(operation);
      else this.setStatus(`Unknown command: ${word.slice(0, 18)}. Type HELP.`);
    }
    this.audio.tick();
  };

  /** Recalls a previous command from history.
   * @param direction number -1 for older, 1 for newer
   * @returns string command line to place in the input
   */
  recall(direction: number): string {
    this.historyIndex = Math.max(0, Math.min(this.commandHistory.length, this.historyIndex + direction));
    return this.commandHistory[this.historyIndex] ?? "";
  }

  /** Begins the sweep animation across the 3D field.
   * @returns void
   */
  startScan = (): void => {
    if (this.state.scanning) return;
    if (this.reduced) {
      this.view?.setScan(-1);
      this.setStatus("Scan complete.");
      this.audio.tick("scan");
      this.dirty = true;
      return;
    }
    this.state.scanning = true;
    this.state.scanProgress = 0;
    this.scanStartedAt = performance.now();
    this.setStatus("Scanning. Press [E] for examples.");
    this.audio.tick("scan");
  };

  /** Updates the reactive region list only when regions actually change.
   * @param next Region[] regions produced by the current paint pass
   * @returns void
   */
  private syncRegions(next: Region[]): void {
    if (!sameRegions(this.regions, next)) this.regions = next;
  }

  /** Paints one frame into the glyph matrix.
   * @returns void
   */
  paint = (): void => {
    const { state, grid } = this;
    const reveal = this.reveal();
    const layer = state.phase !== "intro" && !state.dialog && !state.diagram && reveal > 0.35
      ? sceneRect(state.mobile, state.expanded) : null;
    grid.setLayer(layer);
    grid.silver = state.palette.id === "silver";
    if (state.phase === "intro") {
      grid.animate(stamp => this.intro.draw(grid.cols, grid.rows, state.mobile, state.now, stamp));
    } else {
      const controls = paintTerminal(this.deps);
      if (state.ready) this.syncRegions(controls);
      grid.flush(reveal);
    }
    if (!state.ready) {
      this.syncRegions([{
        id: "boot-skip", x: 0, y: 0, w: grid.cols, h: grid.rows,
        label: "Skip the introduction. Enter or Escape.", callback: this.skipIntro,
      }]);
    }
    if (layer) {
      const entrance = this.reduced ? 1 : Math.min(1, Math.max(0, (state.now - state.sceneStart) / 420));
      const image = this.lab.render(layer.w * CELL_WIDTH, layer.h * CELL_HEIGHT, {
        mode: state.mode, time: state.sceneTime, yaw: state.rotation, pitch: state.pitch,
        zoom: this.sceneZoom / 100, silver: this.grid.silver, reveal: entrance,
        scan: state.scanning ? state.scanProgress : null, mosaic: state.mosaic,
      });
      this.grid.drawLayer(image, entrance);
      this.lastScenePaint = state.now;
    }
  };

  /** Terminal reveal progress for the current phase.
   * @returns number 0-1 reveal amount
   */
  private reveal(): number {
    return this.state.phase === "reveal"
      ? Math.max(0, Math.min(1, (this.state.now - this.state.revealAt) / TIMING.REVEAL_DURATION))
      : 1;
  }

  /** Starts the paint loop that keeps the character grid current.
   *
   * Also adopts the URL fragment the page was opened with, and keeps following
   * it: the reference treats the fragment as a deep link into a world, so a
   * bookmark or a back/forward press has to move the same state a menu press
   * would. Both listeners are installed here rather than in the constructor so
   * an instance that is built but never started leaves no listeners behind.
   *
   * @returns void
   */
  start(): void {
    // Resizing or changing renderers can attach a fresh canvas to the same runtime.
    if (this.windowDetach) return;
    installDebugHook("runtime", this);
    installDebugHook("state", this.state);
    this.resize();
    const initial = modeForFragment(location.hash.slice(1));
    if (initial && initial !== this.state.mode) this.setMode(initial);

    const onHashChange = (): void => {
      this.dirty = true;
      const mode = modeForFragment(location.hash.slice(1));
      if (mode) this.setMode(mode);
    };
    // A hidden tab must not keep the drone running. Suspending the audio context
    // stops it at the engine rather than at the graph, so returning to the tab
    // resumes the same oscillators instead of restarting the noise buffer. The
    // signal loop needs nothing here: its tick clamps the resume delta to
    // 200ms, which is exactly what the reference's suspend() rebase achieves.
    const onVisibilityChange = (): void => {
      this.dirty = true;
      if (document.hidden) this.audio.suspend();
      else this.audio.resume();
    };
    window.addEventListener("hashchange", onHashChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    this.windowDetach = () => {
      window.removeEventListener("hashchange", onHashChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };

    const tick = (now: number): void => {
      this.frame = requestAnimationFrame(tick);
      if (document.hidden || !this.grid) {
        this.lastTime = now;
        return;
      }
      const delta = Math.min(0.15, (now - this.lastTime) / 1000 || 0.016);
      this.lastTime = now;
      this.state.now = now;
      this.state.delta = delta;
      const { state } = this;
      if (state.ready && !state.dialog && !state.diagram && state.auto && !this.reduced && !state.dragging) {
        state.sceneTime += Math.max(0, delta);
      }
      state.zoom = this.view?.zoomPercent() ?? state.zoom;
      const remaining = state.zoom - this.sceneZoom;
      if (remaining !== 0) {
        this.sceneZoom = this.reduced || Math.abs(remaining) < 0.1
          ? state.zoom : state.zoom - remaining * Math.exp(-delta * 15);
        this.dirty = true;
      }
      this.easePointer(delta);
      this.advance(now);
      if (this.needsPaint(now)) this.paint();
    };
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame(tick);
  }

  /** Eases the smoothed pointer toward the raw cursor position.
   *
   * The reference filters the pointer once at `1 - exp(-delta * 4)` and then
   * uses that single value for both the glass distortion and hit-testing, so
   * the lens, the hover highlight and the click target never disagree. This
   * mirrors that: one smoothed value, published to the scene and read back by
   * `locate()`.
   *
   * @param delta number seconds elapsed since the previous frame
   * @returns void
   */
  private easePointer(delta: number): void {
    const state = this.state;
    if (this.reduced) {
      state.pointerX = 0;
      state.pointerY = 0;
      this.view?.setPointer(0, 0);
      return;
    }
    const blend = 1 - Math.exp(-delta * 4);
    state.pointerX += (this.targetPointerX - state.pointerX) * blend;
    state.pointerY += (this.targetPointerY - state.pointerY) * blend;
    this.view?.setPointer(state.pointerX, state.pointerY);
  }

  /** Whether this frame has anything new to show.
   *
   * Two classes of motion exist: windowed animations (intro, reveals, shimmer,
   * dialog open/close, the signal, a scan) which need every frame while they
   * run, and stepped ones (graph trace and carets). Input sets
   * `dirty`. Under reduced motion only `dirty` and
   * manual signal playback trigger repaints.
   * @param now number current frame timestamp
   * @returns boolean true when the frame should be painted
   */
  private needsPaint(now: number): boolean {
    if (this.dirty) {
      this.dirty = false;
      return true;
    }
    const state = this.state;
    if (this.reduced) return this.signal.playing;
    if (!state.diagram && !state.dialog && (state.auto || now - state.sceneStart < 450)
        && now - this.lastScenePaint >= 1000 / 30 - 1) return true;
    if (
      state.phase !== "ready" ||
      now - state.dialogStart < TIMING.DIALOG_OPEN ||
      (state.dialogClosing > 0 && now - state.dialogClosing < TIMING.DIALOG_CLOSE) ||
      now - state.logAt < state.log.length * TIMING.LOG_CHAR + 50 ||
      now < state.detailUntil ||
      now - state.pageStart < TIMING.SHIMMER_REVEAL ||
      this.signal.playing ||
      state.scanning
    ) {
      return true;
    }
    // Step the graph and command caret while the model is paused or hidden.
    const step = Math.floor(now / TIMING.IDLE_STEP);
    if (step !== this.lastIdleStep) {
      this.lastIdleStep = step;
      return true;
    }
    return false;
  }

  private advance(now: number): void {
    const state = this.state;
    if (state.dialogClosing && now - state.dialogClosing > TIMING.DIALOG_CLOSE) {
      state.dialog = null;
      state.dialogClosing = 0;
      state.dialogFrom = 1;
      this.dirty = true;
      state.focus = null;
      state.worldVisibility = 1;
      state.pendingFocus = state.modalOrigin;
      const then = this.pendingClose;
      this.pendingClose = null;
      then?.();
    }
    if (state.phase === "intro") {
      state.boot = Math.min(1, (this.intro.elapsed(now) + 60) / 480);
      state.worldVisibility = 0;
      if (this.intro.remaining(now) <= 0) {
        state.phase = "reveal";
        this.state.revealAt = this.intro.skipped ? now - TIMING.REVEAL_DURATION : now;
        state.boot = 1;
        state.sceneStart = state.revealAt + TIMING.REVEAL_DURATION * 0.35;
        state.pageStart = now;
      }
      return;
    }
    const reveal =
      state.phase === "reveal"
        ? Math.max(0, Math.min(1, (now - state.revealAt) / TIMING.REVEAL_DURATION))
        : 1;
    if (reveal === 1 && !state.ready) {
      state.ready = true;
      state.phase = "ready";
      this.dirty = true;
      state.pendingFocus = state.mode;
      document.body.dataset.ready = "true";
      this.scheduleFirstVisitTour(now);
    }
    if (state.scanning) {
      // A queued animation frame can predate the key or tap that started the scan.
      const progress = Math.max(0, (now - this.scanStartedAt) / TIMING.SCAN_DURATION);
      if (progress >= 1) {
        state.scanning = false;
        // Park the band off-screen so the lit band stops sweeping world space.
        this.view?.setScan(-1);
        this.setStatus("Scan complete.");
        this.audio.tick("scan");
      } else {
        state.scanProgress = progress;
        // Drives the lit band every world solid shares, matching the
        // reference's sweep from just below the scene to just above it.
        this.view?.setScan(-1.8 + progress * 7);
      }
    }
    if (state.dialog === "signal") this.signal.tick(now);
    if (state.pendingFocus && this.regions.length) {
      // "@list" means the first case row, which is what the reference marks
      // when the examples dialog opens. "@detail" means the detail dialog's
      // paging control. Both are resolved to a control that exists on this
      // frame rather than to a placeholder id.
      const id =
        state.pendingFocus === "@list"
          ? (this.regions.find((region) => region.id.startsWith("case-"))?.id ?? null)
          : state.pendingFocus === "@detail"
            ? (this.regions.find((region) => region.id === "detail-next")?.id ??
              this.regions.find((region) => region.id === "detail-return")?.id ??
              null)
            : state.pendingFocus.startsWith("@")
              ? null
              : state.pendingFocus;
      if (id && this.regions.some((region) => region.id === id)) {
        state.focus = id;
        this.dirty = true;
        state.pendingFocus = null;
      }
      // A deferred focus is kept until the control it names has been painted.
      // The dialog box animates open over several frames, so its controls do
      // not exist on the first frame; dropping the request then would leave
      // the dialog with no focused control and no marker.
    }
    state.worldVisibility = 0;
  }

  /** Describes the current screen for assistive technology.
   *
   * Ordered like the reference: the open dialog's own content first, then the
   * live colour preview, the secret signal's state, the example list, and
   * otherwise the active world with its story and the available keys. A single
   * generic paragraph would describe none of what a dialog actually shows.
   * @returns string plain-text description of what is on screen
   */
  private describeScreen(): string {
    const state = this.state;
    if (!state.ready) {
      return "Unicode blocks assemble into the Sovexa owl and name. Tap or press Enter or Escape to skip.";
    }
    const dialog = state.dialog;
    if (dialog === "message" || dialog === "usp" || dialog === "free") {
      const story = state.message ?? modes[state.mode].story;
      return `${story.title}\n${detailCopy(story)}`;
    }
    if (dialog === "overview") return `${overview.title}\n${overview.body}`;
    if (dialog === "help") {
      return shortcuts.map(([keys, description]) => `${keys}: ${description}`).join("\n");
    }
    if (dialog === "config") {
      return [
        "Display configuration.",
        `Phosphor gain ${Math.round(state.gain * 100)} percent.`,
        `Lens curvature ${Math.round(state.lens * 1000)}.`,
        `Glyph glow ${Math.round(state.glow * 100)} percent.`,
        `Raster ${state.mosaic ? "Unicode blocks" : "ASCII characters"}.`,
        `Scanlines ${state.crt ? "on" : "off"}.`,
        `Graphics backend ${state.graphicsLabel}.`,
        `Motion ${state.auto ? "on" : "off"}.`,
        `Ambient audio ${this.audio.active ? "on" : "off"}.`,
      ].join(" ");
    }
    if (dialog === "colors") {
      return (
        `Choose one phosphor color: ${phosphors.map((entry) => entry.label).join(", ")}. ` +
        `Live preview: ${state.colorPreview ?? state.color}. ` +
        "Hover, arrow keys or Tab recolor the interface immediately. " +
        `Click or Enter keeps the color. Escape restores ${state.color}.`
      );
    }
    if (dialog === "signal") {
      return (
        "Hidden string. A hex dump of the section's bytes, scrolling while its ASCII " +
        `gutter resolves into a message. ${this.signal.playing ? "Scrolling." : "Held."} ` +
        "P toggles playback, 0 replays, and Escape closes the window."
      );
    }
    if (dialog === "team") {
      return team
        .map(
          (member) =>
            `${member.name}, ${member.role}. ${member.note} ` +
            member.links.map((entry) => `${entry.label}: ${entry.href}`).join(". "),
        )
        .join("\n\n");
    }
    if (dialog === "list" || dialog === "saved") {
      return this.listFor(dialog === "saved")
        .map((study) => `${study.title}\n${study.teaser}`)
        .join("\n\n");
    }
    const mode = modes[state.mode];
    const base = [
      "Sovexa. Cyber AI lab.",
      state.diagram ? "Graph view." : specimens[state.mode] + ". Drag or use Shift with arrows to rotate.",
      "F expands the model. V switches between graph and 3D. P pauses or resumes motion.",
      mode.name,
      mode.story.body,
      "Arrow keys select controls. Enter opens them.",
      "This lab explorer does not run the analysis tool.",
    ].join("\n");
    // When the coach is up and no dialog covers it, prepend the active hint so
    // a screen reader announces the walk-through. On a dialog the dialog's own
    // branch already produced its description, so this only fires on the base
    // screen.
    if (state.coachActive) {
      const step = coachSteps[Math.max(0, Math.min(coachSteps.length - 1, state.coachStep))];
      if (step) {
        return (
          `Sova, the terminal's guide. Step ${state.coachStep + 1} of ${coachSteps.length}. ` +
          `${step.hint} ` +
          "Escape dismisses. H replays.\n\n" +
          base
        );
      }
    }
    return base;
  }

  /** Stops the loop and releases audio and GPU resources.
   * @returns void
   */
  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.windowDetach?.();
    this.windowDetach = null;
    this.canvasDetach?.();
    this.canvasDetach = null;
    this.canvas = null;
    clearDebugHook("runtime");
    clearDebugHook("state");
    this.audio.dispose();
    this.signal.close();
  }
}

export { wrapText, categories };
