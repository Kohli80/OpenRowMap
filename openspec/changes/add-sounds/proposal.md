# Sounds: water, strokes, gulls, rain and ships

## Why

The world moves, but it is silent: the boat glides without a splash, rain falls without a sound, and a barge of 80 m passes like a picture. Sound is the largest missing part of the feeling of being on the river.

## What Changes

- **Water:** a quiet lapping at the hull that becomes a rushing with the speed of the boat.
- **Strokes:** the blades go into the water and come out of it, in time with the oars in the picture, with a few drips after the finish.
- **Gulls:** single calls from the flock, from the side on which it flies; none at night.
- **Rain:** a steady patter in the weather "Regen", quieter under a bridge.
- **Ships:** engines that grow louder and fade as ships pass, each kind with its own sound, and now and then a horn from a large ship.
- **Choice "Geräusche"** in the second menu: **Alles** (at first), **Nur Umgebung** (without strokes) or **Aus**; remembered on the device.
- **While rowing:** a button beside the pause button and the key G turn the sound off and on.
- Sound belongs to the ride: the menus and the finish are silent.

"Nur Umgebung" exists because the oars in the picture follow the stroke rate, not the single pull at the handle. The splash therefore fits the picture, but not always the rower's own stroke, and many machines are loud themselves.

Not included: waterfalls, traffic on bridges, bells, other animals, echo under bridges, music, spoken announcements, a volume control of its own (the device has one).

## Capabilities

### New Capabilities

- `ride-sounds`: what is heard during a ride, when it is silent, and how sound behaves when it cannot be played.

### Modified Capabilities

- `rowing-hud`: gains the choice "Geräusche" in the second menu and the sound button during the ride.

## Impact

- New: `src/sound/` (mixing, playing), `tools/build-sounds/` (prepares the recordings), `public/sounds/`.
- Changed: `src/world/world.ts` and `birds.ts` (tell what can be heard and where), `src/app.ts`, `src/hud/hud.ts` and `hud.css`, `src/hud/sources.ts`, `tools/build-assets/plugin.ts` and `public/_headers` (a fourth asset folder), Readme.
- Downloads: at most 1 MB more, only when sound is on, and only after the first picture.
- No new library in the app. Preparing the recordings needs `ffmpeg` on the developer's PC; the finished files are committed.
- Recordings must be CC0 or public domain and are listed on the page "Quellen und Lizenzen".
