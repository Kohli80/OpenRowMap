# Tasks

## 1. Route asset version 2 and build setup

- [x] 1.1 Add `sharp` as a dev dependency, move `earcut` to dependencies, add `*.jpg binary` to `.gitattributes`. Verify: `npm install` succeeds and `node -e "require('sharp')"` runs.
- [x] 1.2 Extend `routeFormat.ts` to version 2 with `ortho`, `buildings`, `vegetation` and `crossings` sections (R10); `loadRoute` rejects version 1 with a clear error. Verify: unit test that a version 1 `route.json` is rejected and a version 2 one parses.
- [x] 1.3 Add a size check to the build: start-up size (everything except detail images) at most 10 MB, total at most 60 MB, both printed. Verify: unit test of the check with sizes over and under each budget.

## 2. Aerial imagery (route-data, world-rendering)

- [x] 2.1 Build step for basemap.at tiles: tile ranges for z14 (base) and z17 (detail chunks within 1.5 km of the path), at most 4 parallel requests, cached (R2). Verify: unit test of the tile range maths for a known chunk; a second build sends no requests.
- [x] 2.2 Reproject stitched tiles onto the local plane and write `ortho/base.jpg` (8 m/px) and `ortho/detail/<row>_<col>.jpg` (0.8 m/px, 1,600 px) (R1, R2). Verify: unit test that a known lat/lon lands on the expected pixel; in the preview, the OSM river outline drawn over the base image lies on the photo's riverbank within 5 m.
- [x] 2.3 Terrain material with the base image and UVs per chunk (R3). Verify: screenshots at 0, 3,500, 7,000 and 11,000 m show the photo on the terrain and no seams between chunks.
- [x] 2.4 Texture streamer: loads detail textures nearest first, at most one upload per frame, disposes those over 3 km away, limit by quality level (R3). Verify: unit test of the ranking and eviction; with `?sim=1&speed=20&debug=1` the debug overlay shows the number of detail textures held never exceeds the limit, and the ground near the boat is sharp.
- [x] 2.5 Measure on the tablet: terrain with detail textures at 12, 8 and 5 held, frame rate and memory with `?debug=1`. Verify: results noted in design.md (R1/R9), including whether the middle texture level is needed. (Needs the tablet.)
- [x] 2.6 Add basemap.at to the route attribution and to the Readme data sources and licence table. Verify: the attribution line in the app shows basemap.at; route test checks the attribution entry.

## 3. Sky, light and haze (world-rendering)

- [x] 3.1 Sky shader with a fixed afternoon sun, sun-driven directional and hemisphere light, exponential fog in the horizon colour (R8). Verify: screenshot along the valley shows distant hills fading into the horizon colour; the sun direction roughly matches the shadows in the photo.

## 4. Water (world-rendering)

- [x] 4.1 Water shader with moving procedural waves, Fresnel, sun highlight, Danube colour and fog (R7, medium/low). Verify: two screenshots one second apart differ on the water; the water colour reads as river, not pool blue.
- [x] 4.2 Planar reflection at half resolution for the high level, distorted by the waves (R7). Verify: screenshot at the high level shows the banks and buildings mirrored; at medium no extra render pass runs (render call count in the debug overlay).

## 5. Buildings (route-data, world-rendering)

- [x] 5.1 Build step: OSM buildings within 1.5 km of the path, heights from tags or type, base and roof heights from the terrain, written to `buildings.bin` (R4). Verify: unit tests for the height rules (height tag, levels, type fallback) and the corridor filter; the build prints the building count.
- [x] 5.2 Runtime: merged wall and roof mesh per terrain chunk, roofs triangulated with `earcut` and textured from the chunk's imagery (R4). Verify: unit test that a square footprint gives the expected wall and roof triangles; screenshot in the first kilometre shows Linz with no floating buildings.

## 6. Trees (route-data, world-rendering)

- [x] 6.1 Build step: rasterise OSM forest, wood and scrub areas within the corridor into `vegetation.bin` on a 10 m grid (R5). Verify: unit test of the rasteriser on a known polygon; the preview image shows the mask over the base image.
- [x] 6.2 Runtime: instanced broadleaf and conifer trees placed deterministically in mask cells within the quality level's range, rebuilt per 200 m cell, with a fade at the edge (R5). Verify: unit test that placement is deterministic and stays inside the mask; screenshot of a forested bank shows a tree silhouette.

## 7. Bridges and weirs (route-data, world-rendering)

- [x] 7.1 Build step: OSM bridges, weirs and dams crossing the route water, with deck width and height, to `crossings.json` (R6). Verify: unit test of the crossing detection; the Linz–Ottensheim build lists the Nibelungenbrücke and the Ottensheim-Wilhering weir.
- [x] 7.2 Runtime: bridge decks with railings and piers, weirs as walls (R6). Verify: screenshot at 0 m shows the Nibelungenbrücke spanning the river above the boat.

## 8. Quality levels (world-rendering)

- [x] 8.1 Quality controller: levels low, medium and high per R9, automatic drop after 5 seconds below 30 fps, `?quality=` forces a level, level shown in the debug overlay. Verify: unit tests for the drop logic (including no drop when forced, and no raise); `appParams` test for `quality`; Readme debug parameter table updated.

## 9. Wake and oar ripples (world-rendering)

- [x] 9.1 Blade entry and exit events from the stroke animation, with blade world positions from the oar pose and boat transform (R11). Verify: unit tests that a catch and a finish fire once per stroke, none while resting, and that the blade positions lie about 2.6 m to each side of the boat.
- [x] 9.2 Wake and ring ripples in the water shader, driven by boat speed and a ring buffer of 16 ripple sources (R11). Verify: screenshots while rowing with `?sim=1` show the V-shaped wake and ripple pairs falling behind the boat; with the boat at rest none form; frame rate at high quality stays within 10 % of the value before.
- [x] 9.3 River current: downstream flow of 0.8 m/s along the path at the boat, a flow offset integrated per frame for waves and noise, and the speed through the water for the wake (R12). Verify: a unit test that the flow points downstream along the path and the offset grows by flow × dt; screenshots 1 s apart at rest (`?at=`) show the surface pattern moving towards Linz.
- [x] 9.4 Oar kinematics with blades held in the water: wider arc, drive time from the speed through the water, linear blade offset during the drive (R12). Verify: unit tests that at 24 strokes/min and 4.65 m/s through the water a blade moves less than 0.6 m relative to the water from catch to finish, towards the stern; that the drive stays within 18–50 % of the cycle; and that catch and finish still fire once per stroke.
- [x] 9.5 Splashes at the catch and puddles at the finish: sources drifting with the current and the push, a swirl pair and irregular rings (R12). Verify: a unit test of the source drift; screenshots while rowing (`?sim=1`) and from above (`?view=`) show puddle pairs with two swirls each, falling behind and drifting downstream, with rings that are not circles; the frame rate at high quality stays within 10 % (GPU measurement as in add-realistic-buildings 3.3).

## 10. Integration

- [x] 10.1 Rebuild the Linz–Ottensheim asset and commit it with the app. Verify: all route build checks pass, the size budget passes, `npm test`, `npm run build` and `openspec validate --strict` succeed.
- [x] 10.2 Full ride on the tablet with automatic quality. Verify: the frame rate stays at or above 30 fps for the whole route and the level it settles on is noted. (Needs the tablet.)

## Workflow follow-up

- Archive `add-danube-rowing-mvp` before archiving this change (see design.md, Migration Plan).
