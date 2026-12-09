<script lang="ts">
  import { useTask } from "@threlte/core";
  import { untrack } from "svelte";
  import type { PerspectiveCamera } from "three";
  import type { ModeId } from "../content.svelte";

  interface Props {
    worldCamera: PerspectiveCamera;
    mode: ModeId;
    rotation: number;
    distance: number;
    reduced?: boolean;
  }

  let { worldCamera, mode, rotation, distance, reduced = false }: Props = $props();

  // The camera eases toward the requested distance instead of snapping, so a
  // zoom step or a reset glides the same way the reference does. The initial
  // value is read once as the starting point of that easing.
  let eased = untrack(() => distance);

  // The camera holds a fixed vantage and the scene spins beneath it, which is
  // how the reference animates this view. Orbiting the camera instead swings
  // off-centre objects through a wider arc and changes their foreshortening,
  // so the same geometry reads narrower in the character grid.
  const CAMERA = { yaw: 0.3, pitch: 0.22 };

  useTask((delta) => {
    eased = reduced ? distance : eased + (distance - eased) * (1 - Math.exp(-delta * 9));
    const look = mode === "cloud" ? 1.4 : 1.05;
    const yaw = CAMERA.yaw + rotation;
    worldCamera.position.set(
      Math.sin(yaw) * Math.cos(CAMERA.pitch) * eased,
      Math.sin(CAMERA.pitch) * eased + look,
      Math.cos(yaw) * Math.cos(CAMERA.pitch) * eased,
    );
    worldCamera.lookAt(0, look, 0.25);
    worldCamera.updateMatrixWorld();
  });
</script>
