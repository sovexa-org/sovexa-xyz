import type { DialogId, ModeId, Phosphor, Story } from './content';
import { examples, freePlan, modes, phosphors, shortcuts } from './content';

export interface TerminalControl {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
}

export interface TerminalState {
  cols: number;
  rows: number;
  width: number;
  height: number;
  mode: ModeId;
  dialog: DialogId;
  story: Story | null;
  palette: Phosphor;
  focus: string;
  hover: string;
  command: string;
  status: string;
  page: number;
  saved: string[];
  mosaic: boolean;
  gain: number;
  cameraDistance: number;
  autoRotate: boolean;
  intro: boolean;
  reducedMotion: boolean;
  startedAt: number;
  scanning: boolean;
  scanProgress: number;
  sound: boolean;
  crt: boolean;
  controls: TerminalControl[];
}

const glyphs = ' .,:;+=*%#@';
const blocks = ' ░▒▓█';
let worldScratch: HTMLCanvasElement | null = null;
let worldScratchContext: CanvasRenderingContext2D | null = null;

/** Wraps text at word boundaries.
 * @param text string content to wrap
 * @param width number maximum character count
 * @returns string[] wrapped lines
 */
function wrapText(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  text.split(/\s+/).filter(Boolean).forEach((word) => {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > width && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  });
  if (line) lines.push(line);
  return lines;
}

/** Draws one terminal glyph at a fixed-width grid coordinate.
 * @param ctx CanvasRenderingContext2D drawing surface
 * @param state TerminalState grid and phosphor configuration
 * @param x number zero-based column
 * @param y number zero-based row
 * @param text string glyphs to draw
 * @param tone number phosphor intensity tier
 * @param width number maximum text columns
 * @returns void
 */
function write(ctx: CanvasRenderingContext2D, state: TerminalState, x: number, y: number, text: string, tone = 2, width = state.cols): void {
  if (y < 0 || y >= state.rows || x >= state.cols) return;
  const cellWidth = state.width / state.cols;
  const cellHeight = state.height / state.rows;
  const value = text.slice(0, Math.max(0, Math.min(width, state.cols - x)));
  const shades = [state.palette.haze, state.palette.bleed, state.palette.color, '#ffc77a', '#fff0c6'];
  ctx.fillStyle = shades[Math.max(0, Math.min(4, tone))];
  ctx.shadowColor = state.palette.color;
  ctx.shadowBlur = tone > 2 ? 7 : 3;
  ctx.fillText(value, x * cellWidth, (y + 0.76) * cellHeight, Math.max(0, width) * cellWidth);
  ctx.shadowBlur = 0;
}

/** Adds a clickable terminal action and draws its selected or idle state.
 * @param ctx CanvasRenderingContext2D drawing surface
 * @param state TerminalState grid and interaction state
 * @param id string stable action identifier
 * @param x number zero-based column
 * @param y number zero-based row
 * @param width number interactive cell width
 * @param label string visible action name
 * @param selected boolean whether the action is preselected
 * @param drawFill boolean whether an active action paints its own highlight
 * @returns void
 */
function button(ctx: CanvasRenderingContext2D, state: TerminalState, id: string, x: number, y: number, width: number, label: string, selected = false, drawFill = true): void {
  const active = selected || state.focus === id || state.hover === id;
  state.controls.push({ id, label, x, y, width });
  if (active && drawFill) {
    ctx.fillStyle = state.palette.color;
    ctx.shadowColor = state.palette.color;
    ctx.shadowBlur = 10;
    ctx.fillRect(x * state.width / state.cols, y * state.height / state.rows, width * state.width / state.cols, state.height / state.rows);
    ctx.shadowBlur = 0;
  }
  write(ctx, state, x, y, `${state.focus === id ? '>' : ' '}${label}`, active ? 0 : 2, width);
}

/** Draws a dotted divider on the terminal grid.
 * @param ctx CanvasRenderingContext2D drawing surface
 * @param state TerminalState grid and phosphor configuration
 * @param x number zero-based column
 * @param y number zero-based row
 * @param width number divider length in cells
 * @param tone number phosphor intensity tier
 * @returns void
 */
function rule(ctx: CanvasRenderingContext2D, state: TerminalState, x: number, y: number, width: number, tone = 1): void {
  write(ctx, state, x, y, '·'.repeat(Math.max(0, width)), tone, width);
}

/** Maps a rendered 3D frame into phosphor glyphs within the world viewport.
 * @param ctx CanvasRenderingContext2D drawing surface
 * @param state TerminalState grid, palette and gain
 * @param source HTMLCanvasElement rendered WebGL source or null
 * @returns void
 */
function drawWorld(ctx: CanvasRenderingContext2D, state: TerminalState, source: HTMLCanvasElement | null): void {
  const mobile = state.cols < 60;
  const rect = mobile ? { x: 2, y: 14, width: 36, height: 17 } : { x: 3, y: 14, width: 54, height: 18 };
  if (!source || !source.width || !source.height) {
    drawFallbackWorld(ctx, state, rect.x, rect.y, rect.width, rect.height);
    return;
  }
  worldScratch ??= document.createElement('canvas');
  if (worldScratch.width !== source.width) worldScratch.width = source.width;
  if (worldScratch.height !== source.height) worldScratch.height = source.height;
  worldScratchContext ??= worldScratch.getContext('2d', { willReadFrequently: true });
  if (!worldScratchContext) {
    drawFallbackWorld(ctx, state, rect.x, rect.y, rect.width, rect.height);
    return;
  }
  worldScratchContext.clearRect(0, 0, source.width, source.height);
  worldScratchContext.drawImage(source, 0, 0);
  const pixels = worldScratchContext.getImageData(0, 0, source.width, source.height).data;
  const characters = state.mosaic ? blocks : glyphs;
  let visible = 0;
  for (let y = 0; y < rect.height; y += 1) {
    const top = Math.floor(y * source.height / rect.height);
    const bottom = Math.max(top + 1, Math.floor((y + 1) * source.height / rect.height));
    for (let x = 0; x < rect.width; x += 1) {
      const left = Math.floor(x * source.width / rect.width);
      const right = Math.max(left + 1, Math.floor((x + 1) * source.width / rect.width));
      let brightness = 0;
      for (let py = top; py < bottom; py += 1) {
        for (let px = left; px < right; px += 1) {
          const offset = (py * source.width + px) * 4;
          brightness = Math.max(brightness, pixels[offset], pixels[offset + 1], pixels[offset + 2]);
        }
      }
      brightness = Math.min(255, Math.round(brightness * state.gain));
      if (brightness < 18) continue;
      const level = Math.max(1, Math.min(characters.length - 1, Math.floor(brightness / 255 * characters.length)));
      write(ctx, state, rect.x + x, rect.y + y, characters[level] || '*', brightness > 210 ? 4 : brightness > 130 ? 3 : 2, 1);
      visible += 1;
    }
  }
  if (visible < 12) drawFallbackWorld(ctx, state, rect.x, rect.y, rect.width, rect.height);
}

/** Draws a legible ASCII cloud, laptop, and phone while WebGL initializes.
 * @param ctx CanvasRenderingContext2D drawing surface
 * @param state TerminalState grid and phosphor configuration
 * @param x number viewport column
 * @param y number viewport row
 * @param width number viewport width in cells
 * @param height number viewport height in cells
 * @returns void
 */
function drawFallbackWorld(ctx: CanvasRenderingContext2D, state: TerminalState, x: number, y: number, width: number, height: number): void {
  const cloud = ['        +*******+          ', '    +*************+       ', '  +*******************+   ', ' +*********************+  ', '  +*******************+   ', '     +*************+      '];
  const laptop = ['  +****************+  ', '  |##+####+####+##|  ', '  |##+####+####+##|  ', '  |################|  ', '  +################+  ', '   ++++++++++++++++   ', ' ++++++++++++++++++++ '];
  const phone = ['  +********+  ', '  |##+##+##|  ', '  |########|  ', '  |##+##+##|  ', '  |########|  ', '  +********+  ', '     +++      '];
  const center = Math.floor(x + width / 2);
  cloud.forEach((line, row) => write(ctx, state, center - Math.floor(line.length / 2), y + row, line, 2, line.length));
  laptop.forEach((line, row) => write(ctx, state, center - 17 - Math.floor(line.length / 2), y + 8 + row, line, 2, line.length));
  phone.forEach((line, row) => write(ctx, state, center + 13 - Math.floor(line.length / 2), y + 8 + row, line, 2, line.length));
}

/** Draws the identity and live product headline in the first terminal rows.
 * @param ctx CanvasRenderingContext2D drawing surface
 * @param state TerminalState grid and product mode
 * @returns void
 */
function drawHeader(ctx: CanvasRenderingContext2D, state: TerminalState): void {
  const mobile = state.cols < 60;
  const headerX = mobile ? 3 : 2;
  const headerY = mobile ? 2 : 1;
  write(ctx, state, headerX, headerY, `${Math.floor(Date.now() / 1000) % 2 ? '→' : '↗'}ARDOR / IN COMMUNICATION`, 2);
  if (!mobile) button(ctx, state, 'home', state.cols - 19, headerY, 17, 'ARDOR.CLOUD ↗');
  const mark = ['   ***   ', '   ***   ', '#########', '#########', '   ***   ', '  *****  ', '   ***   '];
  mark.forEach((line, row) => write(ctx, state, mobile ? 2 : 1, (mobile ? 4 : 3) + row, line, 4, 11));
  const panelX = mobile ? 14 : 16;
  const panelY = mobile ? 4 : 3;
  const panelWidth = state.cols - panelX - 4;
  const title = mobile
    ? ['ONE AGENT. ANY TASK.', 'FREE: GPT-6 ASTRA', 'TOP GPT MODELS', '10X TOKEN LIMITS']
    : ['ONE AGENT. EVERY APP. ANY TASK.', 'FREE PLAN: GPT-6 ASTRA AND TOP GPT MODELS. $0 TO START.', 'GENEROUS TOKEN LIMITS. 10x USAGE IN THE LIMITED-TIME PROMO.', 'ARROWS TO EXPLORE. ENTER TO OPEN.'];
  ctx.fillStyle = '#ffb239';
  ctx.globalAlpha = 0.86;
  ctx.fillRect(panelX * state.width / state.cols, panelY * state.height / state.rows, panelWidth * state.width / state.cols, (title.length + 1) * state.height / state.rows);
  ctx.globalAlpha = 1;
  title.forEach((line, row) => write(ctx, state, panelX + 1, panelY + row, line, 0, panelWidth - 2));
  write(ctx, state, mobile ? 3 : 0, mobile ? 11 : 10, `USP: ${modes[state.mode].number} / ${modes[state.mode].name}`, 2, state.cols - 6);
  write(ctx, state, mobile ? 3 : 0, mobile ? 12 : 11, mobile ? modes[state.mode].shortField : modes[state.mode].field, 2, mobile ? 34 : 54);
  if (!mobile) write(ctx, state, 62, 12, 'CLOUD / TEAM / APPS', 1, 20);
}

/** Draws product navigation, display controls, and the current 3D story.
 * @param ctx CanvasRenderingContext2D drawing surface
 * @param state TerminalState grid, mode and display state
 * @returns void
 */
function drawNavigation(ctx: CanvasRenderingContext2D, state: TerminalState): void {
  const mobile = state.cols < 60;
  const current = modes[state.mode];
  if (mobile) {
    write(ctx, state, 3, 13, `[ ${current.number} / ${current.mobileProjection} ]`, 1, 34);
    current.mobile.forEach((line, index) => write(ctx, state, 3, 31 + index, line, index === 0 ? 2 : 1, 34));
    button(ctx, state, 'cloud', 3, 34, 16, '1 ALWAYS ON', state.mode === 'cloud');
    button(ctx, state, 'team', 22, 34, 15, '2 TOGETHER', state.mode === 'team');
    button(ctx, state, 'apps', 3, 36, 16, '3 REAL APPS', state.mode === 'apps');
    button(ctx, state, 'free', 22, 36, 15, '4 FREE ACCESS');
    button(ctx, state, 'config', 3, 38, 16, '5 DISPLAY');
    button(ctx, state, 'story', 22, 38, 15, 'STORY [U] ↵');
    button(ctx, state, 'color', 3, 40, 18, `COLOR: ${state.palette.id.toUpperCase()} [C]`);
    button(ctx, state, 'secret', 22, 40, 15, 'SECRET [K] ↵');
  } else {
    write(ctx, state, 0, 13, `[ ${current.number} / ${current.projection} ]`, 1);
    write(ctx, state, 62, 14, 'WHY ARDOR / 3 USPs', 2, 20);
    rule(ctx, state, 62, 15, 20, 1);
    (Object.keys(modes) as ModeId[]).forEach((mode, index) => button(ctx, state, mode, 62, 17 + index * 2, 20, modes[mode].menu, state.mode === mode));
    button(ctx, state, 'free', 62, 23, 20, '4 FREE ACCESS');
    button(ctx, state, 'config', 62, 25, 20, '5 DISPLAY CONFIG.');
    write(ctx, state, 62, 27, 'KEYBOARD READY', 1, 20);
    write(ctx, state, 62, 28, '↑↓←→ SELECT / ↵ OPEN', 1, 20);
    button(ctx, state, 'story', 62, 30, 20, 'READ THIS USP [U] ↵');
    button(ctx, state, 'help', 62, 31, 20, 'ALL SHORTCUTS [?] ↵');
    button(ctx, state, 'color', 62, 33, 20, `COLOR: ${state.palette.id.toUpperCase()} [C]`);
    button(ctx, state, 'secret', 62, 35, 20, 'SECRET SIGNAL [K] ↵');
    current.lines.forEach((line, index) => write(ctx, state, 0, 33 + index, line, index === 0 ? 2 : 1, 54));
  }
  if (state.scanning) {
    const barWidth = mobile ? 28 : 42;
    const fill = Math.round((barWidth - 2) * state.scanProgress);
    write(ctx, state, 3, mobile ? 28 : 32, 'VISUAL FIELD SWEEP', 3, barWidth);
    write(ctx, state, 3, mobile ? 29 : 33, `[${'█'.repeat(fill)}${'░'.repeat(barWidth - fill - 2)}] ${Math.floor(state.scanProgress * 100)}%`, 2, barWidth);
  }
}

/** Draws the command line, quick actions, and terminal status.
 * @param ctx CanvasRenderingContext2D drawing surface
 * @param state TerminalState grid, input and status content
 * @returns void
 */
function drawPrompt(ctx: CanvasRenderingContext2D, state: TerminalState): void {
  const mobile = state.cols < 60;
  const line = mobile ? 40 : 37;
  const actionsY = mobile ? 42 : 38;
  const commandY = mobile ? 47 : 42;
  const statusY = mobile ? 49 : 44;
  const commandX = mobile ? 5 : 11;
  const commandWidth = mobile ? 22 : state.cols - commandX - 20;
  rule(ctx, state, mobile ? 3 : 1, line, state.cols - (mobile ? 7 : 2), 1);
  const actions = [['examples', 'EXAMPLES [E]'], ['overview', 'OVERVIEW [A]'], ['start', 'START FREE [G]']] as const;
  const actionX = mobile ? 28 : 66;
  const actionWidth = mobile ? 10 : 15;
  ctx.fillStyle = state.palette.color;
  ctx.shadowColor = state.palette.color;
  ctx.shadowBlur = 10;
  ctx.fillRect(actionX * state.width / state.cols, actionsY * state.height / state.rows, actionWidth * state.width / state.cols, 3 * state.height / state.rows);
  ctx.shadowBlur = 0;
  if (mobile) {
    actions.forEach(([id, label], index) => {
      write(ctx, state, 3, actionsY + index, label, 1, 20);
      write(ctx, state, 23, actionsY + index, '·'.repeat(4), 0, 4);
      button(ctx, state, id, 28, actionsY + index, 10, ['EXAMPLES', 'ABOUT', 'START'][index], true, false);
    });
  } else {
    const copy = ['WHAT CAN YOU MAKE WITH ARDOR?', 'ONE AGENT, FROM IDEA TO A RUNNING APP', 'DESCRIBE IT ONCE. GIVE YOUR IDEA A HOME'];
    copy.forEach((text, index) => {
      write(ctx, state, 1, actionsY + index, text, index === 0 ? 2 : 1, 52);
      write(ctx, state, 55, actionsY + index, '·'.repeat(9), 0, 9);
      button(ctx, state, actions[index][0], 66, actionsY + index, 15, actions[index][1], true, false);
    });
  }
  write(ctx, state, mobile ? 3 : 1, commandY, mobile ? '> ' : 'YOU > ', 2, 8);
  write(ctx, state, commandX, commandY, state.command.toUpperCase() || '·'.repeat(commandWidth), state.command ? 3 : 1, commandWidth);
  button(ctx, state, 'send', state.cols - (mobile ? 11 : 17), commandY, mobile ? 9 : 14, 'SEND ↵', true);
  const statusWidth = state.cols - 8;
  const lines = state.status.split('\n').flatMap((text) => wrapText(text, statusWidth));
  lines.slice(0, mobile ? 2 : 1).forEach((text, index) => write(ctx, state, mobile ? 3 : 1, statusY + index, `${index === 0 ? '↳ ' : '  '}${text}`, 1, state.cols - 6));
  if (mobile) write(ctx, state, 3, 53, `ARDOR.CLOUD / ${state.sound ? 'AUDIO ON' : '? FOR HELP'}`, 1, 34);
}

/** Draws the centered terminal dialog and registers its interactive rows.
 * @param ctx CanvasRenderingContext2D drawing surface
 * @param state TerminalState active dialog and its content
 * @returns void
 */
function drawDialog(ctx: CanvasRenderingContext2D, state: TerminalState): void {
  if (!state.dialog) return;
  const mobile = state.cols < 60;
  const width = state.dialog === 'colors' ? 40 : mobile ? 36 : 58;
  const height = state.dialog === 'colors' ? 27 : mobile ? 39 : 30;
  const x = Math.floor((state.cols - width) / 2);
  const y = Math.max(mobile ? 9 : 7, Math.floor((state.rows - height) / 2));
  ctx.fillStyle = 'rgba(0,0,0,.985)';
  ctx.fillRect(x * state.width / state.cols, y * state.height / state.rows, width * state.width / state.cols, height * state.height / state.rows);
  const title: Record<Exclude<DialogId, null>, string> = {
    help: 'TERMINAL FIELD GUIDE', config: 'DISPLAY CONFIGURATION', colors: 'CHOOSE YOUR PHOSPHOR',
    story: 'WHY ARDOR / THE FULL STORY', examples: 'WHAT CAN YOU MAKE?', saved: 'YOUR SAVED IDEAS',
    overview: 'MEET YOUR CLOUD AGENT', free: 'FREE ACCESS / THE DETAILS', secret: 'SECRET SIGNAL / 1987'
  };
  const titleY = y + 1;
  write(ctx, state, x + 2, titleY, title[state.dialog], 3, width - 7);
  button(ctx, state, 'close', x + width - 6, titleY, 3, '[X]');
  rule(ctx, state, x + 1, y + 3, width - 2, 1);
  const left = x + 3;
  const textWidth = width - 6;
  if (state.dialog === 'help') {
    shortcuts.forEach(([keys, description], index) => {
      write(ctx, state, left, y + 5 + index * (mobile ? 2 : 2), keys, 3, mobile ? textWidth : 19);
      write(ctx, state, left + (mobile ? 0 : 20), y + 5 + index * 2 + (mobile ? 1 : 0), description, 2, mobile ? textWidth : textWidth - 20);
    });
  } else if (state.dialog === 'colors') {
    phosphors.forEach((color, index) => button(ctx, state, `color-${color.id}`, left, y + 5 + index * 2, textWidth, `${index + 1} ${color.label}${state.palette.id === color.id ? ' / SELECTED' : ''}`, state.palette.id === color.id));
    write(ctx, state, left, y + height - 4, 'HOVER / ARROWS = LIVE PREVIEW', 2, textWidth);
  } else if (state.dialog === 'config') {
    write(ctx, state, left, y + 5, `PHOSPHOR GAIN ........ ${Math.round(state.gain * 100)}%`, 2, textWidth);
    button(ctx, state, 'gain-down', left, y + 7, 12, 'GAIN -');
    button(ctx, state, 'gain-up', left + 15, y + 7, 12, 'GAIN +');
    write(ctx, state, left, y + 10, `LENS CURVATURE ....... ${Math.round(990 / state.cameraDistance)}%`, 2, textWidth);
    button(ctx, state, 'zoom-out', left, y + 12, 12, 'ZOOM -');
    button(ctx, state, 'zoom-in', left + 15, y + 12, 12, 'ZOOM +');
    button(ctx, state, 'color', left, y + 15, textWidth, `PHOSPHOR COLOR: ${state.palette.label} ↵`);
    button(ctx, state, 'raster', left, y + 17, textWidth, `RASTER: ${state.mosaic ? 'CHARACTER BLOCKS' : 'ASCII CHARACTERS'} ↵`);
    button(ctx, state, 'orbit', left, y + 19, textWidth, `Y ROTATION: ${state.autoRotate ? 'ON' : 'OFF'} ↵`);
    button(ctx, state, 'crt', left, y + 21, textWidth, `SCANLINES: ${state.crt ? 'ON' : 'OFF'} ↵`);
  } else if (state.dialog === 'story' || state.dialog === 'overview' || state.dialog === 'free') {
    const story = state.story ?? (state.dialog === 'free'
      ? { title: freePlan.title, tag: 'FREE PLAN / LIMITED-TIME PROMO', body: freePlan.body }
      : state.dialog === 'story' ? modes[state.mode].story : { title: 'ONE AGENT. EVERY APP. ANY TASK.', tag: 'YOUR CLOUD COMPUTER', body: 'Ardor keeps working in the cloud, builds with your team, and runs real apps with serverless infrastructure included.' });
    write(ctx, state, left, y + 5, story.title, 3, textWidth);
    write(ctx, state, left, y + 7, story.tag, 1, textWidth);
    story.body.split('\n').flatMap((line) => line ? wrapText(line, textWidth) : ['']).filter(Boolean).slice(0, mobile ? 7 : 10).forEach((line, index) => write(ctx, state, left, y + 9 + index, line, 2, textWidth));
    button(ctx, state, 'source', left, y + height - 5, 22, 'SOURCE: ARDOR.CLOUD ↗');
    button(ctx, state, 'start', x + width - 22, y + height - 5, 18, 'START FREE ↗');
  } else if (state.dialog === 'examples' || state.dialog === 'saved') {
    const visible = state.dialog === 'saved' ? examples.filter((example) => state.saved.includes(example.id)) : examples;
    if (!visible.length) {
      write(ctx, state, left, y + 7, 'NO IDEAS SAVED YET.', 3, textWidth);
      write(ctx, state, left, y + 9, 'OPEN EXAMPLES TO SAVE ONE.', 2, textWidth);
    } else {
      visible.slice(state.page * 4, state.page * 4 + 4).forEach((example, index) => {
        const row = y + 5 + index * 4;
        write(ctx, state, left, row, `${String(index + 1 + state.page * 4).padStart(2, '0')} / ${example.category}`, 1, textWidth);
        button(ctx, state, `example-${example.id}`, left, row + 1, textWidth, example.title);
        write(ctx, state, left + 1, row + 2, example.teaser, 2, textWidth - 1);
      });
      if (state.dialog === 'examples') button(ctx, state, 'save-example', left, y + height - 5, 19, 'SAVE IDEA +');
      if (visible.length > 4) button(ctx, state, 'page-next', x + width - 18, y + height - 5, 15, 'NEXT >');
    }
  } else {
    write(ctx, state, left, y + 5, 'A QUIET SIGNAL FROM ANOTHER TIME.', 2, textWidth);
    write(ctx, state, left, y + 7, 'NEVER GONNA GIVE YOU UP', 3, textWidth);
    ['      .----.      ', '     / .--. \     ', '     | (oo) |     ', '      \ \__/ /     ', '       `----`      '].forEach((line, index) => write(ctx, state, left + 9, y + 10 + index, line, 2, textWidth));
    button(ctx, state, 'secret-play', left, y + height - 5, 16, 'PLAY [P]');
    button(ctx, state, 'close', x + width - 22, y + height - 5, 18, 'RETURN [ESC]');
  }
  button(ctx, state, 'close-return', left, y + height - 2, textWidth, 'RETURN TO TERMINAL ↵');
}

/** Renders one complete phosphor terminal frame from UI state and the 3D buffer.
 * @param ctx CanvasRenderingContext2D terminal raster surface
 * @param state TerminalState current layout and interaction state
 * @param world HTMLCanvasElement rendered 3D frame or null while loading
 * @returns void
 */
export function renderTerminal(ctx: CanvasRenderingContext2D, state: TerminalState, world: HTMLCanvasElement | null): void {
  const { width, height, cols, rows } = state;
  if (!width || !height) return;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  ctx.font = `${Math.max(8, Math.floor(Math.min(height / rows * 1.18, width / cols * 2)))}px VT323, monospace`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  state.controls = [];
  if (state.intro) {
    const pulse = Math.floor(Date.now() / 110) % 2;
    write(ctx, state, Math.floor(cols / 2) - 8, Math.floor(rows / 2) - 2, 'SIGNAL GENESIS', 3, 18);
    write(ctx, state, Math.floor(cols / 2) - 8, Math.floor(rows / 2), 'ARDOR / 1987', 2, 18);
    write(ctx, state, Math.floor(cols / 2) - 15, rows - 4, pulse ? 'PRESS ENTER OR ESCAPE TO SKIP' : 'PRESS ENTER OR ESCAPE TO SKIP ', 1, 32);
    return;
  }
  drawWorld(ctx, state, world);
  drawHeader(ctx, state);
  drawNavigation(ctx, state);
  drawPrompt(ctx, state);
  const dialogControlStart = state.controls.length;
  drawDialog(ctx, state);
  if (state.dialog) state.controls = state.controls.slice(dialogControlStart);
  if (state.crt) {
    ctx.fillStyle = 'rgba(0,0,0,.04)';
    for (let y = 1; y < rows; y += 2) ctx.fillRect(0, y * height / rows, width, Math.max(1, height / rows * 0.16));
    const gradient = ctx.createRadialGradient(width / 2, height / 2, height * 0.22, width / 2, height / 2, height * 0.65);
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(1, 'rgba(0,0,0,.14)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }
}
