# Start screen first

## Why

The start screen came only when the route chosen last had loaded with all of its 3D world. Until then the page stayed empty, and whoever wanted another route had to wait for the wrong one first.

## What Changes

- **Order:** the start screen with the choice of the route shows as soon as the page opens; the route chosen last loads behind it.
- **While loading:** route, light, weather and protocol can be chosen. The buttons that start a ride wait, and a line says that the route is loading or could not be loaded.
- **Taps while loading:** the world is built in small pieces, so the page answers in between. Before, it stood still for up to 2.3 s on a PC.
- **Way back:** on a tablet, going back ended the page in the middle of a ride. Now it leads to the start screen first; only from there it leaves the page.
- **Place:** the choice of the route is the first row, right below the title.

`?sim=1` and `?at=` still go past the start screen; they are for development.

## Capabilities

### Modified Capabilities

- `rowing-hud`: when the start screen appears and how to get back to it.

## Impact

- New: `src/backButton.ts`, `src/breathe.ts`, with tests.
- Changed: `src/world/world.ts`, `terrain.ts`, `buildings.ts`, `parts.ts`, `landmarks.ts`, `warmUp.ts` (work in pieces); `src/app.ts`, `src/hud/hud.ts`, `src/route/routes.ts` (full names of the routes), `test/hud.test.ts`, Readme.
