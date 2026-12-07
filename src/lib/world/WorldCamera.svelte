<script lang="ts">
  import { useTask } from "@threlte/core";
  import type { PerspectiveCamera } from "three";
  import type { ModeId } from "../content.svelte";

  interface Props {
    worldCamera: PerspectiveCamera;
    mode: ModeId;
    auto: boolean;
    reduced: boolean;
    rotation: number;
  }

  let { worldCamera, mode, auto, reduced, rotation }: Props = $props();

  let spin = $state(0);

  const CAMERA = { yaw: 0.3, pitch: 0.22, distance: 13.2 };

  useTask((delta) => {
    if (auto && !reduced) spin += delta * 0.16;
    const look = mode === "cloud" ? 1.4 : 1.05;
    const yaw = CAMERA.yaw + rotation + spin;
    worldCamera.position.set(
      Math.sin(yaw) * Math.cos(CAMERA.pitch) * CAMERA.distance,
      Math.sin(CAMERA.pitch) * CAMERA.distance + look,
      Math.cos(yaw) * Math.cos(CAMERA.pitch) * CAMERA.distance,
    );
    worldCamera.lookAt(0, look, 0.25);
    worldCamera.updateMatrixWorld();
  });
</script>
