# Tasks

## 1. Spike: confirm MR380 FTMS (deferred until a rower is available)

Development continues with the simulated rower (3.3) in the meantime. Tasks that need the real machine (1.x, 3.4/3.6 verification, 8.2) wait for this group.

- [ ] 1.1 Scan the MR380 with nRF Connect while rowing. Verify: service 0x1826 and characteristic 0x2AD1 are listed, or the absence is recorded. If FTMS is missing, stop and re-plan `ftms-connection`.
- [ ] 1.2 Subscribe to 0x2AD1 while rowing, then idle, then row again. Save at least 20 raw notification hex dumps to `test/fixtures/mr380-rower-data.txt`. Verify: the file exists with notes on which flags appear and the notification interval.
- [ ] 1.3 Check whether data streams without writing to the Fitness Machine Control Point (0x2AD9). Verify: the result is noted in design.md (D3 or Risks), with the required command if one is needed.
- [ ] 1.4 Run the parser against the captures from 1.2. Verify: the "MR380 captures" tests in `test/ftmsParser.test.ts` run (not skipped) and pass.

## 2. Project setup

- [x] 2.1 Scaffold Vite + TypeScript + Three.js with the folder layout from design D2. Add Vitest. Verify: `npm run dev`, `npm run build` and `npm test` succeed.
- [ ] 2.2 Add `.gitignore` entries and Nextcloud sync exclusions for `node_modules/` and `dist/`. Verify: the Nextcloud client no longer lists those folders for upload.
- [x] 2.3 Write a Readme section on dev setup: `npm` scripts, `adb reverse` tablet workflow, `?sim=1`. Verify: the tablet opens the dev server on `http://localhost:5173` following those steps.

## 3. Rower data (ftms-connection)

- [x] 3.1 Implement `ftmsParser` for all Rower Data flags (D3). Verify: unit tests for each flag field and the inverted bit 0 pass. (The test against real MR380 captures is task 1.4.)
- [x] 3.2 Implement the `RowerSource` interface and metric merging with "unavailable" for fields never received. Verify: unit test where split notifications combine into one set of metrics.
- [x] 3.3 Implement `SimRowerSource` with stroke rate/pace variation, pauses, and a `speed` multiplier. It emits FTMS-encoded Rower Data packets, split over two notifications, that go through `ftmsParser` like real data (D10). Verify: unit test that distance increases monotonically at a plausible pace, and `?sim=1` drives the metrics in the browser.
- [ ] 3.4 Implement `BleRowerSource`: connect on tap with a filter on 0x1826, subscribe to 0x2AD1, plus a Control Point write if task 1.3 requires it. Verify: connects to the MR380 from Chrome on the tablet and metrics update.
- [x] 3.5 Detect missing Web Bluetooth or an insecure context and show a message that still offers the simulator. Verify: opening in Firefox shows the message and the sim link.
- [ ] 3.6 Handle disconnects with a notice and reconnect, keeping progress. Verify: switch the rower off mid-session and back on, reconnect, and progress continues from the same distance.

## 4. Session logic

- [x] 4.1 Implement session distance with a start offset and a re-offset when the reported total drops (D4). Verify: unit tests for a non-zero start distance and a monitor reset.
- [x] 4.2 Implement elapsed time that starts on the first stroke and pauses while disconnected, plus finish detection at the route length. Verify: unit tests for each case.

## 5. Route data (route-data)

- [x] 5.1 Build script part 1: fetch the Donau `waterway=river` ways via Overpass for the route bounding box, project them to the local plane (D6), stitch them, orient upstream, and trim between the Nibelungenbrücke and the Ottensheim-Wilhering power plant. Verify: the script prints the route length in the expected 12–15 km range and writes a GeoJSON debug output that looks right in geojson.io.
- [x] 5.2 Smooth and resample the path at 5 m with cumulative distance, and write `path.bin` (D7, D9). Verify: unit test that consecutive samples are 5 m ± 0.5 m apart.
- [x] 5.3 Fetch and clip the elevation model for the corridor, resample it to about 20 m, and write `terrain.bin` plus its metadata. Record the source and licence in `route.json`. Verify: the heightmap min/max is plausible (about 250 m at the river, hills about 500+ m), and the attribution text is present.
- [x] 5.4 Extract, clip and triangulate the main-channel river area polygon, and write `water.bin` and the water level. Verify: the debug render or GeoJSON shows the main channel without harbours or side arms.
- [x] 5.5 Implement the runtime route loader and `distanceToPose` with heading smoothing. Verify: unit tests for 0 m, mid-route, the exact end, and beyond the end (clamped).
- [x] 5.6 Document the route build command and data sources in the Readme. Verify: running the documented command from a clean checkout regenerates `public/routes/linz-ottensheim/`.

## 6. World (world-rendering)

- [x] 6.1 Render the chunked terrain from `terrain.bin` with height/slope vertex colours, flat shading and fog. Verify: the Linzer Pforte valley is recognisable in the browser.
- [x] 6.2 Render the water mesh at the water level and lower the terrain under it (D8). Verify: no terrain shows through the water along the whole route in a sim run at `speed=10`.
- [x] 6.3 Add a low-poly boat and oars, with the oar animation tied to stroke rate and resting when no strokes are made. Verify: at 24 spm in the sim the oars cycle 24 times per minute, and they stop when the sim pauses.
- [x] 6.4 Implement the interpolating smoother (D5) and move the boat with it. Verify: unit test that the display distance never decreases and never exceeds the last reported distance. Visually, the boat glides with no once-per-second steps.
- [x] 6.5 Implement the chase camera with smoothed heading. Verify: no sudden rotation through the river bends in a sim run.
- [x] 6.6 Measure performance on the Android tablet. Cap pixel ratio at 1.5 and tune chunk size and fog. Verify: at least 30 fps over a full sim run, checked via an fps overlay or `chrome://inspect`.

## 7. HUD (rowing-hud)

- [x] 7.1 Build the DOM overlay with distance, pace /500m, spm, elapsed time, km remaining and route name, with placeholders for unavailable metrics. Verify: values match the sim's metrics, and a never-sent metric shows the placeholder.
- [x] 7.2 Add notices for connection state, disconnects and unsupported browsers, plus data attribution. Verify: each notice appears in its scenario (see the specs), and attribution is visible.
- [x] 7.3 Build the finish screen with session summary and a new-session action. Verify: a sim run at `speed=10` reaches Ottensheim and shows total distance, time, average pace and average spm.
- [x] 7.4 Add fullscreen and landscape on session start, plus Screen Wake Lock. Verify: on the tablet the screen stays on for a 10-minute session.

## 8. Deployment and end-to-end check

- [ ] 8.1 Add a GitHub Actions workflow that deploys `dist/` to GitHub Pages. Verify: the Pages URL loads over HTTPS and `?sim=1` works there.
- [ ] 8.2 End-to-end test on the real setup: the tablet on the holder, connected to the MR380 via the Pages URL, rows at least 2 km. Verify: smooth movement, correct HUD values compared with the rower's monitor, and no sleep or disconnects.

## Workflow follow-up

- Run `openspec verify` on the change once all tasks are done.
- Archive the change after review so the four capabilities become main specs.
