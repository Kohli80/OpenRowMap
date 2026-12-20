# Proposal

## Why

The buildings along the Danube are extruded OSM footprints with plain walls in one colour and flat roofs. From the chase camera they read as blocks: houses in Urfahr, Puchenau and Ottensheim look like boxes, and blocks of flats look the same as warehouses. Facades, roof shapes and a little shading are what make a town recognisable at this distance, and they can be added without new data sources or a new render pass.

## What Changes

- **Facades with windows:** walls show rows of windows per storey, drawn in the shader from the building's height and storey count. The ground floor differs from the upper floors. Window size, spacing and tint vary per building. Industrial buildings, garages and sheds get few or no windows. Windows fade into the wall colour with distance so they do not shimmer.
- **Pitched roofs:** small residential buildings and every building tagged `roof:shape=gabled` or `hipped` get a gabled or hipped roof instead of a flat one. The roof keeps showing the aerial photo, so real roof colours stay.
- **Shaded bases and inner corners:** walls darken towards the ground and into inside corners of the outline, so buildings sit on the ground instead of floating on it.
- **Wall colours:** walls use `building:colour` from OSM where it is tagged, otherwise a plaster palette for houses and flats and a grey/metal palette for industrial buildings.
- The route asset stores per building its kind, storey count, roof shape, roof height and wall colour. **BREAKING:** route format version 3; assets of version 2 are rejected and the Linz–Ottensheim asset is rebuilt.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `world-rendering`: adds requirements for facades with windows, pitched roofs, shaded bases and corners, and wall colours. The existing "Buildings in 3D" requirement stays as it is.
- `route-data`: adds a requirement that the route asset carries the building attributes needed for that appearance.

Both capabilities have no main spec yet; they are being introduced by `add-danube-rowing-mvp` and `add-realistic-world`, which are still open. This change therefore uses ADDED requirements only.

## Impact

- `tools/build-route/lib/buildings.ts`, `tools/build-route/build.ts`: read `roof:shape`, `roof:height`, `roof:levels`, `building:levels`, `building:colour` and the building type; decide the roof shape; new checks.
- `src/route/routeFormat.ts`, `src/route/route.ts`: building record with the new attributes, format version 3.
- `src/world/buildings.ts`: pitched roof geometry, wall attributes for the facade shader (position along the wall, height above ground, corner shading), new wall material.
- `public/routes/linz-ottensheim/`: rebuilt asset; buildings.bin grows by roughly 0.3 MB, still within the 60 MB budget.
- Tests for parsing, roof decision, roof geometry and the new format; Readme note on building appearance.
- Frame rate: wall shading moves from a Lambert material to a custom shader. The tablet budget (30 fps, automatic quality) must still hold.
