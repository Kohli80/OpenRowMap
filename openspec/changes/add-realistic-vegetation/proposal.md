# Proposal

## Why

Trees, shrubs and meadows are the weakest part of the world. In the screenshots:
- **Trees** are faceted balls and cones in one saturated green that does not match the aerial photo under them.
- **Placement:** trees stand only inside OSM forest polygons, at hashed random positions. Riverbank woods, rows of trees, park trees and single trees are missing, so long stretches of bank are bare grey strips.
- **Shrubs:** there are none.
- **Meadows** are the aerial photo at 0.8 m per pixel and look flat and washed out close to the boat.

Austria publishes airborne laser scanning data nationwide and openly: the BEV surface model (DSM) and terrain model (DTM), each at 1 m, under CC BY 4.0. Their difference is the height of everything above the ground. From it the build can find each real tree, its height and its crown width, and the shrubs. Together with the tree colours from the aerial photo, the vegetation then stands where it really stands, is as tall as it really is, and has the colours of the photo.

## What Changes

- **Laser scan data in the build:** the route build reads the BEV ALS DSM and DTM (Stichtag 15.09.2025) for the river corridor. It uses HTTP range requests on the cloud-optimised GeoTIFFs: one 50 km tile of 6–10 GB per layer, of which only the needed 512 × 512 m blocks are fetched and cached.
- **Real trees and shrubs:** a canopy height model (DSM − DTM) at 1 m, with buildings and water masked out.
  - **Trees:** found as local maxima with a height-dependent search window. Each tree gets its position, height, crown radius, type (broadleaf or conifer) and its colour from the aerial photo.
  - **Shrubs:** low vegetation from 0.8 to 3 m.
  - **Extent:** within 1 km of the path.
- **Softer, coloured, moving crowns:** crowns get rounded shading instead of facets and take each tree's colour from the photo. Leaves move slightly in the wind. Conifers keep their pointed shape. Shrubs are drawn as low irregular clumps.
- **Meadows with detail:** near the camera the terrain shader adds fine grass and soil variation on top of the aerial photo, where the photo is green. The colours stay those of the photo.
- **BREAKING:** route format version 5.
  - The asset gains tree and shrub files per terrain chunk (`trees/<row>_<col>.bin`), loaded near the boat like the detail imagery.
  - The forest mask stays as a fallback for routes without laser scan data.
  - Assets of version 4 are rejected; the Linz–Ottensheim asset is rebuilt.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `route-data`: the asset carries trees and shrubs derived from laser scan data, with attribution.
- `world-rendering`: trees and shrubs are drawn from that data with photo colours, soft crowns and wind; meadows get close-range detail.

Both capabilities have no main spec yet; they are introduced by changes that are still open. This change therefore uses ADDED requirements only.

## Impact

- **New build modules:** `tools/build-route/lib/cog.ts` (BigTIFF/COG block reader with LZW and floating-point predictor, disk cache), `lib/laea.ts` (EPSG:3035 projection) and `lib/canopy.ts` (canopy height model, tree and shrub detection).
- **Build script:** `tools/build-route/build.ts` gains a new step, new checks and the attribution.
- **Route format and loader:** `src/route/routeFormat.ts` and `src/route/route.ts` move to format version 5, with tree chunk metadata and a decoder.
- **Runtime:** `src/world/trees.ts` loads tree chunks and changes the crown models, colours and wind; `src/world/terrain.ts` gets the meadow detail.
- **Asset:** `public/routes/linz-ottensheim/` is rebuilt; the tree files count only towards the total size budget, because they are loaded during the ride.
- **Build cache:** a first build downloads an estimated 150–300 MB of laser scan blocks into `tools/build-route/cache/als/`, which is not committed.
- **Readme and tests** are updated. The frame rate on the tablet must stay within budget: more trees near the boat, but the same instancing and level of detail.