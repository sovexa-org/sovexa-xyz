import type { CrtScreen } from "./crt-screen";
import type { TerminalRuntime } from "./runtime";
import type { TerminalState } from "./terminal-paint";

/** Handles published for automated probes and for the dev console.
 * Nothing in the render path reads these; they exist so a probe can inspect
 * live state without reaching into module internals.
 */
interface DebugHooks {
  screen?: CrtScreen;
  runtime?: TerminalRuntime;
  state?: TerminalState;
}

const hooks: DebugHooks = {};

/** Publishes a debug handle under a known key.
 * @param key keyof DebugHooks slot to populate
 * @param value CrtScreen | TerminalRuntime | TerminalState handle to expose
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

declare global {
  var __ardor: DebugHooks | undefined;
}

