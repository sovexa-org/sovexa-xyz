<script lang="ts">
  import { T, useTask, useThrelte } from "@threlte/core";
  import type { ModeId } from "./lib/content";

  interface Props {
    mode: ModeId;
    onFrame(frame: HTMLCanvasElement): void;
    rotation: number;
    mobile: boolean;
    autoRotate: boolean;
    reducedMotion: boolean;
  }

  let { mode, onFrame, rotation, mobile, autoRotate, reducedMotion }: Props = $props();
  let elapsed = $state(0);
  const { renderer, autoRenderTask } = useThrelte();

  /** Advances the scene and forwards the rendered buffer to the ASCII display.
   * @param delta number elapsed animation-frame time in seconds
   * @returns void
   */
  useTask(
    (delta) => {
      if (autoRotate && !reducedMotion) elapsed += delta;
      onFrame(renderer.domElement);
    },
    { after: autoRenderTask },
  );
</script>

<T.AmbientLight intensity={1.2} />
<T.PointLight position={[0, 2, 5]} intensity={1.8} color={0xffffff} />
<T.Group scale={mobile ? 1.7 : 2.1} rotation={[0, Math.sin(elapsed * 0.12) * 0.07 + rotation, 0]}>
  {#if mode === "cloud"}
    <T.Group position={[0, 0.95 + Math.sin(elapsed * 0.7) * 0.06, 0]}>
      {#each [[-0.66, 0, 0.5], [-0.24, 0.28, 0.68], [0.32, 0.18, 0.62], [0.73, -0.02, 0.43], [0.04, -0.16, 0.67]] as [x, y, radius]}
        <T.Mesh position={[x, y, 0]}>
          <T.SphereGeometry args={[radius, 12, 8]} /><T.MeshBasicMaterial color={0xb0b0b0} />
        </T.Mesh>
      {/each}
    </T.Group>
    <T.Group position={[-1.8, -0.9, 0]} rotation={[-0.08, 0, -0.08]}>
      <T.Mesh position={[0, 0.48, 0]}>
        <T.BoxGeometry args={[1.58, 1.08, 0.12]} /><T.MeshBasicMaterial
          color={0xffffff}
          wireframe
        />
      </T.Mesh>
      <T.Mesh position={[0, 0.48, 0.08]}>
        <T.BoxGeometry args={[1.35, 0.84, 0.02]} /><T.MeshBasicMaterial color={0x6f6f6f} />
      </T.Mesh>
      <T.Mesh position={[0, -0.12, 0.16]}>
        <T.BoxGeometry args={[1.9, 0.14, 1.1]} /><T.MeshBasicMaterial color={0xffffff} wireframe />
      </T.Mesh>
      <T.Mesh position={[0, -0.04, 0.12]}>
        <T.BoxGeometry args={[1.25, 0.035, 0.5]} /><T.MeshBasicMaterial
          color={0xffffff}
          wireframe
        />
      </T.Mesh>
    </T.Group>
    <T.Group position={[1.75, -0.62, 0.12]} rotation={[0, 0, -0.08]}>
      <T.Mesh>
        <T.BoxGeometry args={[0.62, 1.25, 0.12]} /><T.MeshBasicMaterial
          color={0xffffff}
          wireframe
        />
      </T.Mesh>
      <T.Mesh position={[0, 0.02, 0.08]}>
        <T.BoxGeometry args={[0.48, 0.95, 0.02]} /><T.MeshBasicMaterial color={0x787878} />
      </T.Mesh>
      <T.Mesh position={[0, -0.52, 0.09]}>
        <T.SphereGeometry args={[0.035, 8, 6]} /><T.MeshBasicMaterial color={0xffffff} />
      </T.Mesh>
    </T.Group>
    {#each [-0.8, -0.15, 0.5, 1.1] as x, index}
      <T.Mesh position={[x, -0.08 + Math.sin(elapsed * 2 + index) * 0.1, 0.22]}>
        <T.SphereGeometry args={[0.055, 8, 6]} /><T.MeshBasicMaterial color={0xffffff} />
      </T.Mesh>
    {/each}
  {:else if mode === "team"}
    {#each [-1.65, 0, 1.65] as x, index}
      <T.Group position={[x, Math.sin(elapsed * 0.55 + index) * 0.06, 0]}>
        <T.Mesh position={[0, 0.88, 0]}>
          <T.SphereGeometry args={[0.42, 12, 9]} /><T.MeshBasicMaterial
            color={0xffffff}
            wireframe
          />
        </T.Mesh>
        <T.Mesh position={[0, -0.15, 0]}>
          <T.CapsuleGeometry args={[0.46, 0.82, 5, 10]} /><T.MeshBasicMaterial
            color={0xffffff}
            wireframe
          />
        </T.Mesh>
      </T.Group>
    {/each}
    <T.Mesh position={[0, -1.4, 0]}>
      <T.BoxGeometry args={[5.8, 0.08, 0.08]} /><T.MeshBasicMaterial color={0xffffff} />
    </T.Mesh>
  {:else}
    {#each [[-1.7, 0.8], [0, 1.15], [1.7, 0.8], [-0.85, -0.9], [0.85, -0.9]] as [x, y], index}
      <T.Group position={[x, y + Math.sin(elapsed * 0.6 + index) * 0.08, 0]}>
        <T.Mesh>
          <T.BoxGeometry args={[1.25, 0.85, 0.16]} /><T.MeshBasicMaterial
            color={0xffffff}
            wireframe
          />
        </T.Mesh>
        <T.Mesh position={[0, 0.03, 0.1]}>
          <T.BoxGeometry args={[0.72, 0.06, 0.02]} /><T.MeshBasicMaterial color={0xffffff} />
        </T.Mesh>
        <T.Mesh position={[0, -0.12, 0.1]}>
          <T.BoxGeometry args={[0.94, 0.035, 0.02]} /><T.MeshBasicMaterial color={0xffffff} />
        </T.Mesh>
      </T.Group>
    {/each}
  {/if}
</T.Group>
