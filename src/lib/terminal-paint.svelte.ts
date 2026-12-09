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
import { WORDMARK_ROWS_ART } from "./wordmark";
import { paintLattice } from "./lattice.svelte";
import { stationsFor, worldFor } from "./stations";
import { easeOutCubic } from "./easing";
import { TIMING } from "./timing";
import { WORLD_GRAPHS } from "./world/control-flow-graph";
import { paintAsciiGraph, asciiGraphCounts } from "./world/ascii-graph";
import type { GlyphMatrix } from "./glyph-matrix.svelte";
import type { Region } from "./regions.svelte";
import { SignalPlayer } from "./signal.svelte";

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
  // Default was 0.11; the CRT shader's barrel warp and vignette interact enough at
  // that strength that the top row's center sits inside the dim-edge falloff. 0.085
  // keeps a clear curve without clipping readable content at the top.
  lens = $state(0.085);
  glow = $state(0.9);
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
  // Was "OPEN A BINARY. ASK THE DATABASE." but the header four rows up already
  // reports IDB OPEN, so the CTA restated something already true. The log now
  // reads as an idamcp hint grounded in the loaded binary.
  log = $state("ASK PY_EXEC. THE DATABASE ANSWERS.");
  logAt = 0;
  statusText = $state("");
  command = $state("");
  rotation = $state(0);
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
 * Selection is a leading marker and brighter ink, not a filled block. The filled
 * block was inherited from the layout this replaced, and at a glance it read as a
 * bright rectangle - which is the visual language of a dashboard card, and the
 * single most conspicuous thing left from that genre. A marker glyph is how a
 * terminal and a disassembler both show a cursor.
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

  // Three states, three inks: the active row is a filled caret, the row under the
  // pointer or focus ring is a hollow one, everything else is plain.
  const marker = selected ? "\u25B8" : hot ? "\u25B9" : " ";
  const tone = selected ? 3 : hot ? 2 : 1;
  const text = (marker + label).padEnd(width, " ").slice(0, width);
  for (let index = 0; index < width; index += 1) {
    grid.put(x + index, y, text[index], index === 0 ? 3 : tone, 0);
  }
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
  grid.text(x, y, label, focused ? 5 : state.hover === id ? 3 : 2, focused ? 4 : 0, width);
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
    grid.put(x + column, y + row, glyph, lit ? 3 : 1);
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

/** Paints the status station: the identity lockup, the session readout and the
 * site link, across the top of the grid.
 *
 * This is a status bar, not a hero. It carries the mark, what database is open and
 * at which tier, and where the project lives - the four facts an operator wants
 * before touching anything. The marketing copy the previous band carried is gone
 * because it was describing a product to a visitor rather than reporting a session
 * to an operator, and that was most of what made the screen read as a landing page.
 *
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @returns void
 */
function paintStatus(deps: PaintDeps, out: Region[]): void {
  const { state, grid, reduced } = deps;
  const mobile = state.mobile;
  const cols = grid.cols;
  const bay = stationsFor(state.mobile).status;

  // The mark sits on the bar's own baseline, joined to the wordmark by a rule so
  // the two read as one lockup rather than as neighbours. markTop derives from the
  // station rather than being hardcoded; the station's y moved down to clear the
  // barrel-warped shader's top edge and the bar needs to follow.
  const markTop = bay.y + 1;
  out.push(brandMark(deps, 3, markTop));
  const ruleX = 3 + MARK_COLS + 1;
  for (let row = markTop; row < markTop + 3; row += 1) grid.put(ruleX, row, "\u2502", 7, 0);

  const lockupX = ruleX + 2;
  if (!mobile) {
    WORDMARK_ROWS_ART.forEach((line, row) => grid.text(lockupX, markTop + row, line, 2, 0, line.length));
  } else {
    grid.text(lockupX, markTop, "SOVEXA", 2, 0, 8);
    grid.text(lockupX, markTop + 1, "LAB TERMINAL", 2, 0, 14);
  }

  // The session readout: what is open, at which tier, and what the surface is.
  //
  // It used to be a 30-column block gated on `readoutX < cols - 26`, which is false
  // at the 84-column desktop grid - the lockup ends at column 55 and the block would
  // start at 59 - so it never painted once. There is no 30-column gap anywhere in the
  // bar: the wordmark ends at 55 and the link starts at 70, leaving fourteen columns.
  // So the readout is set to that width and stacked, which is the only shape the
  // space it has can hold.
  const linkWidth = 12;
  const linkX = cols - linkWidth - 2;
  const readoutX = lockupX + WORDMARK_ROWS_ART[0].length + 1;
  const readoutWidth = linkX - 1 - readoutX;
  if (!mobile && readoutWidth >= 12) {
    grid.text(readoutX, markTop, "IDB OPEN", 2, 0, readoutWidth);
    // "+3" alone was cryptic (3 what?); idamcp advertises py_exec plus three
    // session helpers. The readout column is 12 chars wide so "PY_EXEC +3 HELPERS"
    // (18 chars) clipped; dropped PY_EXEC from this line (the panel below still
    // names it) and kept the count + label.
    grid.text(readoutX, markTop + 1, "+3 HELPERS", 2, 0, readoutWidth);
  }
  out.push(
    linkControl(
      deps,
      "source",
      cols - linkWidth - 2,
      mobile ? markTop + 2 : markTop,
      linkWidth,
      // The bar used to offer this site's own domain, which on this site is a link
      // that goes nowhere the reader has not already been. The org on GitHub is a
      // real destination and the one a lab's bar should carry.
      mobile ? "ORG \u2197" : "GITHUB \u2197",
      "start",
    ),
  );
  // The live caret. Its row is the one above the mark's first row: the mark is six
  // rows tall from `markTop`, and every row from `markTop` down is ink on the left,
  // so the row above it is the only clear line in the bar. An earlier version painted
  // the caret at row 5, inside the segment strip, which covered it every frame.
  const caretRow = markTop - 1;
  const caret = `${reduced || Math.floor(state.now / TIMING.CARET_BLINK) % 2 ? ">" : "#"} SESSION ACTIVE`;
  grid.text(3, caretRow, caret, 2, 0, caret.length);

  if (!mobile) {
    const calls = 2 + (Math.floor(state.now / TIMING.CALL_TICK) % 90);
    const uptime = Math.floor((state.now - state.started) / 60000);
    // One line on the same row as the caret, right-aligned. The stacked version this
    // replaced right-aligned into the fourteen columns between the wordmark and the
    // link, which is not enough room, so its first row started inside the wordmark.
    const telemetry = `TIER READONLY / CALLS ${String(calls).padStart(2, "0")} / UPTIME ${String(uptime).padStart(2, "0")}M`;
    const x = cols - linkWidth - 4 - telemetry.length;
    if (x > 3 + caret.length + 2) grid.text(x, caretRow, telemetry, 1, 0, telemetry.length);
  }
}

/** Paints the segment strip: one horizontal row of choices above the graph.
 *
 * This was a left-hand column, which gave it the same weight as the graph and made
 * the screen three equal panels of text with nowhere for the eye to land. As a strip
 * it becomes navigation - subordinate to what it navigates - and the graph gets the
 * width and the height it needs to be the one thing on screen.
 *
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @returns void
 */
function paintIdentity(deps: PaintDeps, out: Region[]): void {
  const { state } = deps;
  const bay = stationsFor(state.mobile).identity;

  if (state.mobile) {
    // Narrow screens have no room for a row, so the strip stays a stacked list.
    const left = bay.x + 2;
    const width = Math.max(8, bay.w - 4);
    let row = bay.y;
    (["cloud", "team", "apps"] as ModeId[]).forEach((id) => {
      out.push(bar(deps, id, left, row, width, modes[id].menu, state.mode === id, () => deps.setMode(id)));
      row += 1;
    });
    out.push(bar(deps, "free", left, row, width, "[4] ACCESS", false, () => deps.open("free", freePlan)));
    out.push(bar(deps, "config", left, row + 1, width, "[5] DISPLAY", false, () => deps.open("config")));
    return;
  }

  // Desktop: three segments, then the two views, laid across one row. Each chip
  // is sized to its own label plus two columns of padding so the leading focus
  // marker has room; the row then reads tight rather than as five labels drifting
  // around their own whitespace. The chips used to be a flat 18 columns wide for
  // every label, so a nine-character label trailed nine cells of empty highlight
  // before the next one began and the row looked like it was falling apart.
  const left = bay.x + 1;
  let cursor = left;
  const GAP = 2;
  const SEGMENT_GAP = 3; // one cell wider than GAP - enough to read as a break
  // between the three segments and the two views, but not so wide that the strip
  // looks accidentally split.
  const chipWidth = (label: string): number => label.length + 2;
  (["cloud", "team", "apps"] as ModeId[]).forEach((id) => {
    const label = modes[id].menu;
    const width = chipWidth(label);
    out.push(bar(deps, id, cursor, bay.y, width, label, state.mode === id, () => deps.setMode(id)));
    cursor += width + GAP;
  });
  cursor += SEGMENT_GAP - GAP;
  const accessLabel = "[4] ACCESS";
  out.push(bar(deps, "free", cursor, bay.y, chipWidth(accessLabel), accessLabel, false, () => deps.open("free", freePlan)));
  cursor += chipWidth(accessLabel) + GAP;
  const displayLabel = "[5] DISPLAY";
  out.push(bar(deps, "config", cursor, bay.y, chipWidth(displayLabel), displayLabel, false, () => deps.open("config")));

  // The segment's own claim used to sit at the right end of this row, gated on
  // `claimX > cursor + 1`. With five chips and an 82-column bay that test is false
  // for every mode, so the claim never painted once. The strip row genuinely has no
  // room left for it, so the claim is painted by paintGraph on the graph's caption
  // row instead, where the width exists. Its content is not lost; it moved.
}

/** Paints the graph station's text furniture.
 *
 * The plot is composited by the shader into the world rectangle, so this bay holds
 * no glyphs where the drawing is. Without a caption and a readout the bay reads as
 * a hole in the middle of the screen, so it carries the four facts a disassembler
 * puts around a graph view: what is drawn, which function, how big, and at what
 * scale.
 *
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @returns void
 */
function paintGraph(deps: PaintDeps): void {
  const { state, grid } = deps;
  const bay = stationsFor(state.mobile).viewport;
  const world = worldFor(state.mobile);
  const left = bay.x + 2;
  const width = Math.max(10, bay.w - 4);

  const caption = "CONTROL FLOW";
  grid.text(left, bay.y + 1, caption, 3, 0, width);
  // The selected segment's claim. It used to sit at the right end of the segment
  // strip, where five chips left no room and it never painted once; it belongs on the
  // caption row, where it reads as the subtitle of what is drawn.
  //
  // The gap test is `>=`, not `>`. The claim is exactly as wide as the space left
  // over, so a strict comparison rejected it by one column and it stayed invisible.
  // If the bay ever narrows past the point where both fit, the claim is dropped
  // rather than drawn over the caption.
  const mode = modes[state.mode];
  const claim = `[ ${mode.number} / ${mode.projection} ]`;
  const claimX = left + width - claim.length;
  if (claimX >= left + caption.length + 2) {
    grid.text(claimX, bay.y + 1, shimmer(claim, state.pageStart, state.now, deps.reduced), 2, 0, claim.length);
  }
  // The field is the segment's one-line claim under the CONTROL FLOW caption.
  // Mobile's viewport is only 32 columns wide; the desktop field runs to 44 on the
  // opening segment and clipped to "CYBER AN". Each mode ships a shortField for
  // this case.
  grid.text(left, bay.y + 2, state.mobile ? mode.shortField : mode.field, 2, 0, width);
  // The graph is drawn directly into the character grid as box-drawing cards and
  // arrows. The 3D render below the grid still animates behind, but a vector-level
  // pass over the top gives the reader a readable structure rather than the density
  // dither the compositor turns solid 3D faces into.
  paintAsciiGraph(grid, world, WORLD_GRAPHS[state.mode], state.mobile);
  const footTop = world.y + world.h;
  if (footTop + 3 <= bay.y + bay.h) {
    // Counts are read from the ASCII graph the terminal draws, not from the 3D
    // graph data the readout used to cite. Those were five blocks and four edges
    // on every variant, which disagreed with the branch's four blocks and the
    // loop's five edges once the ASCII layout replaced the 3D view.
    const counts = asciiGraphCounts(WORLD_GRAPHS[state.mode], state.mobile);
    grid.text(left, footTop, "sub_140001000", 1, 0, width);
    grid.text(left, footTop + 1, `BLOCKS ${String(counts.blocks).padStart(2, "0")} / EDGES ${String(counts.edges).padStart(2, "0")}`, 2, 0, width);
    // The VIEW/GRID readout costs a row the mobile viewport bay cannot afford
    // without overlapping the tagline below. Zoom is a desktop concept (mouse
    // wheel over the graph), so dropping it on mobile also removes a readout
    // that never changes there.
    if (!state.mobile) {
      // The bay's own interior size, which is the grid the view is actually drawn on.
      grid.text(left, footTop + 2, `VIEW ${state.zoom}% / GRID ${world.w}x${world.h}`, 2, 0, width);
    }
  }
  // The segment's two claims fill the last rows of the bay, so it ends on content.
  // The segment's tagline closes the bay, dimmer than the stats above so the
  // graph stats and the segment claim do not read as one text block. Was both
  // lines of mode.lines painted contiguous with the readout; shrunk to the
  // second (the stronger of the two) so the bay ends on breathing room above
  // and the one strong line below.
  // mode.mobile holds the segment's tagline rewritten for the narrow viewport
  // (where mode.lines is the desktop-length copy and clips mid-word on mobile).
  // Prefer the second mobile line when present, which mirrors how the desktop
  // path picks mode.lines[1].
  const tagline = state.mobile
    ? (mode.mobile[1] ?? mode.mobile[0])
    : (mode.lines[1] ?? mode.lines[0]);
  // Tone 2, not 7: tone 7 (same as the footer's MIT LICENSE) was almost
  // unreadable through the bloom. The blank row above the tagline carries the
  // "separate from stats" signal; the tone stays normal so the line is legible.
  if (tagline) grid.text(left, bay.y + bay.h - 1, tagline, 2, 0, width);
}

/** Paints the session station: the operation catalog, a live byte readout and the
 * display controls.
 *
 * This bay is the right-hand column of a workstation, so it carries telemetry: the
 * operations the agent can reach, real prologue bytes advancing at an address, and
 * the switches that change how the terminal itself behaves.
 *
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @returns void
 */
function paintSession(deps: PaintDeps, out: Region[]): void {
  const { state, grid } = deps;
  const bay = stationsFor(state.mobile).session;
  const left = bay.x + 2;
  const width = Math.max(8, bay.w - 4);
  let row = bay.y + 1;

  // Titled EXAMPLES, which is what the dock calls this same set. It was CATALOG, a
  // word the copy above already uses for idamcp's ninety-nine operations - a
  // different thing - so the most prominent label pointed at something else.
  grid.text(left, row, "EXAMPLES", 3, 0, width);
  row += 1;
  // The examples filed under the active segment, each one opening. Before this it was
  // a hardcoded array of eight names with no callback, so none of it could be
  // clicked; four of those names (DISASM, CALLGRAPH, TYPES, DATAFLOW) named
  // operations no case exists for.
  //
  // The row count is derived from the bay rather than fixed. Everything below the
  // list costs fourteen rows, so it may claim whatever is left; a hardcoded six
  // fitted the desktop rail but pushed SIGNAL one row past the bottom of the mobile
  // bay, where it painted into the dock.
  // The catalog used to reserve six rows regardless of how many operations fit the
  // active segment's category. The opening segment (devs) only has two tool cases,
  // and the fixed six left four phantom blank rows between WEIGHTS and PY_EXEC that
  // read as the session bay had lost something.
  //
  // The reservation now matches what is drawn, with a two-row floor so a sparse
  // segment does not slam PY_EXEC directly against the heading. PY_EXEC moves up a
  // few rows on segments that carry fewer examples, which is cheaper than painting
  // four blank rows.
  const RESERVED_BELOW = 14;
  const maxRows = Math.max(2, Math.min(6, bay.h - RESERVED_BELOW));
  const operations = cases.filter((entry) => entry.category === modes[state.mode].category);
  const visible = operations.slice(0, maxRows);
  visible.forEach((operation, index) => {
    const label = `\u00b7 ${operation.id.toUpperCase()}`;
    const id = `catalog-${operation.id}`;
    out.push(plain(deps, id, left, row + index, width, label, () => deps.selectCase(operation)));
  });
  row += Math.max(2, visible.length) + 1;

  grid.text(left, row, "PY_EXEC", 3, 0, width);
  row += 1;
  for (let index = 0; index < 3; index += 1) {
    grid.text(left, row + index, sessionBytes(index, state.now), 2, 0, width);
  }
  row += 4;

  // Was a two-row label/value pair: "PHOSPHOR" title, then the colour indented
  // beneath it. Reads as an orphan when the value row is one column off the
  // title's left edge. Collapsed into one row where the colour is the control's
  // own label after a colon, so the pair reads as one setting.
  out.push(plain(deps, "color", left, row, width, `PHOSPHOR: ${activeColor(deps).toUpperCase()}`, deps.openColors));
  row += 2;
  // The three nav rows share the dock's shortcut grammar: [KEY] LABEL. Putting the
  // key first lines every [ up under one column and matches the dock action row,
  // so a reader does not have to learn two shortcut formats on the same screen.
  // Labels: W opens the team dialog whose title reads THE LAB / PEOPLE, so the
  // rail reads THE PEOPLE here rather than THE LAB (which would collide with the
  // dock's [A] ABOUT THE LAB).
  out.push(plain(deps, "people", left, row, width, "[W] THE PEOPLE", () => deps.open("team")));
  row += 1;
  out.push(plain(deps, "help", left, row, width, "[?] ALL KEYS", () => deps.open("help")));
  out.push(plain(deps, "secret-signal", left, row + 1, width, "[K] SIGNAL", () => deps.open("signal")));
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
    paintCoachBanner(deps, left, bay.y + 1, width);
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
  const promptRow = bay.y + 3;
  grid.text(left, promptRow, "idb> ", 1, 0, 5);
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
    y: promptRow,
    w: fieldWidth,
    h: 1,
    label: "Enter a session command. Type HELP for the command list.",
    callback: () => deps.focusCommand(),
  });
  out.push(bar(deps, "send", left + width - 11, promptRow, 11, "RUN \u21B5", true, () => deps.submitCommand()));

  // Actions run in a row rather than down a column with leaders: at the foot of a
  // dock they are keys, not calls to action.
  // Was bay.y + 4, which sits directly under the prompt row (bay.y + 3). A one-
  // row gap stops the action bar reading as a continuation of the prompt.
  const actionRow = bay.y + 5;
  // Three items do not fit a narrow dock at full length, so the labels shorten
  // rather than the last one being clipped off the right edge.
  const compact = state.mobile;
  const actions: Array<[string, string, () => void]> = [
    ["examples", compact ? "[E] LIST" : "[E] EXAMPLES", () => deps.open("list")],
    ["overview", compact ? "[A] ABOUT" : "[A] ABOUT THE LAB", () => deps.open("overview")],
  ];
  let cursor = left;
  actions.forEach(([id, label, action]) => {
    out.push(plain(deps, id, cursor, actionRow, label.length + 1, label, action));
    cursor += label.length + 3;
  });
  out.push(
    linkControl(deps, "start", cursor, actionRow, compact ? 9 : 12, compact ? "[G] ORG" : "[G] THE ORG", "start"),
  );
  // Removed: generic ARROWS MOVE hint (lives in the ALL KEYS dialog) and two
  // PY_EXEC doc lines (duplicate the segment copy). The dock reads cleaner with
  // breathing room between log, prompt, actions, rule and stamp.

  // The dock closes on a build stamp, which is what a terminal signs off with.
  // Without it the last four rows were empty and the screen appeared cut short.
  // The stamp reports the tool's real version and platform. idamcp's pyproject says
  // 2.0.0 and the README targets IDA Pro 9.5 on Python 3.11-3.14, so those are the
  // figures printed here; the version used to read 1.0, which was the site's own
  // invention rather than anything the project states.
  const stamp = state.mobile ? "IDAMCP 2.0" : `IDAMCP 2.0 / IDA 9.5 / PYTHON 3.14`;
  const stampRow = bay.y + bay.h - 2;
  for (let column = left; column < left + width; column += 1) grid.put(column, stampRow - 1, "\u2500", 7, 0);
  grid.text(left, stampRow, stamp, 2, 0, width);
  // Was tone 7 (#494949) which rendered at 2.33:1 against the #000 ground - a
  // contrast review flagged this as failing WCAG AA (needs 4.5:1 for body, 3:1
  // for large). Bumped to tone 2 (#a8a8a8) to reach 8.83:1 and match the dock
  // stamp beside it. The rule divider on line 866 keeps tone 7 because it is
  // decorative, not semantic text.
  if (!state.mobile) grid.text(left + width - 10, stampRow, "MIT LICENSE", 2, 0, 11);
  // Removed PINNED/OPS counters - the examples list and the ALL KEYS dialog
  // surface the same information where a user who cares about it will look.
}

/** Resolves the colour currently displayed, honouring a live preview.
 * @param deps PaintDeps paint context
 * @returns string active palette id
 */
function activeColor(deps: PaintDeps): string {
  return deps.state.colorPreview ?? deps.state.color;
}

/** Paints the running visual field sweep indicator over the 3D viewport.
 * @param deps PaintDeps paint context
 * @param rect {x,y,w,h} world viewport in grid cells
 * @returns void
 */
function paintScan(deps: PaintDeps, rect: { x: number; y: number; w: number; h: number }): void {
  const { state, grid } = deps;
  if (!state.scanning) return;
  const fill = Math.round((rect.w - 10) * state.scanProgress);
  grid.fill(rect.x, rect.y + rect.h - 3, rect.w, 3, " ", 1, 0);
  grid.text(rect.x + 1, rect.y + rect.h - 3, "VISUAL FIELD SWEEP", 3);
  grid.text(
    rect.x + 1,
    rect.y + rect.h - 1,
    "[" +
      "\u2588".repeat(fill) +
      "\u2591".repeat(rect.w - 10 - fill) +
      "] " +
      String(Math.floor(state.scanProgress * 100)).padStart(2, "0") +
      "%",
    1,
  );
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
  out.push(marked(deps, "config-orbit", left, y + 20, width, `Y ROTATION: ${state.auto ? "ON" : "OFF"} \u21B5`, deps.toggleAuto));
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
            ? 41
            : 32
          : isConfig
            ? mobile
              ? 41
              : 34
            : mobile
              ? 39
              : 30;
  const x = Math.floor((grid.cols - width) / 2);
  const y = isSignal
    ? Math.max(6, Math.floor((grid.rows - height) / 2))
    : isColors
      ? Math.max(9, Math.floor((grid.rows - height) / 2))
      : mobile
        ? 9
        : 10;
  return { x, y, w: width, h: height };
}

/** Paints the dialog chrome, dimming the terminal behind it.
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @returns void
 */
function paintDialog(deps: PaintDeps, out: Region[]): void {
  const { state, grid, reduced } = deps;
  if (!state.dialog) return;
  out.length = 0;
  // One source for the dialog's geometry: the dim pass reads the same rectangle, so
  // the two cannot drift apart.
  const { x, y, width, height } = (() => {
    const rect = dialogRect(state, grid, deps.signal);
    return { x: rect.x, y: rect.y, width: rect.w, height: rect.h };
  })();
  // The reference draws the dialog over the live screen instead of blanking
  // the field behind it, so the base layout stays visible around the box.
  // Was linear: the box grew at constant speed over 230ms, which reads as
  // mechanical for a shape morph. Curving the progress through easeOutCubic
  // is the canvas equivalent of the CSS ease-out a dialog entrance is
  // documented to take - fast departure, slow arrival, so the box settles
  // into place rather than crawling.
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
  grid.box(x, boxTop, width, shown, 1, 0);
  if (!closing && progress < 1) return;
  if (closing && shown < 3) return;
  // Under reduced motion the frame is instant; hold the content briefly so the
  // cut is gentler without adding movement.
  if (reduced && state.now - state.dialogStart < TIMING.REDUCED_DIALOG_HOLD) return;
  if (closing) {
    grid.setClip({ x: x + 1, y: boxTop + 1, w: Math.max(0, width - 2), h: Math.max(0, shown - 2) });
  }
  try {
    grid.text(x + 2, y + 1, DIALOG_TITLES[state.dialog] ?? "", 2, 0, width - 7);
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
    if (closing) grid.setClip(null);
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
function paintCoachBanner(deps: PaintDeps, left: number, row: number, width: number): void {
  const { state, grid } = deps;
  const step = coachSteps[Math.max(0, Math.min(coachSteps.length - 1, state.coachStep))];
  if (!step) return;
  // Mascot is the middle "face" row from the three-row sprite, wrapped in
  // brackets so it still reads as a mini portrait at a glance.
  const face = `[${MASCOT_ROWS[1].slice(1, MASCOT_ROWS[1].length - 1)}]`;
  const skip = "[ESC] SKIP";
  grid.fill(left, row, width, 1, " ", 0, 0);
  grid.fill(left, row + 1, width, 1, " ", 0, 0);
  grid.text(left, row, face, 3, 0, face.length);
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
    grid.text(skipLeft, row + 1, skip, 2, 0, skip.length);
  } else {
    grid.text(left + width - skip.length, row, skip, 2, 0, skip.length);
  }
}
/** Paints the whole terminal for one frame and returns its interactive regions.
 * @param deps PaintDeps paint context
 * @returns Region[] regions painted this frame, in paint order
 */
export function paintTerminal(deps: PaintDeps): Region[] {
  const out: Region[] = [];
  const { grid } = deps;
  grid.clear();
  paintFrame(deps);
  paintStatus(deps, out);
  paintIdentity(deps, out);
  paintGraph(deps);
  paintSession(deps, out);
  paintDock(deps, out);
  paintScan(deps, deps.state.mobile ? worldFor(true) : worldFor(false));

  // A dialog is modal: the screen behind it drops one tone step so the two are
  // not competing at equal brightness, then the dialog paints over it undimmed.
  if (deps.state.dialog) {
    const box = dialogRect(deps.state, grid, deps.signal);
    grid.clearOutside(box);
  }
  paintDialog(deps, out);
  return out;
}

/** Mounts the whole screen on one lattice.
 *
 * The layout this replaces was four full-width bands stacked down the page with
 * panels pinned to the edges, which is the shape of a marketing page: each band
 * stood alone. Here every region is a bay in a single mesh, so the identity, the
 * graph, the session panel and the command line read as parts of one instrument.
 *
 * The mesh is drawn only in the chassis between bays. A rail crossing a paragraph
 * makes it unreadable, and a lattice that eats its own content is decoration. The
 * world viewport is deliberately left open so the graph reads as plotted on the
 * instrument's own grid.
 *
 * Drawn before any content so the mesh sits underneath rather than over it, and
 * dimmed while a dialog is open so it stays present without competing.
 *
 * @param deps PaintDeps paint context
 * @returns void
 */
function paintFrame(deps: PaintDeps): void {
  const { grid, state, reduced } = deps;
  const stations = stationsFor(state.mobile);
  const dim = state.dialog ? 0.34 : 1;
  const all = [stations.status, stations.identity, stations.viewport, stations.session, stations.dock];

  // No frames at all. Boxes, rails and rules are the grammar of a dashboard: they
  // say "this is a container, and this is another container". A page that reads as
  // designed instead separates its regions with space, alignment and type weight,
  // which is what this does now. The mesh is the only structure on screen, and it
  // is faint enough to read as texture rather than as a table.
  paintLattice(
    grid,
    { x: 0, y: 0, w: grid.cols, h: grid.rows, visibility: dim * 0.5, animate: !reduced, bays: all },
    state.now,
  );
}

