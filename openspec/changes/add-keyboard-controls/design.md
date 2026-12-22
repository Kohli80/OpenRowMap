# Design

## Context

The simulated rower (`SimRowerSource`) advances its model by `interval × speed` per tick; `speed` is fixed at construction from `?speed=`. The app scales the session clock (`performance.now() × clockScale`) and the world's frame time by the same factor, so the oars and the session time match the sim's pace.

## Decisions

### K1: Speed steps, not free values
Arrow keys move through 1, 2, 5, 10, 20, 50, 100. A start value between steps (e.g. `?speed=3`) moves to the next step in the pressed direction. This keeps the factor readable and reaches 100× in six presses.

### K2: A scaled clock that rebases on change
`performance.now() × scale` jumps when the scale changes (at 60 s real time, 1× → 10× would add 9 minutes). A small `ScaledClock` keeps the scaled time at the moment of the change and continues from there with the new scale. The session uses it as its `now`.

### K3: Esc tears down to a clean state
Esc unsubscribes from the source before disconnecting it, so the Bluetooth "connection lost" notice does not appear for a deliberate stop. It then starts a fresh session without a source, resets the smoother, leaves tablet mode and shows the start screen. In fullscreen the browser consumes the first Esc to leave fullscreen; this is not overridden.

## Risks / Trade-offs

- The distance smoother sees a sudden change in update spacing and rate after a speed step; it adapts within one or two updates, so the boat may briefly lag or catch up.
