# Show power and pulse

## Why

Many rowing machines send watts, and the pulse when a strap is worn. The app read both but did not show them.

## What Changes

- Power and pulse stand above the pace: power at its left edge, pulse at its right edge, one alone at the left. The pace is a little smaller.
- Each appears only once the machine has sent a value above zero. A lost pulse becomes a dash.
- The finish shows the averages, also after a ride in several parts.

## Capabilities

### Modified Capabilities

- `rowing-hud`: power and pulse.

## Impact

- New: `src/rower/effort.ts`. Changed: `src/hud/`, `src/session/`, `src/app.ts`, Readme, tests.
