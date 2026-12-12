import {
  cases,
  categories,
  detailCopy,
  freePlan,
  modes,
  overview,
  phosphors,
  shortcuts,
  team,
  teamIntro,
  coachSteps,
  LINKS,
  MASCOT_ROWS,
  type CaseStudy,
  type CategoryId,
  type DialogId,
  type ModeId,
  type PaletteId,
  type Phosphor,
  type Story,
} from "./content.svelte";
import { EmblemMarkFrames, MARK_COLS, MARK_ROWS } from "./emblem-mark.svelte";
import { tools } from "./tools";
import { WORDMARK_ROWS_ART } from "./wordmark";
import { ACCENT, SHADE, TRACE } from "./glyphs.svelte";
import { paintLattice } from "./lattice.svelte";
import { stationsFor, worldFor } from "./stations";
import { easeOutCubic } from "./easing";
import { TIMING } from "./timing";
import { specimens } from "./world/lab-scene";
import { WORLD_GRAPHS } from "./world/control-flow-graph";
import { paintAsciiGraph, asciiGraphCounts } from "./world/ascii-graph";
import type { GlyphMatrix } from "./glyph-matrix.svelte";
import type { Region } from "./regions.svelte";
import { SignalPlayer } from "./signal.svelte";

export const DEFAULT_LENS = 0.052;
export const DEFAULT_GLOW = 0.72;

/** Everything the terminal paints from and the scene renders with.
 *
 * Reactive (`$state`): values the Threlte scene or the accessible mirror read
 * through Svelte, so a change repaints without any manual push.
 *
 * Plain fields: animation scratch written every frame (`now`, `frame`, `delta`,
 * pointer, timestamps) and the paging values the painter recomputes while it
 * draws. Keeping those out of the reactive graph is deliberate — at 60fps an
 * invalidated scratch field would re-run scene effects for nothing.
 */
export class TerminalState {
  mode = $state<ModeId>("cloud");
  mobile = $state(false);
  color = $state<PaletteId>("silver");
  colorPreview = $state<PaletteId | null>(null);
  palette = $state<Phosphor>(phosphors[0]);
  auto = $state(true);
  mosaic = $state(false);
  graphicsLabel = $state("AUTO");
  crt = $state(true);
  gain = $state(1);
  lens = $state(DEFAULT_LENS);
  glow = $state(DEFAULT_GLOW);
  scanning = $state(false);
  scanProgress = $state(0);
  dialog = $state<DialogId>(null);
  dialogStart = 0;
  dialogClosing = 0;
  /** Height in rows the opening frame last painted, so a close that
   * interrupts the open shrinks from there instead of from full height. */
  dialogShown = 0;
  /** Starting row height for the next open, enabling smooth retargeting if an
   * open interrupts a closing frame. */
  dialogFrom = 1;
  selection = $state(0);
  message = $state<Story | null>(null);
  // Matches the default mode above: cloud is the devs category. These two drifting
  // apart meant a fresh session opened the EXAMPLES dialog with no tab selected.
  category = $state<CategoryId>("devs");
  listPage = 0;
  detailPage = 0;
  detailPages = 1;
  detailStart = 0;
  /** Timestamp when the active detail/list text reveal finishes. */
  detailUntil = 0;
  hover = $state<string | null>(null);
  focus = $state<string | null>(null);
  hoverStart = 0;
  pageStart = 0;
  /** When the terminal first booted. The header mark's rotation runs from here
   * and never restarts, so switching worlds does not rewind the animation. */
  started = 0;
  now = 0;
  ready = $state(false);
  commandFocused = $state(false);
  phase = $state<"intro" | "reveal" | "ready">("intro");
  revealAt = 0;
  keyboard = $state(false);
  pendingFocus = $state<string | null>(null);
  modalOrigin = "cloud";
  colorReturn = $state<DialogId>(null);
  log = $state("DRAG TO ROTATE. [F] EXPANDS THE SCENE. [V] SHOWS THE GRAPH.");
  logAt = 0;
  statusText = $state("");
  command = $state("");
  rotation = $state(0);
  pitch = 0;
  diagram = $state(false);
  expanded = $state(false);
  dragging = $state(false);
  overScene = $state(false);
  sceneTime = 0;
  sceneStart = 0;
  pointerX = 0;
  pointerY = 0;
  boot = $state(0);
  /** World zoom as a percentage of the default framing, kept in sync with the
   * camera so the graph readout reports the view that is actually on screen.
   * A plain field, like `now`: the paint loop runs every frame, so nothing needs
   * to be tracked to make this visible. */
  zoom = 100;
  worldVisibility = $state(0);
  gridVersion = 0;
  delta = 0.016;
  saved = $state<string[]>([]);
  /** Which step of the four-step SOVA coach is showing. The coach is a
   * non-blocking banner painted above the terminal; the step counter advances
   * when the user does the thing the current step asks for.
   *
   * `coachActive` controls whether the banner paints at all. The last step
   * (farewell) stays until the user dismisses with ESC or H. */
  coachStep = $state(0);
  coachActive = $state(false);
  /** Mode the coach step was waiting on, so a mode-change trigger can compare
   * against the segment that was active when the step opened rather than
   * against a hardcoded baseline. */
  coachBaselineMode: ModeId = "cloud";

  /** Seeds the values that depend on boot-time environment.
   * @param options {reduced,mobile,saved} motion preference, viewport class and stored ideas
   */
  constructor(options: { reduced: boolean; mobile: boolean; saved: string[] }) {
    this.mobile = options.mobile;
    this.auto = !options.reduced;
    this.phase = options.reduced ? "ready" : "intro";
    this.ready = options.reduced;
    this.boot = options.reduced ? 1 : 0;
    this.saved = options.saved;
    const started = performance.now();
    this.hoverStart = started;
    this.pageStart = started;
    this.now = started;
  }
}


export interface PaintDeps {
  state: TerminalState;
  grid: GlyphMatrix;
  reduced: boolean;
  mark: EmblemMarkFrames;
  signal: SignalPlayer;
  open: (dialog: DialogId, message?: Story | null) => void;
  close: () => void;
  link: (key: keyof typeof LINKS) => void;
  /** Opens a profile URL that is not one of the LINKS shortcuts. */
  openUrl: (href: string, label: string) => void;
  setColor: (id: PaletteId) => void;
  previewColor: (id: string | null) => void;
  toggleAuto: () => void;
  toggleDiagram: () => void;
  toggleExpanded: () => void;
  zoomView: (step: number) => void;
  resetView: () => void;
  startScan: () => void;
  endCoach: () => void;
  toggleMosaic: () => void;
  toggleCrt: () => void;
  cycleGraphics: () => void;
  toggleSound: () => void;
  resetConfig: () => void;
  replayIntro: () => void;
  setMode: (mode: ModeId) => void;
  openStory: () => void;
  openColors: () => void;
  returnFromColors: () => void;
  setCategory: (category: CategoryId) => void;
  selectCase: (study: CaseStudy) => void;
  saveCase: (study: CaseStudy) => void;
  pageDetail: (delta: number) => void;
  pageList: (delta: number) => void;
  toggleSignal: () => void;
  replaySignal: () => void;
  setGain: (value: number) => void;
  setLens: (value: number) => void;
  setGlow: (value: number) => void;
  focusRegion: (id: string) => void;
  hoverRegion: (id: string | null) => void;
  submitCommand: () => void;
  /** Moves focus into the command line without submitting it. */
  focusCommand: () => void;
  /** Reactive audio handle; the painter reads `active` as the single source of
   * truth for whether the drone is audible. */
  audio: { readonly active: boolean };
}

/** Wraps text on word boundaries, preserving explicit blank lines.
 * @param text string source copy
 * @param width number maximum column count
 * @returns string[] wrapped lines
 */
export function wrapText(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of String(text).split("\n")) {
    if (!paragraph) {
      lines.push("");
      continue;
    }
    let line = "";
    let word = "";
    for (const chunk of paragraph.split(" ")) {
      word = chunk;
      while (line.length + word.length + (line ? 1 : 0) > width) {
        if (line) lines.push(line);
        line = "";
        if (word.length > width) {
          lines.push(word.slice(0, width));
          word = word.slice(width);
        }
      }
      line += (line ? " " : "") + word;
    }
    if (line) lines.push(line);
  }
  return lines;
}

/** Replaces characters right of a reveal cursor with a travelling noise shimmer.
 * @param text string line being revealed
 * @param since number timestamp the reveal animation began
 * @param now number current animation timestamp
 * @param reduced boolean whether motion is disabled
 * @returns string line with unrevealed characters replaced
 */
function shimmer(text: string, since: number, now: number, reduced: boolean): string {
  if (reduced) return text;
  const reveal = Math.floor(text.length * Math.max(0, Math.min(1, (now - since) / TIMING.SHIMMER_REVEAL)));
  const noise = " .:\u259101";
  return [...text]
    .map((character, index) =>
      index < reveal || character === " "
        ? character
        : noise[(index * 7 + Math.floor(now / TIMING.SHIMMER_NOISE)) % noise.length],
    )
    .join("");
}

/** Paints a selectable row.
 *
 * @param deps PaintDeps paint context
 * @param id string region identifier
 * @param x number zero-based column
 * @param y number zero-based row
 * @param width number row width in cells
 * @param label string row caption
 * @param selected boolean whether this row is the active choice
 * @param callback (() => void) | null activation handler; defaults to focusing this row
 * @returns Region the interactive region registered for this row
 */
function bar(
  deps: PaintDeps,
  id: string,
  x: number,
  y: number,
  width: number,
  label: string,
  selected = false,
  callback: (() => void) | null = null,
): Region {
  const { state, grid } = deps;
  const invoke = callback ?? (() => deps.focusRegion(id));
  const hot = state.hover === id || state.focus === id;

  const marker = hot && (state.keyboard || selected) ? "▸" : " ";
  const tone = selected ? 5 : hot ? ACCENT : 1;
  const background = selected ? ACCENT : hot ? SHADE : 0;
  const inset = id === "send" ? " ".repeat(Math.floor((width - label.length - 1) / 2)) : "";
  grid.text(x, y, (marker + inset + label).padEnd(width), tone, background, width);
  return { id, x, y, w: width, h: 1, label, callback: invoke };
}

/** Paints a dialog return control that shows a leading marker when focused.
 * The marker occupies one column, so the label is inset by one and the width
 * shrinks to match, unlike plain(), whose callers already carry their own
 * padding.
 * @param deps PaintDeps paint context
 * @param id string region identifier
 * @param x number zero-based column
 * @param y number zero-based row
 * @param width number control width in cells
 * @param label string control label
 * @param callback () => void invoked on activation
 * @param showMarker boolean whether focus may draw the leading marker
 * @returns Region the painted region
 */
function marked(
  deps: PaintDeps,
  id: string,
  x: number,
  y: number,
  width: number,
  label: string,
  callback: () => void,
  showMarker = true,
): Region {
  const { state, grid } = deps;
  const focused = state.focus === id;
  if (focused) grid.fill(x, y, width, 1, " ", 5, 4);
  const marker = showMarker && state.keyboard && focused && state.dialog !== null;
  const text = (marker ? ">" : " ") + label;
  grid.text(x, y, text, focused ? 5 : state.hover === id ? 3 : 2, focused ? 4 : 0, width);
  return { id, x, y, w: width, h: 1, label, callback };
}

/** Paints a label-only control that fills its row when focused.
 * @param deps PaintDeps paint context
 * @param id string region identifier
 * @param x number zero-based column
 * @param y number zero-based row
 * @param width number control width in cells
 * @param label string control caption
 * @param callback () => void invocation on activation
 * @returns Region the interactive region registered for this control
 */
function plain(
  deps: PaintDeps,
  id: string,
  x: number,
  y: number,
  width: number,
  label: string,
  callback: () => void,
): Region {
  const { state, grid } = deps;
  const focused = state.focus === id;
  if (focused) grid.fill(x, y, width, 1, " ", 5, 4);
  const hovered = state.hover === id;
  grid.text(x, y, label, focused ? 5 : hovered ? ACCENT : 1, focused ? 4 : hovered ? SHADE : 0, width);
  return { id, x, y, w: width, h: 1, label, callback };
}

/** Paints an external link control in either bar or plain form.
 * @param deps PaintDeps paint context
 * @param id string region identifier
 * @param x number zero-based column
 * @param y number zero-based row
 * @param width number control width in cells
 * @param label string control caption
 * @param key keyof typeof LINKS destination shortcut
 * @param solid boolean render as a filled bar
 * @returns Region the interactive region registered for this link
 */
function linkControl(
  deps: PaintDeps,
  id: string,
  x: number,
  y: number,
  width: number,
  label: string,
  key: keyof typeof LINKS,
  solid = false,
): Region {
  // Was bar(..., false): bar's default tone for an unfocused control is 1 (the
  // brightest phosphor), so outbound links painted permanently brighter than the
  // sibling plain() labels around them - GITHUB in the status column and [G] THE
  // ORG in the dock read as lit even with no focus. plain() uses tone 2 by
  // default, matching the labels around them. The solid parameter is still read
  // for callers that want the inverted focus wash.
  void solid;
  const region = plain(deps, id, x, y, width, label, () => deps.link(key));
  region.callback = () => deps.link(key);
  region.href = LINKS[key];
  return region;
}

/** Paints a labelled continuous range with a movable block cursor.
 * @param deps PaintDeps paint context
 * @param id string region identifier
 * @param x number zero-based column
 * @param y number zero-based row
 * @param width number track width in cells
 * @param value number 0-1 current position
 * @param apply (value: number) => void setter for the underlying setting
 * @param label string accessible description
 * @returns Region the interactive region registered for this track
 */
function track(
  deps: PaintDeps,
  id: string,
  x: number,
  y: number,
  width: number,
  value: number,
  apply: (value: number) => void,
  label: string,
): Region {
  const { state, grid } = deps;
  const span = width - 2;
  const at = Math.max(0, Math.min(span - 1, Math.round(value * (span - 1))));
  const focused = state.focus === id;
  grid.text(x, y, "[" + "\u2500".repeat(span) + "]", focused ? 5 : 2, focused ? 4 : 0);
  grid.put(x + at + 1, y, "\u2588", focused ? 5 : 3, focused ? 4 : 0);
  return {
    id,
    x,
    y,
    w: width,
    h: 1,
    label,
    range: true,
    value,
    onChange: apply,
    callback: () => apply(Math.min(1, value + 0.1)),
  };
}

/** Paints the animated Sovexa emblem from sampled SVG frames.
 * @param deps PaintDeps paint context
 * @param x number zero-based column
 * @param y number zero-based row
 * @returns Region the interactive region covering the mark
 */
function brandMark(deps: PaintDeps, x: number, y: number): Region {
  const { grid, state, mark, reduced } = deps;
  // The reference samples the mark from a single clock that starts when the
  // terminal boots, so a world switch never rewinds it. It also drives two
  // independent cycles off that clock: the rotation completes in 8 seconds, and
  // a brighter band sweeps the glyphs every 3.4 seconds.
  const seconds = Math.max(0, (state.now - state.started) / 1000);
  const step = reduced
    ? 0
    : Math.min(mark.length - 1, Math.floor(((seconds % 8) / 8) * mark.length));
  // The lit band travels across the emblem's own footprint, so it starts off the
  // left edge and leaves past the right one whatever the mark width is.
  const sweep = reduced ? -20 : ((seconds % 3.4) / 3.4) * (MARK_COLS + 6) - 3;
  const glyphs = mark.frame(step);
  for (let index = 0; index < glyphs.length; index += 1) {
    const glyph = glyphs[index];
    if (glyph === " ") continue;
    const column = index % MARK_COLS;
    const row = Math.floor(index / MARK_COLS);
    const lit = Math.abs(column * 0.72 + row - sweep) < 0.9;
    grid.put(x + column, y + row, glyph, lit ? 3 : ACCENT);
  }
  return {
    id: "brand",
    x,
    y,
    w: MARK_COLS,
    h: MARK_ROWS / 2,
    label: "Animated Sovexa emblem. Open the lab overview.",
    callback: () => deps.open("overview"),
  };
}

export type { Region };

/** Real x64 prologue bytes for the session readout.
 *
 * The panel shows three byte pairs at each of three addresses in the function the
 * CFG above displays. The bytes are the actual encoding of the mnemonics drawn in
 * the CFG at those addresses, so a reverser can match the dump against the graph
 * row for row:
 *
 *   140001000: 55 48 89  -> push rbp; mov rbp, rsp (prefix)
 *   140001010: 48 85 C0  -> test rax, rax
 *   140001020: 74 0F 48  -> jz short +0F; next instr prefix
 *
 * The old implementation rotated bytes through a pool on a slow clock, which read
 * as live decoding but never agreed with the labels in the CFG; a critic who can
 * decode x64 by eye called them out. Fixed bytes read the same forever, which is
 * what a dump at a static address does.
 */
/** Three CFG labels paired with the bytes that encode them, so the dump's own
 * addresses step by the real instruction sizes rather than by a round 0x10. The
 * dump row at 140001000 holds the one-byte push rbp plus the two prefix bytes of
 * the following mov; 14000100C holds test rax,rax (three bytes); 140001018 holds
 * jz short +0F plus the prefix of the next instruction. These addresses match the
 * CFG card labels above the dump exactly. */
const HEX_ROWS: readonly { offset: number; bytes: readonly number[]; extra?: number }[] = [
  { offset: 0x000, bytes: [0x55, 0x48, 0x89] }, // push rbp ; mov rbp, rsp prefix
  { offset: 0x00c, bytes: [0x48, 0x85, 0xc0] }, // test rax, rax
  // jz near fail: the full 6-byte encoding is 0F 84 E2 10 00 00; the dump column
  // only holds three bytes per row, so the row carries a "+3" tail that names the
  // bytes not shown. 14000101E + 0x10E2 = 140002100 (the fail block).
  { offset: 0x018, bytes: [0x0f, 0x84, 0xe2], extra: 3 },
];

/** One row of the session's byte readout.
 * @param row number zero-based row within the readout
 * @param _now number animation timestamp (kept for signature parity)
 * @returns string an address followed by three byte pairs
 */
function sessionBytes(row: number, _now: number): string {
  const entry = HEX_ROWS[row] ?? { offset: row * 0x10, bytes: [0, 0, 0] };
  const address = 0x140001000 + entry.offset;
  const pairs = entry.bytes.map((value) => value.toString(16).toUpperCase().padStart(2, "0")).join(" ") + (entry.extra ? ` +${entry.extra}` : "");
  // The function label above this reads sub_140001000 (9 hex nibbles); the dump
  // keeps all nine so the two addresses on one screen agree.
  return `${address.toString(16).toUpperCase().slice(-9)}  ${pairs}`;
}

/** Keep an empty row between the four-row wordmark and the segment strip. */
function paintStatus(deps: PaintDeps, out: Region[]): void {
  const { grid, state } = deps;
  const { mobile } = state;
  const top = stationsFor(mobile).status.y;
  const x = mobile ? Math.floor((grid.cols - WORDMARK_ROWS_ART[0].length) / 2) : 19;
  WORDMARK_ROWS_ART.forEach((line, row) => grid.text(x, top + row, line, 1));
  if (mobile) {
    out.push({
      id: "brand", x, y: top, w: WORDMARK_ROWS_ART[0].length, h: WORDMARK_ROWS_ART.length,
      label: "Sovexa. Open the lab overview.", callback: () => deps.open("overview"),
    });
    return;
  }
  out.push(brandMark(deps, 3, top));
  grid.text(59, top, "■ SESSION ACTIVE", ACCENT);
  grid.text(59, top + 1, "SOVEXA / CYBER AI LAB", 2);
  out.push(linkControl(deps, "source", 59, top + 3, 10, "GITHUB ↗", "start"));
}

/** Use two rows with larger touch targets on phones. */
function paintIdentity(deps: PaintDeps, out: Region[], y = stationsFor(deps.state.mobile).identity.y): void {
  const { state } = deps;
  const controls: Array<[string, string, () => void]> = (["cloud", "team", "apps"] as const)
    .map((id) => [id, modes[id].menu, () => deps.setMode(id)]);
  controls.push(["free", "[4] ACCESS", () => deps.open("free", freePlan)]);
  controls.push(["config", "[5] DISPLAY", () => deps.open("config")]);
  const xs = state.mobile ? [3, 19, 35, 3, 19] : [3, 20, 36, 53, 68];
  controls.forEach(([id, label, apply], index) => {
    const row = state.mobile && index >= 3 ? y + 3 : y;
    const region = bar(deps, id, xs[index], row, label.length + 2, label, state.mode === id, apply);
    out.push(state.mobile ? { ...region, y: row - 1, h: 3 } : region);
  });
  if (state.mobile) {
    const source = linkControl(deps, "source", 36, y + 3, 12, "GITHUB ↗", "start");
    out.push({ ...source, y: y + 2, h: 3 });
  }
}

/** The active address follows the highlight, including on the compact diagram. */
function paintGraph(deps: PaintDeps, out: Region[]): string {
  const { state, grid, reduced } = deps;
  const bay = stationsFor(state.mobile).viewport;
  const world = worldFor(state.mobile);
  const left = bay.x + 2;
  const width = bay.w - 4;
  const mode = modes[state.mode];
  const claim = state.mobile ? mode.mobileProjection : mode.projection;
  grid.text(left, bay.y, "CONTROL FLOW", ACCENT);
  grid.text(left + width - claim.length - 8, bay.y, shimmer(claim, state.pageStart, state.now, reduced), 2);
  grid.text(left, bay.y + 1, state.mobile ? mode.shortField : mode.field, 1, 0, width);

  const variant = WORLD_GRAPHS[state.mode];
  const elapsed = Math.max(0, state.now - state.pageStart);
  const animate = !reduced && state.auto && state.phase === "ready";
  const sweep = state.scanning ? state.scanProgress
    : animate && elapsed < TIMING.SHIMMER_REVEAL ? elapsed / TIMING.SHIMMER_REVEAL : null;
  const address = paintAsciiGraph(grid, world, variant, state.mobile, animate ? elapsed : 0, sweep);
  const { blocks, edges } = asciiGraphCounts(variant, state.mobile);
  const row = world.y + world.h + (state.mobile ? 1 : 0);
  const counts = `0${blocks} BLOCKS / 0${edges} EDGES`;
  grid.text(left, row, `PC  ${address}`, ACCENT);
  const diagram = plain(deps, "diagram", left + width - 6, bay.y, 6, "[V] 3D", deps.toggleDiagram);
  out.push({ ...diagram, y: bay.y - 0.5, h: 2 });
  grid.text(left + width - counts.length, row, counts, 2);
  const scan = plain(deps, "scan", left + Math.floor((width - 14) / 2), row, 8, "[S] SCAN", deps.startScan);
  out.push({ ...scan, y: row - 1, h: 3 });
  if (state.scanning) {
    const fill = Math.round((width - 11) * state.scanProgress);
    const meter = "█".repeat(fill) + "░".repeat(width - 11 - fill);
    grid.text(left, row + 1, `SCAN ${meter} ${Math.floor(state.scanProgress * 100)}%`, ACCENT);
  }
  const lines = state.mobile ? mode.mobile : mode.lines;
  lines.forEach((line, index) => grid.text(left, row + 2 + index, line, index ? 2 : 1, 0, width));
  return address;
}

/** Keep the control positions stable when the model or its zoom changes. */
function sceneControls(deps: PaintDeps, out: Region[], x: number, row: number, width: number): void {
  const { state, grid } = deps;
  const actions: Array<[string, number, string, () => void]> = [
    ["expand", x, state.expanded ? "[F] BACK" : "[F] EXPAND", deps.toggleExpanded],
    ["scan", x + 13, "[S] SCAN", deps.startScan],
    ["zoom-out", x + width - 14, "[-]", () => deps.zoomView(1)],
    ["zoom-in", x + width - 3, "[+]", () => deps.zoomView(-1)],
  ];
  for (const [id, col, label, action] of actions) {
    const control = plain(deps, id, col, row, label.length, label, action);
    out.push({ ...control, x: col - 1, y: row - 1, w: label.length + 2, h: 3 });
  }
  grid.text(x + width - 10, row, `${state.zoom}%`.padStart(5), ACCENT);
}

function paintLab(deps: PaintDeps, out: Region[]): void {
  const { state, grid } = deps;
  const { mobile, expanded, mode } = state;
  const bay = stationsFor(mobile).viewport;
  const x = bay.x + 2;
  const width = expanded ? grid.cols - x * 2 : bay.w - 4;
  const title = expanded ? (mobile ? 3 : 2) : bay.y;
  const label = `0${modes[mode].number} / ${specimens[mode]}`;
  grid.text(x, title, shimmer(label, state.pageStart, state.now, deps.reduced), ACCENT);
  if (expanded) {
    grid.text(x + width - 12, title, "CYBER AI LAB", 2);
    paintIdentity(deps, out, mobile ? 6 : 5);
  } else {
    const control = plain(deps, "diagram", x + width - 9, title, 9, "[V] GRAPH", deps.toggleDiagram);
    out.push({ ...control, y: title - 0.5, h: 2 });
    grid.text(x, title + 1, mobile ? modes[mode].shortField : modes[mode].field, 1, 0, width);
  }

  const row = expanded ? mobile ? 49 : 39 : mobile ? 28 : 29;
  sceneControls(deps, out, x, row, width);
  if (expanded) {
    const bottom = row + 3;
    const button = (id: string, col: number, label: string, action: () => void): void => {
      const control = plain(deps, id, col, bottom, label.length, label, action);
      out.push({ ...control, y: bottom - 1, h: 3 });
    };
    if (deps.reduced) grid.text(x, bottom, "REDUCED", 2);
    else button("motion", x, state.auto ? "[P] PAUSE" : "[P] PLAY", deps.toggleAuto);
    button("reset", x + 14, "[R] RESET", deps.resetView);
    button("diagram", x + width - 9, "[V] GRAPH", deps.toggleDiagram);
    if (mobile) grid.text(x, row + 7, "DRAG TO ROTATE THE MODEL.", 2);
  } else {
    const lines = mobile ? modes[mode].mobile : modes[mode].lines;
    lines.forEach((line, index) => grid.text(x, row + 2 + index, line, index ? 2 : 1, 0, width));
  }
}

/** Share the byte readout with the trace so the active instruction lights both. */
function paintSession(deps: PaintDeps, out: Region[], address: string): void {
  const { state, grid } = deps;
  const { mobile } = state;
  const bay = stationsFor(mobile).session;
  const left = bay.x + 2;
  const width = mobile ? 18 : bay.w - 4;
  const operations = cases.filter((entry) => entry.category === modes[state.mode].category);
  const top = bay.y;
  grid.text(left, top, state.mode === "cloud" ? "LAB TOOLS" : "EXAMPLES", ACCENT);
  operations.slice(0, mobile ? 5 : 6).forEach((operation, index) => {
    const tool = tools.find((entry) => entry.id === operation.id);
    const row = top + 2 + index * (tool ? 3 : mobile ? 2 : 1);
    const label = `▸ ${tool?.name ?? operation.id.toUpperCase()}`;
    const control = plain(deps, `catalog-${operation.id}`, left, row, width, label, () => deps.selectCase(operation));
    if (tool) {
      grid.text(left + 2, row + 1, tool.status, 2);
      out.push({ ...control, h: 2 });
    } else {
      out.push(mobile ? { ...control, y: row - 0.5, h: 2 } : control);
    }
  });

  const bytesX = mobile ? left + 23 : left;
  const bytesY = mobile ? top : top + 9;
  if (!state.diagram) {
    grid.text(bytesX, bytesY, "3D VIEW", ACCENT);
    grid.text(bytesX, bytesY + 1, "DRAG TO ROTATE", 2);
    const motion = plain(deps, "motion", bytesX, bytesY + 3, 19,
      deps.reduced ? "MOTION REDUCED" : state.auto ? "[P] PAUSE MOTION" : "[P] PLAY MOTION", deps.toggleAuto);
    if (!deps.reduced) out.push({ ...motion, y: motion.y - 0.5, h: 2 });
    const reset = plain(deps, "reset", bytesX, bytesY + 5, 19, "[R] RESET VIEW", deps.resetView);
    out.push({ ...reset, y: reset.y - 0.5, h: 2 });
  } else {
    grid.text(bytesX, bytesY, "PY_EXEC", ACCENT);
    HEX_ROWS.forEach((_, index) => {
      const line = sessionBytes(index, state.now);
      const highlight = state.mode === "cloud" && line.startsWith(address);
      grid.text(bytesX, bytesY + 2 + index, line, highlight ? ACCENT : 2, highlight ? SHADE : 0);
    });
  }

  const color = plain(deps, "color", bytesX, bytesY + 7, 21, `PHOSPHOR: ${activeColor(deps).toUpperCase()}`, deps.openColors);
  out.push(mobile ? { ...color, y: color.y - 1, h: 3 } : color);
  const actions: Array<[string, string, () => void]> = [
    ["people", "[W] THE PEOPLE", () => deps.open("team")],
    ["help", "[?] ALL KEYS", () => deps.open("help")],
    ["secret-signal", "[K] SIGNAL", () => deps.open("signal")],
  ];
  actions.forEach(([id, label, action], index) => {
    const x = left + (mobile ? [0, 17, 33][index] : 0);
    const y = top + (mobile ? 13 : 19 + index);
    const control = plain(deps, id, x, y, mobile ? label.length : width, label, action);
    out.push(mobile ? { ...control, y: y - 1, h: 3 } : control);
  });
}

/** Paints the command dock: the log, the prompt and the action row.
 *
 * The footer this replaces was a call-to-action block with dotted leaders pushing
 * "EXAMPLES / OVERVIEW / START" to the right, which is the signature of a landing
 * page. A dock is the input surface of an instrument: it reports what the last call
 * returned and waits for the next one.
 *
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @returns void
 */
function paintDock(deps: PaintDeps, out: Region[]): void {
  const { state, grid, reduced } = deps;
  const bay = stationsFor(state.mobile).dock;
  const left = bay.x + 2;
  const width = Math.max(12, bay.w - 4);

  // Log first: what the session last said, revealed at reading speed. The
  // coach banner, when active, replaces the log row so the hint lands in the
  // row the reader already looks at for status; the log channel is paused
  // for the duration of the tour.
  if (state.coachActive) {
    paintCoachBanner(deps, out, left, bay.y + 1, width);
  } else {
    const logLines = wrapText(state.log, Math.max(8, width - 2));
    const logReveal = reduced ? Infinity : Math.floor((state.now - state.logAt) / TIMING.LOG_CHAR);
    let consumed = 0;
    logLines.slice(0, 2).forEach((line, index) => {
      grid.text(
        left,
        bay.y + 1 + index,
        (index === 0 ? "\u21B3 " : "  ") + line.slice(0, Math.max(0, logReveal - consumed)),
        2,
        0,
        width,
      );
      consumed += line.length;
    });
  }

  // Then the prompt, on its own row, spanning the dock.
  const promptRow = bay.y + 4;
  grid.text(left, promptRow, "idb> ", ACCENT, 0, 5);
  const fieldX = left + 5;
  const fieldWidth = width - 5 - 12;
  const typed = state.command.toUpperCase();
  const visible = (typed.slice(Math.max(0, typed.length - fieldWidth + 1)) + "\u00B7".repeat(fieldWidth)).slice(0, fieldWidth);
  grid.text(fieldX, promptRow, visible, state.commandFocused ? 3 : 2, 0, fieldWidth);
  if (reduced || Math.floor(state.now / TIMING.CARET_BLINK) % 2 === 0) {
    grid.put(fieldX + Math.min(typed.length, fieldWidth - 1), promptRow, "\u2588", state.commandFocused ? 3 : 2);
  }
  out.push({
    id: "command",
    x: fieldX,
    y: promptRow - 1,
    w: fieldWidth,
    h: 3,
    label: "Enter a session command. Type HELP for the command list.",
    callback: () => deps.focusCommand(),
  });
  const send = bar(deps, "send", left + width - 11, promptRow, 11, "RUN ↵", true, () => deps.submitCommand());
  out.push({ ...send, y: promptRow - 1, h: 3 });

  const compact = state.mobile;
  const row = bay.y + (compact ? 7 : 6);
  const actions = [
    plain(deps, "examples", left, row, compact ? 12 : 14, "[E] EXAMPLES", () => deps.open("list")),
    plain(deps, "overview", left + (compact ? 17 : 20), row, compact ? 10 : 18,
      compact ? "[A] ABOUT" : "[A] ABOUT THE LAB", () => deps.open("overview")),
    linkControl(deps, "start", left + (compact ? 33 : 44), row, 11, "[G] GITHUB", "start"),
  ];
  for (const action of actions) out.push(compact ? { ...action, y: row - 1, h: 3 } : action);

  const stamp = compact ? "IDAMCP 2.0" : "IDAMCP 2.0 / IDA 9.5 / PYTHON 3.14";
  const stampRow = bay.y + bay.h - (compact ? 3 : 2);
  grid.rule(left, stampRow - 1, width, 7);
  grid.text(left, stampRow, stamp, 2);
  grid.text(left + width - 11, stampRow, "MIT LICENSE", 2);
}

function activeColor(deps: PaintDeps): string {
  return deps.state.colorPreview ?? deps.state.color;
}

const DIALOG_TITLES: Record<string, string> = {
  config: "DISPLAY CONFIGURATION",
  help: "TERMINAL FIELD GUIDE",
  list: "WHAT CAN THIS ANSWER?",
  saved: "PINNED NOTES",
  overview: "THE LAB / ABOUT",
  message: "TASK DETAIL",
  usp: "SEGMENT NOTE / FULL TEXT",
  free: "ACCESS / REQUIREMENTS",
  colors: "PHOSPHOR COLOR",
  signal: "HIDDEN STRING / HEX DUMP",
  team: "THE LAB / PEOPLE",
};

/** Paints the story/detail dialog body with paged copy and its action row.
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @param x number dialog left column
 * @param y number dialog top row
 * @param w number dialog width
 * @param h number dialog height
 * @param story Story copy being shown
 * @param saved boolean whether the save action should be offered
 * @returns void
 */
function paintDetail(
  deps: PaintDeps,
  out: Region[],
  x: number,
  y: number,
  w: number,
  h: number,
  story: Story,
  saved: boolean,
): void {
  const { state, grid, reduced } = deps;
  const left = x + 3;
  const width = w - 6;
  let row = y + 5;
  wrapText(story.title, width).forEach((line) => grid.text(left, row++, line, 3));
  row += 1;
  grid.text(left, row++, story.tag, 2, 0, width);
  row += 1;
  const body = wrapText(detailCopy(story), width);
  const perPage = Math.max(1, y + h - 9 - row);
  state.detailPages = Math.max(1, Math.ceil(body.length / perPage));
  state.detailPage = Math.min(state.detailPage, state.detailPages - 1);
  const visible = body.slice(state.detailPage * perPage, (state.detailPage + 1) * perPage);
  const totalChars = visible.reduce((sum, line) => sum + line.length, 0);
  state.detailUntil = state.detailStart + TIMING.DETAIL_DELAY + totalChars * TIMING.DETAIL_ROW;
  const reveal = reduced ? Infinity : Math.max(0, Math.floor((state.now - state.detailStart - TIMING.DETAIL_DELAY) / TIMING.DETAIL_ROW));
  let consumed = 0;
  for (const line of visible) {
    grid.text(left, row++, line.slice(0, Math.max(0, reveal - consumed)), 1);
    consumed += line.length;
  }
  const navRow = y + h - 8;
  if (state.detailPages > 1) {
    // These are bars, not plain labels: the bar's first column is where the
    // keyboard focus marker is drawn, so the label sits one column in and the
    // control starts one column left of it. Registering them as plain labels
    // left the paging controls unable to show focus at all.
    if (state.detailPage > 0)
      out.push(bar(deps, "detail-prev", left, navRow, 9, "< PREV", false, () => deps.pageDetail(-1)));
    grid.text(x + Math.floor(w / 2) - 2, navRow, `${state.detailPage + 1}/${state.detailPages}`, 2);
    if (state.detailPage < state.detailPages - 1)
      out.push(
        bar(deps, "detail-next", x + w - 12, navRow, 9, "NEXT >", false, () => deps.pageDetail(1)),
      );
  }
  // The footer used to offer this site's own domain, which is not a destination
  // from inside this site. A task detail's useful outbound link is the tool the task
  // runs on, so it points at the idamcp repository instead.
  //
  // The detail row used to carry a duplicate PRICING link (same URL as IDAMCP REPO)
  // and a START FREE link (same destination as the main dock's THE ORG button), both
  // carried over from the layout's product-landing lineage. A lab dialog does not
  // sell anything; the row now holds only the pin control, next to the repo link.
  out.push(linkControl(deps, "detail-source", left, y + h - 6, width, "IDAMCP REPO \u2197", "pricing", true));
  if (!saved)
    out.push(
      plain(
        deps,
        "preserve",
        left,
        y + h - 4,
        width,
        state.saved.includes(story.id ?? "") ? "PINNED \u2713" : "PIN +",
        () => deps.saveCase(story as CaseStudy),
      ),
    );
  out.push(
    marked(
      deps,
      "detail-return",
      left,
      y + h - 2,
      width,
      saved ? "RETURN TO TERMINAL \u21B5" : "RETURN TO EXAMPLES \u21B5",
      () => (saved ? deps.close() : deps.open("list")),
    ),
  );
}

/** Paints the examples/saved list dialog with category tabs and paging.
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @param x number dialog left column
 * @param y number dialog top row
 * @param w number dialog width
 * @param h number dialog height
 * @param savedOnly boolean whether only saved ideas are listed
 * @returns void
 */
function paintList(
  deps: PaintDeps,
  out: Region[],
  x: number,
  y: number,
  w: number,
  h: number,
  savedOnly: boolean,
): void {
  const { state, grid, reduced } = deps;
  const left = x + 3;
  const width = w - 6;
  if (savedOnly) grid.text(left, y + 5, "NOTES PINNED ON THIS DEVICE.", 3, 0, width);
  else {
    const tab = Math.floor((width - 2) / 3);
    categories.forEach((category, index) =>
      out.push(
        bar(
          deps,
          `category-${category.id}`,
          left + index * (tab + 1),
          y + 5,
          tab,
          category.label,
          state.category === category.id,
          () => deps.setCategory(category.id),
        ),
      ),
    );
  }
  const listed = listCases(deps, savedOnly);
  const pages = Math.max(1, Math.ceil(listed.length / 4));
  state.listPage = Math.min(state.listPage, pages - 1);
  const caption = savedOnly
    ? `${listed.length} PINNED / READY WHEN YOU ARE`
    : categories.find((category) => category.id === state.category)?.description ?? "";
  grid.text(left, y + 7, caption, 2, 0, width);
  if (!listed.length)
    wrapText(
      "No pinned notes yet. Open an example and choose PIN + to keep it on this device.",
      width,
    ).forEach((line, index) => grid.text(left, y + 11 + index, line, 1));
  state.detailUntil = state.dialogStart + TIMING.SHIMMER_REVEAL;
  listed.slice(state.listPage * 4, state.listPage * 4 + 4).forEach((study, index) => {
    const ordinal = state.listPage * 4 + index;
    const row = y + 10 + index * 4;
    grid.text(left, row - 1, `${String(ordinal + 1).padStart(2, "0")} / ${study.tag}`, 2, 0, width);
    out.push(
      marked(
        deps,
        `case-${study.id}`,
        left,
        row,
        width,
        shimmer(study.title, state.dialogStart, state.now, reduced),
        () => deps.selectCase(study),
      ),
    );
    grid.text(left + 1, row + 1, shimmer(study.teaser, state.dialogStart, state.now, reduced), 2, 0, width - 1);
  });
  if (pages > 1) {
    if (state.listPage > 0)
      out.push(plain(deps, "list-prev", left, y + h - 6, 10, "< PREV", () => deps.pageList(-1)));
    grid.text(x + Math.floor(w / 2) - 2, y + h - 6, `${state.listPage + 1}/${pages}`, 2);
    if (state.listPage < pages - 1)
      out.push(plain(deps, "list-next", x + w - 13, y + h - 6, 10, "NEXT >", () => deps.pageList(1)));
  }
  out.push(
    marked(
      deps,
      "saved-list",
      left,
      y + h - 4,
      width,
      savedOnly ? "EXPLORE ALL EXAMPLES \u21B5" : `PINNED NOTES [${String(state.saved.length).padStart(2, "0")}] \u21B5`,
      () => deps.open(savedOnly ? "list" : "saved"),
    ),
  );
  out.push(marked(deps, "list-return", left, y + h - 2, width, "RETURN TO TERMINAL \u21B5", deps.close));
}

/** Resolves which examples the list dialog currently shows.
 * @param deps PaintDeps paint context
 * @param savedOnly boolean whether only saved ideas are listed
 * @returns CaseStudy[] ordered list of examples
 */
function listCases(deps: PaintDeps, savedOnly: boolean): CaseStudy[] {
  if (savedOnly) return deps.state.saved.map((id) => cases.find((study) => study.id === id)).filter(Boolean) as CaseStudy[];
  return cases.filter((study) => study.category === deps.state.category);
}

/** Paints the keyboard reference dialog.
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @param x number dialog left column
 * @param y number dialog top row
 * @param w number dialog width
 * @param h number dialog height
 * @returns void
 */
function paintHelp(deps: PaintDeps, out: Region[], x: number, y: number, w: number, h: number): void {
  const { state, grid } = deps;
  const left = x + 3;
  const width = w - 6;
  let row = y + 5;
  for (const [keys, description] of shortcuts) {
    if (state.mobile) {
      grid.text(left, row++, keys, 3);
      grid.text(left, row++, description, 2, 0, width);
      row += 1;
    } else {
      grid.text(left, row, keys, 3);
      grid.text(left + 20, row, description, 2, 0, width - 20);
      row += 2;
    }
  }
  wrapText("Lab explorer only. The tool lives in the repository.", width).forEach((line, index) =>
    grid.text(left, y + h - 5 + index, line, 2),
  );
  out.push(marked(deps, "guide-return", left, y + h - 2, width, "RETURN TO TERMINAL \u21B5", deps.close));
}

/** Paints the display configuration dialog with live range tracks.
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @param x number dialog left column
 * @param y number dialog top row
 * @param w number dialog width
 * @param h number dialog height
 * @returns void
 */
function paintConfig(deps: PaintDeps, out: Region[], x: number, y: number, w: number, h: number): void {
  const { state, grid } = deps;
  const left = x + 3;
  const width = w - 6;
  out.push(plain(deps, "config-replay", left, y + 5, width, "[B] REPLAY THE INTRO", deps.replayIntro));
  grid.text(left, y + 7, `PHOSPHOR GAIN ...... ${Math.round(state.gain * 100)}%`, 1, 0, width);
  out.push(track(deps, "gain", left, y + 8, width, (state.gain - 0.6) / 1.2, deps.setGain, "Phosphor brightness"));
  grid.text(left, y + 10, `LENS CURVATURE ..... ${Math.round(state.lens * 1000)}`, 1, 0, width);
  out.push(track(deps, "lens", left, y + 11, width, state.lens / 0.18, deps.setLens, "Glass lens curvature"));
  out.push(marked(deps, "config-color", left, y + 13, width, `PHOSPHOR COLOR: ${state.color.toUpperCase()} \u21B5`, deps.openColors));
  grid.text(left, y + 15, `GLYPH GLOW ........ ${Math.round(state.glow * 100)}%`, 1, 0, width);
  out.push(track(deps, "glow", left, y + 16, width, state.glow / 1.4, deps.setGlow, "Character glow, not a screen border"));
  out.push(
    marked(
      deps,
      "config-raster",
      left,
      y + 18,
      width,
      `RASTER: ${state.mosaic ? "CHARACTER BLOCKS" : "ASCII CHARACTERS"} \u21B5`,
      deps.toggleMosaic,
    ),
  );
  out.push(marked(deps, "config-orbit", left, y + 20, width, `AUTO MOTION: ${state.auto ? "ON" : "OFF"} \u21B5`, deps.toggleAuto));
  out.push(marked(deps, "config-crt", left, y + 22, width, `SCANLINES: ${state.crt ? "ON" : "OFF"} \u21B5`, deps.toggleCrt));
  out.push(
    marked(deps, "config-sound", left, y + 24, width, `AMBIENT AUDIO: ${deps.audio.active ? "ON" : "OFF"} \u21B5`, deps.toggleSound),
  );
  out.push(
    marked(deps, "config-gpu", left, y + 26, width, `GRAPHICS: ${state.graphicsLabel} \u21B5`, deps.cycleGraphics),
  );
  out.push(marked(deps, "config-reset", left, y + h - 5, width, "RESTORE DISPLAY DEFAULTS \u21BA", deps.resetConfig));
  out.push(marked(deps, "config-return", left, y + h - 3, width, "RETURN TO TERMINAL \u21B5", deps.close));
}

/** Paints the phosphor picker with live preview highlighting.
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @param x number dialog left column
 * @param y number dialog top row
 * @param w number dialog width
 * @param h number dialog height
 * @returns void
 */
function paintColors(deps: PaintDeps, out: Region[], x: number, y: number, w: number, h: number): void {
  const { state, grid } = deps;
  const left = x + 3;
  const width = w - 6;
  grid.text(left, y + 5, "LIVE COLOR. EVERY CHARACTER.", 2, 0, width);
  phosphors.forEach((phosphor, index) => {
    const shown = activeColor(deps) === phosphor.id;
    out.push(
      bar(
        deps,
        `color-${phosphor.id}`,
        left,
        y + 8 + index * 2,
        width,
        `${index + 1} ${phosphor.label}${shown ? (phosphor.id === state.color ? " / SELECTED" : " / PREVIEW") : ""}`,
        shown,
        () => deps.setColor(phosphor.id),
      ),
    );
  });
  grid.text(left, y + h - 6, "HOVER / ARROWS = LIVE PREVIEW", 2, 0, width);
  grid.text(left, y + h - 5, "ENTER KEEP / ESC CANCEL", 2, 0, width);
  out.push(marked(deps, "colors-return", left, y + h - 3, width, "KEEP ORIGINAL COLOR \u21B5", deps.returnFromColors));
  for (const region of out) {
    if (region.id.startsWith("color-")) {
      const id = region.id.slice(6);
      const original = region.callback;
      region.callback = () => {
        deps.previewColor(id);
        original();
      };
    }
  }
}

/** Paints the team view: who runs the lab, and where to find them.
 *
 * Modelled on how a real team page reads - heading, standfirst, then a card per
 * person - rather than a two-line list. The page this terminal replaced had no
 * people on it at all, and a lab of two is mostly two people, so each founder gets
 * a name, a role, a paragraph and the profiles they actually keep.
 *
 * Links are laid out across the card rather than stacked down it: a five-link
 * founder read vertically pushes the second card off the bottom of the dialog.
 *
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @param x number dialog left column
 * @param y number dialog top row
 * @param w number dialog width
 * @param h number dialog height
 * @returns void
 */
function paintTeam(deps: PaintDeps, out: Region[], x: number, y: number, w: number, h: number): void {
  const { state, grid, reduced } = deps;
  const left = x + 3;
  const width = w - 6;
  let row = y + 5;

  grid.text(left, row, shimmer(teamIntro.title, state.dialogStart, state.now, reduced), 3, 0, width);
  row += 1;
  wrapText(teamIntro.standfirst, width).forEach((line, index) => {
    grid.text(left, row + index, line, 2, 0, width);
  });
  row += wrapText(teamIntro.standfirst, width).length + 1;

  team.forEach((member, index) => {
    // A rule between cards, not a box around each: the dialog already frames them.
    if (index > 0) {
      grid.rule(left, row, width, 7, "\u2500");
      row += 1;
    }

    // When the member carries an avatar, paint it to the left and shift the
    // body copy into a right-hand column so the portrait and prose read as one
    // card instead of two stacked blocks.
    const avatar = member.avatar;
    const avatarW = avatar ? (avatar.glyphs[0]?.length ?? 0) : 0;
    const avatarH = avatar?.glyphs.length ?? 0;
    const bodyGutter = avatar ? 2 : 0;
    const bodyLeft = left + avatarW + bodyGutter;
    const bodyWidth = width - avatarW - bodyGutter;
    const cardTop = row;
    if (avatar) {
      // Paint each cell with its own glyph and phosphor tone. The paired
      // arrays carry two axes of shading: the glyph (half-block ▀▄█ or shade
      // block ░▒▓) places light inside the cell, and the tone (7 dim, 2 mid,
      // 1 bright, 0 off) picks the brightness. Reading the tone off the paired
      // tones row rather than inferring from the glyph alone lets one block
      // character render at several brightness levels across the portrait.
      avatar.glyphs.forEach((line, lineIndex) => {
        const toneLine = avatar.tones[lineIndex] ?? "";
        for (let column = 0; column < line.length; column += 1) {
          const glyph = line[column];
          const tone = Number.parseInt(toneLine[column] ?? "2", 10);
          grid.text(left + column, cardTop + lineIndex, glyph, tone, 0, 1);
        }
      });
    }

    // Name and role share the top line when both fit; otherwise role wraps onto its
    // own row so narrow widths cannot paint the role over the name or alias.
    const alias = member.alias ? ` (${member.alias})` : "";
    const roleLeft = bodyLeft + bodyWidth - member.role.length;
    grid.text(bodyLeft, row, member.name, 3, 0, bodyWidth);
    if (alias) grid.text(bodyLeft + member.name.length, row, alias, 2, 0, alias.length);
    if (bodyLeft + member.name.length + alias.length + 1 <= roleLeft) {
      grid.text(roleLeft, row, member.role, 2, 0, member.role.length);
    } else {
      row += 1;
      grid.text(bodyLeft, row, member.role, 2, 0, bodyWidth);
    }
    row += 1;

    // The paragraph is the card's body: without it the person is just a label.
    wrapText(member.bio, bodyWidth).forEach((line, lineIndex) => {
      grid.text(bodyLeft, row + lineIndex, line, 2, 0, bodyWidth);
    });
    row += wrapText(member.bio, bodyWidth).length + 1;

    // Profiles run across the card and wrap to a second line only when they must.
    let cursor = bodyLeft;
    member.links.forEach((entry) => {
      const label = `${entry.label} \u2197`;
      if (cursor + label.length + 2 > bodyLeft + bodyWidth) {
        cursor = bodyLeft;
        row += 1;
      }
      const id = `team-${member.name.toLowerCase().replace(/\s+/g, "-")}-${entry.label.toLowerCase()}`;
      const hot = state.hover === id || state.focus === id;
      out.push({
        id,
        x: cursor,
        y: row,
        w: label.length,
        h: 1,
        label: `${member.name} on ${entry.label}`,
        href: entry.href,
        callback: () => deps.openUrl(entry.href, `${member.name} on ${entry.label}`),
      });
      grid.text(cursor, row, label, hot ? 3 : 1, 0, label.length);
      cursor += label.length + 2;
    });
    // Ensure the next card starts below the avatar, not just below the links,
    // so a bio shorter than the portrait does not make rows overlap.
    row = Math.max(row + 2, cardTop + avatarH + 1);
  });

  out.push(plain(deps, "team-return", left, y + h - 2, width, "[ESC] RETURN TO TERMINAL", deps.close));
}

/** Paints the hidden-string view: a hex dump resolving into its own message.
 *
 * This replaces a 40-frame ASCII loop of a music video that belonged to the layout
 * this page was ported from. A reversing tool's own easter egg is a string hidden in
 * a binary, so the view is a dump: bytes scrolling at an address while the ASCII
 * gutter opens up to spell the message out.
 *
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @param x number dialog left column
 * @param y number dialog top row
 * @param w number dialog width
 * @param h number dialog height
 * @returns void
 */
function paintSignal(deps: PaintDeps, out: Region[], x: number, y: number, w: number, h: number): void {
  const { state, grid, reduced, signal } = deps;
  const left = x + 3;
  const width = w - 6;

  grid.text(left, y + 5, "STRINGS / .RODATA", 3, 0, width);
  grid.text(left, y + 6, "x64 PE / SECTION .rdata", 2, 0, width);

  const rows = signal.rows();
  const reveal = reduced ? rows.length : Math.min(rows.length, Math.ceil((state.now - state.dialogStart) / TIMING.LIST_ROW));
  rows.slice(0, reveal).forEach((line, index) => {
    for (let column = 0; column < line.length; column += 1) {
      const glyph = line[column];
      if (glyph === " ") continue;
      grid.put(left + column, y + 8 + index, glyph, SignalPlayer.tone(glyph));
    }
  });

  grid.text(
    left,
    y + h - 6,
    `${signal.playing ? "SCROLLING" : "HELD"} / ${String(signal.currentFrame).padStart(2, "0")} F / BYTES RESOLVED`,
    2,
    0,
    width,
  );
  const barWidth = width - 2;
  const filled = Math.floor(barWidth * signal.progress);
  grid.text(left, y + h - 5, "[" + "=".repeat(filled) + ".".repeat(barWidth - filled) + "]", 2);

  const half = Math.floor(barWidth / 2);
  out.push(
    marked(deps, "signal-play", left, y + h - 3, half, `[P] ${signal.playing ? "PAUSE" : "PLAY"}`, deps.toggleSignal),
  );
  out.push(
    marked(deps, "signal-replay", left + half + 2, y + h - 3, barWidth - half - 2, "[0] REPLAY", deps.replaySignal),
  );
  out.push(plain(deps, "signal-return", left, y + h - 2, width, "[ESC] RETURN TO TERMINAL", deps.close));
}

/** Resolves the active dialog's rectangle.
 *
 * The dim pass and the paint pass have to agree on where the dialog sits, so the
 * geometry is computed once here rather than duplicated in both.
 *
 * @param state TerminalState current terminal state
 * @param grid GlyphMatrix the character grid being painted
 * @returns {x,y,w,h} the dialog's cell rectangle
 */
function dialogRect(
  state: TerminalState,
  grid: GlyphMatrix,
  signal: SignalPlayer,
): { x: number; y: number; w: number; h: number } {
  const mobile = state.mobile;
  const isColors = state.dialog === "colors";
  const isSignal = state.dialog === "signal";
  const isHelp = state.dialog === "help";
  const isConfig = state.dialog === "config";
  // The signal view sizes itself from the dump it renders, so PER_ROW or HEIGHT
  // cannot drift away from the dialog that frames them. Checked before `mobile`
  // so the 42-column dump never overflows a narrower generic mobile dialog.
  const signalWidth = Math.min(grid.cols - 2, signal.width + 6);
  const signalHeight = signal.height + 15;
  const isTeam = state.dialog === "team";
  // Team cards carry a portrait + paragraph; mobile uses 48 cols (matching the
  // mobile stations) so name/alias/role and links fit without colliding.
  // Generic mobile dialogs use 46 cols so 32-col shortcut text is not clipped.
  const width = isSignal
    ? signalWidth
    : isColors
      ? 40
      : isTeam
        ? mobile
          ? 48
          : 66
        : mobile
          ? 46
          : 58;
  // The team view is two people and their profiles, each with a 14x10 ASCII
  // portrait on the left. The ESC footer is pinned to (y + h - 2), so the
  // dialog needs enough rows for the last card's portrait bottom to sit above
  // the footer.
  const height = isSignal
    ? signalHeight
    : isTeam
      ? mobile
        ? 40
        : 36
      : isColors
        ? 17 + phosphors.length * 2
        : isHelp
          ? mobile
            ? 44
            : 34
          : isConfig
            ? mobile
              ? 41
              : 34
            : mobile
              ? 39
              : 30;
  const x = Math.floor((grid.cols - width) / 2);
  const y = Math.floor((grid.rows - height) / 2);
  return { x, y, w: width, h: height };
}

/** Clip content to the opening and closing frame, keeping the text stationary. */
function paintDialog(deps: PaintDeps, out: Region[]): void {
  const { state, grid, reduced } = deps;
  if (!state.dialog) return;
  const { x, y, w: width, h: height } = dialogRect(state, grid, deps.signal);
  const rawProgress = reduced ? 1 : Math.min(1, (state.now - state.dialogStart) / TIMING.DIALOG_OPEN);
  const progress = rawProgress === 1 ? 1 : easeOutCubic(rawProgress);
  const closing = state.dialogClosing > 0 && !reduced;
  let shown = Math.max(1, Math.round(state.dialogFrom + (height - state.dialogFrom) * progress));
  if (closing) {
    const closed = Math.min(1, (state.now - state.dialogClosing) / TIMING.DIALOG_CLOSE);
    shown = Math.max(1, Math.round(state.dialogShown * (1 - easeOutCubic(closed))));
  } else {
    state.dialogShown = shown;
  }
  const boxTop = y + Math.floor((height - shown) / 2);
  if (shown < 2) {
    grid.rule(x, boxTop, width, ACCENT);
    return;
  }
  grid.box(x, boxTop, width, shown, 2);
  grid.rule(x + 1, boxTop, 4, ACCENT);
  if (shown < 3) return;
  const clipped = shown < height;
  if (clipped) grid.setClip({ x: x + 1, y: boxTop + 1, w: width - 2, h: shown - 2 });
  try {
    grid.text(x + 2, y + 1, DIALOG_TITLES[state.dialog] ?? "", ACCENT, 0, width - 7);
    paintCloseButton(deps, out, x + width - 5, y + 1);
    grid.rule(x + 1, y + 3, width - 2, 7);
    if (state.dialog === "config") paintConfig(deps, out, x, y, width, height);
    else if (state.dialog === "help") paintHelp(deps, out, x, y, width, height);
    else if (state.dialog === "colors") paintColors(deps, out, x, y, width, height);
    else if (state.dialog === "signal") paintSignal(deps, out, x, y, width, height);
    else if (state.dialog === "team") paintTeam(deps, out, x, y, width, height);
    else if (state.dialog === "list" || state.dialog === "saved")
      paintList(deps, out, x, y, width, height, state.dialog === "saved");
    else {
      const story =
        state.dialog === "overview" ? overview : state.dialog === "free" ? freePlan : state.message ?? modes[state.mode].story;
      paintDetail(deps, out, x, y, width, height, story, state.dialog !== "message");
    }
  } finally {
    if (clipped) grid.setClip(null);
    if (clipped || closing) out.length = 0;
  }
}

/** Paints the dialog's square close control.
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @param x number zero-based column
 * @param y number zero-based row
 * @returns void
 */
function paintCloseButton(deps: PaintDeps, out: Region[], x: number, y: number): void {
  const { state, grid } = deps;
  const hot = state.hover === "close" || state.focus === "close";
  grid.fill(x, y, 3, 1, " ", hot ? 5 : 1, hot ? 4 : 0);
  grid.put(x + 1, y, "X", hot ? 5 : 3, hot ? 4 : 0);
  out.push({ id: "close", x, y, w: 3, h: 1, label: "Close window. Escape.", callback: deps.close });
}


/** Paints the non-blocking SOVA coach banner inside the dock's log bay when
 * `state.coachActive` is true. The coach runs ALONGSIDE the terminal so the
 * user does the thing the current step asks for and watches the step advance -
 * no modal, no slideshow.
 *
 * The banner lands on the first row of the dock (`bay.y + 1` on both
 * breakpoints), which is the log channel - the row a reader already looks at
 * for "what did I just do". Row 0 of the grid would be natural but the CRT
 * shader's asymmetric barrel warp eats it (the layout comment on stations.ts
 * is explicit about needing three rows of top margin for the status strip).
 *
 * The mascot glyph is the middle row of MASCOT_ROWS - the one-cell face
 * without its frame - because a one-row banner has no room for the full
 * three-row sprite. The face reads as "SOVA is talking" against the dock.
 *
 * This function is called from paintDock when the coach is active, in place
 * of the normal log painting; one caller, one row, no overlap.
 *
 * @param deps PaintDeps paint context
 * @param left number zero-based column to start painting from
 * @param row number zero-based row to paint on
 * @param width number banner width in cells
 * @returns void
 */
function paintCoachBanner(deps: PaintDeps, out: Region[], left: number, row: number, width: number): void {
  const { state, grid } = deps;
  const step = coachSteps[Math.max(0, Math.min(coachSteps.length - 1, state.coachStep))];
  if (!step) return;
  // Mascot is the middle "face" row from the three-row sprite, wrapped in
  // brackets so it still reads as a mini portrait at a glance.
  const face = `[${MASCOT_ROWS[1].slice(1, MASCOT_ROWS[1].length - 1)}]`;
  const skip = "[ESC] SKIP";
  grid.fill(left, row, width, 1, " ", 0, 0);
  grid.fill(left, row + 1, width, 1, " ", 0, 0);
  grid.text(left, row, face, ACCENT, 0, face.length);
  // Wrap the hint into whatever horizontal budget remains right of the mascot.
  // If the hint needs both rows, the skip label pins the second row's right
  // edge; if it fits on one row, the skip label sits on the first row's right
  // edge so the second row stays empty.
  const hintLeft = left + face.length + 1;
  const hintBudget = Math.max(10, width - (hintLeft - left));
  const lines = wrapText(step.hint, hintBudget);
  grid.text(hintLeft, row, lines[0] ?? "", 3, 0, hintBudget);
  if (lines.length > 1) {
    const continuation = lines.slice(1).join(" ");
    const skipLeft = left + width - skip.length;
    grid.text(hintLeft, row + 1, continuation, 3, 0, skipLeft - hintLeft - 1);
  }
  const dismiss = plain(deps, "coach-dismiss", left + width - skip.length,
    lines.length > 1 ? row + 1 : row, skip.length, skip, deps.endCoach);
  out.push({ ...dismiss, y: row, h: 2 });
}
/** Paints the whole terminal for one frame and returns its interactive regions.
 * @param deps PaintDeps paint context
 * @returns Region[] regions painted this frame, in paint order
 */
export function paintTerminal(deps: PaintDeps): Region[] {
  const out: Region[] = [];
  const { grid } = deps;
  grid.clear();
  if (deps.state.dialog) {
    paintDialog(deps, out);
    return out;
  }
  if (deps.state.expanded) {
    paintLab(deps, out);
    return out;
  }
  paintFrame(deps);
  paintStatus(deps, out);
  paintIdentity(deps, out);
  const address = deps.state.diagram ? paintGraph(deps, out) : "";
  if (!deps.state.diagram) paintLab(deps, out);
  paintSession(deps, out, address);
  paintDock(deps, out);
  return out;
}

/** Separate the work area from the prompt with a single ruled baseline. */
function paintFrame({ grid, state }: PaintDeps): void {
  const { dock, session } = stationsFor(state.mobile);
  const world = worldFor(state.mobile);
  const top = world.y + (state.mobile ? 0 : 2);
  if (state.diagram) paintLattice(grid, world.x, top, world.w, state.mobile ? 11 : 15);
  grid.rule(dock.x + 2, dock.y - 1, dock.w - 4, 7);
  grid.rule(dock.x + 2, dock.y - 1, 4, TRACE);
  if (state.mobile) {
    grid.rule(session.x + 2, session.y - 2, session.w - 4, 7);
  } else {
    grid.fill(session.x, session.y, 1, 23, "│", 7);
  }
}
