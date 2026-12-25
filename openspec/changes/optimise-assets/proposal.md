# Smaller assets, faster start

## Why

The host sends `.bin` files uncompressed and lets browsers check every file again on each visit. The first start loaded about 7 MB on the Danube and 5.6 MB in London, and the rower, waves, surfaces and base photo waited for the route.

## What Changes

- The build packs binary assets without loss and puts a checksum into the names of all assets; browsers keep them for good.
- Photos and surfaces are AVIF, encoded from the originals at the quality the JPEGs had.
- Files that every route needs, and the base photo, load at the same time as the route.
- three.js is a file of its own, which stays cached when only the app changes.

Not done: rounding coordinates (about 10 % smaller, but turns water triangles over) and GPU texture compression.

## Capabilities

### Modified Capabilities

- `route-data`: size and caching of the published assets.

## Impact

- New: `src/assets/`, `tools/build-assets/plugin.ts`, `public/_headers`, `public/404.html`, `test/assets.test.ts`.
- Changed: loaders in `route.ts`, `world.ts`, `orthoStreamer.ts`, `surfaces.ts`; route and surface build scripts; all pictures.
