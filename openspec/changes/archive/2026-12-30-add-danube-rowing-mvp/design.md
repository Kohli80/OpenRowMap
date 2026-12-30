# Design

## Context

This is the first code in the project. Motivation and scope are in proposal.md. Requirements are in `specs/`. The constraints that shape the approach:

- **Target device:** Chrome on an Android tablet in a holder on the rower. Web Bluetooth only works in a secure context (HTTPS or `localhost`), and the user must start the connection with a tap.
- **Rower:** JOROTO MR380 water rower with a SPAX Bluetooth module. It is listed as Kinomap-compatible, but FTMS support has not been confirmed. Resistance is set by hand (water level), so the monitor cannot report it. Power and energy readings may be unreliable.
- **Update rate:** FTMS notifications usually arrive about once per second. The world has to render at frame rate.
- **Data:** the route is fixed (Linz to Ottensheim, about 12–15 km), so it can be prepared offline.

## Goals / Non-Goals

**Goals:**
- Data from the rower or the simulator reaches the screen through one shared metrics interface, so everything after it is source-independent.
- The route is a single static asset. The tablet does no GIS processing.
- The parsing and distance-to-position logic is pure and unit-testable without a browser or a rower.

**Non-Goals:**
- A generic route editor or multi-route catalogue. The build step is parameterised, but only one route ships.
- Writing to the FTMS Control Point (resistance or target control). The app only reads, unless the spike shows the rower needs a "start" command before it streams data.
- Level-of-detail streaming or a tiled terrain engine.

## Decisions

### D1 Stack: TypeScript + Vite + Three.js, static build
Three.js is enough for a heightmap, a water mesh and a boat. Vite produces a plain static bundle that any HTTPS host can serve.
- *Alternatives:* Babylon.js (heavier, no added value here), MapLibre GL 3D terrain (built for map tiles, poor control over the boat and camera), CesiumJS (globe-scale, too heavy for a tablet, needs tile streaming).

### D2 Module layout
```
src/
  rower/      RowerSource interface; BleRowerSource (Web Bluetooth), SimRowerSource
              ftmsParser.ts (pure: DataView -> partial RowerMetrics)
  session/    session state: distance offset, monotonic progress, timing, finish detection
  route/      route asset loader; distanceToPose(d) via cumulative-length table
  world/      Three.js scene: terrain, water, boat + oars, chase camera, smoother
  hud/        DOM/CSS overlay (not WebGL text): metrics, progress, notices, finish screen
tools/
  build-route/  Node script: OSM + DEM -> public/routes/<id>/
```
The HUD is plain HTML/CSS on top of the canvas. It stays sharp, it's easy to make large enough to read from the seat, and it costs nothing in the GPU budget.

### D3 FTMS parsing
`ftmsParser` follows the Rower Data field order in the Bluetooth FTMS spec, driven by the flags bits:
- bit 0 inverted: stroke rate (uint8, 0.5/min) + stroke count
- bit 1: average stroke rate
- bit 2: total distance (uint24, m)
- bit 3: instantaneous pace (s/500 m)
- bit 4: average pace
- bits 5–7: power, average power, resistance
- bit 8: energy
- bit 9: heart rate
- bit 10: MET
- bits 11–12: elapsed and remaining time

The parser returns only the fields present in the packet. The session merges them into the last-known metrics, which covers rowers that split a reading across several notifications. Unit tests use byte captures recorded from the real MR380 during the spike.

### D4 Progress = rower total distance, offset at session start
Session distance = reported total distance minus the value at session start. If the reported total ever drops (for example, the monitor is reset), the session takes a new offset so progress never goes backwards.
- *Alternative:* integrate speed from pace yourself. Rejected: it drifts from what the rower's monitor shows, and the monitor already models water-rower coasting.

### D5 Smoothing: interpolate one update behind
The display distance is interpolated between the last two received distance samples using their timestamps. Rendering runs about one update interval (about 1 s) behind the rower. This never overshoots or reverses (see the `world-rendering` spec). When updates stop, the boat comes to rest at the last value. A 1 s visual delay is not noticeable at rowing speeds.
- *Alternative:* extrapolate forward from speed. It responds faster but overshoots when rowing stops, and then has to stop short or move backwards.

### D6 Coordinates: local metric plane
The build step projects WGS84 coordinates to a local tangent plane in metres, with the origin at the route start (x = east, z = south, y = up). Over about 15 km the distortion is negligible. The app never handles latitude and longitude.

### D7 Route path
The build step:
1. Fetches the OSM `waterway=river` ways named Donau within the route's bounding box.
2. Stitches them into one line and orients it upstream.
3. Trims it between the projected start point (Nibelungenbrücke) and end point (Ottensheim-Wilhering power plant).
4. Smooths it with a Catmull-Rom spline and resamples it every 5 m.
5. Stores the resampled points with their cumulative distances.

At runtime, `distanceToPose` does a binary search on the cumulative distances and interpolates position and heading. Heading is averaged over a window of about 30 m so the camera doesn't jitter.

### D8 Terrain and water
- **Elevation data:** the Austrian 10 m DGM. data.gv.at only offers it as one file for the whole country, so the build reads it through the AWS Terrain Tiles (Terrarium, zoom 13), whose Austrian source is that same DGM. It is clipped to the route corridor (centreline ±2.5 km), resampled to 20 m (752×397 samples for Linz–Ottensheim), and stored as a 16-bit binary heightmap with its scale and offset in the metadata.
- **Terrain mesh:** split into chunks so frustum culling works. Vertex colours come from height and slope, rendered flat-shaded for the low-poly look.
- **Water:** the OSM river-area polygon (`natural=water` + `water=river`), clipped to the corridor and triangulated at build time. The water level is stored per path sample rather than as one constant: even in the Abwinden-Asten reservoir it rises about 1 m from Linz to Ottensheim. It is taken from the DEM along the centreline, median-smoothed over 500 m and forced to rise upstream. Water beyond the route ends (for example the Ottensheim reservoir above the dam, about 12 m higher) takes its level from the DEM. The build step lowers terrain vertices inside the polygon 2 m below the water level so banks don't poke through.
- **Route end:** the OSM end point lies on the dam, which is not water. The route definition has a `trimEnd` setting (300 m for Linz–Ottensheim), so the route ends in the tailwater below the power plant.
- **Fog:** distance fog hides the corridor edge. The pixel ratio is capped at 1.5 on the tablet.

### D9 Asset format
`public/routes/linz-ottensheim/`:
- `route.json`: name, length, start/end labels, water level, attribution, heightmap dimensions/scale
- `path.bin`: Float32 x, z, cumulative distance, water level
- `terrain.bin`: Uint16 heights
- `water.bin`: triangulated water mesh

Binary files keep the asset small and fast to parse. JSON is used only where people need to read the content.

### D10 Simulator
No rowing machine is available at first, so the simulator is the main data source during development. It encodes its state as real FTMS Rower Data packets, split over two notifications as many rowers do, and feeds them through `ftmsParser`. This exercises the same parsing and merging path as Bluetooth, so switching to the real rower later only swaps the source. It sends at 1 Hz. It uses a configurable stroke rate and pace with small random variation, plus pauses, so the smoothing and the stop behaviour get exercised. It is selected with `?sim=1`. With `?sim=1&speed=10`, the route can be checked end to end in minutes.

### D11 Dev and hosting
- **Production:** GitHub Pages, built by a GitHub Actions workflow.
- **Development on the real tablet:** connect it by USB and run `adb reverse tcp:5173 tcp:5173`, then open `http://localhost:5173` in Chrome. `localhost` counts as a secure context, so no certificates are needed. Chrome remote debugging (`chrome://inspect`) shows the tablet's console.

## Risks / Trade-offs

- **The MR380 may not expose FTMS, or may need a Control Point "Request Control"/"Start" write before it streams.** → Task 1 is a spike with nRF Connect before any code is written. If FTMS is missing, stop and re-plan the `ftms-connection` capability for the module's own protocol.
- **The rower may not send pace, only distance.** → Distance alone is enough for movement. The HUD can derive pace from changes in distance.
- **The Austrian DGM may be awkward to fetch or carry licence conditions.** → The fallback elevation sources in D8 use the same asset format. Attribution text lives in `route.json` (see the `route-data` spec).
- **Tablet GPU performance.** → Heightmap at about 20 m, chunk culling, fog, capped pixel ratio, flat shading. Measure frame rate on the tablet early (task in the world group).
- **OSM river polygons near Linz include harbours and side arms.** → Clip to the corridor and keep only the main channel polygon. Inspect visually after the build.
- **Repository inside a Nextcloud sync folder.** `node_modules` and build output would sync thousands of files. → Exclude them from Nextcloud sync (ignore list) in addition to `.gitignore`, or move the working copy out of the synced folder.
- **Trade-off:** the 1 s display delay (D5) in exchange for motion that never overshoots or reverses.

## Migration Plan

This is the first deployment, so there is nothing to migrate. Each release redeploys the static GitHub Pages build. Rollback is re-running the previous workflow run.

## Open Questions

- Exact route length and start/end coordinates. These are measured by the build step and don't affect the design.
- Which tablet model is the performance reference. That only affects tuning values.
- Whether simple low-poly bridges are worth a follow-up change.
