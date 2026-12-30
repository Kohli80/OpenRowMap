# New HUD and menus, routes in both directions

## Why

The menus were a long card over the picture, and the values stood on dark plates. Sights went by without a name, a ride could not be paused, and every route could be rowed one way only.

## What Changes

- **Menus:** a white board at the left edge with the live picture beside it. First the route with the course of its river, then light, weather and rowing machine.
- **Ride:** large pace, three smaller values, the river with the boat on it, the way still to go and the next bridge. No plates.
- **Names of sights** in the picture, one at a time for 6 seconds; a switch turns them off.
- **Pause** with a button; the next stroke goes on.
- **Other direction:** each route can be rowed from its end to its start, with a saved ride of its own.
- **Icon** for the browser tab and the home screen: a scull from above.

The world is built as before; only the boat goes the other way, and ships keep their directions.

## Capabilities

### Modified Capabilities

- `rowing-hud`: menus, values, names of sights, pause, direction.

## Impact

- New: `src/route/courses.ts`, `src/route/bridgesAhead.ts`, `src/world/sights.ts`, `src/hud/dom.ts`, `src/hud/riverCourse.ts`, `src/hud/sightName.ts`, icons in `public/`, tests.
- Changed: `src/hud/`, `src/app.ts`, `src/session/session.ts`, `src/route/`, `src/world/world.ts`, `src/world/traffic.ts`, `src/world/ripples.ts`, Readme, CLAUDE.md.
- New dependency: `@fontsource/barlow-semi-condensed` (OFL 1.1).
