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

const BASE = "/walk/";

export const MODEL_IDS = [
  "exterior_aircon_unit",
  "rollershutter_door",
  "metal_trash_can",
  "utility_box_01",
  "plastic_crate_01",
  "trashbag",
  "rollershutter_window_01",
  "potted_plant_02",
  "potted_plant_04",
  "fern_02",
  "planter_box_01",
  "planter_box_02",
  "planter_pot_clay",
] as const;
export type ModelId = (typeof MODEL_IDS)[number];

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
  /** Baked irradiance probes, or null if the bake has not been run. */
  light: Uint16Array | null;
}

/** A surface set with its own repeat. Clones share the GPU texture. */
export function tiled(surface: Surface, x: number, y: number): Surface {
  const copy = (t: Texture) => {
    const c = t.clone();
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
  // Empty until World calls generateSurfaces() with its renderer.
  const surfaces = Object.fromEntries(SURFACE_IDS.map((id) => [id, surfaceSet(id)])) as Record<SurfaceId, Surface>;

  // Skipped when baking, so the bake never reads its own stale output.
  const bake = new URLSearchParams(location.search).has("bake");
  const lightPromise = bake
    ? Promise.resolve(null)
    : fetch(`${BASE}light.bin`)
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((b) => (b ? new Uint16Array(b) : null))
        .catch(() => null);

  const [models, light] = await Promise.all([Promise.all(modelEntries), lightPromise]);
  return {
    models: Object.fromEntries(models) as Record<ModelId, Group>,
    surfaces,
    light,
  };
}
