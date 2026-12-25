# Realistic buildings, bridges and ships

## Why

Walls, bridges and ships were drawn in plain colours. From the boat, bridges pass a few metres overhead and ships close by, where missing texture shows most. Buildings are 60 to 300 m away, where flat rooflines and windows without depth gave them away as boxes.

## What Changes

- Photo-scanned surfaces (plaster, brick, concrete, stone, steel, sheet metal, wood, roof tiles; CC0, Poly Haven) on walls, bridges, quays, landmarks and ships, with rain streaks and a wet, green foot at the water.
- Facades as offices, blocks of flats with balconies or old houses with ornament; windows lie back in the wall and carry shadows.
- Parapets, lift housings, ventilators, chimneys and dormers on roofs near the river; painted plaster in the colours usual along the Danube where the map gives none.
- Railings, girders and cross beams on bridges, ribs in iron arches, light from the waves on their undersides.
- Ships with window frames, doors, portholes, fenders, rust, waterline and passengers; the rowing boat's lacquer mirrors the sky.

## Capabilities

### Modified Capabilities

- `world-rendering`: look of buildings, bridges, quays and boats.

## Impact

- New: `src/world/surfaces.ts`, `surfaceList.ts`, `roofDetails.ts`, `fineDetail.ts`, `tools/build-surfaces/build.ts`, `public/textures/surfaces.jpg` (453 KB), script `build:surfaces`, `test/surfaces.test.ts`.
- Changed: `facade.ts`, `buildings.ts`, `mesher.ts`, `crossings.ts`, `cityBridges.ts`, `quay.ts`, `parts.ts`, `landmarks.ts`, `meadow.ts`, `shipModels.ts`, `traffic.ts`, `boat.ts`, `world.ts`.
