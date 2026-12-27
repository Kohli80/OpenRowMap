# Draw only what shows

## Why

Every frame the graphics card got about a million triangles, half of them for ground and houses that never show from the river, for the river bed, for far ground in needless detail and for bridges behind the camera. That time is missing on the tablet.

## What Changes

- **Seen from the river:** a tool works out once per route which ground and houses can show (`seen.bin`); the rest is drawn only from high cameras and for the shade.
- **Ground:** as many triangles as its shape needs, finer near the boat.
- **Outside the picture:** no vehicles, and only the visible stretch of water, quay and bridges.
- **Order:** boat, ships and water first, the ground from near to far.
- **Waterfalls** are drawn once instead of twice; **rain** has no shadow map; **mist and rain** end the view where the haze hides everything, except in the fjord.
- **Trees** are chosen faster, and only when needed.
- **Failed downloads** wait before they are repeated and no longer hold up the others.
- **Debug display** counts all passes.
- **Guide** for new routes in the Readme.

## Capabilities

### Modified Capabilities

- `world-rendering`: draws only what shows, repeats failed downloads.

## Impact

- New: `src/route/seen.ts`, `src/world/groundMesh.ts`, `src/world/riverRange.ts`, `src/world/upload.ts`, `src/assets/retry.ts`, `tools/build-seen/`, `public/routes/*/seen.bin` (1.2 MB for all three together).
- Changed: terrain, buildings, trees, bridge traffic, bank, falls, shade, detail images, world, Readme, CLAUDE.md.
