# Proposal

## Why

Testing with the simulated rower means watching the boat for minutes at one fixed speed, chosen up front with `?speed=`. To check a stretch of the route quickly, or to slow down again to look at details, the page has to be reloaded with a new parameter. There is also no way back to the start screen once a session runs, short of reloading the page.

## What Changes

- **Arrow Up / Arrow Down** raise and lower the simulation speed in steps (1×, 2×, 5×, 10×, 20×, 50×, 100×) while the simulated rower runs. The session clock, the rowed distance and the stroke animation keep running smoothly through the change. The connection label shows the current factor, e.g. "Simulation ×10".
- **Esc** ends the current session, stops the rower source (simulated or Bluetooth), leaves tablet mode and shows the start screen.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ftms-connection`: adds a requirement for changing the simulation speed with the keyboard.
- `rowing-hud`: adds a requirement for returning to the start screen with Esc.

Both capabilities have no main spec yet; they are introduced by `add-danube-rowing-mvp`, which is still open. This change therefore uses ADDED requirements only.

## Impact

- `src/rower/simRower.ts`: speed can be changed while running; speed steps.
- `src/session/scaledClock.ts` (new): a scaled clock that stays continuous when the scale changes.
- `src/app.ts`: keyboard handler, stop-and-return-to-start flow.
- `src/hud/hud.ts`: connection label with the speed factor.
- Tests and Readme.
