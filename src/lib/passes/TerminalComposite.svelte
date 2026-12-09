<script lang="ts">
  import { T } from "@threlte/core";
  import { onDestroy, untrack } from "svelte";
  import {
    LinearFilter,
    NearestFilter,
    Texture,
    type Texture as TextureType,
  } from "three";
  import type { GlyphMatrix } from "../glyph-matrix.svelte";
  import { buildDensityAtlas, CELL_HEIGHT, CELL_WIDTH } from "../glyphs.svelte";
  import { createCompositeMaterial } from "../crt-shaders.svelte";

  interface Props {
    grid: GlyphMatrix;
    worldTexture: TextureType;
    worldRect: { x: number; y: number; w: number; h: number };
    visibility?: number;
    mosaic?: number;
    scan?: number;
  }

  let {
    grid,
    worldTexture,
    worldRect,
    visibility = 1,
    mosaic = 0,
    scan = 0,
  }: Props = $props();

  /** Wraps a grid canvas in a top-down sampling texture matching TSL `screenUV`.
   * @param source GlyphMatrix grid whose canvas is uploaded
   * @returns Texture configured for nearest-neighbour glyph sampling
   */
  function makeGridTexture(source: GlyphMatrix): Texture {
    const texture = new Texture(source.canvas);
    texture.flipY = false;
    texture.minFilter = LinearFilter;
    texture.magFilter = NearestFilter;
    texture.generateMipmaps = false;
    return texture;
  }

  const density = new Texture(buildDensityAtlas("Terminal, monospace"));
  density.flipY = false;
  density.minFilter = LinearFilter;
  density.magFilter = LinearFilter;
  density.generateMipmaps = false;
  density.needsUpdate = true;

  const initial = untrack(() => ({ grid, worldTexture }));
  const initialGridTexture = makeGridTexture(initial.grid);
  const handle = createCompositeMaterial(initialGridTexture, initial.worldTexture, density);

  $effect(() => {
    const current = handle.uUI.value;
    if (current.image !== grid.canvas) {
      current.dispose();
      handle.uUI.value = makeGridTexture(grid);
    }
  });

  $effect(() => {
    handle.uWorld.value = worldTexture;
    handle.uVisibility.value = visibility;
    handle.uMosaic.value = mosaic;
    handle.uScan.value = scan;
    handle.uGrid.value.set(grid.cols, grid.rows);
    handle.uSourceSize.value.set(worldRect.w * CELL_WIDTH, worldRect.h * CELL_HEIGHT);
    handle.uRect.value.set(worldRect.x, worldRect.y, worldRect.w, worldRect.h);
  });

  /** Re-uploads the character grid whenever the matrix reports a repaint.
   * Reading `paintCount` here is what makes it worth being reactive: Svelte
   * schedules the upload on the same tick as the paint instead of polling.
   */
  $effect(() => {
    void grid.paintCount;
    handle.uUI.value.needsUpdate = true;
  });

  onDestroy(() => {
    handle.uUI.value.dispose();
    density.dispose();
  });
</script>

<T.Mesh frustumCulled={false}>
  <T.PlaneGeometry args={[2, 2]} />
  <T is={handle.material} attach="material" />
</T.Mesh>
