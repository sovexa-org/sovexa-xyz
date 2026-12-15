/** Loads everything the lab needs before the first frame: Poly Haven models,
 * CC0, fetched by scripts/fetch-walk-assets.py into public/walk/. The sky is
 * procedural (sky.ts), and so are the PBR surface sets (surfaces.ts), which
 * World renders on the GPU before it builds the street. */
import {
  LoadingManager,
  Texture,
  type Group,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { surfaceSet } from "./surfaces";
import { propModels, type PropId } from "./propgen";

const BASE = "/walk/";

/** Poly Haven glTF models still shipped. The plants are grown in code
 * (plantgen.ts, called from street.ts) and need no entry here. */
export const MODEL_IDS = [] as const;
/** glTF models, plus the hard-surface props built in code (propgen.ts). */
export type ModelId = (typeof MODEL_IDS)[number] | PropId;

export const SURFACE_IDS = ["asphalt_02", "japanese_cedar_planks", "rectangular_facade_tiles", "corrugated_iron", "grey_plaster_02"] as const;
export type SurfaceId = (typeof SURFACE_IDS)[number];

export interface Surface {
  map: Texture;
  normalMap: Texture;
  roughnessMap: Texture;
}

export interface Assets {
  models: Record<ModelId, Group>;
  surfaces: Record<SurfaceId, Surface>;
}

/** A surface set with its own repeat. Clones share the GPU texture. */
export function tiled(surface: Surface, x: number, y: number): Surface {
  const copy = (t: Texture) => {
    const c = t.clone();
    // Surface generation publishes mean albedo after construction has begun.
    // Tiled copies share the source pixels and their metadata.
    c.userData = t.userData;
    c.repeat.set(x, y);
    c.needsUpdate = true;
    return c;
  };
  return { map: copy(surface.map), normalMap: copy(surface.normalMap), roughnessMap: copy(surface.roughnessMap) };
}

export async function loadAssets(onProgress: (fraction: number) => void): Promise<Assets> {
  const manager = new LoadingManager();
  manager.onProgress = (_url, loaded, total) => onProgress(loaded / total);
  const gltf = new GLTFLoader(manager);

  const modelEntries = MODEL_IDS.map(async (id) => {
    const result = await gltf.loadAsync(`${BASE}models/${id}/model.gltf`);
    return [id, result.scene] as const;
  });
  // Filled on the GPU before the street clones them.
  const surfaces = Object.fromEntries(SURFACE_IDS.map((id) => [id, surfaceSet(id)])) as Record<SurfaceId, Surface>;

  const models = await Promise.all(modelEntries);
  const t0 = performance.now();
  const props = propModels();
  console.info(`walk: props generated in ${(performance.now() - t0).toFixed(0)} ms`);
  return {
    models: { ...(Object.fromEntries(models) as Record<(typeof MODEL_IDS)[number], Group>), ...props },
    surfaces,
  };
}
