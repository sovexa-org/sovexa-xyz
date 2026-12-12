import type { ModeId } from "../content.svelte";

/** Select the ASCII control-flow graph for each terminal mode. */
export type GraphVariant = "entry" | "branch" | "loop";

export const WORLD_GRAPHS: Record<ModeId, GraphVariant> = {
  cloud: "entry",
  team: "branch",
  apps: "loop",
};
