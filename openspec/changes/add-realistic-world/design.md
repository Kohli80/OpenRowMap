# Design

## Context

See proposal.md for the motivation. Current state after `add-danube-rowing-mvp`:

- The route asset `public/routes/linz-ottensheim/` holds `route.json` (version 1), `path.bin`, `terrain.bin` (Uint16 heights, 752×397 vertices, 20 m cells, about 15 × 8 km) and `water.bin` (triangulated river at its water level). About 1.5 MB.
- `src/world/terrain.ts` builds the terrain as chunks of 64×64 cells (1,280 m) with vertex colours from slope and height. `water.ts` is a flat Lambert mesh. `world.ts` has a plain sky colour, linear fog from 400 to 3,500 m, a hemisphere light and one directional light, and caps the pixel ratio at 1.5.
- The target device is a mid-range Android tablet in Chrome. The MVP's 30 fps target (task 6.6) has not been measured on it yet.
- basemap.at serves orthophoto tiles as WMTS in Web Mercator: `https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg` (also `maps.wien.gv.at`). A z17 tile is 256 px at about 0.8 m per pixel at this latitude, about 20 KB. Licence CC BY 4.0, attribution "basemap.at".

## Goals / Non-Goals

**Goals:**
- A ride that is recognisably the real Danube between Linz and Ottensheim: the photo on the ground, the Linz skyline, forested banks, the Nibelungenbrücke and the power plant.
- Everything prepared offline in the route build, so the app still needs no map service.
- 30 fps on the tablet through quality levels instead of a lowest-common-denominator look.

**Non-Goals:**
- Photogrammetric 3D (meshes of real buildings) and textured façades. Walls get plain plaster colours.
- Roof shapes other than flat. The roof photo carries the visual detail.
- Spray and 3D splashes (the wake and ripples are shading only, see R11), other boats, people, animated traffic, clouds and day/night or weather changes.
- Higher terrain resolution than the current 20 m grid.
- Ships and moving bridges at the power plant lock.

## Decisions

### R1. Imagery in two texture levels per terrain chunk, plus one base image
- **Base**: one JPEG of the whole terrain at 8 m per pixel (about 1,900 × 1,000 px, under 1 MB), built from z14 tiles. Loaded at start-up, so every chunk always has an image.
- **Detail**: one JPEG per 1,280 m terrain chunk at 0.8 m per pixel (1,600 × 1,600 px, about 500–700 KB), built from z17 tiles. Only chunks within 1.5 km of the route path get one (about 35 chunks).
- A middle level (z16, 800 px) is held in reserve: it is only added if the tablet cannot hold enough detail textures (see R7).
- Alternatives: streaming tiles at runtime (needs the service at runtime and breaks offline use); one huge texture (exceeds the tablet's maximum texture size); a full tile pyramid per chunk (more files and code for little visible gain at water level, where the camera never looks steeply down from high).

### R2. Reprojection from Web Mercator to the local plane at build time
- The build stitches the tiles covering a chunk and resamples them into the chunk's square on the local tangent plane (x = east, z = south), using the same projection as the terrain. At 15 km the distortion between Web Mercator and the local plane is below a metre after resampling per pixel.
- `sharp` decodes and encodes the JPEGs. It is fast and has prebuilt Windows binaries. Alternative: `jpeg-js` (pure JavaScript, but about 10× slower for roughly 2,000 tiles).
- Tiles are downloaded with at most 4 requests at once, a descriptive User-Agent, and the existing on-disk cache, so a rebuild sends no requests.

### R3. Terrain material and texture streaming
- Each chunk mesh gets UV coordinates for its own detail texture and for its position in the base texture. The material is a Lambert material with the photo as map and a strong hemisphere light, so the slope lighting keeps the relief readable without doubling the shadows already in the photo.
- A texture streamer runs once per second. It ranks chunks by distance from the boat, loads detail textures for the nearest chunks first (decoded with `createImageBitmap` off the main thread), and disposes those more than 3 km behind or beside the boat. Limit per quality level: high 12, medium 8, low 5. A chunk without detail shows the base texture.
- Mipmaps and anisotropic filtering (up to 4×) keep the shallow viewing angle from the water sharp.

### R4. Buildings: footprints in the asset, geometry at load
- `buildings.bin` stores per building its outline (Float32 local metres), a base height and a roof height. Buildings with holes keep their inner rings. Implementation note: Float32 instead of the planned Int16 quantisation, because the file is only 0.9 MB for 12,748 buildings.
- Height: `height` tag, else `building:levels` × 3 m + 1 m, else by type (house and detached 7 m, residential and apartments 12 m, church 20 m, industrial and warehouse 10 m, garage and shed 3 m, otherwise 8 m). Base = lowest terrain point under the outline, minus 1 m so walls reach into the ground on slopes. Roof = highest terrain point + height.
- The app builds one merged mesh per terrain chunk: walls with a plaster colour picked per building from a small palette, and flat roofs triangulated with `earcut`, with UVs pointing into that chunk's imagery. Roofs therefore show the real roof colour, and switch with the chunk's texture level.
- Corridor: 1.5 km from the route path (an estimate of 15,000–25,000 buildings, about 1–2 MB).
- Alternative: building geometry at build time. It is 5–10 times larger on disk, which counts against the start-up budget.

### R5. Trees: vegetation mask in the asset, instances at runtime
- `vegetation.bin` is a 1-bit mask on a 10 m grid over the corridor, rasterised from OSM `landuse=forest`, `natural=wood` and `natural=scrub`. It is small (around 100 KB before compression).
- The app places trees with deterministic jitter (seeded by cell) in mask cells around the boat, rebuilt as the boat moves (per 200 m cell). Tree range: high 900 m, medium 650 m, low 400 m. Density: about one tree per 60 m², thinned with distance.
- Trees are two low-poly instanced meshes (broadleaf and conifer, mixed by height above the river), with varying scale and colour, on the terrain height under each tree. One draw call per tree type.
- Beyond tree range the orthophoto shows the forest from above. A short fade avoids trees popping in.
- Implementation notes: trees beyond 250 m use a coarse model (20 instead of 80 crown triangles), which raised the high level from 34 to 49 fps in the software renderer. The reflection pass drops trees beyond 300 m in the vertex shader instead of rebuilding instances. Tree bases use the exact mesh triangles of the terrain, not bilinear interpolation, so trunks stand exactly on the drawn ground. Heights are 12–28 m, median about 20 m.

### R6. Crossings from OSM, drawn as simple solids
- Bridges: OSM ways with `bridge=*` and `highway` or `railway` that cross the route's water polygons. The asset stores the centreline across the water, deck width (from `width`, else by road type), deck height (terrain height at both banks, interpolated) and pier spacing. The app draws the deck as a box strip with railings and piers down to the river bed.
- Weirs and dams: OSM `waterway=weir` and `waterway=dam` lines crossing the water, drawn as a wall from below the water level to the terrain height at the banks. The power plant building comes from the buildings layer.
- Stored as `crossings.json` because there are only a few.
- Implementation notes: the Ottensheim-Wilhering plant is mapped in OSM as a closed `waterway=dam` area (weir across the river plus the lock's separating wall), so closed dams are extruded like buildings, up to 2 m above the highest water level along the outline. Open weir and dam lines are clipped to the part over water plus 20 m. Bridge piers are left out within 25 m of the rowing path, and the build checks that no weir or dam lies within 8 m of the path. Linz–Ottensheim has 34 crossing ways, among them the Nibelungenbrücke, VOEST-Brücke, Donautalbrücke and the railway bridge.

### R7. Water shader with three levels
- A custom shader on the existing water mesh: two scrolling procedural normal layers (no texture file), Fresnel blend between a Danube colour (dark green-brown) and the reflection, a sun highlight, and the scene fog.
- High: planar reflection rendered into a texture at half the screen resolution, from a camera mirrored at the water level under the boat, distorted by the wave normals. The reflection pass skips trees beyond 300 m.
- Medium and low: the reflection is the sky colour by angle, no extra render pass.
- Alternatives: Three.js `Water` from the examples (needs a normal map file and always renders a reflection); screen-space reflections (too heavy for the tablet).

### R8. Sky, sun and haze
- A small custom sky shader on a dome that follows the camera: a gradient from the horizon colour to the zenith colour, a sun disc and a glow. The sun stands in the south-east (azimuth 150°, 50° high), because the shadows in the orthophotos fall to the north-west.
- Implementation note: the `Sky` shader from the Three.js examples was dropped. Its output needs tone mapping, which would also change the colours of the orthophoto.
- The directional light and hemisphere light take their direction and colours from the sun. The fog becomes exponential, with the colour of the sky at the horizon, so distant hills fade into the same colour.
- Fog far end and camera far plane stay around 4 km, which limits what has to be drawn.

### R9. Quality levels and automatic adjustment
| | low | medium | high |
|---|---|---|---|
| Detail textures held | 5 | 8 | 12 |
| Tree range | 400 m | 650 m | 900 m |
| Water reflection | sky only | sky only | planar, half resolution |
| Pixel ratio cap | 1.0 | 1.25 | 1.5 |

- Default is automatic: start at medium on touch devices and high otherwise; if the 5-second average stays below 30 fps, lower one level; never raise during a session, to avoid flicker between levels.
- `?quality=low|medium|high` forces a level and turns off the adjustment. The debug overlay shows the level.

### R10. Route asset version 2
- `route.json` gets `version: 2` and new sections `ortho`, `buildings`, `vegetation`, `crossings`, each with file names and grid or chunk layout.
- The app refuses version 1 with a clear error instead of drawing a half-empty world. The Linz–Ottensheim asset is rebuilt and committed.
- `.gitattributes` adds `*.jpg binary`. Git holds the 30–40 MB of detail images; this is acceptable for one route, and Git LFS can come later if more routes are added.

### R11. Wake and oar ripples in the water shader
- Added after the first review: the user asked for waves from the boat and the oars.
- Both only change the water normal (and add a little foam brightness), so they need no extra geometry or render pass and run at every quality level. They are evaluated only within about 80 m of the boat.
- **Wake:** in the boat's frame, a Kelvin wedge (arms at 19.5° from the course) starting at the bow, with short divergent waves along the arms, fading with distance behind the boat; a narrow foam trail behind the stern. Strength follows the boat speed, which the world takes from the smoothed distance.
- **Ripples:** at each catch and each finish the world records both blade positions (from the oar pose and the boat transform) in a ring buffer of 16 sources (world position, start time, strength). The shader draws expanding ring wave packets from each source, fading over about 6 seconds, with brief foam at the catch. Sources are fixed in the world, so they fall behind the boat.
- Alternative: a simulated height field around the boat (render-to-texture wave equation). Rejected: an extra pass every frame and a moving simulation window for a modest gain at this camera distance.
- Implementation notes: the world passes the boat position, direction and speed each frame (`setBoat`) and calls `addRipple` for both blades on each catch (strength 1, with foam) and finish (0.6). Each frame the water copies the live sources (younger than 6 s) to the front of the uniform array and passes their count, so the shader loops only over those. The wake is evaluated within 80 m, only near the wedge arms and the trail; the rings only within 40 m of the boat and 10 m of their source. With a 4× CPU throttle in SwiftShader at high quality the frame rate stayed at 22–27 fps with the wake, against 23–24 fps without. The first version, which skipped none of this, cost about 20 %.

## Risks / Trade-offs

- [The tablet cannot hold 5 detail textures or hits 30 fps only without reflections] → The low level and the reserved middle texture level (R1); measure early with a prototype of terrain plus detail textures (task group 2) before building the rest.
- [Orthophoto shadows and lighting do not match the sun in the sky] → Choose the sun direction to fit the photo shadows; keep the terrain light mostly ambient.
- [Buildings stand on a 20 m terrain grid and may float on steep slopes or cut into the photo of roads] → The base 1 m below the lowest terrain point; the roof photo hides small offsets. Accept a little mismatch at the edge of buildings.
- [basemap.at shows the river with ships, wake and reflections in the photo] → The water mesh covers the river, so the photo of the water is never visible.
- [Large tile download at build time puts load on basemap.at] → At most 4 parallel requests, cache, only the corridor at z17; about 2,000 tiles once.
- [Detail texture loading stalls frames on the tablet] → `createImageBitmap` off the main thread, at most one texture upload per frame.
- [Repository grows by about 35 MB per route] → Accepted for now; Git LFS later if needed.
- [Trees and buildings near the start in Linz exceed the frame budget] → Merged meshes per chunk and instancing keep draw calls under about 100; the quality levels cut tree range.

## Migration Plan

- Archive `add-danube-rowing-mvp` before this change: its `route-data` and `world-rendering` specs must exist in `openspec/specs/` for this change's MODIFIED and RENAMED requirements to apply.
- The route asset changes format; the app and the rebuilt asset are committed together. Rollback is reverting that commit.

## Open Questions

- Exact sun direction and time of day, to match the photos best (decided while looking at the result).
- Whether the middle texture level (R1) is needed, decided from the tablet measurement.
