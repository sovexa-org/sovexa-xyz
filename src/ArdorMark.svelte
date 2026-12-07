<script lang="ts">
  interface Props {
    x: number;
    y: number;
  }

  let { x, y }: Props = $props();

  const bitmap = [
    "    ██    ",
    " ██▄██▄██ ",
    "  ▀████▀  ",
    "███ ▄▄ ███",
    "  ▄████▄  ",
    " ██▀██▀██ ",
    "    ██    ",
  ];
</script>

<div
  class="terminal-mark"
  style={`grid-column:${x + 1}/span 10;grid-row:${y + 1}/span 7`}
  aria-hidden="true"
>
  {#each bitmap as row, rowIndex (`mark-${rowIndex}`)}
    {#each [...row] as glyph, columnIndex (`mark-${rowIndex}-${columnIndex}`)}
      <span style={`grid-column:${columnIndex + 1};grid-row:${rowIndex + 1}`}>
        {glyph}
      </span>
    {/each}
  {/each}
</div>
