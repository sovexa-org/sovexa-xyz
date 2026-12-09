<script lang="ts">
  import { useTask } from "@threlte/core";
  import { untrack } from "svelte";
  import type { PerspectiveCamera } from "three";
  import type { ModeId } from "../content.svelte";
  import {
    cameraPositionFor,
    lookHeightForMode,
    stepEase,
    WORLD_CAMERA_SPEC,
  } from "./stage-math";

  interface Props {
    worldCamera: PerspectiveCamera;
    mode: ModeId;
    rotation: number;
    distance: number;
    reduced?: boolean;
  }

  let { worldCamera, mode, rotation, distance, reduced = false }: Props = $props();

  let eased = untrack(() => distance);

  /** Updates camera vantage while keeping orientation fixed so only the scene group orbits. */
  useTask((delta) => {
    eased = stepEase(eased, distance, 9, delta, reduced);
    const look = lookHeightForMode(mode);
    cameraPositionFor(rotation, eased, look, worldCamera.position);
    worldCamera.lookAt(0, look, WORLD_CAMERA_SPEC.lookAtZ);
    worldCamera.updateMatrixWorld();
  });
</script>
