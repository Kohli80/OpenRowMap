# Show power and pulse

## Why

Many rowing machines send watts, and the pulse when a strap is worn. The app read both but did not show them.

## What Changes

- All values have one size and form, the unit below the figure. Bottom left pace and stroke rate, bottom right distance and time.
- The pulse stands above the pace, the power above the time, each with an icon and in a corner of its own.
- Each appears only once the machine has sent a value above zero. A lost pulse becomes a dash.
- The finish shows the averages, also after a ride in several parts.

## Capabilities

### Modified Capabilities

- `rowing-hud`: power and pulse.

## Impact

- New: `src/rower/effort.ts`. Changed: `src/hud/`, `src/session/`, `src/app.ts`, Readme, tests.
