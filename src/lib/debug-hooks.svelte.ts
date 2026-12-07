import type { TerminalRuntime } from "./runtime.svelte";
import type { TerminalState } from "./terminal-paint.svelte";

/** The live Three.js handles the scene exposes for probing.
 * Structural where the shape is stable, and opaque for the two pass groups:
 * their `.material` is internal to the component, and a probe reads it from
 * the browser where the type is erased anyway. Declared here so this module
 * never imports Three.js itself.
 */
export interface SceneHook {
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
}

/** Published handles, kept reactive so a probe reading through a rune sees
 * the current registration rather than whatever existed at import time.
 */
const hooks = $state<DebugHooks>({});

/** Publishes a debug handle under a known key.
 * @param key keyof DebugHooks slot to populate
 * @param value DebugHooks[K] handle to expose
 * @returns void
 */
export function installDebugHook<K extends keyof DebugHooks>(key: K, value: DebugHooks[K]): void {
  hooks[key] = value;
  globalThis.__ardor = hooks;
}

/** Reads a previously published debug handle.
 * @param key keyof DebugHooks slot to read
 * @returns DebugHooks[K] | undefined the handle when installed
 */
export function readDebugHook<K extends keyof DebugHooks>(key: K): DebugHooks[K] | undefined {
  return hooks[key];
}

/** Clears a published handle when its owner is torn down.
 * @param key keyof DebugHooks slot to clear
 * @returns void
 */
export function clearDebugHook<K extends keyof DebugHooks>(key: K): void {
  delete hooks[key];
}

declare global {
  var __ardor: DebugHooks | undefined;
}
