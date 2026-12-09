import { tools } from "./tools";

export interface Story {
  id?: string;
  title: string;
  tag: string;
  body: string;
  prompt?: string;
}

export type ModeId = "cloud" | "team" | "apps";
export type CategoryId = "people" | "devs" | "teams";
export type PaletteId =
  | "silver"
  | "purple"
  | "pink"
  | "orange"
  | "blue"
  | "white"
  | "green"
  | "amber"
  | "cyan";
export type DialogId =
  | "help"
  | "config"
  | "colors"
  | "usp"
  | "overview"
  | "free"
  | "list"
  | "saved"
  | "message"
  | "signal"
  | "team"
  | null;

interface TerminalMode {
  number: string;
  slug: string;
  name: string;
  menu: string;
  field: string;
  shortField: string;
  projection: string;
  mobileProjection: string;
  category: CategoryId;
  lines: string[];
  mobile: string[];
  story: Story;
}

export interface Phosphor {
  id: PaletteId;
  label: string;
  rgb: [number, number, number];
  bleed: [number, number, number];
  haze: [number, number, number];
}

export interface CaseStudy {
  id: string;
  category: CategoryId;
  title: string;
  tag: string;
  teaser: string;
  body: string;
  prompt: string;
}

interface Category {
  id: CategoryId;
  label: string;
  description: string;
}

export const LINKS = {
  home: "https://sovexa.xyz/",
  start: "https://github.com/sovexa-org",
  pricing: "https://github.com/sovexa-org/idamcp",
  download: "https://github.com/sovexa-org/idamcp",
} as const;

export const modes: Record<ModeId, TerminalMode> = {
  cloud: {
    number: "1",
    slug: "overview",
    name: "A SMALL LAB. REAL TOOLS.",
    menu: "[1] OVERVIEW",
    // Fifty columns is the viewport bay's text width on desktop; the previous
    // wording ran to fifty-three and clipped "REVERSING." to "REVERSI", visible on
    // the opening segment every load. Forty-four leaves slack for edits.
    field: "A LAB FOR DEVELOPERS IN CYBER AND REVERSING.",
    shortField: "A LAB FOR CYBER AND REVERSING.",
    projection: "SITE / LAB / TOOL",
    mobileProjection: "LAB -> TOOL",
    // Each segment names the category whose own description names it back. The three
    // values were permuted, so the AGENT SURFACE segment listed the OUTPUTS category
    // and the OUTPUT segment listed TOOLING - the EXAMPLES dialog showed tabs reading
    // REVERSERS / TOOLING / OUTPUTS while the segments above them were AGENT SURFACE /
    // LAB METHOD / OUTPUT, and picking one answered with the other's cases.
    category: "devs",
    lines: [
      // The viewport bay paints these two lines at the foot of the graph; its text
      // width on desktop is fifty columns, which the earlier wording overran by two,
      // so "SUITE." got clipped to "SUIT". And "TWO LINES SHIPPED" contradicted the
      // modified-weights card on the same screen, which reads ANNOUNCED.
      "ONE TOOL SHIPPED. ONE ANNOUNCED. MORE TO COME.",
      "EACH TOOL ITS OWN RELEASE. NONE A SUITE.",
    ],
    mobile: ["ONE SHIPPED. ONE ANNOUNCED.", "EACH TOOL ITS OWN RELEASE."],
    story: {
      id: "usp-cloud",
      title: "A LAB. NOT A SUITE.",
      tag: "01 / OVERVIEW",
      body: "Sovexa is a small lab building tools for developers who work in cyber and reverse engineering. Each tool is a separate release with its own repository, its own version and its own eval; nothing in here is a suite that pretends the pieces grew together.\n\nTwo lines ship. The first is tooling - idamcp, which puts IDA Pro behind one MCP code tool over headless idalib. The second is modified weights - open-model checkpoints fine-tuned on disassembly, lifted C and binary patches, shipped with a hash board and an eval per release.\n\nPress 2 for the library or type a tool name to open it.",
    },
  },
  team: {
    number: "2",
    slug: "library",
    name: "WHAT THE LAB SHIPS",
    menu: "[2] LIBRARY",
    field: "TOOLS AND WEIGHTS. ONE RELEASE PER LINE.",
    shortField: "TOOLS. WEIGHTS. ONE PER LINE.",
    projection: "TOOLS / WEIGHTS / RELEASES",
    mobileProjection: "TOOLS / WEIGHTS",
    // people, whose own description is "READ, PROVE, THEN WRITE IT DOWN" - the same
    // sentence this segment projects.
    category: "people",
    lines: [
      "IDAMCP: IDA PRO BEHIND ONE MCP CODE TOOL. SHIPPED.",
      // Fifty columns is the viewport bay's text width on desktop. The earlier
      // wording ran to sixty-two and clipped mid-word on the live site.
      "MODIFIED WEIGHTS: TUNED FOR REVERSING. ANNOUNCED.",
    ],
    mobile: ["IDAMCP SHIPPED.", "WEIGHTS ANNOUNCED."],
    story: {
      id: "usp-team",
      title: "WHAT WE SHIP, AND WHAT IS COMING.",
      tag: "02 / LIBRARY",
      body: "Two product lines, rather than one site about one tool.\n\nIDAMCP - shipped. IDA Pro behind one MCP code tool, driven through headless idalib. One py_exec call reaches the whole IDA API; the catalog holds ninety-nine operations but tools/list advertises only py_exec and three session helpers, so the agent asks what exists from inside its own code. Tiered: readonly by default, triage and unsafe open file and network access.\n\nMODIFIED WEIGHTS - announced. Open-weight models fine-tuned on disassembly, lifted C and binary patches. Shipped as gguf and safetensors with a hash board, an eval and a training note per release.\n\nMore lines to follow. Every release is its own thing.",
    },
  },
  apps: {
    number: "3",
    slug: "method",
    name: "EVIDENCE FIRST",
    menu: "[3] METHOD",
    field: "THE BINARY IS THE ONLY SOURCE OF TRUTH.",
    shortField: "THE BINARY DECIDES.",
    projection: "READ -> PROVE -> WRITE",
    mobileProjection: "READ -> PROVE",
    // teams, labelled OUTPUTS, described as "WHAT THE ANALYSIS LEAVES BEHIND".
    category: "teams",
    lines: [
      // Trimmed to under fifty columns so it does not clip at "DOW" on desktop.
      "READ THE BYTES. PROVE THE CLAIM. WRITE IT DOWN.",
      "NO OFFSET GOES IN A NOTE WITHOUT A CHECK.",
    ],
    mobile: ["READ. PROVE. THEN WRITE.", "NO OFFSET WITHOUT A CHECK."],
    story: {
      id: "usp-apps",
      title: "READ THE BYTES, NOT THE DOCS.",
      tag: "03 / METHOD",
      body: "A reversing tool is only worth its disassembly if the answer can be checked. Every operation in idamcp answers from the database the binary produced; every weight release ships with the eval it was measured against; every announcement carries the repo it is in.\n\nWhen a claim matters it is proven twice. A structure offset found by name is confirmed against the instruction that reads it. A signature is tested against its own function before it is handed on. A patch is diffed before and after, so the change is visible rather than assumed.\n\nThat is the whole method: the same bytes in, the same answer out, and a way to show the work.",
    },
  },
};

export const phosphors: Phosphor[] = [
  {
    // The lab's own ink: the wordmark is #E7E7EB on near-black, so the terminal
    // opens in the colour the identity is drawn in.
    id: "silver",
    label: "SILVER",
    rgb: [0.905, 0.905, 0.921],
    bleed: [0.32, 0.42, 0.95],
    haze: [0.1, 0.15, 0.6],
  },
  {
    id: "purple",
    label: "PURPLE",
    rgb: [0.735, 0.58, 1],
    bleed: [0.85, 0.18, 0.95],
    haze: [0.1, 0.14, 0.8],
  },
  {
    id: "pink",
    label: "PINK",
    rgb: [1, 0.57, 0.79],
    bleed: [1, 0.14, 0.45],
    haze: [0.42, 0.1, 0.8],
  },
  {
    id: "orange",
    label: "ORANGE",
    rgb: [1, 0.55, 0.2],
    bleed: [1, 0.12, 0.11],
    haze: [0.21, 0.085, 0.7],
  },
  {
    id: "blue",
    label: "BLUE",
    rgb: [0.43, 0.72, 1],
    bleed: [0.12, 0.38, 1],
    haze: [0.34, 0.1, 0.78],
  },
  {
    id: "white",
    label: "WHITE",
    rgb: [1, 1, 1],
    bleed: [0.32, 0.42, 0.95],
    haze: [0.1, 0.16, 0.6],
  },
  {
    id: "green",
    label: "GREEN",
    rgb: [0.2, 1, 0.2],
    bleed: [0, 0.5, 0.22],
    haze: [0, 0.36, 0.6],
  },
  {
    id: "amber",
    label: "AMBER",
    rgb: [1, 0.69, 0],
    bleed: [1, 0.36, 0.02],
    haze: [0.6, 0.07, 0.24],
  },
  {
    id: "cyan",
    label: "CYAN",
    rgb: [0.33, 1, 1],
    bleed: [0, 0.38, 0.92],
    haze: [0.56, 0.1, 0.66],
  },
];

export const categories: Category[] = [
  // Ordered as the segment strip is ordered - OVERVIEW, LIBRARY, METHOD - so switching
  // segment moves the EXAMPLES selection to the tab in the same position. Labelled
  // with the segment each one filters, because they are the same three things: the
  // strip above the graph and the tabs inside EXAMPLES select from one list.
  { id: "devs", label: "OVERVIEW", description: "THE LAB AND WHAT IT SHIPS" },
  { id: "people", label: "LIBRARY", description: "TOOLS AND WEIGHTS, ONE PER LINE" },
  { id: "teams", label: "METHOD", description: "HOW THE WORK IS DONE AND CHECKED" },
];

const coreCases: CaseStudy[] = [
  {
    id: "decompile",
    category: "people",
    title: "DECOMPILE A FUNCTION",
    tag: "DECOMPILE / LIFTED C",
    teaser: "Read the C instead of the listing.",
    body: "Hand py_exec an address and get the function back as decompiled C, with the listing one call away when the C hides something.\n\nThe answer is the database's own, so a second call on the same address returns the same source until the database changes.",
    prompt: "decompile the function at 0x140001000 and summarise what it validates.",
  },
  {
    id: "xrefs",
    category: "people",
    title: "TRACE A GLOBAL",
    tag: "XREFS / FIELD",
    teaser: "Find every writer and reader.",
    body: "Ask for the cross-references that reach an address, and for the field-level ones when a member is what matters.\n\nThe answer is the set of call sites, which is what turns an offset into a story about who sets it and who trusts it.",
    prompt: "show every xref to the global at 0x1402A1C40 and group them by calling function.",
  },
  {
    id: "signature",
    category: "people",
    title: "MAKE A SIGNATURE",
    tag: "SIGS / BYTE PATTERN",
    teaser: "Pin a function across builds.",
    body: "Build a byte signature for a function, or for a whole range, with the wildcards that absorb the relocations a rebuild will change.\n\nA signature is only useful if it is unique, so the same tool that makes it can test it against the database before you rely on it.",
    prompt: "make a signature for the function that parses the license blob and check it resolves once.",
  },
  {
    id: "paths",
    category: "people",
    title: "FIND A PATH",
    tag: "CALLGRAPH / ROUTE",
    teaser: "Prove the route between two routines.",
    body: "Ask how one function reaches another and get the chain through the call graph, rather than a guess about which handler fires.\n\nThat is how a check you cannot find becomes a call site you can point at.",
    prompt: "find a call path from the entry point to the routine that writes the token buffer.",
  },
  {
    id: "survey",
    category: "people",
    title: "SURVEY A BINARY",
    tag: "TRIAGE / INVENTORY",
    teaser: "Start from a map, not a scroll.",
    body: "One call surveys the database: functions, globals, imports, the strings worth reading, and where the analysis is thin.\n\nIt is the first call on an unfamiliar binary, because it says which question to ask second.",
    prompt: "survey this binary and tell me which imports suggest the parser is custom.",
  },
  {
    id: "strings",
    category: "people",
    title: "READ THE STRINGS",
    tag: "STRINGS / CONTEXT",
    teaser: "Strings with the code that reads them.",
    body: "Find strings and keep the context that makes them useful: the address, and the references that pull each one into a comparison.\n\nA message on its own is trivia. A message plus its xrefs is a branch worth reading.",
    prompt: "find the strings near the license check and show which functions reference them.",
  },
  {
    id: "diff",
    category: "teams",
    title: "DIFF A PATCH",
    tag: "BEFORE / AFTER",
    teaser: "Show what a build changed.",
    body: "Compare the database before and after a rebuild, so the difference is a list of changed functions rather than an impression.\n\nThis is what makes a patch note honest: the functions that moved, named.",
    prompt: "diff the database before and after the update and list the functions whose bytes changed.",
  },
  {
    id: "structs",
    category: "teams",
    title: "READ A STRUCT",
    tag: "TYPES / LAYOUT",
    teaser: "Recover the layout, not a guess.",
    body: "Read a declared struct back as its fields and offsets, or search the local types for the one that matches the accesses you found.\n\nThe layout comes from the type the database holds, which is the thing a rebuilt offset table has to agree with.",
    prompt: "read the struct at 0x1403B2200 and list the field offsets in declaration order.",
  },
  {
    id: "operands",
    category: "teams",
    title: "SEARCH OPERANDS",
    tag: "INSN / QUERY",
    teaser: "Find the instruction, not the string.",
    body: "Query instructions by their operands when you know the shape of the code but not its address: every call through a register, every move into a given member.\n\nIt is the search that works when the thing you want has no name and no string.",
    prompt: "find every instruction that writes to offset 0x38 of the context struct.",
  },
  {
    id: "flow",
    category: "teams",
    title: "TRACE DATA FLOW",
    tag: "DATAFLOW / ROUTE",
    teaser: "Follow a value to its use.",
    body: "Trace where a value comes from and where it goes, so a buffer that looks trusted at the sink can be shown to be attacker-controlled at the source.\n\nThis is the difference between a pattern match and a finding.",
    prompt: "trace the length argument back from the copy to the function that parses it.",
  },
  {
    id: "component",
    category: "people",
    title: "ANALYSE A COMPONENT",
    tag: "BATCH / FUNCTIONS",
    teaser: "Many functions, one call.",
    body: "Batch the analysis across a set of functions and get the results together, so a component can be read as a component instead of a hundred separate questions.\n\nPer-function results stay addressable, which is what lets a later call pick one back up.",
    prompt: "analyse every function called from the dispatcher and rank them by how much they touch the network.",
  },
  {
    id: "imports",
    category: "people",
    title: "CUT THE IMPORTS",
    tag: "IMPORTS / QUERY",
    teaser: "Start from what it asks the OS for.",
    body: "Query the imports to find the capability you care about, then follow the callers that actually use it.\n\nAn import list read this way is a shortlist of what the binary can do, and the xrefs say which parts it does.",
    prompt: "list the imports and show which functions call the crypto routines.",
  },
];

/** One case per shipped tool, derived from src/lib/tools.ts.
 *
 * The OVERVIEW tab used to list idamcp operations - which belonged under LIBRARY,
 * where the rest of them live. The tab now shows the lab's own catalogue: one card
 * per product line, with the tool's own tagline as teaser and its own repo as the
 * prompt. A new entry in tools.ts appears here without a second edit.
 */
const toolCases: CaseStudy[] = tools.map((tool) => ({
  id: tool.id,
  category: "devs",
  title: tool.name,
  tag: `${tool.status} / ${tool.surface}`,
  teaser: tool.tagline,
  body: `${tool.lines.join("\n")}\n\nStatus: ${tool.status}.\nRepository: ${tool.href}.`,
  prompt: tool.href,
}));

export const cases: CaseStudy[] = [...coreCases, ...toolCases];

/** One member of the lab. */
export interface Member {
  /** Name as it appears on the page. */
  name: string;
  /** How else they are known, shown beside the name. */
  alias?: string;
  /** What they do here. */
  role: string;
  /** One line of context, in their own register. */
  note: string;
  /** A short paragraph for the card, so the person is more than a label. */
  bio: string;
  /** ASCII portrait rendered from the person's own pfp. `glyphs` is an array
   * of rows of characters (half-blocks ▀▄█ and shade blocks ░▒▓); `tones` is
   * the same shape, each character a single digit naming the phosphor tone the
   * matching glyph paints at. The painter walks both in step so one cell can
   * carry dense half-block texture plus a bright-mid-dim tone, giving two axes
   * of shading inside a 14x10 grid. */
  avatar?: { glyphs: string[]; tones: string[] };
  /** Profile links, keyed by the label shown beside them. */
  links: Array<{ label: string; href: string }>;
}

/** The founders, in the order they appear on the team view.
 *
 * Links are stored rather than typed into the painter so the same person can be
 * rendered in more than one place without the URLs drifting apart.
 */
export const team: Member[] = [
  {
    name: "DRVOVA",
    alias: "ALEX",
    role: "FOUNDER",
    note: "Started Sovexa.",
    bio: "Started Sovexa and builds the reversing tools, starting with idamcp: IDA Pro behind one MCP code tool, driven through headless idalib. Also makes dither-ui, a React kit of ordered-dither components.",
    // Rendered from github.com/drvova.png after a border flood-fill keyed the
    // sky and sea out (smooth-gradient growth, stopped by the cartoon's ink
    // outline), then cropped to the subject and encoded as half-blocks with
    // per-cell phosphor tones. The black background is real negative space
    // now, so the wolf reads as a figure rather than a texture filling the
    // tile.
    avatar: {
      glyphs: [
        "      \u2584\u2584\u2584     ",
        "      \u2592\u2593\u2593\u2593\u2591   ",
        "    \u2584\u2584\u2580\u2592\u2591\u2591\u2593\u2591  ",
        "     \u2591\u2584\u2591  \u2580\u2584\u2584 ",
        "    \u2591\u2591\u2592\u2592\u2592\u2580 \u2580\u2591 ",
        "  \u2591\u2584\u2591\u2591\u2592\u2592\u2591\u2591\u2591\u2580  ",
        "   \u2584\u2580 \u2580\u2580  \u2592   ",
        "  \u2584\u2591  \u2580\u2580  \u2591\u2584  ",
        " \u2591\u2591  \u2584\u2592\u2592\u2592\u2584 \u2580\u2591 ",
        "    \u2591\u2580\u2580\u2580\u2580\u2580  \u2580 ",
      ],
      tones: [
        "00000071100000",
        "00000011112000",
        "00007772111200",
        "00000277007770",
        "00002222270270",
        "00777222222700",
        "00077077001000",
        "00720077002200",
        "07100222270220",
        "00001272220020",
      ],
    },
    links: [
      { label: "X", href: "https://x.com/DrVova101" },
      { label: "GITHUB", href: "https://github.com/sovexa-org" },
      { label: "DITHER-UI", href: "https://dither-ui.com/" },
    ],
  },
  {
    name: "VIBHEK SONI",
    role: "CO-FOUNDER",
    note: "Co-founded Sovexa.",
    bio: "Co-founded Sovexa. Works across the lab's product surface and the engineering behind it.",
    // Rendered from github.com/vibheksoni.png with the same half-block + shade
    // + per-cell-tone encoding as DRVOVA so the two portraits share one grid
    // and read with the same tonal vocabulary.
    avatar: {
      glyphs: [
        "              ",
        "    \u2584\u2591\u2584       ",
        "   \u2592\u2593\u2593\u2593\u2592\u2591\u2584    ",
        "  \u2592\u2592\u2580\u2591\u2593\u2580\u2580\u2580\u2591   ",
        "  \u2591\u2592\u2580\u2591\u2593 \u2580\u2580\u2592   ",
        "  \u2591\u2593\u2592\u2593\u2593\u2591\u2591\u2591\u2592\u2580  ",
        "  \u2591\u2593\u2593\u2592\u2580\u2580\u2591\u2592\u2591   ",
        "   \u2592\u2591\u2591\u2591  \u2580\u2580   ",
        "   \u2580\u2580\u2592\u2584\u2584      ",
        "          \u2580   ",
      ],
      tones: [
        "00000000000000",
        "00001120000000",
        "00011111270000",
        "00211112772000",
        "00217710772000",
        "00211117222700",
        "00711127722000",
        "00012220077000",
        "00072277000000",
        "00000000007000",
      ],
    },
    links: [
      { label: "SITE", href: "https://vibheksoni.com/" },
      { label: "GITHUB", href: "https://github.com/vibheksoni" },
      { label: "LINKEDIN", href: "https://www.linkedin.com/in/vibheksoni/" },
      { label: "YOUTUBE", href: "https://www.youtube.com/@vibheksoni" },
      { label: "INSTAGRAM", href: "https://www.instagram.com/nyc.vibhek/" },
    ],
  },
];

/** The heading and standfirst for the team view. */
export const teamIntro = {
  title: "THE PEOPLE BEHIND SOVEXA",
  standfirst: "A lab of two building tools for people who read binaries.",
} as const;

export const overview: Story = {
  // The ABOUT dialog that the "a" key opens: it names the three segments the strip
  // reads out, so a reader who types ABOUT sees the lab's own structure rather than
  // a second taxonomy that happens to share space with the first.
  id: "overview",
  title: "A SMALL LAB. REAL TOOLS.",
  tag: "SOVEXA / ABOUT THE LAB",
  body: "Sovexa is a small AI lab building tools for developers who work in cyber and reverse engineering. The work is deliberate and verifiable: a tool earns its place by making a claim you can check, and the lab ships each tool as a separate release rather than as part of a suite.\n\n01 / OVERVIEW\nTwo lines today. Each release is its own repository with its own version and its own eval; nothing in here grew together.\n\n02 / LIBRARY\nidamcp - IDA Pro behind one MCP code tool over headless idalib, shipped. Modified weights - open-model checkpoints fine-tuned on disassembly, lifted C and binary patches, announced. More lines to follow.\n\n03 / METHOD\nEvery answer comes from the database the binary produced; every weight release ships with the eval it was measured against. When a claim matters it is proven twice.",
};

export const freePlan: Story = {
  id: "free",
  title: "OPEN TOOLING. HONEST LIMITS.",
  tag: "04 / ACCESS / OPEN SOURCE",
  body: "idamcp is open source and builds on the MIT-licensed work of mrexodia/ida-pro-mcp. The upstream copyright stays with its authors.\n\nWHAT YOU NEED\nIDA Pro 9.x with idalib.dll. IDA Free ships no idalib and will not work. Python 3.11 through 3.14. Windows is the tested platform; macOS and Linux are expected to work.\n\nWHAT IT COSTS\nNothing to run. The only requirement is the IDA license you already hold, because idalib ships as part of IDA itself.\n\nINSTALL\npip install -e . from the repository, then point IDADIR at the IDA installation and start the supervisor.",
};

export const shortcuts: Array<[string, string]> = [
  ["ARROWS / TAB", "SELECT A CONTROL"],
  ["ENTER / SPACE", "OPEN / APPLY"],
  ["1 - 5", "3 SEGMENTS / ACCESS / DISPLAY"],
  ["U / E / A", "STORY / EXAMPLES / ABOUT THE LAB"],
  ["C / T / M", "COLOR / RASTER / AUDIO"],
  ["W / G", "THE LAB / OPEN THE ORG"],
  ["SHIFT + ARROWS", "ROTATE THE 3D IMAGE"],
  ["+ - / R / S", "ZOOM / RESET / SCAN"],
  ["B / /", "REPLAY INTRO / COMMAND LINE"],
  ["ESC / ? / H / K", "CLOSE / KEYS / TOUR / SIGNAL"],
];

/** A small ASCII mascot shown by the tutorial dialog. Its name is SOVA, which
 * echoes the lab's name and is also Slavic for "owl" - fits the lab's reversing
 * aesthetic (nocturnal, watchful, reads what others overlook).
 *
 * Three rows of five columns. Every glyph lives in EXTENDED_GLYPHS already so
 * no new atlas entry is needed; the middle dot is U+00B7, the frame is box
 * drawing. */
export const MASCOT_ROWS: readonly string[] = [
  "\u250C\u2500\u2500\u2500\u2510",
  "\u2502\u00B7_\u00B7\u2502",
  "\u2514\u2500\u2500\u2500\u2518",
];

/** One step of the SOVA coach - a hint painted above the terminal while the
 * tour runs, plus the state transition that satisfies it. The coach is
 * non-blocking: the user runs the hinted action in the real terminal, and the
 * runtime advances the step when the matching transition fires.
 *
 * Triggers:
 * - `mode-change` fires when the active segment switches away from the one
 *   showing when the step opened. The step records its baseline mode in the
 *   runtime, and the compare happens there.
 * - `help-open` fires the moment the HELP dialog opens (?/F1/the H key does
 *   not satisfy it; the user has to press ? as the hint asks).
 * - `help-close` fires when the HELP dialog closes while the step is waiting.
 * - `none` means the step never auto-advances; the user ends the tour with
 *   ESC or the H key. Used for the final goodbye step.
 */
export interface CoachStep {
  hint: string;
  trigger: "mode-change" | "help-open" | "help-close" | "none";
}

/** Four-step SOVA coach that teaches the terminal by making the reader do each
 * thing once. The opening frame carries a lot of information, and a passive
 * modal slideshow does not solve that - what solves it is pressing a key and
 * watching something happen. So the coach says "press this" and waits.
 *
 * Each hint is capped at 56 characters so the banner fits on mobile (52 cols
 * grid, 4 cols of padding, 5 cols for the mascot and spacer) and desktop. */
export const coachSteps: readonly CoachStep[] = [
  {
    hint: "HI. I'M SOVA. PRESS [2] OR [3] TO SWITCH SEGMENTS.",
    trigger: "mode-change",
  },
  {
    hint: "NICE. NOW PRESS [?] TO SEE EVERY KEY YOU CAN PRESS.",
    trigger: "help-open",
  },
  {
    hint: "THAT'S THE KEY MAP. PRESS [ESC] TO CLOSE IT.",
    trigger: "help-close",
  },
  {
    hint: "YOU'RE SET. [H] REPLAYS ME ANYTIME. [ESC] DISMISSES.",
    trigger: "none",
  },
];

/** Appends the example's prompt block to its body copy.
 * @param study CaseStudy example whose detail copy is rendered
 * @returns string complete detail text shown in the dialog
 */
export function detailCopy(study: Story): string {
  return study.body + (study.prompt ? `\n\nTRY ASKING WITH\n> ${study.prompt}` : "");
}
