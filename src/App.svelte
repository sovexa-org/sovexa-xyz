<script lang="ts">
  import { Canvas } from '@threlte/core';
  import { onMount } from 'svelte';
  import { WebGLRenderer } from 'three';
  import WorldScene from './WorldScene.svelte';
  import { examples, freePlan, modes, phosphors, type DialogId, type ModeId, type PaletteId } from './lib/content';
  import { renderTerminal, type TerminalControl, type TerminalState } from './lib/terminal';

  let screen: HTMLCanvasElement;
  let commandInput: HTMLInputElement;
  let sourceFrame: HTMLCanvasElement | null = null;
  let frame = 0;
  let lastPaint = 0;
  let pointerX = 0;
  let dragActive = false;
  let commandHistory: string[] = [];
  let historyIndex = 0;
  let saved: string[] = [];
  let selectedExampleId: string | null = null;
  let sceneRotation = $state(0);
  let scanStarted = 0;
  let audioContext: AudioContext | null = null;
  let audioOscillator: OscillatorNode | null = null;
  let audioGain: GainNode | null = null;
  let worldStyle = $state('');
  let rendererReady = $state(false);
  let rendererTimer = 0;
  let accessibleControls = $state.raw<TerminalControl[]>([]);
  let accessibleControlSignature = '';
  let terminal = $state<TerminalState>({
    cols: 84,
    rows: 46,
    width: 960,
    height: 820,
    cameraDistance: 9,
    gain: 1,
    autoRotate: true,
    mode: 'cloud',
    dialog: null,
    story: null,
    palette: phosphors[2],
    focus: 'cloud',
    hover: '',
    command: '',
    status: 'START WITH ONE TASK. GROW INTO A WORKSPACE.',
    page: 0,
    saved: [],
    mosaic: false,
    intro: true,
    reducedMotion: false,
    startedAt: performance.now(),
    scanning: false,
    scanProgress: 0,
    sound: false,
    crt: true,
    controls: []
  });

  /** Creates the Threlte renderer with a readable frame buffer for ASCII conversion.
 * @param canvas HTMLCanvasElement target WebGL canvas
 * @returns WebGLRenderer configured for frame capture
 */
  function createRenderer(canvas: HTMLCanvasElement): WebGLRenderer {
    return new WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  }

  /** Stores the latest WebGL frame for the terminal's character rasterizer.
 * @param canvas HTMLCanvasElement rendered frame source
 * @returns void
 */
  function captureFrame(canvas: HTMLCanvasElement): void {
    sourceFrame = canvas;
  }

  /** Synchronizes screen-reader controls only when rendered actions change.
 * @param controls TerminalControl[] currently rendered terminal actions
 * @returns void
 */
  function syncAccessibleControls(controls: TerminalControl[]): void {
    const signature = controls.map(({ id, label, x, y, width }) => `${id}:${label}:${x}:${y}:${width}`).join('|');
    if (signature === accessibleControlSignature) return;
    accessibleControlSignature = signature;
    accessibleControls = controls.map((control) => ({ ...control }));
  }

  /** Fits both terminal grids to the current screen and updates the 3D viewport.
 * @returns void
 */
  function resize(): void {
    const bounds = screen.getBoundingClientRect();
    const mobile = window.innerWidth < 700;
    const density = Math.min(window.devicePixelRatio || 1, 1.5);
    terminal.cols = mobile ? 40 : 84;
    terminal.rows = mobile ? 56 : 46;
    terminal.width = bounds.width;
    terminal.height = bounds.height;
    screen.width = Math.round(bounds.width * density);
    screen.height = Math.round(bounds.height * density);
    const context = screen.getContext('2d');
    context?.setTransform(density, 0, 0, density, 0, 0);
    const rect = mobile ? { x: 2, y: 14, width: 36, height: 17 } : { x: 3, y: 14, width: 54, height: 18 };
    worldStyle = `left:${rect.x / terminal.cols * 100}%;top:${rect.y / terminal.rows * 100}%;width:${rect.width / terminal.cols * 100}%;height:${rect.height / terminal.rows * 100}%`;
  }

  /** Paints the ASCII terminal at a restrained frame rate.
 * @param now number animation-frame timestamp in milliseconds
 * @returns void
 */
  function draw(now: number): void {
    if (now - lastPaint >= 33) {
      const context = screen.getContext('2d');
      if (context) {
        renderTerminal(context, terminal, sourceFrame);
        syncAccessibleControls(terminal.controls);
      }
      lastPaint = now;
      if (terminal.scanning) {
        terminal.scanProgress = Math.min(1, (now - scanStarted) / 3000);
        if (terminal.scanProgress >= 1) {
          terminal.scanning = false;
          setStatus('Field sweep complete. One agent. Every app. Any task.');
        }
      }
      if (terminal.intro && now - terminal.startedAt > 3200) terminal.intro = false;
    }
    frame = requestAnimationFrame(draw);
  }

  /** Updates the live terminal status and accessible announcement.
 * @param message string status content for the terminal and assistive technology
 * @returns void
 */
  function setStatus(message: string): void {
    terminal.status = message.toUpperCase();
  }

  /** Opens the requested terminal window and prepares its initial focus.
 * @param dialog Exclude<DialogId, null> dialog to display
 * @returns void
 */
  function openDialog(dialog: Exclude<DialogId, null>): void {
    terminal.dialog = dialog;
    terminal.page = 0;
    terminal.focus = 'close';
    terminal.story = null;
    if (dialog === 'story') terminal.story = modes[terminal.mode].story;
    if (dialog === 'free') terminal.story = { title: freePlan.title, tag: 'FREE PLAN / LIMITED-TIME PROMO', body: freePlan.body };
    setStatus(`${dialog} opened. Escape returns to the terminal.`);
  }

  /** Closes the active dialog and returns focus to the selected product control.
 * @returns void updated terminal focus
 */
  function closeDialog(): void {
    terminal.dialog = null;
    terminal.story = null;
    terminal.focus = terminal.mode;
    setStatus('Returned to the terminal.');
  }

  /** Selects one of the three product worlds and updates the route fragment.
 * @param mode ModeId product world to display
 * @returns void
 */
  function selectMode(mode: ModeId): void {
    terminal.mode = mode;
    terminal.focus = mode;
    terminal.dialog = null;
    terminal.story = null;
    history.replaceState(null, '', `#${modes[mode].slug}`);
    setStatus(`${modes[mode].name} ${modes[mode].field}`);
  }

  /** Switches the phosphor palette without changing terminal layout.
 * @param id PaletteId palette identifier to activate
 * @returns void
 */
  function selectColor(id: PaletteId): void {
    const selected = phosphors.find((item) => item.id === id);
    if (!selected) return;
    terminal.palette = selected;
    setStatus(`${selected.label} phosphor selected.`);
  }

  /** Toggles a quiet oscillator pair used as the terminal's ambient audio.
 * @returns Promise<void> playback state update
 */
  async function toggleSound(): Promise<void> {
    if (terminal.sound) {
      audioGain?.gain.setTargetAtTime(0, audioContext?.currentTime ?? 0, 0.08);
      audioOscillator?.stop();
      audioOscillator = null;
      audioGain = null;
      terminal.sound = false;
      setStatus('Ambient audio off.');
      return;
    }
    audioContext ??= new AudioContext();
    await audioContext.resume();
    audioOscillator = audioContext.createOscillator();
    audioGain = audioContext.createGain();
    audioOscillator.type = 'sine';
    audioOscillator.frequency.value = 54;
    audioGain.gain.value = 0.008;
    audioOscillator.connect(audioGain).connect(audioContext.destination);
    audioOscillator.start();
    terminal.sound = true;
    setStatus('Ambient audio on.');
  }

  /** Emits an original short chiptune from the secret signal control.
 * @returns Promise<void> scheduled audio playback
 */
  async function playSecretSignal(): Promise<void> {
    const context = audioContext ?? new AudioContext();
    audioContext = context;
    await context.resume();
    const notes = [392, 494, 587, 784, 659, 587, 494, 392];
    const startsAt = context.currentTime + 0.04;
    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      const noteStart = startsAt + index * 0.14;
      oscillator.type = 'square';
      oscillator.frequency.setValueAtTime(frequency, noteStart);
      envelope.gain.setValueAtTime(0.0001, noteStart);
      envelope.gain.exponentialRampToValueAtTime(0.035, noteStart + 0.01);
      envelope.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.12);
      oscillator.connect(envelope).connect(context.destination);
      oscillator.start(noteStart);
      oscillator.stop(noteStart + 0.13);
    });
    setStatus('A short 8-bit signal is playing.');
  }

  /** Performs a terminal command using the reference page's command vocabulary.
 * @param raw string unparsed user command
 * @returns void
 */
  function runCommand(raw: string): void {
    const [word = '', argument = ''] = raw.trim().toUpperCase().split(/\s+/);
    if (!word) return;
    commandHistory.push(raw.trim());
    historyIndex = commandHistory.length;
    terminal.command = '';
    const commands: Record<string, () => void> = {
      CLOUD: () => selectMode('cloud'), ANYWHERE: () => selectMode('cloud'), '1': () => selectMode('cloud'),
      TEAM: () => selectMode('team'), TOGETHER: () => selectMode('team'), CONNECT: () => selectMode('team'), '2': () => selectMode('team'),
      APPS: () => selectMode('apps'), BUILD: () => selectMode('apps'), RUN: () => selectMode('apps'), DEPLOY: () => selectMode('apps'), '3': () => selectMode('apps'),
      CASES: () => openDialog('examples'), EXAMPLES: () => openDialog('examples'), READ: () => openDialog('examples'),
      SAVED: () => openDialog('saved'), ABOUT: () => openDialog('overview'), ARDOR: () => openDialog('overview'), OVERVIEW: () => openDialog('overview'),
      HELP: () => openDialog('help'), '?': () => openDialog('help'), FREE: () => openDialog('free'), ASTRA: () => openDialog('free'), GPT: () => openDialog('free'), '4': () => openDialog('free'),
      CONFIG: () => openDialog('config'), DISPLAY: () => openDialog('config'), '5': () => openDialog('config'),
      STORY: () => openDialog('story'), USP: () => openDialog('story'), INTRO: replayIntro, BOOT: replayIntro,
      SECRET: () => openDialog('secret'), RICKROLL: () => openDialog('secret'), SCAN: startScan,
      RESET: () => { sceneRotation = 0; terminal.cameraDistance = 9; setStatus('View reset. Shift + arrows rotates the image.'); },
      CLEAR: () => setStatus('Start with one task. Grow into a workspace.'),
      ASCII: () => { terminal.mosaic = false; setStatus('ASCII character raster on.'); },
      MOSAIC: () => { terminal.mosaic = true; setStatus('Character block raster on.'); },
      SOUND: () => { void toggleSound(); }, MUTE: () => { void toggleSound(); }
    };
    if (word === 'COLOR') {
      const color = phosphors.find((item) => item.id === argument.toLowerCase());
      color ? selectColor(color.id) : openDialog('colors');
    } else if (['START', 'PRICING', 'DOWNLOAD'].includes(word)) {
      openExternal(word === 'START' ? 'https://console.ardor.cloud/' : `https://ardor.cloud/${word.toLowerCase()}`);
    } else {
      const command = commands[word];
      if (command) command();
      else setStatus(`Unknown command: ${word.slice(0, 18)}. Type HELP.`);
    }
  }

  /** Opens a supported Ardor destination in a separate browser tab.
 * @param url string approved external destination
 * @returns void
 */
  function openExternal(url: string): void {
    window.open(url, '_blank', 'noopener,noreferrer');
    setStatus('Ardor opened in a new tab.');
  }

  /** Starts the animated 3D field sweep and its visible progress indicator.
 * @returns void reset progress and status
 */
  function startScan(): void {
    scanStarted = performance.now();
    terminal.scanning = true;
    terminal.scanProgress = 0;
    setStatus('Sweeping the visual field. Explore ideas with CASES.');
  }

  /** Replays the abstract signal introduction and enables its keyboard skip.
 * @returns void reset introduction state
 */
  function replayIntro(): void {
    terminal.dialog = null;
    terminal.intro = true;
    terminal.startedAt = performance.now();
    setStatus('Signal genesis. Enter or Escape skips the introduction.');
  }

  /** Adds the currently selected example to durable browser-local storage.
 * @returns void persist the selected idea
 */
  function saveExample(): void {
    const entry = examples.find((example) => example.id === selectedExampleId);
    if (!entry) {
      setStatus('Open an idea before saving it.');
      return;
    }
    if (saved.includes(entry.id)) {
      setStatus('This idea is already saved. Type SAVED to find it.');
      return;
    }
    saved = [...saved, entry.id];
    terminal.saved = saved;
    localStorage.setItem('ardor-ideas-v1', JSON.stringify(saved));
    setStatus('Idea saved on this device. Type SAVED to find it.');
  }

  /** Applies the action associated with a mouse or keyboard terminal control.
 * @param id string action identifier from the rendered terminal control
 * @returns void
 */
  function activate(id: string): void {
    if (id in modes) {
      selectMode(id as ModeId);
      return;
    }
    if (id.startsWith('color-')) {
      selectColor(id.slice(6) as PaletteId);
      return;
    }
    if (id.startsWith('example-')) {
      const entry = examples.find((item) => item.id === id.slice(8));
      if (entry) {
        selectedExampleId = entry.id;
        terminal.story = { title: entry.title, tag: entry.category, body: `${entry.teaser}\n\nTRY ASKING ARDOR\n> ${entry.prompt}` };
        terminal.dialog = 'story';
        terminal.focus = 'close';
      }
      return;
    }
    const actions: Record<string, () => void> = {
      home: () => openExternal('https://ardor.cloud/'), free: () => openDialog('free'), config: () => openDialog('config'),
      story: () => openDialog('story'), help: () => openDialog('help'), color: () => openDialog('colors'), secret: () => openDialog('secret'),
      examples: () => openDialog('examples'), overview: () => openDialog('overview'), start: () => openExternal('https://console.ardor.cloud/'),
      send: () => commandInput.value.trim() ? runCommand(commandInput.value) : commandInput.focus(), close: closeDialog, 'close-return': closeDialog,
      'page-next': () => {
        const count = terminal.dialog === 'saved' ? examples.filter((example) => saved.includes(example.id)).length : examples.length;
        terminal.page = (terminal.page + 1) % Math.max(1, Math.ceil(count / 4));
        setStatus(`Ideas page ${terminal.page + 1}.`);
      },
      'save-example': saveExample, 'secret-play': () => { void playSecretSignal(); },
      'gain-down': () => { terminal.gain = Math.max(0.4, Number((terminal.gain - 0.1).toFixed(1))); setStatus(`Phosphor gain ${Math.round(terminal.gain * 100)}%.`); },
      'gain-up': () => { terminal.gain = Math.min(1.8, Number((terminal.gain + 0.1).toFixed(1))); setStatus(`Phosphor gain ${Math.round(terminal.gain * 100)}%.`); },
      'zoom-out': () => { terminal.cameraDistance = Math.min(14, terminal.cameraDistance + 0.6); },
      'zoom-in': () => { terminal.cameraDistance = Math.max(5, terminal.cameraDistance - 0.6); },
      raster: () => { terminal.mosaic = !terminal.mosaic; setStatus(`Raster: ${terminal.mosaic ? 'character blocks' : 'ASCII characters'}.`); },
      orbit: () => { terminal.autoRotate = !terminal.autoRotate; setStatus(`Automatic Y rotation ${terminal.autoRotate ? 'on' : 'off'}.`); },
      crt: () => { terminal.crt = !terminal.crt; setStatus(`Scanlines ${terminal.crt ? 'on' : 'off'}.`); },
      source: () => openExternal('https://ardor.cloud/'),
      'close-color': closeDialog
    };
    actions[id]?.();
  }

  /** Handles keyboard commands, dialog navigation, and terminal focus movement.
 * @param event KeyboardEvent browser keyboard event
 * @returns void
 */
  function handleKeyDown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    if (target === commandInput) {
      if (event.key === 'Enter') { event.preventDefault(); runCommand(commandInput.value); commandInput.value = ''; }
      if (event.key === 'ArrowUp') { event.preventDefault(); historyIndex = Math.max(0, historyIndex - 1); commandInput.value = commandHistory[historyIndex] ?? ''; }
      if (event.key === 'ArrowDown') { event.preventDefault(); historyIndex = Math.min(commandHistory.length, historyIndex + 1); commandInput.value = commandHistory[historyIndex] ?? ''; }
      if (event.key === 'Escape') { commandInput.blur(); screen.focus(); }
      return;
    }
    if (target.closest('.terminal-accessibility') && event.key !== 'Escape') return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (terminal.intro && ['Enter', ' ', 'Escape'].includes(event.key)) { terminal.intro = false; event.preventDefault(); return; }
    if (event.key === 'Escape') { if (terminal.dialog) closeDialog(); else terminal.focus = terminal.mode; event.preventDefault(); return; }
    if (event.key.startsWith('Arrow') && !event.shiftKey) {
      const direction = event.key === 'ArrowUp' || event.key === 'ArrowLeft' || event.shiftKey ? -1 : 1;
      const controls = terminal.controls;
      const index = controls.findIndex((item) => item.id === terminal.focus);
      if (controls.length) terminal.focus = controls[(index + direction + controls.length) % controls.length].id;
      event.preventDefault();
      return;
    }
    if (event.shiftKey && event.key.startsWith('Arrow')) {
      if (event.key === 'ArrowLeft') sceneRotation += 0.16;
      if (event.key === 'ArrowRight') sceneRotation -= 0.16;
      if (event.key === 'ArrowUp') sceneRotation = Math.max(-0.9, sceneRotation - 0.08);
      if (event.key === 'ArrowDown') sceneRotation = Math.min(0.9, sceneRotation + 0.08);
      event.preventDefault();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') { activate(terminal.focus || terminal.mode); event.preventDefault(); return; }
    if (event.key === 'Home') terminal.focus = terminal.controls[0]?.id ?? terminal.mode;
    if (event.key === 'End') terminal.focus = terminal.controls.at(-1)?.id ?? terminal.mode;
    if (terminal.dialog === 'colors' && /^[1-8]$/.test(event.key)) { selectColor(phosphors[Number(event.key) - 1].id); return; }
    if ((event.key === 'PageDown' || event.key === 'PageUp') && terminal.dialog === 'examples') {
      terminal.page = (terminal.page + (event.key === 'PageDown' ? 1 : -1) + Math.ceil(examples.length / 4)) % Math.ceil(examples.length / 4);
      event.preventDefault();
      return;
    }
    const key = event.key.toLowerCase();
    const hotkeys: Record<string, () => void> = {
      '1': () => selectMode('cloud'), '2': () => selectMode('team'), '3': () => selectMode('apps'),
      '4': () => openDialog('free'), '5': () => openDialog('config'), '?': () => openDialog('help'), f1: () => openDialog('help'),
      c: () => openDialog('colors'), u: () => openDialog('story'), e: () => openDialog('examples'),
      a: () => openDialog('overview'), g: () => openExternal('https://console.ardor.cloud/'),
      k: () => openDialog('secret'), p: () => { if (terminal.dialog === 'secret') void playSecretSignal(); }, m: () => { void toggleSound(); }, t: () => { terminal.mosaic = !terminal.mosaic; },
      b: replayIntro, s: startScan, r: () => { sceneRotation = 0; terminal.cameraDistance = 9; },
      '+': () => { terminal.cameraDistance = Math.max(5, terminal.cameraDistance - 0.6); },
      '-': () => { terminal.cameraDistance = Math.min(14, terminal.cameraDistance + 0.6); },
      '/': () => commandInput.focus()
    };
    if (terminal.dialog && !['config', 'secret'].includes(terminal.dialog)) return;
    hotkeys[key]?.();
  }

  /** Begins pointer tracking over an interactive terminal cell or the 3D scene.
 * @param event PointerEvent pointer-down event
 * @returns void
 */
  function handlePointerDown(event: PointerEvent): void {
    screen.setPointerCapture(event.pointerId);
    pointerX = event.clientX;
    dragActive = false;
  }

  /** Activates terminal controls or rotates the world from a pointer gesture.
 * @param event PointerEvent pointer-up event
 * @returns void
 */
  function handlePointerUp(event: PointerEvent): void {
    if (dragActive) { dragActive = false; return; }
    const bounds = screen.getBoundingClientRect();
    const x = Math.floor((event.clientX - bounds.left) / bounds.width * terminal.cols);
    const y = Math.floor((event.clientY - bounds.top) / bounds.height * terminal.rows);
    const control = [...terminal.controls].reverse().find((item) => x >= item.x && x < item.x + item.width && y === item.y);
    if (control) { terminal.focus = control.id; activate(control.id); return; }
    const mobile = terminal.cols < 60;
    const commandRow = mobile ? 47 : 42;
    if (y === commandRow || terminal.dialog === null && y === commandRow - 1) commandInput.focus();
    else screen.focus();
  }

  /** Tracks hover state and turns drag motion into a bounded camera orbit.
 * @param event PointerEvent pointer movement or drag event
 * @returns void
 */
  function handlePointerMove(event: PointerEvent): void {
    const bounds = screen.getBoundingClientRect();
    const x = Math.floor((event.clientX - bounds.left) / bounds.width * terminal.cols);
    const y = Math.floor((event.clientY - bounds.top) / bounds.height * terminal.rows);
    const control = [...terminal.controls].reverse().find((item) => x >= item.x && x < item.x + item.width && y === item.y);
    terminal.hover = control?.id ?? '';
    if (event.buttons && screen.hasPointerCapture(event.pointerId)) {
      const delta = event.clientX - pointerX;
      if (Math.abs(delta) > 2) dragActive = true;
      if (dragActive) sceneRotation = Math.max(-0.9, Math.min(0.9, sceneRotation - delta * 0.008));
      pointerX = event.clientX;
    }
  }

  /** Zooms the 3D field while preserving the page's fixed terminal layout.
 * @param event WheelEvent scroll-wheel event
 * @returns void
 */
  function handleWheel(event: WheelEvent): void {
    terminal.cameraDistance = Math.max(5, Math.min(14, terminal.cameraDistance + Math.sign(event.deltaY) * 0.65));
  }

  onMount(() => {
    terminal.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    terminal.autoRotate = !terminal.reducedMotion;
    terminal.intro = !terminal.reducedMotion;
    terminal.startedAt = performance.now();
    try {
      const stored: unknown = JSON.parse(localStorage.getItem('ardor-ideas-v1') ?? '[]');
      saved = Array.isArray(stored)
        ? [...new Set(stored.filter((id): id is string => typeof id === 'string' && examples.some((example) => example.id === id)))]
        : [];
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      localStorage.removeItem('ardor-ideas-v1');
      saved = [];
    }
    terminal.saved = saved;
    const initialMode = (Object.keys(modes) as ModeId[]).find((mode) => window.location.hash === `#${modes[mode].slug}`);
    if (initialMode) {
      terminal.mode = initialMode;
      terminal.focus = initialMode;
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(screen);
    window.addEventListener('resize', resize);
    window.addEventListener('keydown', handleKeyDown);
    frame = requestAnimationFrame(draw);
    rendererTimer = window.setTimeout(() => rendererReady = true, 300);
    void document.fonts.load('18px VT323');
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', handleKeyDown);
      cancelAnimationFrame(frame);
      clearTimeout(rendererTimer);
      audioOscillator?.stop();
      void audioContext?.close();
    };
  });
</script>

<svelte:head>
  <title>Ardor Retro Computer — Explore Ardor on a Phosphor CRT</title>
  <meta name="description" content="Explore Ardor on a 1980s phosphor terminal: animated ASCII worlds, eight CRT colors and a live command line." />
</svelte:head>

<main class="terminal-shell" aria-label="Ardor phosphor terminal">
  <div class="terminal-screen">
    <div class="world-renderer" style={worldStyle} aria-hidden="true">
      {#if rendererReady}
        <Canvas {createRenderer} dpr={[0.7, 1.25]} camera={{ position: [0, 0, terminal.cameraDistance], fov: 35 }}>
          <WorldScene mode={terminal.mode} rotation={sceneRotation} mobile={terminal.cols < 60} autoRotate={terminal.autoRotate} reducedMotion={terminal.reducedMotion} onFrame={captureFrame} />
        </Canvas>
      {/if}
    </div>
    <canvas bind:this={screen} class="terminal-raster" tabindex="0" aria-label="Ardor character terminal. Arrow keys select controls; Enter opens them. Keys 1, 2 and 3 explore cloud work, private team collaboration and real serverless apps. C changes color. U opens the current story. K opens a secret ASCII signal. Shift with arrow keys rotates the 3D image. Press question mark for shortcuts." onpointermove={handlePointerMove} onpointerup={handlePointerUp} onpointerdown={handlePointerDown} onwheel={handleWheel}></canvas>
    <input bind:this={commandInput} class="command-input" aria-label="Terminal command. Press Enter to send." autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="64" oninput={(event) => terminal.command = event.currentTarget.value} />
    <nav class="terminal-accessibility" aria-label="Terminal controls">
      {#each accessibleControls as control (control.id)}
        <button
          type="button"
          aria-pressed={['cloud', 'team', 'apps'].includes(control.id) ? control.id === terminal.mode : undefined}
          onclick={() => activate(control.id)}
        >{control.label}</button>
      {/each}
    </nav>
    <div class="visually-hidden" role="status" aria-live="polite">{terminal.status}</div>
  </div>
</main>
