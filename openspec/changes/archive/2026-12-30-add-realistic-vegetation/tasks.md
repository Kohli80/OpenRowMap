# Tasks

## 1. Laser scan data in the build

- [x] 1.1 Add `lib/laea.ts` (EPSG:3035 forward and inverse). Verify: unit test against known points (Linz start: E 4,640,072, N 2,810,159) to within 1 m, and the round trip.
- [x] 1.2 Add `lib/cog.ts`: BigTIFF IFD reader, block range fetch with disk cache, LZW and floating-point predictor decoding (V1). Verify: unit tests with a small LZW-encoded float block made in the test; a live read of one block of the BEV DSM gives heights between 235 and 1,141 m.
- [x] 1.3 Sample DSM and DTM onto the 1 m local grid within 1 km of the path, and build the canopy height model with the masks (V2, V3). Verify: the debug image `canopy.png` shows the bank woods; building footprints and water are 0.

## 2. Trees and shrubs in the route asset

- [x] 2.1 Detect trees and shrubs (V4). Verify: unit tests on synthetic canopy (two cones give two trees with the right heights and radii; a box-shaped building gives none; a low hedge gives shrubs).
- [x] 2.2 Write the tree chunks, route format version 5, attribution, checks for median height, maximum height and forest density, and the budget thinning (V5). Verify: the route build passes; route tests decode version 5 and reject version 4.

## 3. Trees at runtime

- [x] 3.1 Load tree chunks near the boat and place instances from them, with the forest mask as fallback (V6). Verify: unit test of the chunk decoder and the selection; in the browser the trees load during a sim run at `speed=20` without stalls.
- [x] 3.2 Soft broadleaf crowns, two-cone conifers, shrubs, photo colours and wind (V6). Verify: screenshots of the banks near Urfahr, Puchenau and Ottensheim; no facets on near crowns.

## 4. Meadows

- [x] 4.1 Add the meadow detail to the terrain shader (V7). Verify: a close screenshot of a bank meadow shows fine variation; a distant one is unchanged.

## 5. Checks

- [x] 5.1 Readme (laser scan source, tree files, format version 5), tsc, tests, build, `openspec validate --strict`, and GPU fps against the previous build at three places. Verify: all pass; fps within 5 %.
- [x] 5.2 Check on the Android tablet: a sim run along the wooded banks at 30 fps or more. (User, on the tablet.)