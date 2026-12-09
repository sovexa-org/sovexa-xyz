import type { GraphicsCapabilities } from "./gpu/capabilities";
import type { TerminalRuntime } from "./runtime.svelte";
import type { TerminalState } from "./terminal-paint.svelte";

/** The live Three.js or fallback canvas handles the scene exposes for probing.
 * Structural where the shape is stable, and opaque for the two pass groups:
 * their `.material` is internal to the component, and a probe reads it from
 * the browser where the type is erased anyway. Declared here so this module
 * never imports Three.js itself.
 */
interface SceneHook {
  renderer: { domElement: HTMLCanvasElement };
  scene: { children: unknown[] };
  worldTarget: { texture: { image: unknown } };
  terminal: { texture: { image: unknown } };
  worldCamera: { position: { x: number; y: number; z: number } };
  quadCamera: unknown;
  composite: () => unknown;
  glass: () => unknown;
}

/** Handles published for automated probes and for the dev console.
 * Nothing in the render path reads these; they exist so a probe can inspect
 * live state without reaching into module internals.
 */
interface DebugHooks {
  screen?: unknown;
  scene?: SceneHook;
  runtime?: TerminalRuntime;
  state?: TerminalState;
  gpu?: GraphicsCapabilities;
}

/** Published handles for automated probes and the dev console.
 * Kept plain so Three.js renderer/scene internals are never wrapped in proxies.
 */
const hooks: DebugHooks = {};

/** Publishes a debug handle under a known key.
 * @param key keyof DebugHooks slot to populate
 * @param value DebugHooks[K] handle to expose
 * @returns void
 */
export function installDebugHook<K extends keyof DebugHooks>(key: K, value: DebugHooks[K]): void {
  hooks[key] = value;
  globalThis.__sovexa = hooks;
}

/** Publishes a uniform scene debug hook for non-Threlte fallback stages.
 * @param canvas HTMLCanvasElement active fallback canvas
 * @returns void
 */
export function installFallbackSceneHook(canvas: HTMLCanvasElement): void {
  installDebugHook("scene", {
    renderer: { domElement: canvas },
    scene: { children: [] },
    worldTarget: { texture: { image: null } },
    terminal: { texture: { image: null } },
    worldCamera: { position: { x: 0, y: 0, z: 0 } },
    quadCamera: null,
    composite: () => null,
    glass: () => null,
  });
}

/** Clears a published handle when its owner is torn down.
 * @param key keyof DebugHooks slot to clear
 * @returns void
 */
export function clearDebugHook<K extends keyof DebugHooks>(key: K): void {
  delete hooks[key];
}

declare global {
  var __sovexa: DebugHooks | undefined;
}
