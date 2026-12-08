<script lang="ts">
  import { useTask } from "@threlte/core";
  import { untrack } from "svelte";
  import type { PerspectiveCamera } from "three";
  import type { ModeId } from "../content.svelte";

  interface Props {
    worldCamera: PerspectiveCamera;
    mode: ModeId;
    auto: boolean;
    reduced: boolean;
    rotation: number;
    distance: number;
  }

  let { worldCamera, mode, auto, reduced, rotation, distance }: Props = $props();

  let spin = $state(0);
  // The camera eases toward the requested distance instead of snapping, so a
  // zoom step or a reset glides the same way the reference does. The initial
  // value is read once as the starting point of that easing.
  let eased = $state(untrack(() => distance));

  const CAMERA = { yaw: 0.3, pitch: 0.22 };

  useTask((delta) => {
    if (auto && !reduced) spin += delta * 0.16;
    eased += (distance - eased) * (1 - Math.exp(-delta * 9));
    const look = mode === "cloud" ? 1.4 : 1.05;
    const yaw = CAMERA.yaw + rotation + spin;
    worldCamera.position.set(
      Math.sin(yaw) * Math.cos(CAMERA.pitch) * eased,
      Math.sin(CAMERA.pitch) * eased + look,
      Math.cos(yaw) * Math.cos(CAMERA.pitch) * eased,
    );
    worldCamera.lookAt(0, look, 0.25);
    worldCamera.updateMatrixWorld();
  });
</script>
