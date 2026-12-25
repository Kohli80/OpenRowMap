# Detailed cars, buses, lorries and boats

## Why

Vehicles were simple boxes, and the colour of each one also tinted its rims, lamps and plates. Small white dots showed on them, because the pattern that fades them out dropped single pixels even at full strength.

## What Changes

- Up to 190 m from the boat, road vehicles are drawn from detailed models: saloon, hatchback, SUV and, in London, the black cab; van, city bus, double-decker, lorry. Further away the simple models stay.
- Only the painted parts take the colour of the vehicle. Panes and paint mirror the sky.
- No dots: a vehicle at full strength is drawn whole.
- Barge, excursion ship and motorboat get equipment such as names, side lights, radar, lifebuoys, ropes, fenders, life rafts and a hatch crane. Size and height stay the same.

The names on the ships are invented.

## Capabilities

### Modified Capabilities

- `world-rendering`: traffic and ships.

## Impact

- New: `src/world/vehicleModels.ts`.
- Changed: `src/world/bridgeTraffic.ts`, `src/world/shipModels.ts`.
