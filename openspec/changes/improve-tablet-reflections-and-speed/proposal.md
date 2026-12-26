# Reflections on the tablet, faster start and lighter terrain

## Why

At the level used on tablets the water mirrored only the colours of the sky; banks, trees and bridges were missing. The start stood still while shaders were compiled, and the fjord spent most of its frame time on the terrain. At the highest level the boat deck was speckled, and beside the hull dark lines looked like cracks in the water.

## What Changes

- Level `medium` mirrors banks, trees and bridges in the water, in a smaller picture without smoothing. Low buildings far away are left out where the waves hide them.
- New level `basic`: `medium` without the mirror image. The app falls back to it before it gives up trees and detail images.
- Terrain: one shared material for all chunks without a detail image, fewer triangles for flat ground beyond 2.3 km, no cracks.
- Shaders are compiled while the route loads, before the first picture.
- The pictures of the trees are worked out beforehand (`npm run build:trees`) instead of at every start.
- No speckles on the boat deck. Riggers and oar shafts are no longer mirrored, and the shafts no longer look dotted from behind.

## Capabilities

### Modified Capabilities

- `world-rendering`: mirror image at level `medium`, level `basic`, start without a standstill, terrain far away.

## Impact

- New: `src/world/warmUp.ts`, `src/world/mirrored.ts`, `tools/build-trees/`, `public/textures/trees.bin`.
- Changed: `src/world/quality.ts`, `water.ts`, `terrain.ts`, `orthoStreamer.ts`, `buildings.ts`, `trees.ts`, `treeAtlas.ts`, `boat.ts`, `world.ts`.
- The mirror image costs frame time at `medium`; the lighter terrain and the smaller picture win part of it back.
