# Design

## Context

See proposal.md for the motivation. What shapes the approach:

- `world.ts` works out everything that can be heard once per frame: `strokes.update` returns `catch` and `finish`, `ships.update` returns the poses of all ships with kind and speed, `speed` is the smoothed speed of the boat. None of it leaves the world yet. The centre of the gulls is a local variable in `birds.ts`.
- `StrokeAnimator` runs freely at the reported stroke rate, so its phase is random. The distance shown is 3 to 4 s behind the machine (`DistanceSmoother`), but the oars do not depend on it.
- FTMS, Concept2, iConsole+, FitShow, SmartRow and power meters with crank data send a **stroke count**; FTMS as a bike does not. A new count says that a stroke has passed a certain point since the message before. Which point that is, and how often the JOROTO MR380 sends, is not known: there are no recordings of it.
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
- Less delay of the distance: the camera needs it to go evenly.
- The length of the pull within a stroke: it still follows from the speed of the boat, as no protocol in use reports it in time.

## Decisions

### D0: A stroke clock led by the stroke count
`src/rower/strokeClock.ts` works out from the messages when the rower pulls. It keeps an expected moment for the next stroke and the length of a stroke. A message with a new count bounds the true moment: after the message before, up to this one. If the expected moment lies outside, it is moved to the nearer end; inside, it is drawn a little to the middle. The length of a stroke follows the same deviations, starting from the reported rate. So the clock becomes more exact than the messages are frequent.

Reckoned beforehand with a made-up rower at 24 strokes per minute (150 rides, from the 6th stroke on), distance between expected and true moment:

| Messages | Strokes vary by 2 % | by 5 % |
|---|---|---|
| every 0.1 s | median 0.06 s, 90 % below 0.15 s | 0.10 s, 0.24 s |
| every 1 s | 0.13 s, 0.33 s | 0.16 s, 0.41 s |
| every 2 s | 0.17 s, 0.43 s | 0.21 s, 0.53 s |
| as today, without the count | 0.6 s, 1.1 s | 0.6 s, 1.1 s |

Alternatives: starting a stroke only when its message comes would always be late, by up to a second, and uneven. Distance or power that grow only in the pull would be a second hint, but behave differently on every machine.

### D0a: The picture catches up without a jump
`StrokeAnimator` gets the wanted phase instead of the rate alone. It goes at most 20 % faster or slower than the stroke until it fits, and never backwards. Oars at rest start at the right place at once. If a stroke is overdue by more than half a stroke plus the usual gap between messages, the oars go to rest; the next count wakes them. Without a stroke count everything stays as it is today.

### D0b: Which point of the stroke the machine counts
Some machines count at the catch, others at the end of the pull, and the radio adds a delay. Both together are one fixed shift per protocol, 0 at first. It is found once on the real machine: film handle and tablet together for a minute, read the shift off the pictures, and try it with `?stroke=<ms>`. The value then goes into the protocol's entry. A setting in the menu is left out until a second machine needs another value.

The simulator counts each stroke at its catch and gets an exact moment of it for tests, so the clock can be checked without a machine.

### D1: Short recordings, not sounds made in code
Noise shaped in code is passable for rain and rushing water, but gulls, splashes and engines sound artificial. Short recordings are better for the same effort: loops of 6 to 12 s for water (calm, fast), rain and three engines (large ship, ferry, motorboat), three to four variants each of catch, finish and gull call, two horns. As mono at about 64 kbit/s this stays below 1 MB.

Only CC0 or public domain, because attribution inside sound collections is easy to get wrong. Candidates are Freesound (filtered by CC0) and Wikimedia Commons; the licence is read on the page of each single recording. No free recording of an engine was found, so the three engines are made in code by the build step; everything else comes from BigSoundBank (CC0).

### D2: MP3, prepared by a build step
MP3 is decoded by every browser in question, also older WebKit, where Opus is not certain. MP3 adds silence at both ends, so loops are made with the end blended into the beginning and are played between two marks inside the file. `npm run build:sounds` cuts, evens out the loudness and encodes with `ffmpeg`; list, sources and marks are in one table, `src/sound/soundList.ts`, which the page of sources and its test also read. The results are committed, like the textures.

### D3: The world reports, the mixer decides, the player plays
- **World:** a new `heard()` returns the last frame's values: catch, finish, drips, speed of the boat, ships, centre of the gulls, position and direction of the camera, and whether the boat is under a deck. One object is reused, so no garbage arises per frame.
- **`src/sound/mixer.ts`:** pure functions from these values to volume and side of each sound, and to single sounds to be started. No Web Audio, so everything is tested in Vitest with fixed random numbers.
- **`src/sound/player.ts`:** the only place that knows Web Audio. Loops run all the time and only change volume; single sounds are started when needed.

Alternative: the audio classes of three.js. Rejected, because they tie sounds to objects in the scene, use a costlier panner, and cannot be tested without a browser.

### D4: Side and distance by simple rules
Volume falls with the square of the distance beyond a reference distance per kind and reaches zero at a limit (motorboat 200 m, barge 300 m, liner 600 m). The side comes from the angle to the direction of the camera, at most 70 % to one side, because a ship heard in one ear only is unpleasant with headphones. All changes glide over about 0.1 s to avoid clicks. At most three engines sound at once, the loudest ones.

### D5: Splashes follow the picture
Splashes start in the frame in which the picture shows them; the picture follows the rower (D0). So eye, ear and hand agree, and there is only one clock. "Nur Umgebung" leaves them out. Catch and finish choose a variant at random, never the same twice running, with small changes of pitch and volume. A splash comes at the earliest 0.25 s after the one before, and a new stroke at the earliest 0.5 s after the one before, in real time, so the simulation at ×100 does not rattle.

### D6: One sound context per page, woken by the tap that starts the ride
The context is created in the tap on "Losrudern" or "Simulation starten". After "Rudergerät verbinden" it waits until the machine is connected: tried in Chrome, a context that begins in the same tap keeps the Bluetooth picker from opening, even when the picker is asked first. Chrome then lets the sound begin without a further tap; other browsers may wait for the next one. Without a tap (`?sim=1`) the next tap or key wakes it. The context sleeps when the page is hidden or the ride is over and is closed with `pageEnd`, as otherwise old pages would stay in memory. Where the browser offers it, the sound is declared as `ambient`, so that music from another app goes on on the iPad.

### D7: Loaded late
Files are loaded after the first picture and only when sound is on, one after another, with `RIDE_TIMEOUT` and the repeats of `src/assets/retry.ts`. Each sound joins as soon as it is there, fading in.

### D8: Rain under bridges
Whether the boat is under a deck follows from the distance along the path and the width of each crossing, worked out once at the start. Below it the volume falls to about 30 %. The shade picture would know it more exactly, but reading it back from the graphics card costs time.

### D9: Three choices and one button
The menu shows a row like light and weather. The button beside the pause button switches between "Aus" and the kind chosen last; both are stored (`openrowmap.sound`, `openrowmap.soundOn`). G stands for "Geräusche", like L for "Licht" and W for "Wetter".

## Risks / Trade-offs

- [The machine sends the count seldom, late or in bursts] → the recording of task 1.1 shows it. The clock itself is built and tested with the simulator meanwhile, for gaps of up to 2 s. With gaps of more than 2 s the gain is small; then the plan is looked at again with the user.
- [Single strokes of another length are off by up to half a second] → the picture takes the next stroke right again; splashes are quiet. If they still disturb on the machine, "Nur Umgebung" becomes the first choice.
- [Wrong shift: everything regular, but always beside the pull] → D0b, tried on the machine.
- [A loop is noticed as a repetition] → at least 6 s, two layers of water of different length, blended ends; listened to for two minutes each.
- [No good CC0 recording] → D1: engine or horn made in code; a sound without a good solution is left out rather than published badly.
- [The mute switch of the iPad silences the app, or music on Android stops] → tried on the devices and described in the Readme; the app cannot change it.
- [Decoded sound takes memory] → about 100 s of mono are below 20 MB.
- [Claude cannot hear] → level, silence, loop joints and clipping are measured; how it sounds has to be judged by the user, in a list of short trials.

## Migration Plan

Each group of tasks can be published by itself. To go back, take the choice out of the menu and set "Aus" as the only state; nothing else depends on sound.
