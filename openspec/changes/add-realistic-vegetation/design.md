# Design

## Context

- **Trees today** (`src/world/trees.ts`, design R5 of `add-realistic-world`):
  - **Placement:** in every 10 m cell of the OSM forest mask, at hashed positions.
  - **Size and type:** 12–28 m tall; the conifer share grows with height above the river.
  - **Models:** an icosahedron crown or a cone, Lambert-shaded and flat.
  - **Colour:** a pale tint per instance.
  - **Drawing:** instanced within the quality's tree range (400 / 650 / 900 m), with a coarse model beyond 250 m; rebuilt per 200 m tile.
- **Meadows:** only the orthophoto on the terrain.
- **Laser scan data, checked on 22.12.2026:**
  - **Source:** BEV publishes nationwide airborne laser scanning products under CC BY 4.0.
  - **Products:** `ALS_DSM` (surface) and `ALS_DTM` (terrain) at 1 m, as 50 km tiles in EPSG:3035. The newest is Stichtag 15.09.2025; older ones are 2024, 2023 and 2022.
  - **URLs:** `https://data.bev.gv.at/download/ALS/DSM/20250915/ALS_DSM_CRS3035RES50000mN2800000E4600000.tif` and the same with DTM.
  - **Coverage:** the whole route, including the search box, lies in this one tile (E 4,624,842–4,642,311, N 2,805,702–2,812,498).
  - **File format:** BigTIFF, cloud-optimised; float32, LZW compression, floating-point predictor (3), 512 × 512 internal tiles, no data −9999, overviews at 2, 4 and 8 m.
  - **Access:** the server answers range requests (206). File sizes are 7.4 GB (DSM 2025) and 6.5 GB (DTM 2025).

## Goals / Non-Goals

- **Goals:**
  - Real tree positions, heights and crown sizes along the route.
  - Colours that match the photo.
  - Softer crowns with wind.
  - Shrubs.
  - Meadow detail near the camera.
  - The same frame-rate budget as before.
- **Non-goals:**
  - Correcting building heights from the laser scan. This is possible later with the same data; see Open Questions.
  - Individual grass blades.
  - Seasons.
  - Routes outside Austria (they keep the forest mask).

## Decisions

### V1: Own COG block reader, no new dependency
`tools/build-route/lib/cog.ts` reads the files block by block:
- **Header and IFD:** reads the BigTIFF header and the first IFD (size, tile size, tile offsets and byte counts, geo tie point, pixel scale). Its header block is fetched with one range request.
- **Blocks:** fetches the needed 512 × 512 blocks by range through the disk cache (`cache/als/<layer>/<date>/<index>.bin`).
- **Decoding:** decodes LZW and the floating-point predictor (byte de-interleaving plus horizontal differencing per row).

The decoders are about 100 lines with unit tests against a small encoded sample. Alternative `geotiff.js`: a larger dependency, and it has no disk cache for range requests.

### V2: Projection to the local plane
`lib/laea.ts` implements EPSG:3035 (ETRS89 Lambert azimuthal equal-area, GRS80) forward and inverse.
- **Sampling:** the canopy grid is a 1 m grid on the local plane. For each cell: local → lon/lat → EPSG:3035 → bilinear sample of DSM and DTM.
- **Accuracy:** the two datums (WGS84 vs ETRS89) differ by well under 1 m here; this is ignored.

### V3: Canopy height model and masks
- **Height:** CHM = DSM − DTM on the 1 m grid within 1 km of the path, then a 3 × 3 median filter against single-pixel noise.
- **Masked out:**
  - water (the route's water mask);
  - OSM building footprints, rasterised and grown by 1.5 m;
  - landmark footprints;
  - bridges (crossing decks with their width).
- **Missing data:** cells with no data are skipped.

### V4: Tree detection
- **Local maxima** of the CHM ≥ 3 m within a circular window whose radius grows with height. The window is the variable window filter often used for ALS: r = clamp(0.6 + 0.045 h + 0.0008 h², 1, 5) m.
- **Crown radius:** the mean over 8 directions of the distance where the CHM first drops below 55 % of the tree height or rises again. Clamped to 1–10 m.
- **Type:**
  - **Conifer** when the crown is narrow for its height (radius / height < 0.17) and the photo under the crown is dark (luma < 0.28).
  - **Broadleaf** otherwise.
- **Colour:** the mean RGB of the detail orthophoto over the inner half of the crown. It is stored as is; the runtime lifts it a little, because crowns in the photo include their own shadow.
- **Shrubs:**
  - **Cells:** CHM between 0.8 and 3 m, not within a tree crown.
  - **Clusters:** grouped on a 3 m grid; one shrub per occupied 3 m cell.
  - **Size:** height is the cell maximum; radius is 1.2–2 m from the occupied fraction.
- **Expected numbers:** about 150–400 trees per hectare of forest. Within 1 km of 13.5 km of path, roughly 200k–500k trees and a similar number of shrubs.

### V5: Asset format version 5, trees per chunk
- **Files:** `trees/<row>_<col>.bin` per 1,280 m terrain chunk (the ortho detail chunks).
- **Header:** counts as two uint32: trees, shrubs.
- **Tree records, 10 bytes:** x, z as uint16 in 2 cm steps from the chunk corner; height uint8 in 0.25 m steps; crown radius uint8 in 0.05 m steps; r, g, b uint8; type uint8.
- **Shrub records, 7 bytes:** x, z uint16; height uint8 in 0.05 m; radius uint8 in 0.05 m; shade uint8.
- **Metadata:** `route.json` gets `trees: { pattern, chunks: [[row, col], …], count, shrubs }`.
- **Budget:** the files are loaded during the ride, so like the detail imagery they count only towards the total budget (60 MB). Estimated 5–8 MB.
- **Thinning:** if the total exceeds the budget, the build thins shrubs first, then trees beyond 600 m from the path, keeping the tallest.
- **Fallback:** the forest mask (`vegetation.bin`) stays for routes without tree data.

### V6: Runtime trees
- **Loading:** `trees.ts` loads the chunk files within the tree range plus one chunk, in the background, with at most 2 requests at once, and caches the decoded chunks.
- **Selection:** when the boat enters a new 200 m tile (as today), it selects the instances within range from the loaded chunks.
- **Instances:** position, height, and width from the crown radius, so the crown radius matches the data. Colour from the stored photo colour, lifted towards a mid-green by 25 % and brightened by 15 %.
- **Shapes:**
  - **Broadleaf crowns:** an icosahedron of detail 2 (1 for far), slightly displaced by a fixed noise so crowns are not perfect balls. Normals point from the crown centre (spherical normals), giving soft round shading without facets.
  - **Conifers:** two stacked cones with smoothed normals.
  - **Shrubs:** a flattened displaced icosahedron of detail 1, with a darker green from the shade value.
- **Wind** in the vertex shader: offset = sin(time × 1.1 + phase) × 0.015 × h × (y / h)², with the phase from the instance position.
- **Level of detail:** as today (near and far models, fade at the range edge, max distance for the reflection pass). Shrubs are drawn only within 300 m.
- **Capacity:** 40,000 instances per mesh, as today. In dense forest the build density may exceed this within 900 m; then far trees are thinned by height rank at selection time.

### V7: Meadow detail in the terrain shader
In the terrain material's fragment shader:
- **Greenness:** g = clamp((G − max(R, B)) × 6, 0, 1) of the photo colour.
- **Detail:** two octaves of value noise in world space at 0.7 m and 2.3 m, mixed to a factor around 1 ± 0.12 × g.
- **Fade:** linearly from 1 at 20 m to 0 at 160 m camera distance.
- **Colour:** multiplied into the photo colour. The noise averages to 1, so the mean colour stays.
- **Cost:** a few ALU instructions per fragment; no extra texture.

## Risks / Trade-offs

- **Download size and time of the first build:** estimated 150–300 MB of blocks, cached after that. Mitigation: only blocks within 1 km of the path; progress output.
- **Laser scan date vs. photo date:** trees felled or grown between the flights. This is accepted; both are from recent years.
- **Detection errors:**
  - Merged crowns in dense forest give fewer, bigger trees, which is acceptable visually.
  - Power lines and cranes can give false trees. Mitigation: the median filter and the minimum crown radius drop thin objects.
- **Instance count:** many more trees near the boat than today. Mitigation: capacity limit, thinning by height rank, shrubs only within 300 m; measure fps against the previous build.

## Implementation Notes

- **Laser scan blocks:** 892 blocks (DSM and DTM), about 330 MB in `cache/als/`. The first build took about 3.5 min for the canopy step; rebuilds about 2.7 min.
- **Transform:** the exact EPSG:3035 transform runs on a 40 m lattice per chunk; cells in between interpolate it (error far below 1 cm).
- **Margin:** each chunk samples 12 m around it, so crowns at the chunk edge are measured whole; a tree belongs to the chunk its top lies in.
- **Flat tops:** a maximum whose connected top (cells less than 0.2 m below it) covers more than 20 m² is not a tree. This drops unmapped flat roofs and wall tops.
- **Structures:** maxima above 45 m are dropped (69 on this route: pylons, chimneys, cranes).
- **Forest density check:** it counts trees per hectare of OSM forest that stands under canopy of 3 m or more. Over all OSM forest the density was 88 per hectare, because the polygons include clearings and young stands. Under canopy it is 102 per hectare. Overlays of detected crowns on `canopy.png` show bank tree rows and closed forest segmented into single crowns.
- **Result for Linz–Ottensheim:** 130,967 trees with a median height of 14.8 m and 522,059 shrubs. The tree files hold 4.8 MB, and the total asset is 24 MB, so no thinning was needed.

- **Runtime levels of detail:** the triangle count, not the instance count, decided the frame rate. The laser scan has more trees in town than the forest mask had, so the models are leaner than first planned:
  - icosahedron detail 2 within 50 m, detail 1 within 150 m, detail 0 without trunk beyond;
  - beyond 350 m every third tree is left out (the crowns overlap there);
  - shrubs within 150 m (not 300 m), detail 0, and not drawn in the reflection pass.

  An octahedron for far crowns was tried and dropped: it reads as diamonds.
- **Crown size:** broadleaf models are drawn 1.2 times the measured radius, which marks where the canopy falls to 55 %. Crowns are at most 1 + 0.5 × height wide, so low, wide canopy (hedges, bush groups) does not become flat discs.
- **Meadow noise:** the computed value noise (8 `sin` per fragment) cost about 15 % of the frame at 2560 × 1600 because the branch did not skip it. It is now 2 lookups in a 64 × 64 noise texture (about 2 %). On the desaturated basemap photo, 0.7 m noise was invisible from 30–60 m. The final values are scales of 1.2 and 4 m, strength 0.25 and greenness × 12.
- **Frame rate** (headless Chrome, D3D11, 2560 × 1600, medians of 5–6 alternating runs against the previous commit):

  | Place | Before | After |
  |---|---|---|
  | Urfahr | 35.9 fps | 36.3 fps |
  | Puchenau | 36.5 fps | 39.2 fps |
  | Ottensheim | 42.3 fps | 40.9 fps |

  Triangles per frame: Urfahr 671k (before 720k), Puchenau and Ottensheim lower than before.
- **Sim run at speed 20:** the trees load during the ride. Mean 56 fps, longest frame 47–49 ms (before 33–44 ms), from the 200 m tile rebuilds.

## Open Questions

- **Building heights:** use the same canopy model for buildings later (median nDSM over the footprint as the real height)? Out of scope here; worth a follow-up change.