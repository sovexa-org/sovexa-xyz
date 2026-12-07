<script lang="ts">
  import { modes, type ModeId } from "./lib/content";
  import type { TerminalRun } from "./lib/terminal-view";

  /** Handles a string-identified terminal action.
   * @param action string terminal action identifier
   * @returns void
   */
  type TerminalActionHandler = (action: string) => void;

  interface Props {
    runs: TerminalRun[];
    toneColors: string[];
    focus: string;
    hover: string;
    mode: ModeId;
    /** Activates one action (id: string action identifier).
     * @param id string action identifier
     * @returns void
     */
    onActivate: TerminalActionHandler;
    /** Updates the focused action (id: string action identifier).
     * @param id string action identifier
     * @returns void
     */
    onActionFocus: TerminalActionHandler;
    /** Updates the hovered action (id: string action identifier).
     * @param id string action identifier
     * @returns void
     */
    onActionHover: TerminalActionHandler;
    /** Clears hover state for the leaving action (id: string action identifier).
     * @param id string action identifier
     * @returns void
     */
    onActionLeave: TerminalActionHandler;
  }

  let {
    runs,
    toneColors,
    focus,
    hover,
    mode,
    onActivate,
    onActionFocus,
    onActionHover,
    onActionLeave,
  }: Props = $props();

  const modeActions = new Set(Object.keys(modes));
</script>

{#each runs as run, index (`${run.action ?? "text"}-${index}`)}
  {#if run.action}
    <button
      type="button"
      class:active={run.selected || focus === run.action || hover === run.action}
      class="terminal-run terminal-action"
      style={`grid-column:${run.x + 1}/span ${run.width};grid-row:${run.y + 1};color:${toneColors[run.tone]}`}
      data-terminal-action={run.action}
      aria-pressed={modeActions.has(run.action) ? run.action === mode : undefined}
      onclick={() => onActivate(run.action ?? "")}
      onfocus={() => onActionFocus(run.action ?? "")}
      onpointerenter={() => onActionHover(run.action ?? "")}
      onpointerleave={() => onActionLeave(run.action ?? "")}
    >
      {run.text}
    </button>
  {:else}
    <span
      class="terminal-run"
      data-tone={run.tone}
      style={`grid-column:${run.x + 1}/span ${run.width};grid-row:${run.y + 1};color:${toneColors[run.tone]}`}
    >
      {run.text}
    </span>
  {/if}
{/each}
