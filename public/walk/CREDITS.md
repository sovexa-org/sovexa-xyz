# /walk/ asset credits

Every asset here is CC0. All but the people are from [Poly Haven](https://polyhaven.com/license),
fetched and re-encoded by `scripts/fetch-walk-assets.py`. The sky and its environment light are
procedural (`src/walk/sky.ts`), with no image asset.

- Surfaces: [Asphalt 02](https://polyhaven.com/a/asphalt_02), [Japanese Cedar Planks](https://polyhaven.com/a/japanese_cedar_planks),
  [Rectangular Facade Tiles](https://polyhaven.com/a/rectangular_facade_tiles), [Corrugated Iron](https://polyhaven.com/a/corrugated_iron),
  [Grey Plaster 02](https://polyhaven.com/a/grey_plaster_02)
- Models: [Exterior Aircon Unit](https://polyhaven.com/a/exterior_aircon_unit),
  [Rollershutter Door](https://polyhaven.com/a/rollershutter_door), [Rollershutter Window 01](https://polyhaven.com/a/rollershutter_window_01),
  [Metal Trash Can](https://polyhaven.com/a/metal_trash_can), [Utility Box 01](https://polyhaven.com/a/utility_box_01),
  [Plastic Crate 01](https://polyhaven.com/a/plastic_crate_01),
  [Trashbag](https://polyhaven.com/a/trashbag), [Potted Plant 02](https://polyhaven.com/a/potted_plant_02),
  [Potted Plant 04](https://polyhaven.com/a/potted_plant_04), [Fern 02](https://polyhaven.com/a/fern_02),
  [Planter Box 01](https://polyhaven.com/a/planter_box_01), [Planter Box 02](https://polyhaven.com/a/planter_box_02),
  [Planter Pot Clay](https://polyhaven.com/a/planter_pot_clay)

The lane's people are one CC0 model from elsewhere:

- People: [Locomotion Collection: Sam (3D person, animated)](https://www.innerscene.com/tools/library/3d-parts/locomotion-collection-sam-3d-person-animated-dc23800f)
  by Innerscene, adapted from MakeHuman CC0 assets, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
  `models/people/sam.glb` is optimised from the original (21.9 MB): teeth, the held phone and the jog, run
  and sit clips removed; top, trousers, ankle linings and scalp merged into one mesh with a part mask, brows
  and lashes onto one atlas; head and hands simplified, plus a simplified `*_lod1` set on the same skin;
  textures resized to 1024 px or less as WebP; normals, UVs and weights quantized (gltf-transform). It is not
  fetched by `scripts/fetch-walk-assets.py`, which only knows the Poly Haven API.
