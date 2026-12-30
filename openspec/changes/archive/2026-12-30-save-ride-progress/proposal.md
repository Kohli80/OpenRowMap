# Go on with an unfinished ride

## Why

Whoever stopped on the way had to begin the route again. After the finish, the only way on was the same route once more.

## What Changes

- **Saved ride:** the browser remembers for each route how far a ride has got, with its time and strokes.
- **Question:** for a route with an unfinished ride the start screen asks whether to go on or to start again. Going on is chosen at first; the boat already lies at that place behind the start screen.
- **Simulation:** it saves its rides too, but never replaces or clears one from a rowing machine.
- **Finish:** the button of the summary leads to the start screen instead of starting the same route again.

`?sim=1` always begins at the start of the route, as before.

## Capabilities

### Modified Capabilities

- `rowing-hud`: question on the start screen, way on from the finish screen.

## Impact

- New: `src/session/savedRide.ts`, `test/savedRide.test.ts`.
- Changed: `src/session/session.ts`, `src/app.ts`, `src/hud/hud.ts`, `src/hud/hud.css`, tests, Readme.
