# /walk/ reference gap analysis (2026-12-13)

Scope: the first-person rainy-night Tokyo lane in `src/walk/`, judged against `src/walk/QUALITY.md`,
the reference `github.com/norio/tokyo-platform` (read at commit `77e10db`, local read-only clone at
`/home/user/norio/tokyo-platform`), and published real-time rain and wet-surface work.
Our state comes from v37-mid.png, v37-poles.png, v37-wall.png, people-close-commuter.png and
people-mid.png in the scratchpad, plus the source headers in `src/walk/*.ts`.

## 0. Read this first: what tokyo-platform is

- It is **not a rainy night scene.** It shows "Kōenji Station at sunset in 2026 or in the summer of
  2126" (README). There is no rain system, no people, no neon and no dynamic point or spot lights.
  The only "night" is a scripted eclipse transition, done as a grade in `materials.ts` (`eclipseLight`)
  and `optics.ts`. The water is the 2126 flooded track and platform puddles, with footstep ripples.
- The live demo (https://norio.github.io/tokyo-platform/) needs `EXT_texture_compression_bptc` and
  `_rgtc` (`src/ktx.ts`, `checkTextureSupport`), so it won't start under SwiftShader. I could not
  screenshot it here, and the README links no screenshots or videos. `scripts/capture.mjs` records
  `previews/eclipse.mp4`, `century.mp4` and `koenji.jpg`, but those are gitignored and not published.
  Everything below about the reference comes from reading its source.
- So the reference is a benchmark for **craft**: lighting discipline, light transport, surface
  detail, the film pipeline, water optics and performance. Rain, neon and people need the other
  references in section 2.

## 1. tokyo-platform: the techniques behind the look

| Area | What it does (file) | Essential or incidental |
|---|---|---|
| Light sources | Exactly one `DirectionalLight` (sun, HDR colour 15.8/9.18/4.77) with an 8192x4096 PCF shadow map. The map is rendered **once** (`shadowMap.autoUpdate=false`), then its colour attachment is freed (`illumination.ts`). No point, spot or area lights anywhere (grep shows 0). | **Essential:** one coherent key light. The scene doesn't pile up fill lights. |
| Indirect light | Offline GPU path tracer (`scripts/bake.ts`, three-mesh-bvh, 384 rays) bakes a **6-lobe ambient-cube volume** at 0.5 m pitch (32x12x224 cells, `daylight.bin`, half-float 3D texture). Emissive surfaces count as sources. Sampled in `materials.ts` `diffuseRadiance()` with a 0.185 m normal offset, and it **replaces** `iblIrradiance`. | **Essential:** all fill light is bounce from the real geometry. Nothing is flat-lit. |
| Specular environment | A `CubeCamera` captures the lit station itself (384 px) at eye height, then PMREM. `environmentIntensity=.88`. | **Essential:** reflections show the local scene, not the sky. |
| Post | One hand-written film pass (`optics.ts` `cameraFilm`): MSAA 4x into an R11G11B10 HDR target with a float depth texture. Motion blur reprojected from depth. Full-res 18-tap horizon AO fused in (`contact()`). 5-level bloom with threshold ~0.69, added at **weight 0.105**. Half-res shadow-map-marched god rays (32 steps). Barrel distortion, CA, vignette `1-.204*r2`, a filmic `shoulder()`, **saturation 0.868** (a desaturation), blue lift in the shadows, grain 0.025. Exposure 1.08. | Essential: restraint. Bloom and saturation sit *below* neutral, and highlights roll off instead of clipping. Incidental: the exact curve constants. |
| Water / wet | `water.ts` `shallows`: a deferred pass over the pre-water HDR frame. Analytic plane hit per water level. Slope from 3 octaves of a baked wave texture, **damped with distance** (`1-.83*smoothstep(6,25,range)`). Rain-drop rings from the canopy plus **ripples from the walker's footsteps** (`ripples.ts`). Fresnel `.024+.957*(1-cos)^4.7`. Shallow film darkens the slab by `(.53,.59,.61)` and blends to the reflection at `.25+.95*F`. Reflection is SSR (40 steps, binary refine, edge fade, PMREM fallback) or planar, toggled with F. Planar targets are 0.75x / 0.54x and **scissored** to the projected puddle bounds (`reflectionBounds.ts`). Puddle mask from a CPU-readable shape index (`waterline.ts`), so the shader and footstep audio agree. A sun glint of `pow(spec,1860)` sits on top. | **Essential:** puddles are bounded shapes with frayed margins; reflection is sharp near, calm far; the water reacts to you. Incidental: SSR vs planar. |
| Materials | Poly Haven CC0 scans (asphalt, concrete, worn concrete, corrugated iron, ballast, rust, moss) as **BC7/BC5 KTX2** with roughness packed in alpha (`scripts/textures.py`, `ktx.ts`). Procedural paving tiles with `fwidth`-filtered grout and bevel normals (`pavingDetail`). World-space triplanar grime, pitting and base grime on all untextured metal (`agedMetal`). Canvas scuff map at 2048 px (`surface.ts`). UVs in metres, so surfaces are continuous across meshes. | **Essential:** every surface has two to three scales of detail, and wear follows world position. Incidental: BC7. |
| Density / batching | More than 1M vertices of painted station merged into one draw per material bucket, with roughness and metalness carried in UVs (`batch.ts`). Index-sorted strips are culled per camera (`visibility.ts`). | Essential: density at every scale, at low draw-call cost. |
| Signage | Canvas-drawn signs with correct multi-script typography and a **baked top/bottom shading gradient** (`stationSigns.ts`, `stationArt.ts`). An `enamel` finish ages at half rate. Signs carry emission into the GI bake. | Essential: signs sit *in* the light, shaded and aged. |
| Atmosphere | `FogExp2` 0.0076, sun-coloured. Dust motes are lit only where the shadow map says sunlit (`dust.ts`). Phase-weighted shafts. | Essential: particles are visible only where light hits them. Our rain should follow the same rule. |
| Camera | FOV adapts to aspect (`68-(aspect-1)*9`, clamped to 52–67). Eye at 1.564 m. Render scale capped at about 3.5 MP and DPR 1.6 (`optics.ts` `resize`). | Essential: a deliberate frame. |
| Audio | Wet footsteps chosen from the puddle mask (`walk.ts` + `waterline.splash`). | Supports the wet read. |

## 2. Other references (principles only)

1. **Sébastien Lagarde, "Water drop" series (Remember Me, Dontnod).**
   https://seblagarde.wordpress.com/2012/12/10/observe-rainy-world/ ,
   https://seblagarde.wordpress.com/2013/03/19/water-drop-3a-physically-based-wet-surfaces/ ,
   https://seblagarde.wordpress.com/2013/04/14/water-drop-3b-physically-based-wet-surfaces/ ;
   summaries at https://www.fxguide.com/?p=42356 (rain) and https://www.fxguide.com/?p=43362 (wet).
   - Wetness depends on **porosity**: brick, concrete and asphalt darken and saturate strongly; metal,
     glass and plastic barely change.
   - A thin film keeps the base normal; deep water flattens to a mirror. Blend normals by water depth.
   - At night, wet ground turns lights into **long highlights stretched toward the viewer**. The stretch
     depends on roughness and view angle.
   - Ripples belong only where water pools, at a density that follows rain intensity.
   - Rain is camera motion blur. Drops are bright because they refract a wide solid angle; you see them
     mostly when they are lit.
   - Rain is drawn as layered screen-space sheets with a depth-soft test, splashes come from a top-down
     depth map, and drops land on the lens.
2. **Natalya Tatarchuk, ATI "ToyShop", SIGGRAPH 2006, "Artist-Directable Real-Time Rain Rendering in
   City Environments".**
   https://advances.realtimerendering.com/s2006/Chapter3-Artist-Directable_Real-Time_Rain_Rendering_in_City_Environments.pdf
   - §3.5.1 "View-dependent streaky reflections" is "one of rain's strongest visual cues". Bright
     reflectors and **dark ones (poles, wires, "colours deepened")** go into a half-res HDR reflection
     buffer, which is **post-blurred in the vertical direction only**. You read a reflection by its
     saturated dominant colour, not its shape.
   - Misty halos around lights; light cones with scrolling noise.
   - **A rain quad inserted inside each lamp's frustum**, faded to the cone, so rain shows up where the
     light is.
   - Water streaming off objects; lightning lightmaps.
3. **Garg & Nayar, "Photorealistic Rendering of Rain Streaks" (SIGGRAPH 2006).**
   https://www.cs.columbia.edu/CAVE/projects/rain_ren/
   - A streak's look depends on the light direction relative to the camera. A drop is a few pixels wide.
     Its brightness barely depends on the background, and it depends strongly on whether a light lies
     behind it.
4. **Bart Wronski, Assassin's Creed IV ("road to next-gen graphics", Digital Dragons 2014).**
   https://bartwronski.com/2014/05/09/digital-dragons-2014-slides/
   - Wet surfaces get an approximated wet material, SSR, procedural rain ripples and GPU rain. Temporal
     AO.
5. **CD Projekt Red, "Cyberpunk 2077: Bringing Light to Night City", GDC 2022.**
   https://www.gamedeveloper.com/marketing/find-out-how-cyberpunk-2077-lit-up-night-city-in-this-gdc-2022-session
   - Night-city lighting is mostly emissive signage plus a few authored lights. Keep the contrast
     between lit pockets and dark.

Shared principle across 1–3: **the ground sells the rain. Streaks are visible only where backlit.
Reflections are vertical, saturated colour smears, and the dark stays dark.** This matches the
QUALITY.md table.

## 3. Gap analysis by category

Ranks: **V1** = biggest visual impact.

### 3.1 Lighting: V1
- **Benchmark:** one coherent key light plus baked bounce only. The 0.5 m irradiance volume comes
  from real geometry, there are no fill lights, and AO only shades. QUALITY target 1: "no area looks
  evenly flat-lit… the dark between them is allowed to stay dark."
- **Ours:** many forward lights (`street.ts`: eight `Point/Spot/RectAreaLight` constructors, several
  inside per-shop loops), a `HemisphereLight` fill (0.16), env intensity 0.16 from the sky cube, and
  a GI bake that QUALITY.md says predates facade detail, shopfronts, signage and the gallery.
  - In v37-mid and people-close, the whole lane has lifted grey-brown mid-tones; every wall sits at
    similar luminance.
  - The gallery window in v37-wall is a uniformly lit grey box.
  - Lamp pools on the pavement clip to near-white sheets (people-close, bottom left).
  - Shadows from the lamps are soft or missing, so objects don't anchor.
- **Gap:**
  1. The darks are not dark: fill, stale bake and bloom all add mid-tone haze.
  2. Light pools clip instead of rolling off.
  3. The gallery is lit flat, not by spots.
- **Fixes:**
  - Rebake `public/walk/light.bin` (`pathbake.ts`, `scripts/bake-walk-light.mjs`) after the current
    geometry lands. Make sure emissive signs and windows count as sources, as tokyo-platform's bake
    does.
  - Drop or near-zero the `HemisphereLight` fill whenever probes are loaded (`street.ts` `fill`,
    `probes.ts` `probeGain`). Let the probes be the only ambient.
  - Lower lamp intensities. The lane spot at 70 (`street.ts:696`) and the shop washes at 25 are what
    clip the ground; aim for pools that peak at about 1.5–2.5 after exposure.
  - Gallery (`street.ts` gallery block, `specimens.ts`): two or three narrow `SpotLight`s (cone ≤ 20°,
    penumbra 0.3) aimed at the plinths. Give the walls and ceiling a dark albedo (≤ 0.15) so they fall
    off, and remove any area or hemisphere wash inside.
  - Turn on a 1024 shadow for each nearest lamp in turn (only one spot casts today) so poles, bikes and
    people cast onto the wet road.

### 3.2 Atmosphere and post: V2
- **Benchmark (`optics.ts`):**
  - Bloom threshold ~0.69, added at about **0.105**.
  - Saturation **0.868**, so the scene sits under neutral and only the lights carry colour.
  - Exposure 1.08, vignette 0.204·r², grain 0.025.
  - God rays only where the shadow map says light is.
- **Ours (`World.svelte:200-206`, `film.ts`):**
  - `BloomEffect` intensity **0.7**, threshold 0.8, radius 0.72, mipmap blur, plus a separate
    `HaloEffect` and `MistEffect`.
  - Film exposure **1.15**, saturation **1.05**.
  - In practice this is roughly 5–7x the reference bloom energy, stacked on halos and mist. Every image
    has a soft milky veil (poles, mid).
  - The sky is a flat purple-maroon, the brightest large area in the frame (poles, mid).
- **Gap:** too much glow and saturation, too little black. Haze is everywhere, not just around
  sources. The sky competes with the lane.
- **Fixes:**
  - `World.svelte`: Bloom intensity 0.7 → about 0.15–0.25, threshold about 1.0 (HDR). Keep
    `mipmapBlur`.
  - `film.ts` defaults / `World.svelte`: saturation → about 0.9, exposure → 1.0–1.05. Keep the blue lift.
  - `lens.ts` `HaloEffect` and `mist.ts`: scale scattering down so the halo is visible only within
    about 1–2 m of each lamp. Cut `mist.ts` ambient scatter (the "dim blue-grey ambient" term), which
    fills the darks. `FogExp2` 0.016 (`World.svelte:63`) is about 2x the reference and will need less
    once mist carries the depth.
  - `sky.ts`: darken the deck toward a deep desaturated blue-grey at the zenith, and keep the warm
    sodium glow only in the lowest 10–15° near the horizon.

### 3.3 Rain: V3
- **Benchmark:** Garg & Nayar; Lagarde (visible when lit); ToyShop (rain quads inside lamp cones);
  QUALITY target 3 ("thin streaks, visible against lights and invisible against dark areas").
  tokyo-platform has no rain, but its `dust.ts` follows the same rule: specks show only where lit.
- **Ours (`rain.ts`):**
  - 9000 streaks (High) in near and deep boxes, shutter 1/28 s, lit by the 8 nearest lights with
    forward scattering, plus an `ambient` uniform.
  - In all five shots the streaks are evenly spread, long and bright **against dark walls and the dark
    sky** (v37-wall, v37-poles, people-mid), so they read as scratches or snow, not rain.
  - Splash crowns aren't readable in the stills.
- **Gap:**
  1. The `ambient` term and the fade floor keep streaks visible against dark backgrounds.
  2. Density is uniform: no pockets of rain lit under the lamps.
  3. Near streaks are still thick and long.
- **Fixes (`rain.ts`):**
  - Set `ambient` to about 0 (or ≤ 5% of current). Scale streak alpha by forward scatter from the lamp
    behind the drop, `pow(max(dot(viewDir, lightDir),0), 8)`, times 1/d² to the lamp.
  - Cut the near-box count roughly in half, and push the near fade to 1.5–3 m (`smoothstep(0.8,2.6)`
    now).
  - Shorten SHUTTER to about 1/50 s for near drops.
  - Add ToyShop-style **cone-bound rain**: for each of the 2–4 brightest spot lamps (lane lamp, shop
    spots), draw a dense extra set of streaks only inside its cone, faded at the cone edge. This is the
    single most recognisable "rain at night" image.
  - The ground has to carry the rest; see 3.4.

### 3.4 Wet surfaces and reflections: V4 (good base, wrong balance)
- **Benchmark:**
  - tokyo-platform `water.ts`: bounded puddles with frayed margins, slope damped with distance,
    fresnel 0.024→0.98, shallow-film slab darkening (0.53–0.61), footstep and drip ripples.
  - Lagarde: porosity-dependent darkening, depth-blended normals.
  - ToyShop: **vertical-only** blur of reflections, saturated colours, dark reflectors kept.
- **Ours (`reflector.ts`, `roadpaint.ts`, `weathering.ts`):**
  - The planar Reflector at 1024 already does roughness mips, vertical stretch, puddle masks, a
    meniscus and ripple grids. Walls get a splash-zone wetness in `weathering.ts`.
  - In the shots, reflections are the strongest part of the image. But lamp reflections become **broad
    white sheets** on the road and pavement (people-close, people-mid, v37-mid), not narrow coloured
    vertical streaks.
  - Neon colour hardly survives in the reflection.
  - Pavements and kerbs read as a matte flat cream plane, not wet concrete.
  - Dark verticals (poles, people) don't print as dark streaks.
- **Gap:**
  1. Highlight energy too wide and too white; this is mostly the 3.1/3.2 exposure and bloom.
  2. The vertical anisotropy is not strong enough relative to the horizontal blur.
  3. The pavement material isn't wet.
- **Fixes:**
  - `reflector.ts`: make the blur strongly anisotropic. Use a horizontal radius about ⅓ of the vertical
    one. Sample the roughness mip only along screen-vertical, for example several taps along v in the
    mirror texture, offset by a power of distance.
  - Clamp the reflected HDR (for example `min(refl, 6.0)`) before the fresnel mix so lamp cores don't
    flood.
  - Pavement and kerb materials (`street.ts`, `clutter.ts`): apply the Lagarde porosity model. Albedo
    ×0.55–0.65 and saturation +10%, roughness → 0.15–0.3 on the top face only. Sample the same
    reflection target or rely on local cube probes, with a thin-film normal (keep the base normal).
  - Add tokyo-platform's distance damping of ripple and normal slope (`1-.83*smoothstep(6,25,d)`)
    if it isn't there yet, so far reflections stay calm while near ones break up.
  - Footstep ripples from the walker and pedestrians in puddles (`ripples.ts` pattern: a 6-slot uniform
    ring buffer of `vec3(x,z,t)`) in `reflector.ts`, with matching splash audio in `sound.ts`.

### 3.5 Materials and detail: V5
- **Benchmark:**
  - Scanned PBR sets with two to three detail scales.
  - Procedural `fwidth`-filtered grout and bevels.
  - World-space triplanar grime on every untextured surface (`agedMetal`, `agedSurface`).
  - Wear driven by position: base grime, run streaks.
- **Ours:** strong geometric density (`facade.ts`, `facadeDetail.ts`, `balconies.ts`, `clutter.ts`,
  `poles.ts`) and `weathering.ts`. Still:
  - The corrugated iron walls in v37-wall and v37-poles are a uniform clean tint with a regular
    procedural pattern and no streaks at the ribs' feet.
  - Shopfront facias and signs are pristine.
  - The gallery interior is untextured white.
  - The big plaster and tile walls look evenly toned at 5–15 m.
- **Gap:** low-frequency variation (large stains, run-off under each sill or AC unit, rust bleeding
  from fixings) is missing on the large surfaces. They read as CG at mid distance.
- **Fixes:**
  - `weathering.ts`: add a large-scale world-space stain field (1–4 m wavelength), vertical run streaks
    anchored under every sill, AC unit and bracket (feed their x-positions from `facade.ts` /
    `facadeDetail.ts` as a 1D texture), and rust bleed on the corrugated iron at laps and the bottom
    edge.
  - Use a real scanned corrugated or rusty set. Poly Haven `corrugated_iron` and `rusty_metal_04` are
    the same CC0 sets the reference uses; fetch them via `scripts/fetch-walk-assets.py`.
  - Gallery (`street.ts`): concrete floor scan, a dark painted wall with a skirting line.

### 3.6 Signage: V6
- **Benchmark:**
  - The reference bakes shading gradients and enamel ageing into canvas signs, and its emission feeds
    the GI.
  - Tokyo photos: layered, mostly hand-made, partly unlit (QUALITY table).
  - ToyShop: flickering signs show the same flicker in their reflections.
- **Ours:** `signs.ts` (light boxes with tube bands, neon with a core, failing tubes) and `signage.ts`
  (plates, stickers, tenant boards) are rich. In the shots:
  - Most big signs are clean, evenly bright, cream or white boxes with red text (喫茶, スナック,
    居酒屋), all at similar luminance, so the sign layer reads uniform.
  - Few are unlit.
- **Gap:** no hierarchy (one or two hero neons against many dim, dirty boxes), and too little grime
  or yellowing.
- **Fixes (`signs.ts`):**
  - Give each sign a brightness from a long-tailed distribution (0.2–1.0), with 20–30% unlit or
    daylight-only.
  - Add a canvas-baked top/bottom grime gradient (as in `stationSigns.ts`) and yellowed acrylic for
    older boxes.
  - Make sure the light-box emission is in the bake (`pathbake.ts`) so walls pick up their colour.

### 3.7 People: V7
- **Benchmark:** tokyo-platform has no people. The benchmark is QUALITY target 5 and real pedestrians:
  gait, weight, silhouette, clothing that reads at 5–15 m.
- **Ours (`pedestrians.ts`):**
  - people-close: the commuter's arms are rigid and held out from the body (a T/A-pose residue), the
    torso is a smooth beige sweater with no coat structure (no collar, lapels or hem; the trench coat
    doesn't read), the legs are dark tubes, and the mask and face are flat.
  - people-mid: a wide stance and a stiff upper body.
- **Gap:** silhouette and pose more than detail.
- **Fixes (`pedestrians.ts`):**
  - The umbrella arm bends at the elbow (about 80–100°) with the hand near the sternum; the free arm
    hangs within about 10 cm of the thigh with ≤ 15° swing.
  - Narrow the stance to roughly hip width.
  - The trench coat needs a knee-length flared hem, a belt line and a collar. Use separate dark-trim
    geometry, wet darkening on the shoulders and hem, and roughness about 0.45 for damp fabric.
  - Add rim light from the shop fronts by making sure people sample the probe volume. They are dynamic,
    so read `probes.ts` per vertex or per object.

### 3.8 Composition: V8
- **Benchmark:**
  - The reference fixes a start pose aimed at a backlit focal point (the sun past the canopy) and
    adapts FOV to aspect (52–67°).
  - QUALITY "start" view.
- **Ours:** a strong one-point perspective down the lane to a bright terminal (good). But:
  - Both foreground sides are equally lit and equally busy, the brightest areas are the sky and the
    near ground pools, and the far shop end is washed to white (v37-mid).
- **Gap:** no luminance hierarchy guiding the eye down the lane.
- **Fixes:**
  - Light one side's foreground less (fix 3.1).
  - Dim the far end (Sovexa shop and the bright convenience store in `junction.ts`) by about 30–40%,
    so it reads as a lit destination rather than a white hole.
  - Darken the sky (3.2).
  - Adopt tokyo-platform's aspect-adaptive FOV (`World.svelte` camera).

### 3.9 Performance (QUALITY target 7)
- **Benchmark (tokyo-platform):**
  - No dynamic lights, so the forward shading cost is flat.
  - One static shadow map rendered once.
  - Batched draws; BC7 textures.
  - Scissored reflection passes at 0.54–0.75x.
  - One fused post pass (AO, motion blur, bloom composite and film in the same shader).
  - Render-pixel cap of about 3.5 MP.
- **Ours:**
  - `postprocessing` composer with RenderPass, Sanitize, **N8AO** (half-res), a MotionBlur pass, a
    Contact+Mist+Halo pass and a Bloom+Film pass: five or more full-screen passes plus N8AO's internals.
  - Planar reflector at 1024 re-rendering the scene.
  - Many forward lights (each adds per-fragment cost in three's forward renderer).
  - 9000 rain plus 1400 splash instances; per-frame nearest-light sorting.
- **Gap and fixes:**
  - Move lamp light into the bake and keep only 4–6 live lights near the camera, chosen by distance
    (`quality.ts` `NearestLights` already exists for rain; reuse it to toggle `light.visible` /
    intensity). This also helps 3.1.
  - Scissor the reflector to the projected road and puddle bounds, as in `reflectionBounds.ts`, and
    render it at 0.5–0.75x of the screen.
  - Merge `contact.ts` into the motion-blur or film pass where possible. Consider dropping N8AO on
    Medium and Low, since `contact.ts` plus probe AO covers the close range.
  - Cap render pixels at about 3.5 MP (tokyo-platform `resize`).

## 4. Top gaps by visual impact (summary)

1. **Mid-tone haze / no true darks:** hemisphere fill, stale GI bake, hot lamps (`street.ts`,
   `probes.ts`, rebake).
2. **Post too glowy and saturated:** bloom about 5–7x the reference weight, saturation 1.05 vs 0.868,
   exposure 1.15 vs 1.08, plus halo, mist and fog (`World.svelte`, `film.ts`, `lens.ts`, `mist.ts`);
   bright purple sky (`sky.ts`).
3. **Rain visible against darkness:** ambient term, uniform density, no lamp-cone rain (`rain.ts`).
4. **Wet reflections are white sheets, not vertical colour streaks;** pavement isn't wet
   (`reflector.ts`, `street.ts`).
5. **Large surfaces lack low-frequency weathering** (runs, stains, rust) and the gallery is flat-lit
   (`weathering.ts`, `street.ts`).
6. **Pedestrian silhouette and pose** (rigid outstretched arms, sweater-like coat) and **uniform sign
   brightness** (`pedestrians.ts`, `signs.ts`).
