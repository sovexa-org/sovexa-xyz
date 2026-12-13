# /walk/ asset credits

Every asset here is CC0. All but the people are from [Poly Haven](https://polyhaven.com/license),
fetched and re-encoded by `scripts/fetch-walk-assets.py`. The sky and its environment light are
procedural (`src/walk/sky.ts`), with no image asset. So are the street's surface sets (asphalt,
cedar planks, facade tiles, corrugated iron, plaster): `src/walk/surfaces.ts` renders them on the
GPU at load. They replaced Poly Haven scans; their names (`asphalt_02` and so on) are kept only as ids.

The potted plants (the ferns, the rubber plant, aspidistra and pothos pots, the succulents) are grown
in code (`src/walk/plantgen.ts`), leaf textures included, with no model or image asset. They replace
Poly Haven's Potted Plant 02, Potted Plant 04 and Fern 02 scans, in the same places.

The hard-surface props (the air conditioners, roller shutters, bin, utility box, crate, rubbish bag,
planter boxes and clay pot) are generated in code (`src/walk/propgen.ts`), with no model or image asset.
They replace Poly Haven scans of the same names, which kept their sizes and placements.

The lane's people are one CC0 model from elsewhere:

- People: [Locomotion Collection: Sam (3D person, animated)](https://www.innerscene.com/tools/library/3d-parts/locomotion-collection-sam-3d-person-animated-dc23800f)
  by Innerscene, adapted from MakeHuman CC0 assets, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
  `models/people/sam.glb` is optimised from the original (21.9 MB): teeth, the held phone and the jog, run
  and sit clips removed; top, trousers, ankle linings and scalp merged into one mesh with a part mask, brows
  and lashes onto one atlas; head and hands simplified, plus a simplified `*_lod1` set on the same skin;
  textures resized to 1024 px or less as WebP; normals, UVs and weights quantized (gltf-transform). It is not
  fetched by `scripts/fetch-walk-assets.py`, which only knows the Poly Haven API.
