# Shadows, sky light and livelier houses and trees

## Why

Nothing but painted patterns threw shadows, and alleys, bridge undersides and the foot of walls were as bright as open ground. Studies of what makes pictures look real put soft shadows and rough surfaces first, before more objects or shapes (Rademacher et al., 2001).

## What Changes

- Everything that stands still throws sun shadows and hides part of the sky. The sun never moves, so one picture of the world from above holds both. It is renewed every 100 m, a stage per frame, and costs each material one texture lookup.
- Stronger warm sun, weaker bluish sky, and warm light thrown back by the ground.
- Boat, rower and ships throw moving shadows; on low quality only the simpler shadow on the water remains.
- Leaves let the sun through and crowns are darker inside; city trees have bare trunks.
- Windows lie back in the wall and show drapes; walls have soot, mended plaster, damp feet and tracks of rain. Houses by the river get cornices, sills and balconies as real shapes.

Not done:

- Pictures of trees from many angles: the tree pictures are drawn at the start, so they would take many times the memory and start time.
- Shadows on ground and roofs of the Danube route: the aerial photo already shows them.

## Capabilities

### Modified Capabilities

- `world-rendering`: shadows, sky light, houses and trees.

## Impact

- New: `src/world/shade.ts`, `src/world/wallDetails.ts`, `test/shade.test.ts`.
- Changed: `atmosphere.ts`, `quality.ts`, `terrain.ts`, `water.ts`, `trees.ts`, `treeAtlas.ts`, `facade.ts`, `buildings.ts`, `world.ts`.
- Time per picture on the development computer: 11 to 13 % more on high quality (2560 × 1440), about 14 % more on medium. Start time unchanged within the spread of the measurements.
