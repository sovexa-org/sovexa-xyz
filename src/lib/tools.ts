/** The lab's tools, as the library panel and the embeds read them.
 *
 * The site used to spend its whole middle on idamcp, which made sense when idamcp
 * was the only shipped tool and stops making sense the moment a second one lands.
 * This file is the single source: the LIBRARY segment draws from it, the examples
 * tab for devs (tooling) reads a case per tool, and the rich Discord v2 embed and
 * the search engines read their JSON-LD from it. Adding a tool is adding an entry.
 */

/** How ready a tool is to be used by someone other than its author. */
export type ToolStatus = "SHIPPED" | "ANNOUNCED" | "IN PROGRESS" | "RESEARCH";

export interface LabTool {
  /** Short id used as a URL slug, catalog row id and command alias. */
  id: string;
  /** Display name in the strip and the card header. */
  name: string;
  /** One sentence the rest of the copy expands on. */
  tagline: string;
  /** Three or four lines that fill the card body, printed verbatim. */
  lines: readonly string[];
  /** The badge printed on the right of the card header. */
  status: ToolStatus;
  /** A terminal-grid label like "IDA PRO" or "LLAMA-3", drawn inside the graph. */
  surface: string;
  /** A GitHub or release URL. Empty string if the tool is not public yet. */
  href: string;
  /** What tier of release this is: the one the badges summarise and the label on
   * the dock stamp. The badge wording comes from the status; the tier is machine-
   * readable so sorting and filters stay honest. */
  tier: "release" | "preview" | "roadmap";
}

/** The shipped tools, newest-first.
 *
 * The lab makes more than one thing. idamcp is the first production release; the
 * modified-weights line is announced because the first checkpoint is ready to post
 * even though the board is not up yet. Both entries hold their own one-liner and
 * their own link, so the library panel and the embeds never say two things about
 * one product.
 */
export const tools: readonly LabTool[] = [
  {
    id: "idamcp",
    name: "IDAMCP",
    tagline: "IDA Pro, behind one MCP code tool.",
    lines: [
      "ONE PY_EXEC CALL REACHES THE WHOLE IDA API.",
      "HEADLESS IDALIB. NO GUI WINDOW OPEN.",
      "TOOLS/LIST STAYS SMALL. THE SURFACE STAYS COMPLETE.",
    ],
    status: "SHIPPED",
    surface: "IDA PRO 9.5 / IDALIB",
    href: "https://github.com/sovexa-org/idamcp",
    tier: "release",
  },
  {
    id: "weights",
    name: "MODIFIED WEIGHTS",
    tagline: "Open-weight models, tuned for reversing.",
    lines: [
      "CHECKPOINTS FINE-TUNED ON DISASSEMBLY, LIFTED C AND BINARY PATCHES.",
      "SHIPPED AS GGUF AND SAFETENSORS WITH A HASH BOARD.",
      "EACH RELEASE CARRIES ITS OWN EVAL AND ITS OWN TRAINING NOTE.",
    ],
    status: "ANNOUNCED",
    surface: "LLAMA / QWEN / GEMMA",
    href: "https://github.com/sovexa-org",
    tier: "preview",
  },
] as const;

/** Right-hand badge text for a status. Capitalisation and spelling are the strings
 * the library panel prints verbatim, so nothing downstream has to re-derive them. */
export function statusBadge(status: ToolStatus): string {
  return status;
}

/** Looks a tool up by id. Named rather than inlined because every consumer wants
 * the "not found" branch - commands, embeds, catalog rows all share the same miss.
 * @param id string tool id to resolve
 * @returns LabTool | undefined the matching tool, if any
 */
export function toolById(id: string): LabTool | undefined {
  return tools.find((entry) => entry.id === id);
}
