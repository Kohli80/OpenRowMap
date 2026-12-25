# Piers and pylons of the VOEST-Brücke where they really stand

## Why

Piers were spread evenly, every 60 m for each deck and footpath, so a row of them stood in the Danube. The real main bridge has one river pier, each bypass two. The pylons had the wrong shape and place.

## What Changes

- A layout in the landmark list names the rows of piers and the pylons. Positions and heights come from the BEV laser scan and agree with the published spans.
- One central pylon of 69 m with three pairs of cables on the main bridge; one of 36 m at the outer edge of each bypass.
- Decks side by side share a pier. Slip roads no longer lead traffic back over the river.

Assumed: three cables per side on the bypass pylons, and the piers of the bypasses on the left bank in line with those of the main bridge.

## Capabilities

### Modified Capabilities

- `world-rendering`: bridges.

## Impact

- New: `tools/build-route/lib/bridgeLayout.ts`.
- Changed: `build-bridges.ts`, `landmarks.ts`, `crossings.ts`, `bridgeStyles.ts`, the route format, `crossings.json` and `streets.json` of the Danube route.
