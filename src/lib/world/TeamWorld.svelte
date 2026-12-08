<script lang="ts">
  import ControlFlow from "./ControlFlow.svelte";

  interface Props {
    reduced: boolean;
  }

  let { reduced }: Props = $props();
</script>

<!-- The same named world the scene always rendered, drawing a control-flow graph
     instead of a cloud composition. The filename, props and mount point are
     unchanged so Scene.svelte keeps its original structure; only the artwork
     differs, which is the part that made the lab read as a different product. -->
<ControlFlow variant="branch" {reduced} />
