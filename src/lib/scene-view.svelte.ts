import type { GlyphMatrix } from "./glyph-matrix.svelte";
import type { GraphicsBackendId } from "./gpu/capabilities";
import type { TerminalState } from "./terminal-paint.svelte";

/** The terminal owns projection and input. Stages only display the finished grid. */
export type Screen = Readonly<Pick<TerminalState,
  "palette" | "lens" | "glow" | "gain" | "crt" | "boot" | "pointerX" | "pointerY" | "crtTime"
>>;

export interface StageProps {
  backend: GraphicsBackendId;
  grid: GlyphMatrix;
  screen: Screen;
  onReady: (canvas: HTMLCanvasElement) => void;
  onBackendReady: (backend: GraphicsBackendId) => void;
  onError: (reason: string) => void;
}
