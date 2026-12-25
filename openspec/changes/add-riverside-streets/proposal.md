# Right bridge heights, streets with traffic, free camera

## Why

Ships ran through the bridges with their roofs, because deck heights were guesses. Buses and trains appeared at one end of a bridge and vanished at the other. The banks had no roads, and the camera could not be moved.

## What Changes

- **Bridge heights (`raise-bridges` in the code):** Danube decks follow the BEV laser scan; the Thames decks follow the clearances published by the Port of London Authority. Ships are lowered to real heights, and the Thames cruiser takes an arch of its own where the boat's is narrow.
- **Traffic beyond the bridges:** roads and tracks go on beyond both ends as in OpenStreetMap, with ramps, viaducts and tunnels. Vehicles fade in and out at the far ends and with distance.
- **Streets (`add-riverside-streets`):** streets of OpenStreetMap on both banks, with asphalt, markings and traffic of a density typical for their rank.
- **Camera:** drag, wheel and touch turn, raise and zoom the view; a double click or tap resets it.

Not done:

- Counted traffic: the density is typical for the kind of road, not measured.
- Traffic lights and turning: every vehicle stays on its road, and side streets do not join the main roads.

## Capabilities

### Modified Capabilities

- `world-rendering`: bridges, traffic, streets and camera.

## Impact

- New: `tools/build-route/build-bridges.ts` with `lib/bridgeDecks.ts` and `lib/streets.ts`, `src/route/bridgeUse.ts`, `src/world/streets.ts`, `src/world/cameraControls.ts`, `streets.json` of both routes.
- Changed: `bridgeTraffic.ts`, `crossings.ts`, `traffic.ts`, `shipModels.ts`, `chaseCamera.ts`, `world.ts`, the route format and `crossings.json`.
- Time per picture on the development computer: 0 to 12 % more on high quality (2560 × 1440), 2 to 6 % more on medium. Start time not longer.
