# Repair the excursion ship

## Why

The line of pennants of the excursion ship ended in the air above the foredeck. A look at the whole model showed more parts that stood beside their wall, in the air or through each other. The flag at the stern was stiff.

## What Changes

- **Bow:** a staff holds the pennants, the railing is closed, the windlass looks like one.
- **Hull:** the rubbing strake follows the hull and goes round bow and stern.
- **Stern:** the flagstaff stands in the deck; railings on the stern deck and on the terrace above.
- **Sun deck:** the awning is high enough for the people below it, benches have legs, stairs lead up from the terrace.
- **Walls:** door, wheelhouse windows, ribs and side lights sit on their walls; the upper saloon has windows aft.
- **Flag:** it waves in the wind, on the barge too.

## Capabilities

### Modified Capabilities

- `world-rendering`: the excursion ship and the flags of the river ships.

## Impact

- New: `src/world/shipFlag.ts`, `test/shipFlag.test.ts`.
- Changed: `src/world/shipModels.ts`, `src/world/traffic.ts`, Readme.
- One more draw call for each river ship with a flag.
