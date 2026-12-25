# Weather: light fog and rain

## Why

Every ride had the same fine weather. Fog and rain change the mood of a known route.

## What Changes

- The start screen offers the weather: clear, light fog, rain. It goes with every light mood, is remembered, and can be set by key W or `?weather=`.
- **Light fog:** haze of about 75 % at 1 km, a pale sun, soft shadows.
- **Rain:** closed clouds, falling drops, rings on the water, wet ground and roofs. It stays dry under bridges.

Not done:

- Sound of rain, puddles, umbrellas, and headlights on cars.

## Capabilities

### Modified Capabilities

- `world-rendering`: weather.

## Impact

- New: `src/world/rain.ts`.
- Changed: `atmosphere.ts`, `sky.ts`, `shade.ts`, `water.ts`, `world.ts`, `app.ts`, `appParams.ts`, `hud.ts`.
