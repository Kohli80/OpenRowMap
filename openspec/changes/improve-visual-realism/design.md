# Design

## Context

The build already reads the BEV laser scan surface model (DSM) and terrain model (DTM) block by block for the trees (`lib/cog.ts`, `lib/canopy.ts`), within 1 km of the path. The sun stands at azimuth 150°, 50° high, chosen to match the shadows in the basemap.at orthophotos. The terrain is a 20 m grid drawn in 1,280 m chunks, each textured with a base or detail orthophoto. Lights: a hemisphere light (1.9) and the sun (1.5), with no tone mapping.

## Goals / Non-Goals

**Goals:**
- Visibly more depth and realism along the river.
- No cost at runtime for what can be computed in the build.
- Frame rate within 10 % of the previous build.

**Non-Goals:**
- Real-time shadows.
- Screen-space ambient occlusion and post-processing passes.
- Texture compression (KTX2), which is a separate change.

## Decisions

### G1: Shared sun
`src/world/sun.ts` holds azimuth and elevation as plain numbers and the direction vector, without three.js, so the build can import it too.

### G2: Ground occlusion in the detail imagery
- **Source:** the raw canopy height (DSM − DTM) of each canopy chunk.
- **Occluders:** cells above 2.5 m (crowns and buildings).
- **Coverage:** the occluder mask, box-blurred twice with radius 2 m, which gives a soft fall-off of about 4 m.
- **Light:** L = 1 − 0.45 × coverage. It fades out between 900 m and 1,000 m from the path, where the trees end.
- **Bake:** the detail image of the chunk is rebuilt and multiplied by L, sampled bilinearly at each pixel centre.
- **No cast shadows:** the photo was taken with the sun in the same direction, so it already shows them; adding them again would double them.

### G3: Terrain at 10 m from the DTM
- **Grid:** the route definition gets `cellSize: 10`. Imagery chunks stay 1,280 m, so `CHUNK_CELLS` = 1,280 / cell size, and the runtime derives its chunk cells from the detail chunk size.
- **Heights:** the elevation tiles everywhere as before. Within 1.5 km of the path they are replaced by the DTM, read per 1,280 m chunk, sampled bilinearly as the mean of 9 points ±3 m around each vertex. The weight is 1 up to 1,300 m and falls to 0 at 1,500 m. Blocks are released after each chunk.
- **Water:** the riverbed lowering runs after this, unchanged.

### G4: Terrain level of detail
- **Far chunks:** every chunk starts with a 20 m mesh (every second vertex).
- **Near chunks:** chunks within 700 m of the camera get a 10 m mesh, built when needed and disposed beyond 900 m.
- **No cracks:** on the four edges of a 10 m mesh, the vertices between two 20 m vertices take the mean of their neighbours, so the edge matches a 20 m neighbour exactly. Two 10 m neighbours agree as well.
- **`heightAt`:** always uses the 10 m grid.

### G5: Tone mapping and light balance
- **Tone mapping:** ACES filmic, with exposure chosen so the mean brightness of the terrain stays about the same. AgX was considered, but it desaturates the already pale photo.
- **Lights:** hemisphere light lower, sun higher, so the ratio of sunlit to shaded faces grows from about 1.4 to about 2.
- **Sky and fog:** both stay without tone mapping. Three.js applies fog after tone mapping, so the far haze still matches the sky at the horizon.

### G6: Shallow water near the banks
- **Shore distance:** at load, each water vertex gets its distance to the nearest boundary vertex of the water mesh (edges used by one triangle), via a bucket grid. It is stored as a vertex attribute.
- **Colour:** within 25 m of the shore, the river colour turns towards a lighter, murky green-brown, and the reflection weakens a little.
- **Waves:** they calm down to 40 % within 10 m of the shore.

### G7: Sky and clouds
- **Gradient:** a brighter, warmer haze towards the sun and a deeper zenith.
- **Clouds:** on a plane 1,500 m up, projected along the view ray. Two lookups in the meadow noise texture, with coverage thresholded and drifting with time, fading towards the horizon.
- **Reflection:** the water reflection pass draws the sky dome, so it mirrors the clouds. Without reflection, the water's analytic sky stays cloudless; this is accepted.

### G8: Building heights from the laser scan
- **Footprints:** the OSM buildings of the corridor are grouped by 1,280 m chunk.
- **Per chunk:** the DSM and DTM blocks are preloaded, and the height above ground (DSM − DTM) is sampled at a 1 m lattice inside each footprint, using only points at least 1 m inside the outline.
- **Height:** the 90th percentile, if at least 4 points were sampled.
- **Use:** the measured height replaces the estimate from levels or building type. A tagged `height` still wins. Values below 2 m (demolished, or not built yet at the scan) or above 200 m are ignored.

## Implementation Notes

- **Tone mapping (changes G5):** ACES crushed the dark forest slopes of the photo to black, so the app uses Khronos neutral tone mapping. Dark terrain is also lifted in the shader.
- **Trees (added after user feedback):** the low-poly crowns of add-realistic-vegetation looked artificial and floated without trunks in the distance. They are replaced by camera-facing quads with a picture atlas computed at start-up (`src/world/treeAtlas.ts`, about 0.4 s on a desktop). Two triangles per tree instead of 20-320, so the tree range grew to 1,600 m (high) and 1,100 m (medium), and trees up to 1,000 m show in the reflection.
- **Facades:** the measured heights (G8) no longer fitted the tagged storeys of 3,840 buildings, which gave storeys of up to 11 m. The app now derives the storeys from the height in that case. Landmark walls get a grid of panes or windows from the world position. A building across a cliff is left out.
- **Banks:** riprap texture, wet strip, stones and reeds along the shore (`src/world/bank.ts`). Reeds stand in clumps with gaps, 1 to 3 m high.
- **Steep slopes:** the photo is taken from above and smears there. Ground steeper than about 18 degrees, and gentler bare embankments up to about 12 m above the water, get grass and rock by triplanar lookups. Roofs share the material and carry a `roof` attribute to be left out.
- **Boat wake:** the full Kelvin pattern looked like light beams from the chase camera, because its inner crests run almost along the view. Only the waves of the wedge's edge (35 degrees off the course) are drawn along the arms, plus weak transverse waves, for bow and stern. Their length follows the square of the speed, averaged over about 8 s, but is a ninth of the free wave's, chosen by eye so several crests are in view.
- **Oar ripples:** rings follow the deep-water dispersion of a short push (Cauchy-Poisson), so long waves lead and rings are added with time. Noise bends them; puddles have two counter-rotating spirals and foam in broken patches.
- **Reflection:** the mirrored picture is made for flat water, so the difference between the sky colour at the tilted and the flat reflection is added. Waves gain contrast everywhere, not only near the boat.
- **Boat:** lofted hull with decks and riggers, hatchet blades that feather, and a rower whose arms and legs follow the handles and the seat (two-bone limbs).
- **Frame rate:** measured on 2026-12-22 on the development PC (Intel integrated graphics, `quality=high`, 3816 x 2017 pixels). Both builds draw whole frames alternately in one browser, because separate runs vary by 20 %. Commit 5258edd (after) needs 13 % more time per frame than 9e3c558 (before) at 1500 m, 15 % at 5000 m and 16 % at 9000 m, which is 12 to 13 % fewer frames per second at full load. So the 10 % target is narrowly missed; the user accepted this on 2026-12-22. At 1600 x 900 both reach the 60 fps limit.

## Risks / Trade-offs

- **More data:** DTM and DSM blocks out to 1.5 km add about 150 MB to the cache on the first build.
- **Triangles:** the 10 m terrain near the camera adds 4 × 24k triangles at most, also in the reflection pass. Mitigation: the radius is tuned against the fps measurement.
- **Tone mapping** changes all colours, so the building and tree colours need a check in screenshots.

## Open Questions

None.