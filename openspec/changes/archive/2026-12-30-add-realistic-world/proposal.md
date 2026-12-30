# Proposal

## Why

The MVP world is terrain shaded with green and grey colour ramps plus a flat blue water surface. Linz, the bridges, houses and the forests along the Danube are missing, so the ride does not feel like the real stretch of river. Austria publishes free aerial imagery (basemap.at, CC BY 4.0), and OpenStreetMap holds the buildings, forests and bridges, so the route can look like the real place without any service at runtime.

## What Changes

- The route build downloads basemap.at orthophotos and writes them as textures at several resolutions: a low-resolution base image for the whole terrain, plus detail images per terrain chunk near the river.
- The route build extracts OSM building footprints with heights, forest and wood areas, and bridges and weirs across the route's water, and writes them into the route asset.
- The terrain shows the orthophoto instead of colour ramps. Detail textures load and unload with the boat's position.
- Buildings appear as 3D blocks on the terrain. Their roofs show the orthophoto, so roof colours match the photo.
- Trees appear as low-poly 3D trees inside forest areas near the boat, so the banks have a real silhouette from water level.
- Bridges and weirs on the route appear as 3D structures.
- The water gets moving waves, sun glints and reflections of the banks and sky, in a colour close to the Danube.
- The boat leaves a V-shaped wake, and the blades leave spreading ripples where they enter and leave the water.
- The sky becomes a sky with a sun, with matching light and distance haze.
- The app picks a quality level that keeps at least 30 fps on the tablet: it drops reflections, tree range and texture detail when the frame rate is too low. `?quality=low|medium|high` forces a level.
- The attribution adds basemap.at.
- **BREAKING** (route asset only): the route asset gets new files and a `version: 2` in `route.json`. The app no longer loads version 1 assets; the Linz–Ottensheim route is rebuilt.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `route-data`: the route asset additionally carries aerial imagery, buildings, vegetation areas and river crossings, with attribution for basemap.at and a size budget.
- `world-rendering`: the world is rendered realistically (orthophoto terrain, buildings, trees, bridges, reflective water, sky) instead of stylised, and adapts its quality to keep the frame rate.

## Impact

- `tools/build-route/`: new steps for orthophoto tiles, buildings, vegetation and crossings; new dev dependency `sharp` for JPEG decode and encode.
- `public/routes/linz-ottensheim/`: new files `ortho/…`, `buildings.bin`, `vegetation.bin`, `crossings.json`; size grows from about 1.5 MB to an estimated 30–40 MB, almost all of it detail textures loaded on demand.
- `src/route/`: format version 2 and loaders for the new files.
- `src/world/`: terrain material, new modules for buildings, trees, crossings, water shader, sky and quality control; `earcut` moves from a dev dependency to a dependency for runtime roof triangulation.
- `src/appParams.ts`: new `quality` parameter. Readme: data sources, licence and debug parameter.
- Network: the build fetches roughly 2,000–3,000 basemap.at tiles once and caches them; the app still needs no map service at runtime.
