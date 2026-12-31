# Sounds, and strokes in time with the rower

## Why

The world moves, but it is silent: the boat glides without a splash, rain falls without a sound, and a barge of 80 m passes like a picture. Sound is the largest missing part of the feeling of being on the river.

A splash also has to come when the rower pulls. Until now the oars in the picture only turn at the reported stroke rate, at a random moment of the real stroke: on average 0.6 s beside it.

## What Changes

- **Oars in time with the rower:** oars, rower and boat in the picture follow the single strokes that the rowing machine counts, and stop when no more come. Machines that count no strokes keep the way of before.
- **Water:** a quiet lapping at the hull that becomes a rushing with the speed of the boat.
- **Strokes:** the blades go into the water and come out of it, in time with the oars in the picture and so with the rower's own pull, with a few drips after the finish.
- **Gulls:** single calls from the flock, from the side on which it flies; none at night.
- **Rain:** a steady patter in the weather "Regen", quieter under a bridge.
- **Ships:** engines that grow louder and fade as ships pass, each kind with its own sound, and now and then a horn from a large ship.
- **Choice "Geräusche"** in the second menu: **Alles** (at first), **Nur Umgebung** (without strokes) or **Aus**; remembered on the device.
- **While rowing:** a button beside the pause button and the key G turn the sound off and on.
- Sound belongs to the ride: the menus and the finish are silent.

How well the strokes fit depends on the machine. Reckoned with strokes of slightly different length, picture and pull are typically 0.1 s apart if it reports at once, and 0.15 s if it reports once a second; one stroke in ten is 0.4 s off. Exactly at the same moment is not possible, because a stroke is reported only after it has begun.

"Nur Umgebung" is for machines that are loud themselves or count no strokes.

Not included: waterfalls, traffic on bridges, bells, other animals, echo under bridges, music, spoken announcements, a volume control of its own (the device has one).

## Capabilities

### New Capabilities

- `ride-sounds`: what is heard during a ride, when it is silent, and how sound behaves when it cannot be played.

### Modified Capabilities

- `world-rendering`: the oars follow the strokes counted by the machine instead of the stroke rate alone.
- `rowing-hud`: gains the choice "Geräusche" in the second menu and the sound button during the ride.

## Impact

- New: `src/rower/strokeClock.ts` (when the rower pulls), `src/sound/` (mixing, playing), `tools/build-sounds/` (prepares the recordings), `public/sounds/`.
- Changed: `src/world/strokeAnimator.ts` (follows a given stroke), `src/rower/simRower.ts`, `src/world/world.ts` and `birds.ts` (tell what can be heard and where), `src/app.ts`, `src/hud/hud.ts` and `hud.css`, `src/hud/sources.ts`, `tools/build-assets/plugin.ts` and `public/_headers` (a fourth asset folder), Readme.
- Downloads: at most 1 MB more, only when sound is on, and only after the first picture.
- No new library in the app. Preparing the recordings needs `ffmpeg` on the developer's PC; the finished files are committed.
- Recordings must be CC0 or public domain and are listed on the page "Quellen und Lizenzen".
