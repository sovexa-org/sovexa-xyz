<script lang="ts">
  import { T, useTask } from "@threlte/core";
  import { untrack } from "svelte";
  import {
    LinearFilter,
    NearestFilter,
    Texture,
    Vector2,
    Vector3,
    Vector4,
    type Texture as TextureType,
  } from "three";
  import type { GlyphMatrix } from "../glyph-matrix";
  import { buildDensityAtlas, CELL_HEIGHT, CELL_WIDTH } from "../glyphs";
  import { COMPOSITE_FRAGMENT_SHADER, GLASS_VERTEX_SHADER } from "../crt-shaders";

  interface Props {
    grid: GlyphMatrix;
    worldTexture: TextureType;
    introTexture: TextureType | null;
    worldRect: { x: number; y: number; w: number; h: number };
    visibility?: number;
    mosaic?: number;
    scan?: number;
    intro?: { x: number; y: number; opacity: number } | null;
  }

  let {
    grid,
    worldTexture,
    introTexture,
    worldRect,
    visibility = 1,
    mosaic = 0,
    scan = 0,
    intro = null,
  }: Props = $props();

  /** Wraps a grid canvas in a sampling texture.
   * @param source GlyphMatrix grid whose canvas is uploaded
   * @returns Texture configured for nearest-neighbour glyph sampling
   */
  function makeGridTexture(source: GlyphMatrix): Texture {
    const texture = new Texture(source.canvas);
    texture.minFilter = LinearFilter;
    texture.magFilter = NearestFilter;
    texture.generateMipmaps = false;
    return texture;
  }

  const density = new Texture(buildDensityAtlas("Terminal, monospace"));
  density.minFilter = LinearFilter;
  density.magFilter = LinearFilter;
  density.generateMipmaps = false;
  density.needsUpdate = true;

  const initial = untrack(() => ({ grid, worldTexture, introTexture }));
  const uniforms = $state({
    uUI: { value: makeGridTexture(initial.grid) },
    uWorld: { value: initial.worldTexture },
    uGlyphs: { value: density },
    uIntroLogo: { value: initial.introTexture },
    uIntro: { value: new Vector3() },
    uGrid: { value: new Vector2(1, 1) },
    uSourceSize: { value: new Vector2(1, 1) },
    uRect: { value: new Vector4() },
    uVisibility: { value: 1 },
    uMosaic: { value: 0 },
    uScan: { value: 0 },
  });

  /** Rebinds every grid-dependent uniform from the current props.
   * @returns void
   */
  export function syncGrid(): void {
    uniforms.uUI.value.dispose();
    uniforms.uUI.value = makeGridTexture(grid);
    uniforms.uGrid.value.set(grid.cols, grid.rows);
    uniforms.uSourceSize.value.set(worldRect.w * CELL_WIDTH, worldRect.h * CELL_HEIGHT);
    uniforms.uRect.value.set(worldRect.x, worldRect.y, worldRect.w, worldRect.h);
  }

  $effect(() => {
    if (uniforms.uUI.value.image !== grid.canvas) {
      uniforms.uUI.value.dispose();
      uniforms.uUI.value = makeGridTexture(grid);
      uniforms.uGrid.value.set(grid.cols, grid.rows);
      uniforms.uSourceSize.value.set(worldRect.w * CELL_WIDTH, worldRect.h * CELL_HEIGHT);
      uniforms.uRect.value.set(worldRect.x, worldRect.y, worldRect.w, worldRect.h);
    }
  });

  $effect(() => {
    uniforms.uWorld.value = worldTexture;
    uniforms.uIntroLogo.value = introTexture;
    uniforms.uIntro.value.set(intro?.x ?? 0, intro?.y ?? 0, intro?.opacity ?? 0);
    uniforms.uVisibility.value = visibility;
    uniforms.uMosaic.value = mosaic;
    uniforms.uScan.value = scan;
    uniforms.uGrid.value.set(grid.cols, grid.rows);
    uniforms.uSourceSize.value.set(worldRect.w * CELL_WIDTH, worldRect.h * CELL_HEIGHT);
    uniforms.uRect.value.set(worldRect.x, worldRect.y, worldRect.w, worldRect.h);
  });

  /** Writes the live numbers into the uniforms every frame.
   * The parent mutates plain runtime state, so reading the raw values here
   * avoids depending on Svelte reactivity for a value that changes at 60fps.
   * @returns void
   */
  export function syncLive(live: {
    visibility: number;
    mosaic: number;
    scan: number;
    intro: { x: number; y: number; opacity: number } | null;
  }): void {
    uniforms.uVisibility.value = live.visibility;
    uniforms.uMosaic.value = live.mosaic;
    uniforms.uScan.value = live.scan;
    uniforms.uIntro.value.set(live.intro?.x ?? 0, live.intro?.y ?? 0, live.intro?.opacity ?? 0);
  }
  let uploadedPaints = -1;

  useTask(() => {
    if (grid.paintCount !== uploadedPaints) {
      uploadedPaints = grid.paintCount;
      uniforms.uUI.value.needsUpdate = true;
    }
  });

  $effect(() => () => {
    uniforms.uUI.value.dispose();
    density.dispose();
  });
</script>

<T.Mesh frustumCulled={false}>
  <T.PlaneGeometry args={[2, 2]} />
  <T.ShaderMaterial
    {uniforms}
    vertexShader={GLASS_VERTEX_SHADER}
    fragmentShader={COMPOSITE_FRAGMENT_SHADER}
    depthTest={false}
    depthWrite={false}
  />
</T.Mesh>
