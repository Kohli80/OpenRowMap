# Proposal

## Why

The app knows only one route, the Danube near Linz. A second route in a very different place shows whether the world, the route format and the build work beyond it, and gives the rower something else to look at: the Thames through London, past its best-known sights.

## What Changes

- **New route `london-thames`:** 4.1 km from 100 m before Westminster Bridge to 100 m after Tower Bridge.
- **Route choice:** on the start screen and with `?route=`; the Danube stays the default.
- **Detailed buildings:** OSM building parts with their own heights, roof shapes, colours and materials.
- **Own models** for the eleven bridges and the London Eye.
- **City river:** embankment walls instead of stones and reeds, brown water, ship lanes that fit the arches.
- **Fix:** bridge decks that slope towards the west were rolled about their axis.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `route-data`: city routes built from OSM building parts, with a drawn ground picture.
- `world-rendering`: building parts, city bridges, observation wheel, embankment walls.
- `rowing-hud`: route choice on the start screen.

## Impact

- **Build:** `tools/build-route/build-city.ts` with `lib/parts.ts` and `lib/cityGround.ts`; the Danube build is unchanged.
- **App:** new `src/route/routes.ts`, `src/world/parts.ts`, `cityBridges.ts`, `quay.ts`, `wheel.ts`. All additions to `route.json` are optional, so the format version stays 5.
- **Asset:** `public/routes/london-thames/`, 6 MB, of which 4 MB load at start-up.
