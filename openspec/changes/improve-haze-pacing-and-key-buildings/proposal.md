# Proposal

## Why

- **Depth:** the haze has one colour in every direction, so hills 1 km and 4 km away look alike.
- **Speed:** when the frame rate is too low, the app takes scenery away at once and never gives it back.
- **Key buildings:** the sights people look for are the least realistic part. Curved towers in London are stepped, the Shard is matt, St Paul's has bare walls, the Mariendom is a pillar with a cone, and the towers of the Pöstlingberg basilica stand on the wrong side.

## What Changes

- **Haze:** scatters blue light most and turns warmer towards the sun. Sky and haze share one formula.
- **Distant water:** mirrors less like glass, because the waves too small to draw still count.
- **Resolution:** goes down in steps before the quality level drops, and up again when there is room.
- **London:** towers mapped as slices become one smooth skin, steep glass roofs become facades, St Paul's gets pilasters, arched windows and a ribbed dome.
- **Linz:** own models of the Mariendom and the Pöstlingberg basilica, red roofs over the wings of the Schloss, the set-back hall of the Brucknerhaus, and churches with windows, belfry openings and clocks.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `world-rendering`: haze, distant water, resolution, key buildings.
- `route-data`: church models, tower side and colours, classical surface.

## Impact

- **App:** `src/world/` (new `resolutionController.ts`, `loft.ts`, `greatChurches.ts`), `src/app.ts`.
- **Build:** both routes are rebuilt. New optional fields in `landmarks.json` and one more surface code in `parts.bin`; the format version stays 5.
