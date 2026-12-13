# /walk/ quality targets: the shared source of truth

This file is what every change to the night lane is judged against. The rule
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

## Evaluation views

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

People move very slowly under SwiftShader (dt is clamped), so to shoot them use
a temporary pre-tick and revert it.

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
