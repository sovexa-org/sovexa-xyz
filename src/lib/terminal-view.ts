import { examples, freePlan, modes, phosphors, shortcuts, type DialogId } from "./content";
import type { TerminalState } from "./terminal";

export interface TerminalRun {
  x: number;
  y: number;
  width: number;
  text: string;
  tone: 0 | 1 | 2 | 3 | 4;
  action?: string;
  selected?: boolean;
}

export interface TerminalPanel {
  x: number;
  y: number;
  width: number;
  height: number;
  kind: "promo" | "action";
}

export interface TerminalDialogView {
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  runs: TerminalRun[];
  panels: TerminalPanel[];
}

export interface TerminalView {
  runs: TerminalRun[];
  panels: TerminalPanel[];
  dialog: TerminalDialogView | null;
  command: { x: number; y: number; width: number };
  mark: { x: number; y: number } | null;
}

const dialogTitles: Record<Exclude<DialogId, null>, string> = {
  help: "TERMINAL FIELD GUIDE",
  config: "DISPLAY CONFIGURATION",
  colors: "CHOOSE YOUR PHOSPHOR",
  story: "WHY ARDOR / THE FULL STORY",
  examples: "WHAT CAN YOU MAKE?",
  saved: "YOUR SAVED IDEAS",
  overview: "MEET YOUR CLOUD AGENT",
  free: "FREE ACCESS / THE DETAILS",
  secret: "SECRET SIGNAL / 1987",
};

function wrapText(text: string, width: number): string[] {
  const output: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > width && line) {
      output.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) output.push(line);
  return output;
}

/** Builds a semantic, grid-positioned view model for the Svelte terminal.
 * @param state TerminalState current mode, interaction, and display settings
 * @param now number current animation timestamp in milliseconds
 * @returns TerminalView text runs, visual panels, command placement, and dialog content
 */
export function buildTerminalView(state: TerminalState, now = performance.now()): TerminalView {
  const mobile = state.cols < 60;
  const runs: TerminalRun[] = [];
  const panels: TerminalPanel[] = [];
  const addText = (
    target: TerminalRun[],
    x: number,
    y: number,
    text: string,
    tone: 0 | 1 | 2 | 3 | 4 = 2,
    width = state.cols,
    action?: string,
    selected = false,
  ): void => {
    if (y < 0 || y >= state.rows || x >= state.cols) return;
    const visible = text.slice(0, Math.max(0, Math.min(width, state.cols - x)));
    if (visible)
      target.push({
        x,
        y,
        width: Math.min(width, state.cols - x),
        text: visible,
        tone,
        action,
        selected,
      });
  };
  const addButton = (
    target: TerminalRun[],
    targetPanels: TerminalPanel[],
    id: string,
    x: number,
    y: number,
    width: number,
    label: string,
    selected = false,
    drawFill = true,
  ): void => {
    const active = selected || state.focus === id || state.hover === id;
    if (active && drawFill) targetPanels.push({ x, y, width, height: 1, kind: "action" });
    addText(
      target,
      x,
      y,
      `${state.focus === id ? ">" : " "}${label}`,
      active ? 0 : 2,
      width,
      id,
      selected,
    );
  };
  const addRule = (
    target: TerminalRun[],
    x: number,
    y: number,
    width: number,
    tone: 0 | 1 | 2 | 3 | 4 = 1,
  ): void => {
    addText(target, x, y, "·".repeat(Math.max(0, width)), tone, width);
  };

  if (state.intro) {
    const progress = Math.min(1, Math.max(0, (now - state.startedAt) / 5200));
    const phase = progress < 0.28 ? 0 : progress < 0.65 ? 1 : progress < 0.84 ? 2 : 3;
    const title = "A R D O R / SIGNAL GENESIS";
    const stages = [
      "EXCITING THE PHASE FIELD",
      "FOLDING THE CHARACTER LATTICE",
      "RESOLVING A COHERENT SIGNAL",
      "OPENING THE INTERFACE",
    ];
    const barWidth = Math.min(36, state.cols - 10);
    const progressBar = `[${"=".repeat(Math.floor(barWidth * progress))}${".".repeat(barWidth - Math.floor(barWidth * progress))}]`;
    addText(runs, Math.floor((state.cols - title.length) / 2), 3, title, 1, title.length);
    addText(runs, 3, 5, `PHASE 0${phase + 1} / ${state.cols}x${state.rows}`, 2, 28);
    if (!mobile) addText(runs, state.cols - 24, 5, "MONOCHROME / LIVE FIELD", 2, 24);
    addText(
      runs,
      Math.floor((state.cols - stages[phase].length) / 2),
      state.rows - 7,
      stages[phase],
      1,
      stages[phase].length,
    );
    addText(
      runs,
      Math.floor((state.cols - barWidth - 2) / 2),
      state.rows - 5,
      progressBar,
      2,
      progressBar.length,
    );
    const skip = "[ ENTER / ESC ] SKIP SEQUENCE";
    addText(
      runs,
      Math.floor((state.cols - skip.length) / 2),
      state.rows - 3,
      skip,
      2,
      skip.length,
      "skip-intro",
    );
    return { runs, panels, dialog: null, command: { x: 0, y: 0, width: 0 }, mark: null };
  }

  const headerX = mobile ? 3 : 2;
  const headerY = mobile ? 2 : 1;
  addText(
    runs,
    headerX,
    headerY,
    `${Math.floor(now / 1000) % 2 ? "→" : "↗"}ARDOR / IN COMMUNICATION`,
    2,
  );
  if (!mobile) addButton(runs, panels, "home", state.cols - 19, headerY, 17, "ARDOR.CLOUD ↗");
  const panelX = mobile ? 14 : 16;
  const panelY = mobile ? 4 : 3;
  const panelWidth = state.cols - panelX - 4;
  const headline = mobile
    ? ["ONE AGENT. ANY TASK.", "FREE: GPT-6 ASTRA", "TOP GPT MODELS", "10X TOKEN LIMITS"]
    : [
        "ONE AGENT. EVERY APP. ANY TASK.",
        "FREE PLAN: GPT-6 ASTRA AND TOP GPT MODELS. $0 TO START.",
        "GENEROUS TOKEN LIMITS. 10X USAGE IN THE LIMITED-TIME PROMO.",
        "ARROWS TO EXPLORE. ENTER TO OPEN.",
      ];
  panels.push({
    x: panelX,
    y: panelY,
    width: panelWidth,
    height: headline.length + 1,
    kind: "promo",
  });
  headline.forEach((line, row) => addText(runs, panelX + 1, panelY + row, line, 0, panelWidth - 2));
  addText(
    runs,
    mobile ? 3 : 0,
    mobile ? 11 : 10,
    `USP: ${modes[state.mode].number} / ${modes[state.mode].name}`,
    2,
    state.cols - 6,
  );
  addText(
    runs,
    mobile ? 3 : 0,
    mobile ? 12 : 11,
    mobile ? modes[state.mode].shortField : modes[state.mode].field,
    2,
    mobile ? 34 : 54,
  );
  if (!mobile) addText(runs, 62, 12, "CLOUD / TEAM / APPS", 1, 20);

  if (mobile) {
    const current = modes[state.mode];
    addText(runs, 3, 13, `[ ${current.number} / ${current.mobileProjection} ]`, 1, 34);
    current.mobile.forEach((line, index) =>
      addText(runs, 3, 31 + index, line, index === 0 ? 2 : 1, 34),
    );
    addButton(runs, panels, "cloud", 3, 34, 16, "1 ALWAYS ON", state.mode === "cloud");
    addButton(runs, panels, "team", 22, 34, 15, "2 TOGETHER", state.mode === "team");
    addButton(runs, panels, "apps", 3, 36, 16, "3 REAL APPS", state.mode === "apps");
    addButton(runs, panels, "free", 22, 36, 15, "4 FREE ACCESS");
    addButton(runs, panels, "config", 3, 38, 16, "5 DISPLAY");
    addButton(runs, panels, "story", 22, 38, 15, "STORY [U] ↵");
    addButton(runs, panels, "color", 3, 40, 18, `COLOR: ${state.palette.id.toUpperCase()} [C]`);
    addButton(runs, panels, "secret", 22, 40, 15, "SECRET [K] ↵");
  } else {
    const current = modes[state.mode];
    addText(runs, 0, 13, `[ ${current.number} / ${current.projection} ]`, 1);
    addText(runs, 62, 14, "WHY ARDOR / 3 USPs", 2, 20);
    addRule(runs, 62, 15, 20);
    (Object.keys(modes) as Array<keyof typeof modes>).forEach((mode, index) =>
      addButton(runs, panels, mode, 62, 17 + index * 2, 20, modes[mode].menu, state.mode === mode),
    );
    addButton(runs, panels, "free", 62, 23, 20, "4 FREE ACCESS");
    addButton(runs, panels, "config", 62, 25, 20, "5 DISPLAY CONFIG.");
    addText(runs, 62, 27, "KEYBOARD READY", 1, 20);
    addText(runs, 62, 28, "↑↓←→ SELECT / ↵ OPEN", 1, 20);
    addButton(runs, panels, "story", 62, 30, 20, "READ THIS USP [U] ↵");
    addButton(runs, panels, "help", 62, 31, 20, "ALL SHORTCUTS [?] ↵");
    addButton(runs, panels, "color", 62, 33, 20, `COLOR: ${state.palette.id.toUpperCase()} [C]`);
    addButton(runs, panels, "secret", 62, 35, 20, "SECRET SIGNAL [K] ↵");
    current.lines.forEach((line, index) =>
      addText(runs, 0, 33 + index, line, index === 0 ? 2 : 1, 54),
    );
  }

  if (state.scanning) {
    const barWidth = mobile ? 28 : 42;
    const fill = Math.round((barWidth - 2) * state.scanProgress);
    addText(runs, 3, mobile ? 28 : 32, "VISUAL FIELD SWEEP", 3, barWidth);
    addText(
      runs,
      3,
      mobile ? 29 : 33,
      `[${"█".repeat(fill)}${"░".repeat(barWidth - fill - 2)}] ${Math.floor(state.scanProgress * 100)}%`,
      2,
      barWidth,
    );
  }

  const line = mobile ? 40 : 37;
  const actionsY = mobile ? 42 : 38;
  const commandY = mobile ? 47 : 42;
  const statusY = mobile ? 49 : 44;
  const commandX = mobile ? 5 : 11;
  const commandWidth = mobile ? 22 : state.cols - commandX - 20;
  addRule(runs, mobile ? 3 : 1, line, state.cols - (mobile ? 7 : 2));
  const actions = [
    ["examples", "EXAMPLES [E]"],
    ["overview", "OVERVIEW [A]"],
    ["start", "START FREE [G]"],
  ] as const;
  const actionX = mobile ? 28 : 66;
  const actionWidth = mobile ? 10 : 15;
  panels.push({ x: actionX, y: actionsY, width: actionWidth, height: 3, kind: "action" });
  if (mobile) {
    actions.forEach(([id, label], index) => {
      addText(runs, 3, actionsY + index, label, 1, 20);
      addText(runs, 23, actionsY + index, "····", 0, 4);
      addButton(
        runs,
        panels,
        id,
        28,
        actionsY + index,
        10,
        ["EXAMPLES", "ABOUT", "START"][index],
        true,
        false,
      );
    });
  } else {
    const copy = [
      "WHAT CAN YOU MAKE WITH ARDOR?",
      "ONE AGENT, FROM IDEA TO A RUNNING APP",
      "DESCRIBE IT ONCE. GIVE YOUR IDEA A HOME",
    ];
    copy.forEach((text, index) => {
      addText(runs, 1, actionsY + index, text, index === 0 ? 2 : 1, 52);
      addText(runs, 55, actionsY + index, "·········", 0, 9);
      addButton(
        runs,
        panels,
        actions[index][0],
        66,
        actionsY + index,
        15,
        actions[index][1],
        true,
        false,
      );
    });
  }
  addText(runs, mobile ? 3 : 1, commandY, mobile ? "> " : "YOU > ", 2, 8);
  addButton(
    runs,
    panels,
    "send",
    state.cols - (mobile ? 11 : 17),
    commandY,
    mobile ? 9 : 14,
    "SEND ↵",
    true,
  );
  const statusWidth = state.cols - 8;
  const statusLines = state.status.split("\n").flatMap((text) => wrapText(text, statusWidth));
  statusLines
    .slice(0, mobile ? 2 : 1)
    .forEach((text, index) =>
      addText(
        runs,
        mobile ? 3 : 1,
        statusY + index,
        `${index === 0 ? "↳ " : "  "}${text}`,
        1,
        state.cols - 6,
      ),
    );
  if (mobile)
    addText(runs, 3, 53, `ARDOR.CLOUD / ${state.sound ? "AUDIO ON" : "? FOR HELP"}`, 1, 34);

  const command = { x: commandX, y: commandY, width: commandWidth };
  let dialog: TerminalDialogView | null = null;
  if (state.dialog) {
    const width = state.dialog === "colors" ? 40 : mobile ? 36 : 58;
    const height = state.dialog === "colors" ? 27 : mobile ? 39 : 30;
    const x = Math.floor((state.cols - width) / 2);
    const y = Math.max(mobile ? 9 : 7, Math.floor((state.rows - height) / 2));
    const dialogRuns: TerminalRun[] = [];
    const dialogPanels: TerminalPanel[] = [];
    const left = 3;
    const textWidth = width - 6;
    const dialogText = (
      row: number,
      text: string,
      tone: 0 | 1 | 2 | 3 | 4 = 2,
      runWidth = textWidth,
    ): void => addText(dialogRuns, 0, row, text, tone, runWidth);
    const dialogButton = (
      id: string,
      column: number,
      row: number,
      runWidth: number,
      label: string,
      selected = false,
      drawFill = true,
    ): void =>
      addButton(dialogRuns, dialogPanels, id, column, row, runWidth, label, selected, drawFill);
    dialogText(1, dialogTitles[state.dialog], 3, width - 7);
    dialogButton("close", width - 6, 1, 3, "[X]");
    dialogText(4, "·".repeat(width - 2), 1, width - 2);
    if (state.dialog === "help") {
      shortcuts.forEach(([keys, description], index) => {
        dialogText(5 + index * 2, keys, 3, mobile ? textWidth : 19);
        dialogText(
          5 + index * 2 + (mobile ? 1 : 0),
          description,
          2,
          mobile ? textWidth : textWidth - 20,
        );
      });
    } else if (state.dialog === "colors") {
      phosphors.forEach((color, index) =>
        dialogButton(
          `color-${color.id}`,
          left,
          5 + index * 2,
          textWidth,
          `${index + 1} ${color.label}${state.palette.id === color.id ? " / SELECTED" : ""}`,
          state.palette.id === color.id,
        ),
      );
      dialogText(height - 4, "HOVER / ARROWS = LIVE PREVIEW");
    } else if (state.dialog === "config") {
      dialogText(5, `PHOSPHOR GAIN ........ ${Math.round(state.gain * 100)}%`);
      dialogButton("gain-down", left, 7, 12, "GAIN -");
      dialogButton("gain-up", left + 15, 7, 12, "GAIN +");
      dialogText(10, `LENS CURVATURE ....... ${Math.round(990 / state.cameraDistance)}%`);
      dialogButton("zoom-out", left, 12, 12, "ZOOM -");
      dialogButton("zoom-in", left + 15, 12, 12, "ZOOM +");
      dialogButton("color", left, 15, textWidth, `PHOSPHOR COLOR: ${state.palette.label} ↵`);
      dialogButton(
        "raster",
        left,
        17,
        textWidth,
        `RASTER: ${state.mosaic ? "CHARACTER BLOCKS" : "ASCII CHARACTERS"} ↵`,
      );
      dialogButton(
        "orbit",
        left,
        19,
        textWidth,
        `Y ROTATION: ${state.autoRotate ? "ON" : "OFF"} ↵`,
      );
      dialogButton("crt", left, 21, textWidth, `SCANLINES: ${state.crt ? "ON" : "OFF"} ↵`);
    } else if (state.dialog === "story" || state.dialog === "overview" || state.dialog === "free") {
      const story =
        state.story ??
        (state.dialog === "free"
          ? { title: freePlan.title, tag: "FREE PLAN / LIMITED-TIME PROMO", body: freePlan.body }
          : state.dialog === "story"
            ? modes[state.mode].story
            : {
                title: "ONE AGENT. EVERY APP. ANY TASK.",
                tag: "YOUR CLOUD COMPUTER",
                body: "Ardor keeps working in the cloud, builds with your team, and runs real apps with serverless infrastructure included.",
              });
      dialogText(5, story.title, 3);
      dialogText(7, story.tag, 1);
      story.body
        .split("\n")
        .flatMap((line) => (line ? wrapText(line, textWidth) : [""]))
        .filter(Boolean)
        .slice(0, mobile ? 7 : 10)
        .forEach((line, index) => dialogText(9 + index, line));
      dialogButton("source", left, height - 5, 22, "SOURCE: ARDOR.CLOUD ↗");
      dialogButton("start", width - 22, height - 5, 18, "START FREE ↗");
    } else if (state.dialog === "examples" || state.dialog === "saved") {
      const visible =
        state.dialog === "saved"
          ? examples.filter((example) => state.saved.includes(example.id))
          : examples;
      if (!visible.length) {
        dialogText(7, "NO IDEAS SAVED YET.", 3);
        dialogText(9, "OPEN EXAMPLES TO SAVE ONE.");
      } else {
        visible.slice(state.page * 4, state.page * 4 + 4).forEach((example, index) => {
          const row = 5 + index * 4;
          dialogText(
            row,
            `${String(index + 1 + state.page * 4).padStart(2, "0")} / ${example.category}`,
            1,
          );
          dialogButton(`example-${example.id}`, left, row + 1, textWidth, example.title);
          dialogText(row + 2, example.teaser, 2, textWidth - 1);
        });
        if (state.dialog === "examples")
          dialogButton("save-example", left, height - 5, 19, "SAVE IDEA +");
        if (visible.length > 4) dialogButton("page-next", width - 18, height - 5, 15, "NEXT >");
      }
    } else {
      dialogText(5, "A QUIET SIGNAL FROM ANOTHER TIME.");
      dialogText(7, "NEVER GONNA GIVE YOU UP", 3);
      [
        "      .----.      ",
        "     / .--. /     ",
        "     | (oo) |     ",
        "      / /__/ /     ",
        "       `----`      ",
      ].forEach((line, index) => dialogText(10 + index, line, 2, textWidth));
      dialogButton("secret-play", left, height - 5, 16, "PLAY [P]");
      dialogButton("close", width - 22, height - 5, 18, "RETURN [ESC]");
    }
    dialogButton("close-return", left, height - 2, textWidth, "RETURN TO TERMINAL ↵");
    dialog = {
      x,
      y,
      width,
      height,
      title: dialogTitles[state.dialog],
      runs: dialogRuns,
      panels: dialogPanels,
    };
  }

  return { runs, panels, dialog, command, mark: { x: 0, y: mobile ? 4 : 3 } };
}
