# Proposal

## Why

Indoor rowing on the JOROTO MR380 is monotonous: the monitor only shows numbers. Commercial apps (Kinomap) offer scenery but are closed and subscription-based. OpenRowMap turns the rower's own Bluetooth FTMS data into a stylised 3D journey along a real river, starting with the Danube from Linz upstream to Ottensheim, running entirely in the browser on an Android tablet.

## What Changes

- New browser app (static site, served over HTTPS) that connects to the rower via Web Bluetooth and reads FTMS Rower Data.
- A simulated rower mode (`?sim=1`) that produces realistic FTMS-like data for development without rowing.
- A preprocessing pipeline (run once on a PC) that builds a static route asset from OpenStreetMap river geometry and an Austrian elevation model for the Linz → Ottensheim stretch.
- A stylised low-poly 3D world (terrain, river surface, boat, chase camera) where the boat's position along the route follows the rower's reported total distance, smoothed to frame rate.
- A heads-up display with distance, pace, stroke rate, elapsed time and remaining distance, plus a finish screen with session stats at the end of the route.
- Tablet-friendly session handling: connect button, fullscreen/landscape, screen wake lock.

Out of scope for this change: buildings, bridges as 3D models, ghost boat / racing, saving or resuming sessions, heart-rate display, live map-tile streaming, routes other than Linz → Ottensheim, Raspberry Pi bridge, iOS support.

## Capabilities

### New Capabilities

- `ftms-connection`: Connecting to an FTMS rowing machine via Web Bluetooth, parsing Rower Data notifications into rowing metrics, handling disconnects, and providing a simulated rower source.
- `route-data`: Building and loading a prepared route asset (river centreline, river area, terrain heightmap, metadata) for a real river stretch.
- `world-rendering`: Rendering the stylised 3D world and moving the boat and camera along the route according to rowed distance.
- `rowing-hud`: Showing live rowing metrics, route progress and the end-of-route finish screen.

### Modified Capabilities

None (first change in the project).

## Impact

- New codebase: TypeScript + Vite + Three.js web app, plus a Node-based preprocessing script.
- External data: OpenStreetMap (ODbL) and Austrian 10 m DEM (open licence, attribution required); both shown in an attribution notice.
- Hosting: needs an HTTPS static host (e.g. GitHub Pages) because Web Bluetooth requires a secure context.
- Hardware/browser: Chrome on Android tablet (Web Bluetooth); JOROTO MR380 FTMS support still to be confirmed by a spike.
