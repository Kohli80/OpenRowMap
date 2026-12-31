# Night mode: blue hour with lit bridges and houses

## Why

The darkest light mood, "Abend", is a warm low sun: apart from the Ars Electronica Center, Lentos, Quadrill and Eisenbahnbrücke nothing shines. Linz, London and Sydney are at their best on the water after sunset, when bridges and windows are lit and mirrored in the river, and many people row at home in the evening.

## What Changes

- A fourth light mood **"Nacht"** beside Morgen, Mittag and Abend, in every weather, **for now only on the route Linz – Ottensheim**. It shows the **blue hour**: a deep blue sky with a last glow at the horizon and the first stars, dark banks that can still be made out, and all lights on.
- **Houses:** part of the windows are lit in warm and cool tones, differently from house to house; offices and towers likewise.
- **Bridges:** the bridges of Linz that are floodlit in reality are lit, each in its way; all other road bridges and footbridges have rows of lamps.
- **Streets:** lamps along the streets on both banks, with light on the asphalt.
- **Sights:** the best known buildings are floodlit, such as the Linzer Schloss.
- **Ships and cars:** lit cabin windows, navigation lights, headlights and tail lights; a small white light on the rowing boat.
- **Water:** mirrors the lights as long streaks.

- **Eisenbahnbrücke:** its light is on at "Nacht" only, no longer at "Abend" (wish of the user).

Apart from that "Morgen", "Mittag" and "Abend" stay exactly as they are; what shines at "Abend" also shines at "Nacht".

Not included: the night on the routes in London, Sydney and on the Geirangerfjord, which do not offer it yet; a black night with moon, a night that comes by the clock or during the ride, moving light shows, and lights of real light sources that throw shadows.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `world-rendering`: the light mood "Nacht" with its sky, lit houses, bridges, streets, sights, ships and vehicles; the lights known from "Abend" shine at night too, that of the Eisenbahnbrücke only at night.
- `rowing-hud`: the choice of the light mood has a fourth entry on routes that have a night.

## Impact

- Changed: `src/world/atmosphere.ts` (mood, weather at night), `sky.ts`, `world.ts` (`setMood`), `facade.ts`, `bridgeLight.ts`, `bridgeStyles.ts`, `crossings.ts`, `streets.ts`, `water.ts`, `terrain.ts`, `arsElectronica.ts`, ship and vehicle models, `src/app.ts` and `appParams.ts` (choice, key L, `?light=night`), Readme.
- New: one place for all light that depends on the mood, and one for lamps, in `src/world/`.
- Which bridge is lit how goes into the hand lists of the routes and `crossings.json`; no route has to be built anew from its sources.
- No new dependencies and no new downloads for the rider.
