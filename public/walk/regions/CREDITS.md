# Regional walks · asset registry

The following files come from [Poly Haven](https://polyhaven.com/). All seven
assets are [CC0 1.0](https://polyhaven.com/license). Attribution is voluntary.
No reference photographs or map tiles are bundled. Each file was checked
against the source file manifest's MD5 at acquisition. The client reads
local files only.

| File stem and source | Creators | Physical repeat | Role and material response |
| --- | --- | --- | --- |
| [brick](https://polyhaven.com/a/brick_wall_001) | Dimitrios Savva, Rob Tuytel | 1.5 × 1.5 m | Exterior masonry, normal amplitude 0.65, roughness map × 0.96 |
| [road](https://polyhaven.com/a/asphalt_02) | Rob Tuytel | 3 × 3 m | Asphalt, normal amplitude 0.48, roughness × 1.02 |
| [stone](https://polyhaven.com/a/concrete_floor_02) | Rob Tuytel | 2 × 2 m estimated | Concrete, stucco and quay paving, normal amplitude 0.48, roughness × 1.48. Diffuse grain also modulates grass. |
| [wood](https://polyhaven.com/a/weathered_brown_planks) | Dimitrios Savva, Rico Cilliers | 2 × 2 m estimated | Timber, normal amplitude 0.48, roughness × 1.04 |
| [sky](https://polyhaven.com/a/overcast_soil_puresky) | Sergej Majboroda, Jarod Guest | Spherical, no physical repeat | Overcast Soil (Pure Sky), 1K RGBE HDR, reflections, ambient illumination and a graded sky dome |
| [day](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | Greg Zaal, Jarod Guest | Spherical | Kloofendal 48d Partly Cloudy (Pure Sky), 1K RGBE HDR, daytime lighting and reflections |
| [dusk](https://polyhaven.com/a/qwantani_sunset_puresky) | Greg Zaal, Jarod Guest | Spherical | Qwantani Sunset (Pure Sky), 1K RGBE HDR, sunset lighting and rotated for the dawn study |

Surface files use the 1K JPG variants. The shader uses linear luminance
from the sRGB Diffuse map to retain locally authored colours, OpenGL tangent
normals from nor_gl, and the linear green channel of Rough. Wetness and
dirt modify the dielectric roughness. Physical repeats marked estimated
are artistic decisions where the provider supplied no scale.

Acquisition used the [public API](https://polyhaven.com/our-api) with an
identifying User-Agent, the info and files manifests for each asset, and
the original download URLs. Regional and architectural sources are listed
alongside the generators under src/walk/regions.
