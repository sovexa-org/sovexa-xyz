# /walk/ quality targets: the shared source of truth

This file is what every change to the dusk lane is judged against. The rule
of thumb: a change is done when the evaluation views look better side by side
than they did before it. A change that only builds is not done.

## References and what they teach

| Reference | The essential quality (not the implementation detail) |
| --- | --- |
| norio/tokyo-platform (Kōenji Station at sunset, 2026 and a flooded 2126). Not a night or rain scene; a benchmark for craft | One key light plus a baked path-traced irradiance volume, with no fill lights, so the darks stay dark. Restrained post: bloom weight about 0.1, saturation below neutral (0.87), exposure about 1.08. Water optics: distance-damped ripples, fresnel, a darkened wet film. Scanned materials, world-space grime, heavy batching. |
| Rain and night rendering: Lagarde "Water drop" (Remember Me), Tatarchuk ToyShop (SIGGRAPH 2006), Garg & Nayar rain streaks, Wronski AC IV, Cyberpunk 2077 GDC 2022 lighting | Rain is visible only where a light is behind it. Wet reflections are stretched vertically into coloured streaks. Porous surfaces darken when wet; sealed ones gloss. A clear brightness hierarchy: a few hot spots, a lot of true black. |
| Night photos of Tokyo backstreets (yokochō, shōtengai side lanes) | Clutter is functional: meters, pipes, AC units, mailboxes, crates, bikes. Signage is layered, mostly hand-made and partly unlit. Wires cut the sky. |
| Rain cinematography | Rain shows only where it is backlit. Streaks are thin and faint; the ground (ripples, mirror-like puddles, reflected neon) sells the rain more than the drops do. |
| Retail at night | A shop window is lit by spots: pools on the product, walls falling off, the glass visible through reflections and droplets. |
| Real pedestrians | Natural gait, weight and silhouette matter more than face detail. Clothing type must read at 5 to 15 m. |

## Quality targets

The default is just after rain. Check the warm cloud edges above the wires,
cool skylight in the puddles and warm lamps at the doors. Turn around to
inspect the tree canopy and passing headlights. Test active rain separately
using the weather control, which remembers the previous selection.

1. **Light:** no area looks evenly flat-lit. Every lit surface has a source you
   can point to, and the GI bake is current with the geometry.
2. **Wet:** the road, the pavements and the tops of horizontal edges read as
   wet. Reflections are sharp near and blurred far, with no flicker or
   feedback artefacts.
3. **Rain:** thin streaks, visible against lights and invisible against dark
   areas, with no large blobs near the camera.
4. **Detail:** within 3 m of the camera there are no untextured or bare
   surfaces. Surface wear follows the materials (rust, efflorescence, stains)
   and never forms a uniform haze.
5. **People:** a natural gait with no sliding feet or popping, and clothing
   that reads correctly.
6. **Coherence:** one palette, one time of day, original content only (no real
   brands, no recreation of an existing game).
7. **Performance:** High tier stays above 60 fps on a mid-range discrete GPU,
   and Low stays usable on integrated graphics. No per-frame allocations in
   tick paths.

## Startup benchmark

Run `npx playwright install chromium` once, then `npm run bench:walk`. Set
`CHROMIUM_PATH` to use a specific local Chromium executable. The benchmark
builds the production site, starts a local preview and opens a fresh browser
profile at 1280×720 on High. It checks the prerendered title and enters the
street with touch controls. It pushes the stick forward for six seconds and reports the 95th
percentile and maximum gap between animation callbacks. These measure main
thread responsiveness, not GPU frame presentation. Browser errors fail the run.

Compare runs on the same GPU, browser and power settings. Record the renderer
printed by the benchmark, and repeat runs before drawing conclusions. LCP
measures the menu. Enter availability measures when the street can be opened.
Blocking time here sums the portion of each main-thread task over 50 ms
from navigation through the task that makes Enter available. It includes
startup work before first paint and is distinct from Lighthouse TBT.

## Evaluation views

### Regional walks

Select a district in the menu or open `/walk/?district=kyoto&sky=Sunset`.
Tokyo's original backstreet stays at `/walk/`. The district catalog in
`regions/catalog.ts` owns each seed, initial light, audio profile and lazy
generator import. The corresponding Markdown files record the references
and which details were inferred. See `public/walk/regions/CREDITS.md` for
the external asset registry.

Build with Vite and run `node scripts/walk-regions.cjs` with a GPU-capable
Playwright Chromium. Set `CHROMIUM_PATH` if needed. This checks the selector,
enters every regional walk, moves and turns via touch, then switches to
overcast and heavy rain. Inspect the three frames per district saved under
`.tmp/walk-regions` or in the directory supplied as the first argument.
Times include menu interaction and warm-cache navigation and should not be
compared with the cold Tokyo startup benchmark.

The new routes use a bounded central promenade, from z = 21 to -36 m and
x = -2 to 2 m. Keep that corridor clear. Scenes target a standing eye height
and share instanced geometry, PBR scans, HDR lighting, AO and procedural rain.
These are visual studies. They do not have Tokyo's baked indirect light,
live pedestrians, interactive terminals or object-level collision maps.

### Tokyo backstreet

The views are `?quality=high&view=x,z,yawDeg,pitchDeg`, rendered with
`node scripts/walk-shots.cjs [names]`. Each view tests specific targets:

| Name | View | Tests |
| --- | --- | --- |
| start | 0.3,4.2,0,4 | First impression, composition, depth |
| mid | 0.5,-10,5,6 | Lane density, gallery from an angle |
| ramen | 1.2,-15.5,30,10 | Shopfront warmth, steam |
| ground | 0.2,-6,-25,-38 | Wet road, puddles, paint, manholes |
| poles | 0,-3,0,25 | Wires, lanterns, sky, rain against light |
| vend | -0.7,-0.5,-55,-6 | Vending machines close up |
| wall | 0.8,-9,75,8 | Gallery window, facade wear |
| balc | -1.6,-20,-60,28 | Upper floors, balconies |
| back | 0,0,180,2 | Lane end, skyline |
| yaki | 0.6,-17,-65,4 | Yakitori shopfront |
| izak | 0.9,-0.5,70,2 | Izakaya shopfront |
| laundry | 0.6,-27,38,4 | Coin laundry: interior depth through wet glass, fluorescent spill on the road |
| end | 0.6,-40,18,5 | Lane end: the lab storefront, the cabinets, the residential door |

People move very slowly under SwiftShader (dt is clamped), so to shoot them use
a temporary pre-tick and revert it.

## Implementation principle: native, first-principles, real time

Core systems are written as code, not shipped as pre-made media. That covers
rendering, light transport, materials, geometry, simulation and audio. Use the
GPU where it pays off. Prefer real-time procedural generation and physically
grounded algorithms over pre-rendered assets, recorded media and dependencies
we don't need. Choose techniques for efficiency, fidelity and responsiveness,
not attachment to a library. Keep the systems small, modular and under our
control. Validate every replacement in the running page, against the asset it
replaces (same view, side by side), with measured cost.

Asset audit (after v38):

| System | Now | Target |
|---|---|---|
| Audio | Web Audio synthesis (sound.ts) | done |
| Rain, clouds, signs, weathering, post | shaders | done |
| Sky and environment | 1.3 MB HDR + JPG | done: sky.ts, verified within 3% of the photo |
| Street surfaces | 6.1 MB photo PBR | done: surfaces.ts, all five verified; the asphalt has pooling zones, aggregate patches and the long crack (slope 0.18 vs the scan's 0.19) |
| Props | 15 MB scanned glTF | done: plantgen.ts and propgen.ts, verified in side by sides; prop triangles 556k to 286k, draws -40; the bag film is now a physical material (a clearcoat skin on the creased normal, anisotropy round the bag's axis): crinkle glints 0.8% to 1.9% of its pixels, mean +31%, closer to the scan though still smoother in silhouette. Leaf translucency now also takes the indirect light at the leaf's back (the probe volume; the reflection capture and sky fill without GI): leaf greens +10% with GI, +7% without |
| Indirect light | offline path tracer, shipped as light.bin | High-quality WebGPU bake shipped as probes.bin, with progressive tracing as a fallback |
| People | 3 MB scanned human | kept: photoreal humans were asked for, and procedural ones don't reach it yet |

## Open deficiencies (update after every review)

Last full review: v38 (all eleven views, after the rain, tone, wet, weathering,
signs, gallery and people passes and a fresh GI bake).

Resolved in that round: fat near-camera rain, the flat gallery box, the
bow-legged people and sweater-like outerwear, murky mid-tones and glowy post,
white reflection sheets, pristine uniform signs, the stale bake, and the black
specks on the gallery glass (bead normals bending the reflection onto dark
texels; now softened). Later: corrugated walls far from lamps no longer sit at a
flat mid-tone (cause: normal-blind indirect light, no cavity occlusion, specular
blurred by roughness, pale albedo; fixed with a ridge profile, trench occlusion
and wet-paint gloss).

Still open:
- Rain is faint where no lamp is ahead (by design). Watch it on a real GPU.
- With only one free model, every person is male. (The trench clipping and
  wavy hem are fixed: smooth skin-weight falloff, a level oval hem, and
  clearance driven by leg capsules. Hem RMS 34 to 14 mm.)
- Ground-floor rust on corrugated walls starts with a hard edge at the white floor band.
- Check the corrugation glints for shimmer in motion on a real GPU.
- The far cross street overlaps the gallery volume around z -46…-55. It can't
  be seen from inside the lane.
- The "push rbp" road text is a placeholder.

### Validation sweep (after v38: tiers, phone, ultrawide, motion, CPU profile)

SwiftShader in a container, so CPU-side counts only. Ranked:
1. Shader compile hitch when the first person appears (7 programs compile
   mid-walk). Cause: the warm-up compile runs before the people model loads.
2. Transparent double-sided aircon, umbrella and vinyl materials bump their
   version twice per draw, so their programs are re-resolved every draw.
3. Every material's program is re-resolved about once per frame
   (3–4 MB of garbage per frame). Suspected cause: the light state flips
   between the reflection pass and the main pass.
4. Low keeps High's draws (about 1,900), lights (30) and full-scene
   reflection. Low only changes resolution, MSAA, post and rain counts.
5. Rain nearly vanishes at Low (pixel ratio 0.5–0.75 and no MSAA).
6. No anti-aliasing at Low.
7. The coin laundry (z -28…-35) is a flat, blown-out canvas. No view covers it.
8. The lane-end shop is a grey box, and the door at (-2.4, -44) is near-white.
9. Portrait phones see a ~35° horizontal tunnel (vertical FOV fixed at 68°).
10. Ultrawide stretches at 116° horizontal FOV.
11. One blank High frame at 2560×1080 that didn't reproduce. Retest on a real GPU.
12. Per-frame allocations in `junction.ts` `tick()` and the skin path.
13. Warning on every load: "PCFSoftShadowMap removed".
14. Pedestrian LOD at 12 m switches hard, with no hysteresis.
15. Intro: dots in the font vanish at 1× DPR, the phone card has no margin,
    and the copy says "blue hour" at full night.

Fixed since: #1–#3, #12, #13 (perf pass):
- The reflection now renders at the top level before the main pass, so both share one light state. Program re-resolves went from 337–612 per frame to 0.
- The aircon materials are opaque, and the transparent double-sided meshes use a front-face child instead of three's two passes. Version bumps went from 95–126 per frame to 0.
- The warm-up compiles people when they load, into a linear render target. That means 0 compiles during the walk, and about half the startup programs.
- No more junction tick allocations. Heap per frame went from 4.6–5.7 MB to 1.7–2.0 MB; the rest is three's uniform upload.
- The shadow warning is gone.
#4–#6 (budget.ts):
- Low now issues 54–64% of High's draws and shades 21 lights per fragment instead of 30.
- How: the nearest area lights are kept and the rest hand over to wide spot stand-ins; minor fills are dropped; small far meshes are culled from the view and the reflection.
- Rain gets a pixel floor below a pixel ratio of 1, and Low gets SMAA.
- High is unchanged, with identical counts.
- Low lacked the warm strip from the yakitori door light (seen down the lane, e.g. `mid`; up close it is one of the kept area lights). Cause: the spot stand-in had a 1.4 rad cone and sat 0.15 m in front of the panel, so the pavement at the door's foot (70–85° off axis) got 0–15% of the panel's light. Now the cone is the full hemisphere (three's smoothstep profile then carries a lambertian panel's flux exactly) and the point sits 0.5 m behind the panel: ground irradiance 133–91% of the integrated panel's from 0.2 to 2.5 m. Low `mid`: the pavement strip in front of the door 38.7 to 48.6 mean, p90 58 to 81 (High about 75 and 141: the rest of High's strip is the area light's specular streak on the wet paving, which no point light makes; still open). Same light count, no extra cost. The point lights what stands right at the panel's face about 5x too hard, a warm glow on the door's jamb.
- Small far objects pop in and out at 14–28 m.
#7 and #8 (backshops.ts: the laundromat and the lane-end lab are parallax room shaders behind wet glass, and the apartment doors are worn walnut-print steel; views `laundry` and `end` were added. The rebake is pending. Fixed since: the lavender cast at the lane's end (the lab's spill light was still #c8bfe0 from the grey-box shop, and its bake emission bluish, though the room behind the glass is lit warm; through direct light, the bounce and the reflection capture every metal near it went lavender: letterbox B−G 22.5 to 5.7, ground 15.5 to −0.8; the laundry's sash stays cool, from its own blue-grey anodising and the fluorescent spill), and the dryer clothes (each garment is now a warped cell with its own colour and weave, folds and overlap creases, instead of two-colour mottle). Still open: the tiles above the lab are plain); #9 and #10 (the FOV is fitted to the aspect: horizontal FOV is
clamped to 58–104°, and 16:9 is unchanged; checked at 390×844) and #15 (copy,
phone margin, 16px text).

Integration regression (after the asset replacements): the current start view
shows a milky veil over the whole frame, with lifted blacks and lower contrast,
even in the sky and far buildings. No single pass's side by side shows it.
Resolved: not caused by any procedural system. Rendered in the same state at
the same resolution, 2f74cfa, the sky-only commit and the GI commit all measure
within 1% on start (mean 0.161 / 0.162 / 0.163). Two faults in World.svelte
made the comparison misleading:
- The reference shots were a one-frame glitch. captureStreet() set
  environmentIntensity 0.7 one frame before the map switched, so the sky map
  rendered 4.4x too bright, and under SwiftShader the 9 s shot wait landed on
  that frame. The map and its intensity now change together.
- The "veiled" shot was rendered at 768x432. The GI tracer's frames read as a
  slow GPU, so the scaler stepped down to ratioMin (local contrast -18%,
  darkest bin 0.017 -> 0.028). The scaler and tier monitor now sit out until GI
  has converged.
After the fix, start, poles and mid match the reference within 5% at every
percentile, with equal local contrast (0.0510 vs 0.0508).
Also fixed: without a GPU timer, a 60 Hz vsync display never reports frames
under 13 ms, so a resolution drop was permanent. Holding the refresh rate for
three windows now counts as headroom, capped just below the last ratio that ran
slow; the cap lifts after 30 s of steady frames.
Shot harness note: long-wait comparisons must pin the pixel ratio, because
SwiftShader frames really are slow.

Passed: no NaN or black areas in any tier, no shader or page errors, collision
slides cleanly, head bob is subtle, and people keep clear of the player.

### PBR reference checks

The [Tokyo Platform material study](https://github.com/norio/tokyo-platform/blob/7108fac20b84eff79ce883fa3d9161f4b738f5e5/src/materials.ts)
informs three checks for this lane.

- In `vend` and `wall`, runoff narrows reflected highlights while road splash
  dulls the lower panels. The marks stay fixed to the surface as the camera moves.
- In `ground`, the concrete gutter joints break up the gloss and soften
  with distance. Standing water smooths the reflection across the aggregate.
- At the edge of the light volume, the six directional lobes stay separate.
  The same probe bytes form a 72 × 21 × 121 texture. Hardware filters all
  three axes in one sample per facing lobe.

### Baked indirect light

Run `npm run bake:walk` after changing street sources and before building
for release. Use a WebGPU-capable Chromium with Playwright, setting
`CHROMIUM_PATH` to the browser executable if needed. Keep the resulting
`public/walk/probes.bin` with the scene. The first 64 bytes are a hex
SHA-256 fingerprint of the walk TypeScript and Svelte sources. The rest
is the converged High atlas in RGBA16F, with six lobes per probe.

Production fetches the atlas while generating surfaces and building the
street. A matching atlas skips sky readback, BVH construction and tracing,
including on devices without WebGPU. A missing, stale, truncated or late
atlas uses the live path below, as do development and baking. Safe levels
1 and 2 and `?gi=0` skip both paths.

### Runtime GI: the WebGPU path tracer (gpt.ts, bvh.ts, lightscene.ts)

The probes are traced in WebGPU compute shaders on a device of the tracer's
own. This replaced a WebGL fragment-shader tracer with the same physics; a
browser without WebGPU (or without an adapter) keeps the flat sky fill, as
`?gi=0` and safe level 1 do.
- Trace: one invocation per (probe, ray), writing radiance and validity.
  Gather: one invocation per (probe, lobe) adds a batch's rays into sums of
  w·L and w, so every sum has a single owner and there are no atomics.
  Resolve: w·L / w per lobe, packed to half floats in the atlas layout.
- WebGL cannot sample WebGPU memory: the resolved atlas (1.4 MB) is copied
  back with mapAsync, one readback in flight, at most every 250 ms and at the
  end, and uploaded into a half-float Data3DTexture outside the frame's timed
  GPU work. Nothing in the frame task waits on the GPU.
- StreetSetup can open the device and pipelines during surface generation
  if the bake is unavailable. World reads the scene synchronously when it
  makes the tracer, before the light budgets change it.

Bounded work, so a driver never sees one long job (Windows resets a GPU
stuck for about 2 s):
- Every loop has a cap from a uniform: rays per path 8 (a ray and a shadow
  ray per bounce), boxes per path 4096 over all its rays, lights by count;
  leaves hold at most 8 triangles. A path that hits the box cap is dropped.
- One traversal call site (path and shadow rays take turns in one loop) and
  a stackless threaded BVH (skip links, no local array).
- A dispatch traces at most 4096 paths; a batch (one per frame at most) is a
  ladder step of 2,772 to 243,936 paths split into such dispatches plus one
  gather. At most two batches wait on the queue (paced on
  onSubmittedWorkDone). The ladder follows the tier's milliseconds, timed
  with timestamp queries where the device has them, else by completion.
- Any failure (no adapter, a WGSL compile error from getCompilationInfo, a
  validation or out-of-memory error scope, an uncaptured error, a lost
  device) logs `walk: light tracer stopped: <reason>` and frees everything;
  before the first light the flat fill returns, after it the light so far
  stays.

Checked against the WebGL tracer on today's street (336,873 triangles,
311,225 nodes, 30 lights), both at 128 rays per probe, resolved atlases
compared: total luminance ratio 1.00000; L1 relative difference 0.00006
(ground), 0.00005 (mid), 0.00003 (upper); per-probe relative difference
median 0.00002, p99 0.00019; RGB ratio 1.00001 / 0.99999 / 1.00001; 80% of
texels bit-identical in half float, the same 558 buried probes. The random
sequence per probe and ray is the same, so this is float rounding (the old
tracer also rounded each path to half float), well under the Monte Carlo
noise: for scale, 128 against 256 rays differ by 3.3% per probe at the
median and 23% at p99. A standalone run of the same WGSL reproduces the
page's atlas bit for bit with the same batches, and 99.9% of texels with 8
rays a batch instead of 1 (the order of the float sums changes).

SwiftShader (headless Chromium, `--enable-unsafe-webgpu
--enable-features=Vulkan`; the adapter is a software fallback): pipelines
build in 0.2 s alone, a 4096-path dispatch takes 130 to 150 ms median
(205 ms worst over 152 timed), a gather 8 to 23 ms. In the page, WebGPU
and WebGL share the software GPU, and the WebGPU start-up waited behind
WebGL work (most likely the
first frames' pipeline compiles, which start 5 s after the shaders warm if
the light is not in by then): first light came 2 to 3 minutes after load
there (the WebGL tracer's at 20 s, its draws running in the same context
before those frames). Real GPUs are not measured yet.
