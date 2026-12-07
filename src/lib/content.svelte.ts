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
  | "rickroll"
  | null;

export interface TerminalMode {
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

export interface Category {
  id: CategoryId;
  label: string;
  description: string;
}

export const LINKS = {
  home: "https://ardor.cloud/",
  start: "https://console.ardor.cloud/",
  pricing: "https://ardor.cloud/pricing",
  download: "https://ardor.cloud/download",
} as const;

export const modes: Record<ModeId, TerminalMode> = {
  cloud: {
    number: "01",
    slug: "anywhere",
    name: "ALWAYS IN THE CLOUD",
    menu: "1 ALWAYS ON",
    field: "CLOSE YOUR LAPTOP. YOUR AGENT KEEPS WORKING.",
    shortField: "YOUR CLOUD COMPUTER NEVER LEAVES.",
    projection: "PHONE <-> CLOUD <-> LAPTOP",
    mobileProjection: "PHONE -> CLOUD",
    category: "people",
    lines: [
      "CLOSE YOUR LAPTOP. YOUR AGENT KEEPS WORKING.",
      "START THE NEXT TASK FROM YOUR PHONE.",
    ],
    mobile: ["CLOSE YOUR LAPTOP. WORK GOES ON.", "START ANY TASK FROM YOUR PHONE."],
    story: {
      id: "usp-cloud",
      title: "CLOSE YOUR LAPTOP. KEEP GOING.",
      tag: "01 / YOUR OWN CLOUD COMPUTER",
      body: "You do not have to worry about closing your laptop. Ardor keeps working on its own computer in the cloud.\n\nKick things off from your phone anytime. Start a new task wherever you are, without keeping your laptop half-open all day.\n\nYour agent runs in the cloud. Your laptop and phone are simply ways to reach it.",
    },
  },
  team: {
    number: "02",
    slug: "together",
    name: "BUILD TOGETHER",
    menu: "2 BUILD TOGETHER",
    field: "VIBE-CODE TOGETHER. SHARE INSIDE YOUR COMPANY.",
    shortField: "YOUR TEAM. PRIVATE BY DEFAULT.",
    projection: "PEOPLE -> PRIVATE WORKSPACE",
    mobileProjection: "PEOPLE -> WORKSPACE",
    category: "teams",
    lines: [
      "VIBE-CODE TOGETHER. KEEP TEAM AUTOMATIONS PRIVATE.",
      "ONE PROPOSAL WORKFLOW. READY FOR THE WHOLE TEAM.",
    ],
    mobile: ["BUILD APPS TOGETHER, LIVE.", "PRIVATE AUTOMATIONS. SHARED TEAM."],
    story: {
      id: "usp-team",
      title: "BUILD ONCE. USE IT TOGETHER.",
      tag: "02 / PRIVATE TEAM WORKSPACE",
      body: "Vibe-code simple apps with other people at the same time. Share automations inside your team: private to your company, not public.\n\nSay your team figures out how to generate commercial proposals. Everyone can use that workflow.\n\nNobody has to set up a project on their own computer, install GitHub tooling or repeat the technical setup just to run it.",
    },
  },
  apps: {
    number: "03",
    slug: "real-apps",
    name: "REAL APPS. LESS OPS.",
    menu: "3 REAL APPS",
    field: "BUILT IN THE CLOUD. POWERED BY SERVERLESS.",
    shortField: "REAL APPS. CLOUD FROM THE START.",
    projection: "REAL APP -> SERVERLESS",
    mobileProjection: "APP -> SERVERLESS",
    category: "devs",
    lines: [
      "REAL APPS, NOT JUST ONE-PROMPT MVPS.",
      "BUILT-IN SERVERLESS. NO EXPENSIVE SERVER TO RENT.",
    ],
    mobile: ["REAL APPS. CLOUD FROM THE START.", "SERVERLESS. NO SERVER TO RENT."],
    story: {
      id: "usp-apps",
      title: "BEYOND THE ONE-PROMPT MVP.",
      tag: "03 / BUILT-IN SERVERLESS",
      body: "Ardor can build real apps, not just Lovable-style one-prompt MVPs.\n\nIt does not run on your computer. Your app starts in the cloud, with built-in serverless infrastructure.\n\nYou do not need to rent expensive always-on servers. Usage-based infrastructure keeps costs lower by charging for the work your app actually does.",
    },
  },
};

export const phosphors: Phosphor[] = [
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
  { id: "people", label: "EVERYONE", description: "EVERYDAY IDEAS, MADE REAL" },
  { id: "devs", label: "DEVS", description: "FROM COMMIT TO PRODUCTION" },
  { id: "teams", label: "TEAMS", description: "KNOWLEDGE THAT WORKS TOGETHER" },
];

export const cases: CaseStudy[] = [
  {
    id: "spreadsheet",
    category: "people",
    title: "SPREADSHEET -> APP",
    tag: "FILES / EVERYDAY TOOLS",
    teaser: "Excel becomes a working app.",
    body: "Give Ardor an Excel file and explain how you want to use it. The agent understands your data and builds a practical app around it.\n\nYour existing spreadsheet becomes the starting point for a tool you can work with daily.",
    prompt: "Turn this spreadsheet into an app for managing our inventory.",
  },
  {
    id: "portfolio",
    category: "people",
    title: "A PORTFOLIO THAT WORKS",
    tag: "CREATE / PUBLISH / UPDATE",
    teaser: "Give your work a home online.",
    body: "Bring your work samples and professional background. Ask Ardor to create a portfolio you can put online and keep up to date.\n\nSend the finished site to a future client or employer. Hosting for static sites is free across all plans.",
    prompt: "Build a portfolio from these projects and my experience.",
  },
  {
    id: "personal-os",
    category: "people",
    title: "AN OS FOR YOUR LIFE",
    tag: "TASKS / CALENDAR / NOTES",
    teaser: "One system, across devices.",
    body: "Make a personal workspace for your schedule, to-dos, documents and regular routines. Ardor brings those pieces into a system built around your needs.\n\nUse the chat to request changes and access your work from different devices.",
    prompt: "Create a personal OS for my tasks, notes and weekly routines.",
  },
  {
    id: "research",
    category: "people",
    title: "REDDIT -> REAL INSIGHT",
    tag: "RESEARCH / SOURCE LINKS",
    teaser: "Find signals in the threads.",
    body: "Point Ardor at specific Reddit communities or discussions. It studies what people say, identifies repeated problems and summarizes the sentiment.\n\nFindings include quotations and links, so you can trace insights back to their sources.",
    prompt: "Analyze these Reddit threads for recurring customer problems.",
  },
  {
    id: "pipeline",
    category: "devs",
    title: "ONE PROMPT. FULL CI/CD.",
    tag: "BUILD / PREVIEW / DEPLOY",
    teaser: "Connect commit to production.",
    body: "Tell Ardor how you want to ship your code. It connects the build process, preview environments and production deployment into a CI/CD workflow.\n\nDefine the journey from a new commit to a live release in plain language.",
    prompt: "Set up a CI/CD pipeline with previews and production deploys.",
  },
  {
    id: "self-host",
    category: "devs",
    title: "SELF-HOST YOUR NEXT TOOL",
    tag: "3,000+ SELF-HOSTED APPS",
    teaser: "Your tools, on your terms.",
    body: "Choose from more than 3,000 free self-hosted applications and ask Ardor to deploy one. Options include Nextcloud, Mattermost, Plane, Jitsi Meet and Vaultwarden.\n\nRunning infrastructure has usage-based costs, separate from the free app itself.",
    prompt: "Deploy Nextcloud so our team can share files in one place.",
  },
  {
    id: "mcp",
    category: "devs",
    title: "CONNECT TOOLS OVER MCP",
    tag: "YOUR STACK / CONNECTED",
    teaser: "Let agents call your tools.",
    body: "Make your tools available to agents through MCP. Ardor supports connecting servers with OAuth, bearer-token authentication or custom headers.\n\nAgents can find and use the connected tools without a separate custom wrapper.",
    prompt: "Connect our MCP tools and help me work across our stack.",
  },
  {
    id: "knowledge",
    category: "teams",
    title: "YOUR COMPANY KNOWLEDGE",
    tag: "SHARED SKILLS / CONTEXT",
    teaser: "One source for people and AI.",
    body: "Turn established company practices into a library of reusable skills. Both people and agents can draw on a consistent, current set of instructions.\n\nProject context travels with the work, including the reasoning behind it.",
    prompt: "Turn our operating procedures into reusable team skills.",
  },
  {
    id: "proposals",
    category: "teams",
    title: "PROPOSALS, TOGETHER",
    tag: "SALES / REUSABLE SKILLS",
    teaser: "Consistent proposals, shared.",
    body: "Give your team a common starting point for sales proposals. Shared skills carry your company knowledge into each draft.\n\nColleagues can generate a proposal, then work together on revisions and the final result.",
    prompt: "Create a sales proposal using our shared company skills.",
  },
  {
    id: "onboarding",
    category: "teams",
    title: "ONBOARD IN ONE PROMPT",
    tag: "WORKSPACE / PERMISSIONS",
    teaser: "Give new people a head start.",
    body: "Explain the new teammate's role and ask Ardor to prepare their workspace. It can assemble the relevant project context and access permissions.\n\nCollaboration features require a paid plan. Access remains under your control.",
    prompt: "Prepare the workspace and context for our new team member.",
  },
  {
    id: "seo",
    category: "teams",
    title: "SEO THAT KEEPS MOVING",
    tag: "MONITOR / REVIEW / UPDATE",
    teaser: "Keep every change reviewable.",
    body: "Use Ardor to follow your website's technical health and identify SEO problems. It prepares checked updates for page metadata, sitemaps and content priorities.\n\nReview the proposed changes as you keep improving the site.",
    prompt: "Check our technical SEO and prepare reviewable improvements.",
  },
];

export const overview: Story = {
  id: "overview",
  title: "ONE AGENT. EVERY APP. ANY TASK.",
  tag: "ARDOR / PRODUCT OVERVIEW",
  body: "Ardor is an AI agent that builds, deploys and runs apps. Describe the result in plain words.\n\n01 / ALWAYS IN THE CLOUD\nClose your laptop. Start tasks from your phone. Your agent has its own cloud computer.\n\n02 / BUILD TOGETHER\nVibe-code with other people and share private company automations, without making everyone set up a local project.\n\n03 / REAL APPS. LESS OPS.\nGo beyond one-prompt MVPs. Built-in serverless infrastructure runs your apps in the cloud, without renting expensive always-on servers.",
};

export const freePlan: Story = {
  id: "free",
  title: "TOP GPT MODELS. FREE PLAN.",
  tag: "04 / FREE ACCESS / $0 A MONTH",
  body: "The Free plan costs nothing and comes with a generous token allowance, enough to build something real. It renews in rolling 5-hour and weekly windows.\n\nGPT-6 ASTRA + GPT-6 SOL\nOur top GPT models are open on every plan, Free included, in a limited-time promo with 10\u00D7 usage.\n\nGPT-5.6 TERRA + GPT-6 LUNA\nPart of the Free plan as standard.",
};

export const shortcuts: Array<[string, string]> = [
  ["ARROWS / TAB", "SELECT A CONTROL"],
  ["ENTER / SPACE", "OPEN / APPLY"],
  ["1 - 5", "3 USPs / FREE ACCESS / DISPLAY"],
  ["U / E / A", "STORY / EXAMPLES / OVERVIEW"],
  ["C / T / M", "COLOR / RASTER / AUDIO"],
  ["G", "START FREE (NEW TAB)"],
  ["SHIFT + ARROWS", "ROTATE THE 3D IMAGE"],
  ["+ - / R", "ZOOM / RESET THE VIEW"],
  ["B / /", "REPLAY INTRO / COMMAND LINE"],
  ["ESC / ? / K", "CLOSE / HELP / SECRET SIGNAL"],
];

/** Appends the example's prompt block to its body copy.
 * @param study CaseStudy example whose detail copy is rendered
 * @returns string complete detail text shown in the dialog
 */
export function detailCopy(study: Story): string {
  return study.body + (study.prompt ? `\n\nTRY ASKING ARDOR\n> ${study.prompt}` : "");
}
