import { ArdorMarkFrames } from "./ardor-mark";
import { AmbientAudio } from "./audio";
import {
  cases,
  categories,
  freePlan,
  LINKS,
  modes,
  phosphors,
  type CaseStudy,
  type CategoryId,
  type DialogId,
  type ModeId,
  type PaletteId,
  type Story,
} from "./content";
import { CrtScreen } from "./crt-screen";
import { resolveLayout } from "./layout";
import type { Region } from "./regions";
import { RickrollPlayer } from "./rickroll";
import { installDebugHook } from "./debug-hooks";
import { paintTerminal, wrapText, type TerminalState } from "./terminal-paint";

const SAVED_KEY = "ardor-ideas-v1";
const INTRO_DURATION = 5200;
const REVEAL_DURATION = 1050;

/** Owns terminal state, input routing and the render loop for the CRT explorer. */
export class TerminalRuntime {
  readonly state: TerminalState;
  readonly reduced: boolean;
  readonly mark = new ArdorMarkFrames();
  readonly rick: RickrollPlayer;
  readonly audio = new AmbientAudio();
  regions: Region[] = [];
  screen: CrtScreen | null = null;
  private frame = 0;
  private lastTime = 0;
  private introStarted = performance.now();
  private revealAt = 0;
  private commandHistory: string[] = [];
  private historyIndex = 0;
  private statusNode: HTMLElement | null = null;
  private copyNode: HTMLElement | null = null;
  private controlsNode: HTMLElement | null = null;
  private lastMirror = "";
  private worldTextureReady: (() => void) | null = null;

  /** Creates the runtime with reduced-motion aware defaults.
   * @param options {reduced} motion preference resolved at boot
   */
  constructor(options: { reduced: boolean }) {
    this.reduced = options.reduced;
    this.rick = new RickrollPlayer(this.reduced);
    const stored = this.readSaved();
    this.state = {
      mode: "cloud",
      mobile: innerWidth < 700,
      color: "orange",
      colorPreview: null,
      auto: !this.reduced,
      sound: false,
      mosaic: false,
      crt: true,
      gain: 1,
      lens: 0.11,
      glow: 0.9,
      scanning: false,
      scanProgress: 0,
      scanCount: 0,
      dialog: null,
      dialogStart: 0,
      dialogClosing: 0,
      selection: 0,
      message: null,
      category: "people",
      listPage: 0,
      detailPage: 0,
      detailPages: 1,
      detailStart: 0,
      hover: null,
      focus: null,
      hoverStart: performance.now(),
      pageStart: performance.now(),
      now: performance.now(),
      ready: false,
      commandFocused: false,
      phase: this.reduced ? "ready" : "intro",
      revealAt: 0,
      keyboard: false,
      pendingFocus: null,
      modalOrigin: "cloud",
      colorReturn: null,
      log: "START WITH ONE TASK. GROW INTO A WORKSPACE.",
      logAt: 0,
      command: "",
      saved: stored,
    };
    this.state.ready = this.reduced;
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

  /** Attaches the renderer and the accessibility mirror nodes.
   * @param screen CrtScreen renderer that owns the canvas
   * @param nodes {status,copy,controls} hidden DOM mirrors
   * @returns void
   */
  attach(
    screen: CrtScreen,
    nodes: { status: HTMLElement; copy: HTMLElement; controls: HTMLElement },
  ): void {
    this.screen = screen;
    this.statusNode = nodes.status;
    this.copyNode = nodes.copy;
    this.controlsNode = nodes.controls;
    installDebugHook("runtime", this);
    installDebugHook("state", this.state);
    screen.canvas.addEventListener("pointermove", (event) => this.handlePointerMove(event));
    screen.canvas.addEventListener("pointerdown", (event) => this.handlePointerDown(event));
    screen.canvas.addEventListener("pointerup", () => {
      this.dragging = false;
    });
    screen.canvas.addEventListener("pointercancel", () => {
      this.dragging = false;
    });
    screen.canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      this.screen?.zoom(Math.sign(event.deltaY));
    }, { passive: false });
    this.resize();
  }

  /** Registers the callback that supplies the live 3D world texture.
   * @param ready () => void invoked once the world render target exists
   * @returns void
   */
  onWorldReady(ready: () => void): void {
    this.worldTextureReady = ready;
  }

  private dragging = false;
  private dragX = 0;

  /** Handles pointer movement over the canvas: hover, live preview and orbit.
   * @param event PointerEvent pointer movement
   * @returns void
   */
  private handlePointerMove(event: PointerEvent): void {
    if (!this.screen) return;
    const point = this.screen.locate(event.clientX, event.clientY);
    this.screen.setPointer(point.u, point.v);
    if (this.dragging) {
      const delta = event.clientX - this.dragX;
      if (Math.abs(delta) > 2 && this.screen)
        this.screen.world.setRotation(
          Math.max(-0.9, Math.min(0.9, this.screen.world.rotation - delta * 0.008)),
        );
      this.dragX = event.clientX;
      return;
    }
    const region = this.regions.find(
      (entry) =>
        point.x >= entry.x &&
        point.x < entry.x + entry.w &&
        point.y >= entry.y - 0.2 &&
        point.y < entry.y + entry.h + 0.2,
    );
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
    this.screen?.canvas.focus({ preventScroll: true });
    if (!this.screen) return;
    this.dragX = event.clientX;
    this.dragging = true;
    const point = this.screen.locate(event.clientX, event.clientY);
    if (this.activateAt(point)) this.dragging = false;
  }

  /** Notifies the runtime that the 3D world texture is available.
   * @returns void
   */
  worldReady(): void {
    this.worldTextureReady?.();
  }

  /** Recomputes grid size and world viewport for the current window size.
   * @returns void
   */
  resize(): void {
    const layout = resolveLayout(innerWidth);
    this.state.mobile = layout.mobile;
    this.screen?.reflow(layout.cols, layout.rows, layout.worldRect);
    this.screen?.resizeCanvas();
  }

  /** Publishes a status line to the terminal log and screen readers.
   * @param message string human readable status
   * @returns void
   */
  setStatus(message: string): void {
    this.state.log = message.toUpperCase();
    this.state.logAt = performance.now();
    if (this.statusNode) this.statusNode.textContent = message;
  }

  /** Opens a dialog, resetting its paging and choosing an initial focus.
   * @param dialog DialogId dialog to display
   * @param message Story | null optional copy for the message dialog
   * @returns void
   */
  open = (dialog: DialogId, message: Story | null = null): void => {
    if (!this.state.dialog) this.state.modalOrigin = this.state.focus ?? this.state.mode;
    if (this.state.dialog === "rickroll") this.rick.close();
    this.state.dialog = dialog;
    this.state.message = message;
    this.state.dialogStart = performance.now();
    this.state.detailStart = this.state.dialogStart;
    this.state.dialogClosing = 0;
    this.state.selection = 0;
    this.state.listPage = 0;
    this.state.detailPage = 0;
    this.state.detailPages = 1;
    if (this.screen) this.screen.worldVisibility = 0;
    this.state.commandFocused = false;
    this.state.focus = null;
    this.state.pendingFocus =
      dialog === "rickroll"
        ? "rick-play"
        : dialog === "config"
          ? "gain"
          : dialog === "help"
            ? "guide-return"
            : dialog === "colors"
              ? `color-${this.state.color}`
              : dialog === "list" || dialog === "saved"
                ? "@list"
                : "@detail";
    if (dialog === "rickroll") {
      this.rick.open(this.state.dialogStart);
      this.setStatus(
        "Secret signal acquired. You have been rickrolled. P pauses, 0 replays, Escape returns.",
      );
    }
    this.audio.tick();
  };

  /** Closes the active dialog after its collapse animation.
   * @param then (() => void) | null optional follow-up action
   * @returns void
   */
  close = (then: (() => void) | null = null): void => {
    if (!this.state.dialog) return;
    if (this.state.dialog === "rickroll") this.rick.close();
    if (this.reduced) {
      this.state.dialog = null;
      this.state.dialogClosing = 0;
      if (this.screen) this.screen.worldVisibility = 1;
      this.state.pendingFocus = this.state.modalOrigin;
      then?.();
    } else {
      this.pendingClose = then;
      this.state.dialogClosing = performance.now();
    }
    this.audio.tick();
  };

  private pendingClose: (() => void) | null = null;

  /** Opens a supported Ardor destination in a new tab.
   * @param key keyof typeof LINKS destination shortcut
   * @returns void
   */
  link = (key: keyof typeof LINKS): void => {
    window.open(LINKS[key], "_blank", "noopener,noreferrer");
    this.setStatus(
      `${key === "start" ? "The Ardor workspace" : key === "home" ? "Ardor.cloud" : key} opens in a new tab.`,
    );
  };

  /** Switches the active product world and syncs the URL fragment.
   * @param mode ModeId world to display
   * @returns void
   */
  setMode = (mode: ModeId): void => {
    if (this.state.mode === mode) return;
    this.state.mode = mode;
    this.state.category = modes[mode].category;
    this.state.pageStart = performance.now();
    this.screen?.world.setMode(mode);
    try {
      history.replaceState(null, "", `#${modes[mode].slug}`);
    } catch {
      /* file:// and sandboxed frames reject replaceState; the fragment is cosmetic. */
    }
    this.setStatus(`${modes[mode].name}. ${modes[mode].field}`);
    this.audio.tick();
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
    this.screen?.setColor(phosphor, true);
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
    this.screen?.setColor(phosphor, true);
    if (this.statusNode)
      this.statusNode.textContent = `${phosphor.label} live preview. Enter keeps it; Escape restores ${this.state.color}.`;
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
    if (phosphor) this.screen?.setColor(phosphor, true);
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
    this.state.category = category;
    this.state.selection = 0;
    this.state.listPage = 0;
    this.state.detailStart = performance.now();
    this.state.pendingFocus = "@list";
    this.audio.tick();
  };

  /** Opens a case study's detail dialog.
   * @param study CaseStudy example selected from the list
   * @returns void
   */
  selectCase = (study: CaseStudy): void => {
    this.open("message", study);
    this.setStatus(`Explore: ${study.title}.`);
  };

  /** Saves an example id to local storage.
   * @param study CaseStudy example to keep on this device
   * @returns void
   */
  saveCase = (study: CaseStudy): void => {
    if (this.state.saved.includes(study.id)) {
      this.setStatus("This idea is already saved. Type SAVED to find it.");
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
        ? "Idea saved on this device. Type SAVED to return to it."
        : "Idea saved for this session.",
    );
    this.audio.tick();
  };

  /** Toggles continuous Y rotation of the 3D world.
   * @returns void
   */
  toggleAuto = (): void => {
    this.state.auto = !this.state.auto;
    if (this.screen) {
      this.screen.autoRotate = this.state.auto;
      this.screen.world.auto = this.state.auto;
    }
    this.setStatus(
      this.state.auto
        ? "Continuous Y rotation on."
        : "Y rotation paused. Drag the 3D field to explore.",
    );
    this.audio.tick();
  };

  /** Toggles between ASCII characters and character-block raster.
   * @returns void
   */
  toggleMosaic = (): void => {
    this.state.mosaic = !this.state.mosaic;
    if (this.screen) this.screen.targetMosaic = this.state.mosaic ? 1 : 0;
    this.setStatus(`Raster: ${this.state.mosaic ? "character blocks" : "ASCII characters"}.`);
    this.audio.tick();
  };

  /** Toggles scanlines and their animated field.
   * @returns void
   */
  toggleCrt = (): void => {
    this.state.crt = !this.state.crt;
    if (this.screen) this.screen.crt = this.state.crt ? 1 : 0;
    this.setStatus(`Scanlines ${this.state.crt ? "on" : "off"}.`);
    this.audio.tick();
  };

  /** Toggles the ambient drone.
   * @returns Promise<void> audio state update
   */
  toggleSound = async (): Promise<void> => {
    try {
      this.state.sound = await this.audio.toggle();
      this.setStatus(this.state.sound ? "Ambient audio on." : "Ambient audio off.");
    } catch {
      this.setStatus("Audio is unavailable in this browser.");
    }
  };

  /** Pauses or resumes the secret ASCII loop.
   * @returns void
   */
  toggleRick = (): void => {
    const playing = this.rick.toggle(performance.now());
    this.setStatus(playing ? "ASCII Rickroll playing. P pauses." : "ASCII Rickroll paused. P resumes.");
    this.audio.tick();
  };

  /** Restarts the secret ASCII loop from the first frame.
   * @returns void
   */
  replayRick = (): void => {
    this.rick.replay(performance.now());
    this.setStatus("Replaying the secret signal.");
    this.audio.tick();
  };

  /** Restores every display setting to its original value.
   * @returns void
   */
  resetConfig = (): void => {
    this.state.gain = 1;
    this.state.lens = 0.11;
    this.state.glow = 0.9;
    this.state.crt = true;
    this.state.mosaic = false;
    this.state.auto = !this.reduced;
    if (this.screen) {
      this.screen.gain = 1;
      this.screen.curvature = 0.11;
      this.screen.crt = 1;
      this.screen.glow = 0.9;
      this.screen.targetMosaic = 0;
      this.screen.world.auto = this.state.auto;
      this.screen.resetView();
    }
    this.setColor("orange");
    this.setStatus("Orange phosphor and original display settings restored.");
    this.audio.tick();
  };

  /** Restarts the intro/reveal sequence.
   * @returns void
   */
  replayIntro = (): void => {
    this.rick.close();
    this.state.dialog = null;
    this.state.dialogClosing = 0;
    this.pendingClose = null;
    this.state.commandFocused = false;
    this.state.phase = this.reduced ? "ready" : "intro";
    this.state.ready = this.reduced;
    this.state.revealAt = 0;
    this.state.focus = null;
    this.state.pendingFocus = null;
    this.introStarted = performance.now();
    if (this.screen) {
      this.screen.worldVisibility = 0;
      this.screen.visibility = 0;
      this.screen.started = performance.now();
    }
    this.setStatus(
      this.reduced
        ? "Introduction is skipped because reduced motion is enabled."
        : "Signal genesis. Enter or Escape skips the introduction.",
    );
  };

  /** Skips the intro or jumps the reveal to its end.
   * @returns void
   */
  skipIntro = (): void => {
    if (this.state.phase === "intro") this.introStarted = performance.now() - INTRO_DURATION;
    else if (this.state.phase === "reveal") this.revealAt = performance.now() - REVEAL_DURATION;
  };

  /** Sets phosphor gain.
   * @param value number 0-1 track position
   * @returns void
   */
  setGain = (value: number): void => {
    this.state.gain = 0.6 + value * 1.2;
    if (this.screen) this.screen.gain = this.state.gain;
  };

  /** Sets lens curvature.
   * @param value number 0-1 track position
   * @returns void
   */
  setLens = (value: number): void => {
    this.state.lens = value * 0.18;
    if (this.screen) this.screen.curvature = this.state.lens;
  };

  /** Sets glyph glow.
   * @param value number 0-1 track position
   * @returns void
   */
  setGlow = (value: number): void => {
    this.state.glow = value * 1.4;
    if (this.screen) this.screen.glow = this.state.glow;
  };

  /** Pages the detail dialog.
   * @param delta number page step
   * @returns void
   */
  pageDetail = (delta: number): void => {
    this.state.detailPage = Math.max(
      0,
      Math.min(this.state.detailPages - 1, this.state.detailPage + delta),
    );
    this.state.detailStart = performance.now();
    this.state.pendingFocus = "@detail";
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
    this.state.detailStart = performance.now();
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
  };

  /** Moves focus to the region nearest a pointer position.
   * @param point {x,y} grid coordinate
   * @returns void
   */
  focusAt(point: { x: number; y: number }): void {
    const region = findRegion(this.regions, point);
    if (region) this.state.focus = region.id;
  }

  /** Activates the region under a grid coordinate.
   * @param point {x,y} grid coordinate that was clicked
   * @returns boolean whether a region handled the click
   */
  activateAt(point: { x: number; y: number }): boolean {
    const region = findRegion(this.regions, point);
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
    this.historyIndex = this.commandHistory.length;
    const [word = "", argument = ""] = trimmed.toUpperCase().split(/\s+/);
    if (["CLOUD", "ANYWHERE", "1", "01"].includes(word)) this.setMode("cloud");
    else if (["TEAM", "TOGETHER", "CONNECT", "2", "02"].includes(word)) this.setMode("team");
    else if (["APPS", "BUILD", "RUN", "DEPLOY", "3", "03"].includes(word)) this.setMode("apps");
    else if (["CASES", "EXAMPLES", "READ"].includes(word)) this.open("list");
    else if (word === "SAVED") this.open("saved");
    else if (["ABOUT", "ARDOR", "OVERVIEW"].includes(word)) this.open("overview");
    else if (word === "HELP" || word === "?") this.open("help");
    else if (["FREE", "ASTRA", "GPT", "MODELS", "4", "04"].includes(word)) this.open("free", freePlan);
    else if (["CONFIG", "DISPLAY", "5", "05"].includes(word)) this.open("config");
    else if (word === "SOUND" || word === "MUTE") void this.toggleSound();
    else if (word === "COLOR") {
      const match = phosphors.find((entry) => entry.id === argument.toLowerCase());
      if (match) this.setColor(match.id);
      else if (argument) this.setStatus(`Colors: ${phosphors.map((entry) => entry.label).join(", ")}.`);
      else this.openColors();
    } else if (word === "STORY" || word === "USP") this.openStory();
    else if (word === "INTRO" || word === "BOOT") this.replayIntro();
    else if (word === "RICKROLL" || word === "SECRET") this.open("rickroll");
    else if (["START", "PRICING", "DOWNLOAD"].includes(word))
      this.link(word.toLowerCase() as keyof typeof LINKS);
    else if (word === "SCAN") this.startScan();
    else if (word === "RESET") {
      this.screen?.resetView();
      this.setStatus("View returned to its original projection.");
    } else if (word === "CLEAR") this.setStatus("Start with one task. Grow into a workspace.");
    else if (word === "ASCII") {
      this.state.mosaic = false;
      if (this.screen) this.screen.targetMosaic = 0;
      this.setStatus("ASCII character raster on.");
    } else if (word === "MOSAIC") {
      this.state.mosaic = true;
      if (this.screen) this.screen.targetMosaic = 1;
      this.setStatus("Character block raster on.");
    } else this.setStatus(`Unknown command: ${word.slice(0, 18)}. Type HELP.`);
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
    this.state.scanning = true;
    this.state.scanProgress = 0;
    this.screen?.beginScan(performance.now());
    this.setStatus("Sweeping the visual field. Explore ideas with CASES.");
    this.audio.tick("scan");
  };

  /** Paints one frame and updates the accessibility mirror.
   * @returns void
   */
  paint = (): void => {
    if (!this.screen) return;
    const reveal =
      this.state.phase === "reveal"
        ? Math.max(0, Math.min(1, (this.state.now - this.revealAt) / REVEAL_DURATION))
        : 1;
    this.regions = paintTerminal(this.paintDeps());
    this.syncAccessibility();
    this.screen.draw(this.state.now, 0.016, reveal);
  };

  /** Starts the animation loop.
   * @returns void
   */
  start(): void {
    const tick = (now: number): void => {
      this.frame = requestAnimationFrame(tick);
      if (!this.screen || document.hidden) {
        this.lastTime = now;
        return;
      }
      const delta = Math.min(0.15, (now - this.lastTime) / 1000 || 0.016);
      this.lastTime = now;
      this.state.now = now;
      this.advance(now);
      this.regions = paintTerminal(this.paintDeps());
      this.syncAccessibility();
      const reveal =
        this.state.phase === "reveal"
          ? Math.max(0, Math.min(1, (now - this.revealAt) / REVEAL_DURATION))
          : 1;
      if (this.state.phase === "ready") this.screen.boot = 1;
      this.screen.draw(now, delta, reveal);
    };
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame(tick);
  }

  /** Advances timers, intro phases and the sweep for one frame.
   * @param now number animation-frame timestamp
   * @returns void
   */
  private advance(now: number): void {
    const state = this.state;
    if (state.dialogClosing && now - state.dialogClosing > 180) {
      state.dialog = null;
      state.dialogClosing = 0;
      state.focus = null;
      if (this.screen) this.screen.worldVisibility = 1;
      state.pendingFocus = state.modalOrigin;
      const then = this.pendingClose;
      this.pendingClose = null;
      then?.();
    }
    if (state.phase === "intro") {
      const elapsed = now - this.introStarted;
      if (this.screen) {
        this.screen.boot = Math.min(1, (elapsed + 60) / 480);
        this.screen.worldVisibility = 0;
      }
      if (elapsed >= INTRO_DURATION) {
        state.phase = "reveal";
        this.revealAt = now;
        state.pageStart = now;
      }
      return;
    }
    const reveal =
      state.phase === "reveal" ? Math.max(0, Math.min(1, (now - this.revealAt) / REVEAL_DURATION)) : 1;
    if (reveal === 1 && !state.ready) {
      state.ready = true;
      state.phase = "ready";
      state.pageStart = now;
      state.pendingFocus = state.mode;
      document.body.dataset.ready = "true";
    }
    if (state.scanning) {
      const progress = this.screen?.tickScan(now) ?? -1;
      if (progress < 0) {
        state.scanning = false;
        state.scanCount += 1;
        this.setStatus("Field sweep complete. One agent. Every app. Any task.");
        this.audio.tick("scan");
      } else state.scanProgress = progress;
    }
    if (state.dialog === "rickroll") this.rick.tick(now);
    if (state.pendingFocus && this.regions.length) {
      const id = state.pendingFocus.startsWith("@") ? null : state.pendingFocus;
      if (id && this.regions.some((region) => region.id === id)) {
        state.focus = id;
        state.pendingFocus = null;
      } else if (!state.pendingFocus.startsWith("@")) state.pendingFocus = null;
      else state.pendingFocus = null;
    }
    if (this.screen) this.screen.worldVisibility = state.dialog ? 0 : reveal;
  }

  /** Builds the painter dependency bundle for the current state.
   * @returns PaintDeps painter dependencies
   */
  private paintDeps() {
    return {
      state: this.state,
      grid: this.screen!.grid,
      reduced: this.reduced,
      mark: this.mark,
      rick: this.rick,
      open: this.open,
      close: () => this.close(),
      link: this.link,
      setColor: this.setColor,
      previewColor: this.previewColor,
      toggleAuto: this.toggleAuto,
      toggleMosaic: this.toggleMosaic,
      toggleCrt: this.toggleCrt,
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
      toggleRick: this.toggleRick,
      replayRick: this.replayRick,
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
    };
  }

  /** Mirrors the painted terminal into the hidden accessible DOM.
   * @returns void
   */
  private syncAccessibility(): void {
    const signature = this.regions.map((region) => `${region.id}:${region.label}`).join("|");
    if (signature === this.lastMirror) return;
    this.lastMirror = signature;
    if (!this.controlsNode) return;
    const seen = new Set(this.regions.map((region) => region.id));
    const stale = Array.from(this.controlsNode.children).filter((child) => {
      const element = child as HTMLElement;
      return !seen.has(element.dataset.action ?? "");
    });
    for (const element of stale) element.remove();
    for (const region of this.regions) {
      let element = this.controlsNode.querySelector<HTMLElement>(`[data-action="${region.id}"]`);
      if (!element) {
        element = document.createElement(region.href ? "a" : "button");
        element.dataset.action = region.id;
        if (region.href) (element as HTMLAnchorElement).href = region.href;
        element.addEventListener("click", (event) => {
          event.preventDefault();
          region.callback();
        });
        element.addEventListener("focus", () => this.focusRegion(region.id));
        element.addEventListener("mouseenter", () => this.hoverRegion(region.id));
        element.addEventListener("mouseleave", () => this.hoverRegion(null));
        this.controlsNode.append(element);
      }
      if (element.textContent !== region.label) element.textContent = region.label;
      if (region.range) element.setAttribute("aria-valuenow", String(Math.round((region.value ?? 0) * 100)));
    }
    if (this.copyNode) {
      const mode = modes[this.state.mode];
      this.copyNode.textContent = [
        mode.name,
        mode.field,
        ...mode.lines,
        this.state.dialog ? `Dialog open: ${this.state.dialog}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    }
  }

  /** Stops the loop and releases audio and GPU resources.
   * @returns void
   */
  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.audio.dispose();
    this.rick.close();
    this.screen?.dispose();
  }
}

/** Case-insensitive lookup of the topmost region at a grid point.
 * @param regions Region[] painted regions
 * @param point {x,y} grid coordinate
 * @returns Region | null topmost match
 */
function findRegion(regions: Region[], point: { x: number; y: number }): Region | null {
  for (let index = regions.length - 1; index >= 0; index -= 1) {
    const region = regions[index];
    if (
      point.x >= region.x &&
      point.x < region.x + region.w &&
      point.y >= region.y - 0.2 &&
      point.y < region.y + region.h + 0.2
    )
      return region;
  }
  return null;
}

export { wrapText, categories };
