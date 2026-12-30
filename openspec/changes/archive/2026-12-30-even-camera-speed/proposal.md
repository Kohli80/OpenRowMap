# Even speed of the camera

## Why

Ships that passed the boat seemed to brake and speed up with the strokes. The ships were steady; the camera was not. It followed the reported metres, which come in whole numbers and with many machines only while the blades pull. Besides, every 5 m the camera and all ships stopped for a frame and then leapt, because the path used a rounded distance between its samples.

## What Changes

- **Distance:** the metres of each report are spread over a little more than two strokes. The length of a stroke follows the reported rate slowly.
- **Start:** from rest the metres are spread over less, so the boat answers the first strokes.
- **Path:** the distance between samples is worked out from the length of the path.
- **Names of sights and next bridge** go by the place of the boat in the picture.

The picture runs about 3 to 4 seconds behind the rowing machine (before: 1 to 2). The values of the ride are not delayed.

## Capabilities

### Modified Capabilities

- `world-rendering`: even speed of the camera.

## Impact

- Changed: `src/world/distanceSmoother.ts`, `src/route/route.ts`, `src/app.ts`, tests, Readme.
