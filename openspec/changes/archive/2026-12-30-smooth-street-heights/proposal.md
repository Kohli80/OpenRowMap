# Streets with an even course

## Why

Vehicles on the streets beside the river jumped up and down. The asphalt took the highest of three ground heights every 6 m, and the measured ground jumps by up to 4 m on the Danube and more on the fjord where a road runs along the foot of a slope.

## What Changes

- **Even course:** the route build gives every street a smooth height course. Outliers do not count, ups and downs shorter than 110 to 260 m (by rank) vanish, and no road is steeper than its rank allows. Streets meet at the same height, and roads beyond a bridge start at the height of its deck.
- **Ground fitted to the roads:** cuttings and embankments let the ground end 0.1 to 0.35 m below the asphalt. The river bed, the shore, the quays, tunnels and the ground under landmarks stay as they are, and no embankment buries a house.
- **Walls:** where a street still stands clear of the ground, a wall closes the gap.
- **Repeatable build:** the build remembers the measured ground, so a second run starts from it again and gives the same files.

Not done:

- Real road heights: the course is a smooth one through the measured ground, not surveyed.
- Road bridges over side streams, such as in the gorge at the Geirangerfjord, are embankments.

## Capabilities

### Modified Capabilities

- `world-rendering`: height course of streets.

## Impact

- New: `tools/build-route/build-roads.ts` with `lib/roads.ts`, `tools/build-route/ground/*.bin`, `npm run build:roads`.
- Changed: `streets.ts`, `bridgeTraffic.ts`, `bridgeUse.ts`, the route format (`heights` in `streets.json`), and terrain, streets, crossings and buildings of all three routes.
