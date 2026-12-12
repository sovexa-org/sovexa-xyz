import type { GraphicsCapabilities } from "./gpu/capabilities";
import type { TerminalRuntime } from "./runtime.svelte";
import type { TerminalState } from "./terminal-paint.svelte";

/** The presenter's active canvas and optional Threlte resources. */
interface SceneHook {
  renderer: { domElement: HTMLCanvasElement };
  scene?: unknown;
  camera?: unknown;
  glass?: unknown;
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
