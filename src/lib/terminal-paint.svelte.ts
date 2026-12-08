import {
  cases,
  categories,
  detailCopy,
  freePlan,
  modes,
  overview,
  phosphors,
  shortcuts,
  LINKS,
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
import type { GlyphMatrix } from "./glyph-matrix.svelte";
import type { Region } from "./regions.svelte";
import { RickrollPlayer } from "./rickroll.svelte";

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
  color = $state<PaletteId>("orange");
  colorPreview = $state<PaletteId | null>(null);
  palette = $state<Phosphor>(phosphors[2]);
  auto = $state(true);
  mosaic = $state(false);
  crt = $state(true);
  gain = $state(1);
  lens = $state(0.11);
  glow = $state(0.9);
  scanning = $state(false);
  scanProgress = $state(0);
  dialog = $state<DialogId>(null);
  dialogStart = 0;
  dialogClosing = 0;
  selection = $state(0);
  message = $state<Story | null>(null);
  category = $state<CategoryId>("people");
  listPage = 0;
  detailPage = 0;
  detailPages = 1;
  detailStart = 0;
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
  log = $state("OPEN A BINARY. ASK THE DATABASE.");
  logAt = 0;
  command = $state("");
  rotation = $state(0);
  pointerX = 0;
  pointerY = 0;
  boot = $state(0);
  worldVisibility = $state(0);
  gridVersion = 0;
  delta = 0.016;
  saved = $state<string[]>([]);

  /** Seeds the values that depend on boot-time environment.
   * @param options {reduced,mobile,saved} motion preference, viewport class and stored ideas
   */
  constructor(options: { reduced: boolean; mobile: boolean; saved: string[] }) {
    this.mobile = options.mobile;
    this.auto = !options.reduced;
    this.phase = options.reduced ? "ready" : "intro";
    this.ready = options.reduced;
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
  rick: RickrollPlayer;
  open: (dialog: DialogId, message?: Story | null) => void;
  close: () => void;
  link: (key: keyof typeof LINKS) => void;
  setColor: (id: PaletteId) => void;
  previewColor: (id: string | null) => void;
  toggleAuto: () => void;
  toggleMosaic: () => void;
  toggleCrt: () => void;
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
  toggleRick: () => void;
  replayRick: () => void;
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
  const reveal = Math.floor(text.length * Math.max(0, Math.min(1, (now - since) / 430)));
  const noise = " .:\u259101";
  return [...text]
    .map((character, index) =>
      index < reveal || character === " "
        ? character
        : noise[(index * 7 + Math.floor(now / 65)) % noise.length],
    )
    .join("");
}

/** Paints one interactive bar whose selection highlight sweeps in from the left.
 * @param deps PaintDeps paint context
 * @param id string region identifier
 * @param x number zero-based column
 * @param y number zero-based row
 * @param width number bar width in cells
 * @param label string bar caption
 * @param selected boolean whether this bar represents the active choice
 * @param callback (() => void) | null activation handler; defaults to focusing this bar
 * @returns Region the interactive region registered for this bar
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
  const { state, grid, reduced } = deps;
  const invoke = callback ?? (() => deps.focusRegion(id));
  const region: Region = {
    id,
    x,
    y,
    w: width,
    h: 1,
    label,
    callback: invoke,
  };
  const hot = state.hover === id || state.focus === id;
  const progress = selected || reduced ? 1 : Math.min(1, (state.now - state.hoverStart) / 150);
  const painted = selected || hot ? Math.ceil(width * progress) : 0;
  const text = ((state.keyboard && state.focus === id ? ">" : " ") + label).padEnd(width, " ").slice(0, width);
  for (let index = 0; index < width; index += 1) {
    const filled = index < painted;
    grid.put(x + index, y, text[index], filled ? 5 : 1, filled ? (hot ? 1 : 4) : 0);
  }
  return region;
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
  const region = solid
    ? plain(deps, id, x, y, width, label, () => deps.link(key))
    : bar(deps, id, x, y, width, label, true);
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

/** Pads a label with a dotted leader to fill a fixed width.
 * @param label string text placed at the start of the line
 * @param width number total field width in cells
 * @returns string label followed by rule dots
 */
function dotted(label: string, width: number): string {
  return `${label}${".".repeat(Math.max(0, width - label.length))}`.slice(0, width);
}

/** Paints the header band: brand mark, comms line, promo block and mode name.
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @returns void
 */
function paintHeader(deps: PaintDeps, out: Region[]): void {
  const { state, grid, reduced } = deps;
  const mobile = state.mobile;
  const cols = grid.cols;
  const mode = modes[state.mode];
  grid.text(
    3,
    2,
    (reduced || Math.floor(state.now / 1000) % 2 ? "\u2197" : "\u2192") + "SOVEXA / IN COMMUNICATION",
    1,
  );
  if (!mobile) out.push(linkControl(deps, "source", cols - 18, 2, 14, "SOVEXA.COM \u2197", "home", true));
  // The header is a lockup, not two things sharing a row: the emblem sits on the
  // left, centred against the wordmark, with a vertical rule between them so the
  // two read as one mark rather than as adjacent fragments.
  const markTop = 5;
  out.push(brandMark(deps, 3, markTop));
  const ruleX = 3 + MARK_COLS + 1;
  for (let row = markTop; row < markTop + 3; row += 1) grid.put(ruleX, row, "│", 7, 4);
  const left = ruleX + 2;
  const width = cols - left - 4;
  grid.fill(left, 4, width, 5, " ", 5, 4);
  // The header band is five rows. The artwork needs four of them to keep the
  // counters in O and A open, so it takes rows 4 to 7 and the band carries one
  // line beneath it. The lines that used to fill that space restated facts the
  // catalog strip and the segment line already carry, so the brand line is the
  // one that stays.
  const wordmarkFits =
    !mobile && WORDMARK_ROWS_ART.length <= 4 && width > WORDMARK_ROWS_ART[0].length;
  if (wordmarkFits) {
    WORDMARK_ROWS_ART.forEach((line, row) => {
      grid.text(left + 1, 4 + row, line, 3, 4, line.length);
    });
    grid.text(left + 1, 8, "TOOLS FOR PEOPLE WHO READ BINARIES.", 5, 4, width - 2);
  } else {
    const promo = mobile
      ? ["TOOLS FOR REVERSERS", "IDA PRO OVER MCP", "ONE CODE TOOL", "HEADLESS IDALIB"]
      : [
          "TOOLS FOR PEOPLE WHO READ BINARIES.",
          "IDAMCP: IDA PRO OVER MCP, DRIVEN BY HEADLESS IDALIB.",
          "ONE PY_EXEC CALL REACHES THE WHOLE IDA API.",
          "ARROWS TO EXPLORE. ENTER TO OPEN.",
        ];
    promo.forEach((line, index) =>
      grid.text(left + 1, 4 + index, line, index === 0 ? 3 : 5, 4, width - 2),
    );
  }
  if (!mobile)
    grid.text(
      cols - 5 - mode.name.length,
      4,
      shimmer(mode.name, state.pageStart, state.now, reduced),
      3,
      4,
      mode.name.length,
    );

  // A tool index in the band the header leaves empty. This is the one strip a
  // generic product page cannot have: it names the operations the agent actually
  // exposes, from the catalog itself, rather than describing a benefit.
  const census = [
    "DECOMPILE",
    "DISASM",
    "XREFS",
    "CALLGRAPH",
    "FIND_PATHS",
    "SIGS",
    "STRINGS",
    "TYPES",
    "PATCH",
    "DATAFLOW",
  ];
  // The pointer walks the index on a slow clock, the way a cursor moves across a
  // listing, and the strip is written as one run so it reads as a catalog line
  // rather than ten separate buttons.
  const censusRow = mobile ? 9 : 9;
  const head =
    mobile
      ? "TOOLS "
      : "CATALOG / ";
  const room = cols - 7 - head.length;
  // The separator is emitted by whatever follows it, so the strip can never end
  // on a dangling slash when the last name does not fit.
  const fitted: string[] = [];
  let measured = 0;
  for (const name of census) {
    const cost = name.length + (fitted.length ? 3 : 0);
    if (measured + cost > room) break;
    fitted.push(name);
    measured += cost;
  }
  grid.text(3, censusRow, head, 2, 0, head.length);
  const rest = census.filter((name) => !fitted.includes(name)).length;
  const pointer = reduced ? -1 : Math.floor(state.now / 700) % fitted.length;
  let written = 0;
  fitted.forEach((name, index) => {
    if (index > 0) {
      grid.text(3 + head.length + written, censusRow, " / ", 7, 0, 3);
      written += 3;
    }
    grid.text(3 + head.length + written, censusRow, name, index === pointer ? 3 : 1, 0, name.length);
    written += name.length;
  });
  if (rest > 0 && written + 6 <= room)
    grid.text(3 + head.length + written, censusRow, ` +${rest}`, 2, 0, 6);
  if (!mobile)
    grid.text(
      3,
      10,
      "TOOLS HIDDEN FROM TOOLS/LIST. ASK CAPABILITIES() INSIDE PY_EXEC FOR THE REST.",
      7,
      0,
      cols - 7,
    );
  grid.text(3, 11, dotted(`USP: ${mode.name}`, cols - 7), 1);
  if (mobile) grid.text(3, 12, shimmer(mode.shortField, state.pageStart, state.now, reduced), 2, 0, 34);
  else {
    grid.text(3, 12, shimmer(mode.field, state.pageStart, state.now, reduced), 2, 0, 54);
    grid.text(60, 12, "AGENT / METHOD / OUTPUT", 2);
  }
}

/** Paints the mode switcher, USP links, shortcut hints and the secret signal.
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @returns void
 */
function paintModePanel(deps: PaintDeps, out: Region[]): void {
  const { state, grid, reduced } = deps;
  const mode = modes[state.mode];
  if (state.mobile) {
    grid.text(3, 13, `[ ${mode.number} / ${mode.mobileProjection} ]`, 2, 0, 34);
    mode.mobile.forEach((line, index) =>
      grid.text(3, 31 + index, shimmer(line, state.pageStart, state.now, reduced), index === 0 ? 1 : 2, 0, 34),
    );
    out.push(bar(deps, "cloud", 3, 34, 16, "1 ALWAYS ON", state.mode === "cloud", () => deps.setMode("cloud")));
    out.push(bar(deps, "team", 22, 34, 15, "2 TOGETHER", state.mode === "team", () => deps.setMode("team")));
    out.push(bar(deps, "apps", 3, 36, 16, "3 REAL APPS", state.mode === "apps", () => deps.setMode("apps")));
    out.push(bar(deps, "free", 22, 36, 15, "4 ACCESS", false, () => deps.open("free", freePlan)));
    out.push(bar(deps, "config", 3, 38, 16, "5 DISPLAY", false, () => deps.open("config")));
    out.push(plain(deps, "story", 22, 38, 15, "STORY [U] \u21B5", deps.openStory));
    out.push(
      plain(deps, "color", 3, 39, 18, `COLOR: ${activeColor(deps).toUpperCase()} [C]`, deps.openColors),
    );
    out.push(plain(deps, "secret-signal", 22, 39, 15, "SECRET [K] \u21B5", () => deps.open("rickroll")));
    return;
  }
  grid.text(3, 13, `[ ${mode.number} / ${mode.projection} ]`, 2);
  grid.text(60, 14, "WHY SOVEXA / 3 USPs", 1);
  grid.rule(60, 15, 20, 2, ".");
  (["cloud", "team", "apps"] as ModeId[]).forEach((id, index) =>
    out.push(
      bar(deps, id, 60, 17 + index * 2, 20, modes[id].menu, state.mode === id, () =>
        deps.setMode(id),
      ),
    ),
  );
  out.push(bar(deps, "free", 60, 23, 20, "4 ACCESS", false, () => deps.open("free", freePlan)));
  out.push(bar(deps, "config", 60, 25, 20, "5 DISPLAY CONFIG.", false, () => deps.open("config")));
  grid.text(60, 27, "KEYBOARD READY", 2);
  grid.text(60, 28, "\u2191\u2193\u2190\u2192 SELECT / \u21B5 OPEN", 2);
  out.push(plain(deps, "story", 60, 30, 20, "READ THIS USP [U] \u21B5", deps.openStory));
  out.push(plain(deps, "help", 60, 31, 20, "ALL SHORTCUTS [?] \u21B5", () => deps.open("help")));
  out.push(plain(deps, "color", 60, 33, 20, `COLOR: ${activeColor(deps).toUpperCase()} [C]`, deps.openColors));
  out.push(plain(deps, "secret-signal", 60, 35, 20, "SECRET SIGNAL [K] \u21B5", () => deps.open("rickroll")));
  mode.lines.forEach((line, index) =>
    grid.text(3, 33 + index, shimmer(line, state.pageStart, state.now, reduced), index === 0 ? 1 : 2, 0, 54),
  );
}

/** Resolves the colour currently displayed, honouring a live preview.
 * @param deps PaintDeps paint context
 * @returns string active palette id
 */
function activeColor(deps: PaintDeps): string {
  return deps.state.colorPreview ?? deps.state.color;
}

/** Paints the action strip, command line, cursor and status log.
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @returns void
 */
function paintFooter(deps: PaintDeps, out: Region[]): void {
  const { state, grid, reduced } = deps;
  const mobile = state.mobile;
  const cols = grid.cols;
  const ruleY = mobile ? 40 : 36;
  const actionY = mobile ? 42 : 37;
  const commandY = mobile ? 47 : 42;
  const statusY = mobile ? 49 : 44;
  const commandX = mobile ? 5 : 11;
  const commandWidth = mobile ? 22 : cols - commandX - 19;
  const labels = mobile
    ? ["ask the binary", "meet the agent", "read the source"]
    : ["what can this agent answer?", "one idalib session, every IDA call", "read the bytes. prove the claim."];
  const actionX = mobile ? 23 : cols - 18;
  const actionWidth = 15;
  grid.rule(3, ruleY, cols - 7, 2);
  const actions: Array<[string, string]> = [
    ["examples", "EXAMPLES [E]"],
    ["overview", "OVERVIEW [A]"],
    ["start", "THE ORG [G]"],
  ];
  actions.forEach(([id, label], index) => {
    const copy = labels[index].slice(0, actionX - 5);
    const labelX = 3;
    grid.text(labelX, actionY + index, copy, 2);
    const dotStart = labelX + copy.length + 1;
    grid.text(dotStart, actionY + index, ".".repeat(Math.max(0, actionX - dotStart - 2)), 7);
    out.push(
      id === "examples"
        ? plain(deps, id, actionX, actionY + index, actionWidth, label, () => deps.open("list"))
        : id === "overview"
          ? plain(deps, id, actionX, actionY + index, actionWidth, label, () => deps.open("overview"))
          : linkControl(deps, id, actionX, actionY + index, actionWidth, label, "start", true),
    );
  });
  grid.text(3, commandY, mobile ? "> " : "idb> ", 1);
  const typed = state.command.toUpperCase();
  const field = commandWidth;
  const visible = (typed.slice(Math.max(0, typed.length - field + 1)) + "\u00B7".repeat(field)).slice(0, field);
  grid.text(commandX, commandY, visible, state.commandFocused ? 3 : 2);
  if (reduced || Math.floor(state.now / 650) % 2 === 0) {
    grid.put(commandX + Math.min(typed.length, field - 1), commandY, "\u2588", state.commandFocused ? 3 : 2);
  }
  // The command line is a focusable control in the reference, which is what
  // lets Tab leave it and land on the other controls rather than tabbing into
  // the hidden mirror.
  out.push({
    id: "command",
    x: commandX,
    y: commandY,
    w: field,
    h: 1,
    label: "Enter a session command. Type HELP for the command list.",
    callback: () => deps.focusCommand(),
  });
  out.push(
    bar(deps, "send", mobile ? 29 : cols - 17, commandY, mobile ? 8 : 13, "RUN \u21B5", true, () =>
      deps.submitCommand(),
    ),
  );
  const logLines = wrapText(state.log, mobile ? 32 : cols - 11);
  const logReveal = reduced ? Infinity : Math.floor((state.now - state.logAt) / 12);
  let consumed = 0;
  for (let index = 0; index < Math.min(mobile ? 2 : 1, logLines.length); index += 1) {
    grid.text(
      3,
      statusY + index,
      (index === 0 ? "\u21B3 " : "  ") + logLines[index].slice(0, Math.max(0, logReveal - consumed)),
      2,
      0,
      cols - 6,
    );
    consumed += logLines[index].length;
  }
  if (mobile) grid.text(3, 53, `SOVEXA.COM / ${deps.audio.active ? "AUDIO ON" : "? FOR HELP"}`, 2);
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
  list: "WHAT CAN YOU MAKE?",
  saved: "YOUR SAVED IDEAS",
  overview: "MEET YOUR CLOUD AGENT",
  message: "IDEAS INTO REALITY",
  usp: "WHY SOVEXA / THE FULL STORY",
  free: "ACCESS / THE DETAILS",
  colors: "CHOOSE YOUR PHOSPHOR",
  rickroll: "SECRET SIGNAL / 1987",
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
  const reveal = reduced ? Infinity : Math.max(0, Math.floor((state.now - state.detailStart - 180) / 7));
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
  out.push(linkControl(deps, "detail-source", left, y + h - 6, width, "SOURCE: SOVEXA.COM \u2197", "home", true));
  const half = Math.floor((width - 2) / 2);
  if (saved) out.push(linkControl(deps, "detail-pricing", left, y + h - 4, half, "PRICING \u2197", "pricing"));
  else
    out.push(
      plain(
        deps,
        "preserve",
        left,
        y + h - 4,
        half,
        state.saved.includes(story.id ?? "") ? "IDEA SAVED \u2713" : "SAVE IDEA +",
        () => deps.saveCase(story as CaseStudy),
      ),
    );
  out.push(linkControl(deps, "detail-start", left + half + 2, y + h - 4, width - half - 2, "START FREE \u2197", "start"));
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
  if (savedOnly) grid.text(left, y + 5, "IDEAS KEPT ON THIS DEVICE.", 3, 0, width);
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
    ? `${listed.length} SAVED / READY WHEN YOU ARE`
    : categories.find((category) => category.id === state.category)?.description ?? "";
  grid.text(left, y + 7, caption, 2, 0, width);
  if (!listed.length)
    wrapText(
      "Your next idea belongs here. Open an example and choose SAVE IDEA to keep it on this device.",
      width,
    ).forEach((line, index) => grid.text(left, y + 11 + index, line, 1));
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
        shimmer(study.title, state.detailStart, state.now, reduced),
        () => deps.selectCase(study),
      ),
    );
    grid.text(left + 1, row + 1, shimmer(study.teaser, state.detailStart, state.now, reduced), 2, 0, width - 1);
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
      savedOnly ? "EXPLORE ALL EXAMPLES \u21B5" : `SAVED IDEAS [${String(state.saved.length).padStart(2, "0")}] \u21B5`,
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
  out.push(plain(deps, "config-replay", left, y + 5, width, "REPLAY THE INTRO [B] \u21B5", deps.replayIntro));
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

/** Paints the secret ASCII signal dialog with playback transport controls.
 * @param deps PaintDeps paint context
 * @param out Region[] region accumulator
 * @param x number dialog left column
 * @param y number dialog top row
 * @param w number dialog width
 * @param h number dialog height
 * @returns void
 */
function paintRickroll(deps: PaintDeps, out: Region[], x: number, y: number, w: number, h: number): void {
  const { state, grid, reduced, rick } = deps;
  const left = x + 3;
  const width = w - 6;
  grid.text(left, y + 5, shimmer("NEVER GONNA GIVE YOU UP", state.dialogStart, state.now, reduced), 3, 0, width);
  grid.text(left, y + 6, state.mobile ? "RICK ASTLEY / ASCII" : "RICK ASTLEY / ASCII TRANSMISSION", 2, 0, width);
  const fade = reduced ? 1 : Math.max(0, Math.min(1, (state.now - state.dialogStart - 230) / 420));
  paintRickFrames(deps, left, y + 8, fade);
  grid.text(left, y + h - 6, `${rick.playing ? "PLAYING" : "PAUSED"} / SILENT LOOP / 20 FPS`, 2, 0, width);
  const barWidth = width - 2;
  const filled = Math.floor(barWidth * rick.progress);
  grid.text(left, y + h - 5, "[" + "=".repeat(filled) + ".".repeat(barWidth - filled) + "]", 2);
  const half = Math.floor(barWidth / 2);
  out.push(marked(deps, "rick-play", left, y + h - 3, half, `${rick.playing ? "PAUSE" : "PLAY"} [P]`, deps.toggleRick));
  out.push(marked(deps, "rick-replay", left + half + 2, y + h - 3, barWidth - half - 2, "REPLAY [0]", deps.replayRick));
  out.push(plain(deps, "rick-return", left, y + h - 2, width, "RETURN TO TERMINAL [ESC]", deps.close));
}

/** Blits the current rickroll frame into the dialog with a vertical reveal.
 * @param deps PaintDeps paint context
 * @param x number zero-based column
 * @param y number zero-based row
 * @param reveal number 0-1 vertical reveal amount
 * @returns void
 */
function paintRickFrames(deps: PaintDeps, x: number, y: number, reveal: number): void {
  const { grid, rick } = deps;
  const variant = grid.cols < 50 ? "mobile" : "desktop";
  const data = rick.variant(variant);
  const frame = rick.currentFrame;
  const offset = frame * data.width * data.height;
  const visibleRows = Math.ceil(data.height * reveal);
  for (let index = 0; index < data.width * data.height; index += 1) {
    const row = Math.floor(index / data.width);
    if (row >= visibleRows) continue;
    const packed = offset + index;
    const value = (data.bytes[packed >> 1] >> (packed % 2 ? 0 : 4)) & 0x0f;
    if (!value) continue;
    grid.put(
      x + (index % data.width),
      y + row,
      RickrollPlayer.glyph(value),
      value > 11 ? 3 : value > 5 ? 1 : 2,
    );
  }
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
  const mobile = state.mobile;
  const isColors = state.dialog === "colors";
  const isRick = state.dialog === "rickroll";
  const width = mobile ? 36 : isColors ? 40 : 58;
  const height = isRick ? 40 : isColors ? 17 + phosphors.length * 2 : mobile ? 39 : 30;
  const x = Math.floor((grid.cols - width) / 2);
  const y = isRick
    ? Math.floor((grid.rows - height) / 2)
    : isColors
      ? Math.max(9, Math.floor((grid.rows - height) / 2))
      : mobile
        ? 9
        : 10;
  // The reference draws the dialog over the live screen instead of blanking
  // the field behind it, so the base layout stays visible around the box.
  const progress = reduced ? 1 : Math.min(1, (state.now - state.dialogStart) / 230);
  let shown = Math.max(1, Math.floor(height * progress));
  if (state.dialogClosing)
    shown = Math.max(1, Math.floor(height * (1 - Math.min(1, (state.now - state.dialogClosing) / 180))));
  grid.box(x, y + Math.floor((height - shown) / 2), width, shown, 1, 0);
  if (progress < 1 || state.dialogClosing) return;
  grid.text(x + 2, y + 1, DIALOG_TITLES[state.dialog] ?? "", 2, 0, width - 7);
  paintCloseButton(deps, out, x + width - 5, y + 1);
  grid.rule(x + 1, y + 3, width - 2, 7);
  if (state.dialog === "config") paintConfig(deps, out, x, y, width, height);
  else if (state.dialog === "help") paintHelp(deps, out, x, y, width, height);
  else if (state.dialog === "colors") paintColors(deps, out, x, y, width, height);
  else if (state.dialog === "rickroll") paintRickroll(deps, out, x, y, width, height);
  else if (state.dialog === "list" || state.dialog === "saved")
    paintList(deps, out, x, y, width, height, state.dialog === "saved");
  else {
    const story =
      state.dialog === "overview" ? overview : state.dialog === "free" ? freePlan : state.message ?? modes[state.mode].story;
    paintDetail(deps, out, x, y, width, height, story, state.dialog !== "message");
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

/** Paints the whole terminal for one frame and returns its interactive regions.
 * @param deps PaintDeps paint context
 * @returns Region[] regions painted this frame, in paint order
 */
export function paintTerminal(deps: PaintDeps): Region[] {
  const out: Region[] = [];
  const { grid } = deps;
  grid.clear();
  paintHeader(deps, out);
  paintModePanel(deps, out);
  paintFooter(deps, out);
  paintScan(deps, { x: grid.cols < 60 ? 2 : 3, y: 14, w: grid.cols < 60 ? 36 : 54, h: grid.cols < 60 ? 17 : 18 });
  paintDialog(deps, out);
  return out;
}
