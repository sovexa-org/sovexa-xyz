/** Loads everything the lab needs before the first frame: Poly Haven models,
 * PBR surface sets and a blue-hour sky. All CC0, fetched by
 * scripts/fetch-walk-assets.py into public/walk/. */
import {
  EquirectangularReflectionMapping,
  LoadingManager,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  type DataTexture,
  type Group,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";

const BASE = "/walk/";

export const MODEL_IDS = [
  "modular_electricity_poles",
  "exterior_aircon_unit",
  "rollershutter_door",
  "metal_trash_can",
  "utility_box_01",
  "water_manhole_cover",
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
  sky: Texture;
  skyHDR: DataTexture;
  /** Baked irradiance probes, or null if the bake has not been run. */
  light: Float32Array | null;
}

/** A surface set with its own repeat. Clones share the decoded image. */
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
  const textures = new TextureLoader(manager);
  const gltf = new GLTFLoader(manager);
  const rgbe = new HDRLoader(manager);

  const texture = async (path: string, color: boolean) => {
    const t = await textures.loadAsync(BASE + path);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = 8;
    if (color) t.colorSpace = SRGBColorSpace;
    return t;
  };

  const modelEntries = MODEL_IDS.map(async (id) => {
    const result = await gltf.loadAsync(`${BASE}models/${id}/model.gltf`);
    return [id, result.scene] as const;
  });
  const surfaceEntries = SURFACE_IDS.map(async (id) => {
    const [map, normalMap, roughnessMap] = await Promise.all([
      texture(`textures/${id}_diff.jpg`, true),
      texture(`textures/${id}_nor.jpg`, false),
      texture(`textures/${id}_rough.jpg`, false),
    ]);
    return [id, { map, normalMap, roughnessMap }] as const;
  });
  const skyPromise = textures.loadAsync(`${BASE}sky/qwantani_dusk_2_puresky_bg.jpg`).then((t) => {
    t.mapping = EquirectangularReflectionMapping;
    t.colorSpace = SRGBColorSpace;
    return t;
  });
  const hdrPromise = rgbe.loadAsync(`${BASE}sky/qwantani_dusk_2_puresky_1k.hdr`).then((t) => {
    t.mapping = EquirectangularReflectionMapping;
    return t;
  });

  // Skipped when baking, so the bake never reads its own stale output.
  const bake = new URLSearchParams(location.search).has("bake");
  const lightPromise = bake
    ? Promise.resolve(null)
    : fetch(`${BASE}light.bin`)
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((b) => (b ? new Float32Array(b) : null))
        .catch(() => null);

  const [models, surfaces, sky, skyHDR, light] = await Promise.all([
    Promise.all(modelEntries),
    Promise.all(surfaceEntries),
    skyPromise,
    hdrPromise,
    lightPromise,
  ]);
  return {
    models: Object.fromEntries(models) as Record<ModelId, Group>,
    surfaces: Object.fromEntries(surfaces) as Record<SurfaceId, Surface>,
    sky,
    skyHDR,
    light,
  };
}
