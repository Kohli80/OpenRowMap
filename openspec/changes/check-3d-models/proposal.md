# Check every 3D model

## Why

Models made in code had open ends, turned faces and parts that hang in the air. They were noticed only by chance while rowing. Four of the five motorboats in Geiranger lay on top of the first one.

## What Changes

- **Check:** every newly made ship, building, bridge or vehicle is looked at from many sides: holes, loose parts, flickering faces, broken normals. The check is started for the new model only and is not part of the normal tests, the build or the deployment.
- **Pictures:** `npm run check:models` writes a sheet of views with the faults marked.
- **Corrections** of all faults found in the existing models.
- **Moored boats** lie where the route has them, clear of each other and of the houses.
- **Foam** of oars, boat and ships fades slowly instead of going at once.
- **Bluetooth:** a window at the start tells when no rowing machine can be connected here, and what it takes.
- **Fullscreen:** a double tap switches it, and the screen stays on in it.

## Capabilities

### Modified Capabilities

- `world-rendering`: sound models, moored ships, fading foam.
- `rowing-hud`: window about missing Bluetooth, fullscreen by double tap.

## Impact

- New: `tools/check-models/`, `test/models/`, `test/moored.test.ts`, `src/rower/platform.ts`, `src/hud/bluetoothDialog.ts`.
- Changed: the models, traffic, water, ripples, menus, Readme, CLAUDE.md.
