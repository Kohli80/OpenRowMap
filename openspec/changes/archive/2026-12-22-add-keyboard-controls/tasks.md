# Tasks

## 1. Keyboard controls

- [x] 1.1 Make the simulated rower's speed changeable while it runs and add the speed steps (K1). Verify: unit tests for the steps, the clamp at 1 and 100, start values between steps, and that a tick advances by the new speed.
- [x] 1.2 Add `ScaledClock` (K2) and use it for the session clock. Verify: unit test that the time stays continuous when the scale changes.
- [x] 1.3 Handle Arrow Up/Down in the app for the simulated rower and show the factor in the connection label. Verify: in the browser with `?sim=1`, the label and the boat's pace change per key press and the elapsed time does not jump.
- [x] 1.4 Handle Esc: stop the source, leave tablet mode, show the start screen (K3). Verify: in the browser, Esc during a sim session shows the start screen and the simulation can be started again.
- [x] 1.5 Document the keys in the Readme. Verify: tsc, tests, build and `openspec validate --strict` pass.
