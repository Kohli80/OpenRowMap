# Keep the rowing machine connected when the route changes

## Why

Whoever has connected the rowing machine and then chooses another route has to connect it again, through the browser's device picker. The connection is lost twice on the way: the app drops it when a ride is left, and the browser drops it because choosing a route loads the page again.

## What Changes

- **Connection stays:** a connected rowing machine stays connected in the menus, after the finish, and when another route or direction is chosen.
- **Second menu stays:** with a connected machine it offers "Losrudern mit ‹Gerätename›" in place of connecting; light, weather and names can be chosen as before. No device picker.
- **Disconnecting on purpose:** new button "Trennen" in the second menu. "Anderes Gerät wählen" and closing the app disconnect as before.
- **Machine gone while in a menu:** no error message; the second menu offers connecting again.
- **Two pages:** an outer page that stays holds Bluetooth, fullscreen, history and address. The app itself runs inside it in an iframe, which alone is loaded again for another route.

Not included: connecting by itself after the app was closed or reloaded, and changing the 3D world without loading a page.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ftms-connection`: how long a connection lasts, and what ends it.
- `rowing-hud`: second menu with a connected rowing machine.

## Impact

- New: page of the app inside the frame (`ride.html`), outer page and the object it shares with the inner one, tests.
- Changed: `index.html`, `src/main.ts`, `src/app.ts`, `src/backButton.ts`, `src/tabletMode.ts`, `src/hud/hud.ts`, `src/rower/bleRower.ts` and `connectError.ts` (telling errors apart), `vite.config.ts`, perhaps `tools/build-assets/plugin.ts`.
- Notes: Readme, and the browser recipe in `CLAUDE.md`, because the screens are then inside a frame.
- No new dependencies. Saved rides and settings stay valid (same origin).
