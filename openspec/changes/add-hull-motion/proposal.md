# Hull motion within a stroke

## Why

The rowing machine reports only a mean speed, so the boat slid along evenly while the oars moved. A real scull gets faster while the blades pull, is slowed down by the water while they are carried back, and rocks with the rower's weight.

## What Changes

- **Speed within a stroke:** it rises during the drive and falls during the recovery. How much follows from the drag (P = 2.8 v³) and 95 kg for boat and rower, at most 25 % of the speed. The mean stays the reported one.
- **Rocking:** bow up at the catch, down at the finish, about 5 cm at the ends of the hull; the pull lifts the boat by up to 2.5 cm.
- **Camera:** it follows at the steady speed, so the banks do not jerk.

Session, distance, pace and ships are not affected. The push that the hull gets from the rower rolling to the stern is left out.

## Capabilities

### Modified Capabilities

- `world-rendering`: motion of the boat within a stroke.

## Impact

- New: `src/world/hullMotion.ts`, `test/hullMotion.test.ts`.
- Changed: `src/world/strokeAnimator.ts`, `src/world/world.ts`, Readme.
