# Proposal

## Why

The rower is a set of cylinders and the ships are boxes, although the rower is in the middle of the picture all the time.

## What Changes

- **Rower:** a real human body that moves with the stroke: legs, then back, then arms.
- **Racing single:** real proportions, with wing riggers, splash guard, sliding seat and shoes.
- **Ships:** barge, excursion ship and motorboat with shaped hulls, windows, railings and deck equipment.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `world-rendering`: the rower and the ships.

## Impact

- **App:** `src/world/rower.ts`, `rowerFormat.ts`, `shipModels.ts` (new), `boat.ts`, `traffic.ts`, `strokeAnimator.ts`, `world.ts`. The app loads one more file, `public/models/rower.bin` (177 KB).
- **Build:** `npm run build:rower` creates that file; it is only needed to change the body.
