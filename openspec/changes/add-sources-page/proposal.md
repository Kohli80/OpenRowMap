# Sources and licences in the app

## Why

The app names the map and height data in one small line at the bottom, which is cut off where it does not fit. Textures, the rower's body, the program libraries and the literature are named only in the Readme. The licences of the libraries ask for their full text in every copy.

## What Changes

- **Menu entry:** the start screen gets the button **Quellen & Lizenzen**.
- **Page:** it lists maps and heights of all three routes, textures and models, program libraries, the sources of the Bluetooth protocols, and the literature. Each entry says what it is used for and names the licence where there is one, with links to both where they are on the web.
- **Licence texts:** the full texts of the bundled libraries are part of the page, taken from the installed packages, so they stay current.
- **Way back:** a button that is always in sight, or Esc.

The line at the bottom stays.

## Capabilities

### Modified Capabilities

- `rowing-hud`: new page with sources and licences.

## Impact

- New: `src/hud/sources.ts` (the list), `src/hud/sourcesPage.ts`, `src/hud/sourcesPage.css`, `test/sources.test.ts`.
- Changed: `src/hud/hud.ts`, `src/app.ts`, Readme.
