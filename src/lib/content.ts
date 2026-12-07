export type ModeId = 'cloud' | 'team' | 'apps';
export type PaletteId = 'purple' | 'pink' | 'orange' | 'blue' | 'white' | 'green' | 'amber' | 'cyan';
export type DialogId = 'help' | 'config' | 'colors' | 'story' | 'examples' | 'saved' | 'overview' | 'free' | 'secret' | null;

export interface Story {
  title: string;
  tag: string;
  body: string;
}

export interface TerminalMode {
  number: string;
  slug: string;
  name: string;
  menu: string;
  field: string;
  shortField: string;
  projection: string;
  mobileProjection: string;
  lines: string[];
  mobile: string[];
  story: Story;
}

export interface Phosphor {
  id: PaletteId;
  label: string;
  color: string;
  bleed: string;
  haze: string;
}

export const modes: Record<ModeId, TerminalMode> = {
  cloud: {
    number: '01',
    slug: 'anywhere',
    name: 'ALWAYS IN THE CLOUD',
    menu: '1 ALWAYS ON',
    field: 'CLOSE YOUR LAPTOP. YOUR AGENT KEEPS WORKING.',
    shortField: 'CLOUD COMPUTER. ALWAYS ON.',
    projection: 'PHONE <-> CLOUD <-> LAPTOP',
    mobileProjection: 'PHONE -> CLOUD',
    lines: ['CLOSE YOUR LAPTOP. YOUR AGENT KEEPS WORKING.', 'START THE NEXT TASK FROM YOUR PHONE.'],
    mobile: ['CLOSE YOUR LAPTOP. WORK GOES ON.', 'START ANY TASK FROM YOUR PHONE.'],
    story: {
      title: 'CLOSE YOUR LAPTOP. KEEP GOING.',
      tag: '01 / YOUR OWN CLOUD COMPUTER',
      body: 'You do not have to worry about closing your laptop. Ardor keeps working on its own computer in the cloud.\n\nKick things off from your phone anytime. Start a new task wherever you are, without keeping your laptop half-open all day.\n\nYour agent runs in the cloud. Your laptop and phone are simply ways to reach it.'
    }
  },
  team: {
    number: '02',
    slug: 'together',
    name: 'BUILD TOGETHER',
    menu: '2 BUILD TOGETHER',
    field: 'VIBE-CODE TOGETHER. SHARE INSIDE YOUR COMPANY.',
    shortField: 'YOUR TEAM. PRIVATE BY DEFAULT.',
    projection: 'PEOPLE -> PRIVATE WORKSPACE',
    mobileProjection: 'PEOPLE -> WORKSPACE',
    lines: ['VIBE-CODE TOGETHER. KEEP TEAM AUTOMATIONS PRIVATE.', 'ONE PROPOSAL WORKFLOW. READY FOR THE WHOLE TEAM.'],
    mobile: ['BUILD APPS TOGETHER, LIVE.', 'PRIVATE AUTOMATIONS. SHARED TEAM.'],
    story: {
      title: 'BUILD ONCE. USE IT TOGETHER.',
      tag: '02 / PRIVATE TEAM WORKSPACE',
      body: 'Vibe-code simple apps with other people at the same time. Share automations inside your team: private to your company, not public.\n\nSay your team figures out how to generate commercial proposals. Everyone can use that workflow.\n\nNobody has to set up a project on their own computer or repeat the technical setup.'
    }
  },
  apps: {
    number: '03',
    slug: 'real-apps',
    name: 'REAL APPS. LESS OPS.',
    menu: '3 REAL APPS',
    field: 'YOUR APP STARTS IN THE CLOUD.',
    shortField: 'REAL APPS. LESS OPS.',
    projection: 'IDEA -> APP -> SERVERLESS CLOUD',
    mobileProjection: 'IDEA -> APP',
    lines: ['YOUR APP STARTS IN THE CLOUD.', 'BUILT-IN SERVERLESS INFRASTRUCTURE.'],
    mobile: ['BUILD MORE THAN AN MVP.', 'SERVERLESS INFRASTRUCTURE, INCLUDED.'],
    story: {
      title: 'REAL APPS. LESS OPS.',
      tag: '03 / SERVERLESS BY DEFAULT',
      body: 'It does not run on your computer. Your app starts in the cloud, with built-in serverless infrastructure.\n\nYou do not need to rent expensive always-on servers. Usage-based infrastructure keeps costs lower by charging for the work your app actually does.'
    }
  }
};

export const phosphors: Phosphor[] = [
  { id: 'purple', label: 'PURPLE', color: '#bb94ff', bleed: '#d92ee9', haze: '#2924cc' },
  { id: 'pink', label: 'PINK', color: '#ff91c9', bleed: '#ff2473', haze: '#6b1acc' },
  { id: 'orange', label: 'ORANGE', color: '#ff8c33', bleed: '#d95619', haze: '#49200c' },
  { id: 'blue', label: 'BLUE', color: '#6eb8ff', bleed: '#1c6bff', haze: '#531ac7' },
  { id: 'white', label: 'WHITE', color: '#fff9ee', bleed: '#617af3', haze: '#262a99' },
  { id: 'green', label: 'GREEN', color: '#51ff50', bleed: '#17bc64', haze: '#145e74' },
  { id: 'amber', label: 'AMBER', color: '#ffb000', bleed: '#ff6717', haze: '#923415' },
  { id: 'cyan', label: 'CYAN', color: '#54ffff', bleed: '#13aaff', haze: '#6814b4' }
];

export const examples = [
  { id: 'spreadsheet', category: 'EVERYONE', title: 'SPREADSHEET -> APP', tag: 'FILES / EVERYDAY TOOLS', teaser: 'Excel becomes a working app.', prompt: 'Turn this spreadsheet into an app for managing our inventory.' },
  { id: 'portfolio', category: 'EVERYONE', title: 'A PORTFOLIO THAT WORKS', tag: 'CREATE / PUBLISH / UPDATE', teaser: 'Give your work a home online.', prompt: 'Build a portfolio from these projects and my experience.' },
  { id: 'personal-os', category: 'EVERYONE', title: 'AN OS FOR YOUR LIFE', tag: 'TASKS / CALENDAR / NOTES', teaser: 'One system, across devices.', prompt: 'Create a personal OS for my tasks, notes and weekly routines.' },
  { id: 'research', category: 'EVERYONE', title: 'REDDIT -> REAL INSIGHT', tag: 'RESEARCH / SOURCE LINKS', teaser: 'Find signals in the threads.', prompt: 'Analyze these Reddit threads for recurring customer problems.' },
  { id: 'pipeline', category: 'DEVS', title: 'FROM COMMIT TO RELEASE', tag: 'DEVOPS / AUTOMATION', teaser: 'A release pipeline your team can use.', prompt: 'Set up a CI/CD pipeline with previews and production deploys.' },
  { id: 'mcp', category: 'DEVS', title: 'CONNECT YOUR TOOLS', tag: 'MCP / WORKFLOWS', teaser: 'Put your connected tools to work.', prompt: 'Connect our MCP tools and help me work across our stack.' },
  { id: 'proposals', category: 'TEAMS', title: 'PROPOSALS THAT SHIP', tag: 'TEAM / SHARED SKILLS', teaser: 'Create proposals with shared context.', prompt: 'Create a sales proposal using our shared company skills.' }
];

export const shortcuts = [
  ['ARROWS / TAB', 'SELECT A CONTROL'],
  ['ENTER / SPACE', 'OPEN / APPLY'],
  ['1 - 3', 'SWITCH THE PRODUCT VIEW'],
  ['4 / 5', 'FREE ACCESS / DISPLAY CONFIG'],
  ['U / E / A', 'STORY / EXAMPLES / OVERVIEW'],
  ['C / T / M', 'COLOR / RASTER / AUDIO'],
  ['G', 'START FREE (NEW TAB)'],
  ['SHIFT + ARROWS', 'ROTATE THE 3D IMAGE'],
  ['+ - / R', 'ZOOM / RESET THE VIEW'],
  ['B / /', 'REPLAY INTRO / COMMAND LINE'],
  ['ESC / ? / K', 'CLOSE / HELP / SECRET SIGNAL']
];

export const freePlan = {
  title: 'TOP GPT MODELS. FREE PLAN.',
  body: 'GPT-6 ASTRA + GPT-6 SOL\nOur top GPT models are open on every plan, Free included, in a limited-time promo with 10x usage.\n\nGPT-5.6 TERRA + GPT-6 LUNA\nPart of the Free plan as standard.'
};
