# Design

## Context

See proposal.md for the motivation. What shapes the approach:

- `world.ts` works out everything that can be heard once per frame: `strokes.update` returns `catch` and `finish`, `ships.update` returns the poses of all ships with kind and speed, `speed` is the smoothed speed of the boat. None of it leaves the world yet. The centre of the gulls is a local variable in `birds.ts`.
- `StrokeAnimator` runs freely at the reported stroke rate, and the picture is 3 to 4 s behind the machine. Oars in the picture and the rower's pull are not in phase.
- World time runs up to 100 times as fast in the simulation; rain already runs in real time.
- The app runs in a frame (`ride.html`) that is loaded again for each route. Browsers allow sound only after a tap in the page.
- Asset folders are listed in `tools/build-assets/plugin.ts` and `public/_headers`; files are loaded through `src/assets/assets.ts`.
- The target is a mid-range Android tablet, and Bluefy (WebKit) on the iPad.

## Goals / Non-Goals

**Goals:**

- What is heard follows from the same values as what is seen.
- The rules (how loud, from where, when) can be tested without a browser that plays sound.
- No measurable loss of frame rate.

**Non-Goals:**

- Correct acoustics: no echo, no Doppler shift, no delay by distance.
- Matching the splash to the real pull at the handle. That would need the phase of each stroke, which most machines do not send in time.

## Decisions

### D1: Short recordings, not sounds made in code
Noise shaped in code is passable for rain and rushing water, but gulls, splashes and engines sound artificial. Short recordings are better for the same effort: loops of 6 to 12 s for water (calm, fast), rain and three engines (large ship, ferry, motorboat), three to four variants each of catch, finish and gull call, two horns. As mono at about 64 kbit/s this stays below 1 MB.

Only CC0 or public domain, because attribution inside sound collections is easy to get wrong. Candidates are Freesound (filtered by CC0) and Wikimedia Commons; the licence is read on the page of each single recording. If no good free recording is found for an engine or a horn, that one is made in code, as low tones are easy to imitate.

### D2: MP3, prepared by a build step
MP3 is decoded by every browser in question, also older WebKit, where Opus is not certain. MP3 adds silence at both ends, so loops are made with the end blended into the beginning and are played between two marks inside the file. `npm run build:sounds` cuts, evens out the loudness and encodes with `ffmpeg`; list, sources and marks are in one table, `src/sound/soundList.ts`, which the page of sources and its test also read. The results are committed, like the textures.

### D3: The world reports, the mixer decides, the player plays
- **World:** a new `heard()` returns the last frame's values: catch, finish, drips, speed of the boat, ships, centre of the gulls, position and direction of the camera, and whether the boat is under a deck. One object is reused, so no garbage arises per frame.
- **`src/sound/mixer.ts`:** pure functions from these values to volume and side of each sound, and to single sounds to be started. No Web Audio, so everything is tested in Vitest with fixed random numbers.
- **`src/sound/player.ts`:** the only place that knows Web Audio. Loops run all the time and only change volume; single sounds are started when needed.

Alternative: the audio classes of three.js. Rejected, because they tie sounds to objects in the scene, use a costlier panner, and cannot be tested without a browser.

### D4: Side and distance by simple rules
Volume falls with the square of the distance beyond a reference distance per kind and reaches zero at a limit (motorboat 200 m, barge 300 m, liner 600 m). The side comes from the angle to the direction of the camera, at most 70 % to one side, because a ship heard in one ear only is unpleasant with headphones. All changes glide over about 0.1 s to avoid clicks. At most three engines sound at once, the loudest ones.

### D5: Strokes follow the picture and can be left out
Splashes start in the frame in which the picture shows them. As they do not match the pull at the handle, they are quieter than the water around them, and "Nur Umgebung" leaves them out. Catch and finish choose a variant at random, never the same twice running, with small changes of pitch and volume. A splash comes at the earliest 0.25 s after the one before, and a new stroke at the earliest 0.5 s after the one before, in real time, so the simulation at ×100 does not rattle.

### D6: One sound context per page, woken by the tap that starts the ride
The context is created in the tap on "Losrudern", "Rudergerät verbinden" or "Simulation starten". Waking it does not use up the permission for the Bluetooth picker, but the picker is still asked first, as now. Without a tap (`?sim=1`) the next tap or key wakes it. The context sleeps when the page is hidden or the ride is over and is closed with `pageEnd`, as otherwise old pages would stay in memory. Where the browser offers it, the sound is declared as `ambient`, so that music from another app goes on on the iPad.

### D7: Loaded late
Files are loaded after the first picture and only when sound is on, one after another, with `RIDE_TIMEOUT` and the repeats of `src/assets/retry.ts`. Each sound joins as soon as it is there, fading in.

### D8: Rain under bridges
Whether the boat is under a deck follows from the distance along the path and the width of each crossing, worked out once at the start. Below it the volume falls to about 30 %. The shade picture would know it more exactly, but reading it back from the graphics card costs time.

### D9: Three choices and one button
The menu shows a row like light and weather. The button beside the pause button switches between "Aus" and the kind chosen last; both are stored (`openrowmap.sound`, `openrowmap.soundOn`). G stands for "Geräusche", like L for "Licht" and W for "Wetter".

## Risks / Trade-offs

- [Splashes out of time with the rower's own pull disturb] → quiet by default, "Nur Umgebung", and a trial on the rowing machine before the change is archived. If they disturb there, "Nur Umgebung" becomes the first choice.
- [A loop is noticed as a repetition] → at least 6 s, two layers of water of different length, blended ends; listened to for two minutes each.
- [No good CC0 recording] → D1: engine or horn made in code; a sound without a good solution is left out rather than published badly.
- [The mute switch of the iPad silences the app, or music on Android stops] → tried on the devices and described in the Readme; the app cannot change it.
- [Decoded sound takes memory] → about 100 s of mono are below 20 MB.
- [Claude cannot hear] → level, silence, loop joints and clipping are measured; how it sounds has to be judged by the user, in a list of short trials.

## Migration Plan

Each group of tasks can be published by itself. To go back, take the choice out of the menu and set "Aus" as the only state; nothing else depends on sound.
