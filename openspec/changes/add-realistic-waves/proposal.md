# Realistic waves from boats and oars

## Why

The wake of the rowing boat was two ladders of blurred stripes, its foam looked like confetti, and the ships had the same made-up pattern at every speed. The reflection hardly moved with the waves, so even correct waves would not have shown.

## What Changes

- The waves behind the rowing boat and the ships come from ship-wave theory, worked out beforehand for each hull and speed.
- Blades leave rings that spread like real water waves, puddles with two whirls, and drips on the way back.
- Foam gets the pattern of floating bubbles; ships get a bow wave, breaking crests and a long, smooth, pale turbulent wake.
- Reflections bend by the direction the tilted water really mirrors.

## Capabilities

### Modified Capabilities

- `world-rendering`: waves, foam and puddles of boats, and how the reflection follows the waves.

## Impact

- New: `src/world/waveTables.ts`, `src/world/foamTexture.ts`, `tools/build-waves/build.ts`, `public/models/waves.bin` (590 KB), script `build:waves`, `test/waves.test.ts`.
- Changed: `src/world/water.ts`, `ripples.ts`, `strokeAnimator.ts`, `traffic.ts`, `world.ts`.
