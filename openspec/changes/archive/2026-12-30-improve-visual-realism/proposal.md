# Proposal

## Why

The trees now stand where they really stand, but the world around them still looks flat and synthetic:
- **Light:** the scene is lit almost evenly from all sides (a strong hemisphere light), and the colours go to the screen without tone mapping. Nothing has depth, and bright areas clip.
- **Ground under trees:** under the 3D crowns the aerial photo shows the sunlit crown tops seen from above, so the ground there is bright green instead of shaded.
- **Terrain:** the mesh has 20 m cells, so the banks, dams and the towpath are smoothed away, and trees on the banks float or sink.
- **Water:** the river has one colour from bank to bank; banks do not show shallow water.
- **Sky:** a plain gradient without clouds.
- **Buildings:** heights come from OSM tags or guesses by building type, so the city skyline is wrong in many places.

The laser scan data from the BEV (surface and terrain model at 1 m) that the build already reads for the trees can fix the terrain, the ground shading and the building heights at no cost at runtime. Lighting, water and sky need only cheap shader changes. Everything must still run on the Android tablet.

## What Changes

- **Ground occlusion baked into the detail imagery:** ground under tree crowns and right next to buildings is darkened in the detail orthophotos during the build. The photo already holds the real cast shadows for the sun direction the app uses, so the build adds no cast shadows.
- **Finer terrain from the laser scan:** the terrain grid gets 10 m cells. Heights within 1.5 km of the path come from the BEV terrain model (DTM). Chunks near the camera are drawn at 10 m, far chunks at 20 m, without cracks between them.
- **Tone mapping and light balance:** the renderer uses filmic tone mapping. The light comes more from the sun and less from all around, so slopes and crowns show their form.
- **Water near the banks:** shallow water near the banks gets a lighter, murkier colour, and the waves calm down there.
- **Sky with clouds:** a brighter haze towards the sun, a deeper blue overhead, and a layer of drifting clouds, which the water also mirrors.
- **Building heights from the laser scan:** the build measures each building's height from the surface model over its footprint, and uses it unless OSM tags give a height.
- The route format version stays 5: the terrain cell size is already in the metadata.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `route-data`: finer terrain from the laser scan, ground occlusion in the detail imagery, building heights from the laser scan.
- `world-rendering`: terrain level of detail, tone mapping and light balance, shallow water near the banks, clouds.

## Impact

- **Build:** `tools/build-route/build.ts`; new `lib/terrainAls.ts`, `lib/groundLight.ts`, `lib/buildingHeights.ts`. More laser scan blocks are fetched (DTM and DSM out to 1.5 km), so the first build takes longer.
- **App:** `src/world/terrain.ts`, `world.ts`, `sky.ts`, `water.ts`, a shared `sun.ts`.
- **Asset:** `terrain.bin` grows from 0.6 to 2.6 MB (start-up budget 10 MB). The detail images change.
- **Performance:** the frame rate is measured at three places against the previous build. The target is within 10 %, because the finer terrain near the camera adds triangles.