# Tasks

## 1. Strokes in time with the rower

- [ ] 1.1 (The copying of all packets is built; the recording itself waits for the machine.) Recording of the rowing machine: with `?debug=1` "Kopieren" gives all messages of the last two minutes with their time to the millisecond, not only the first ones. The user rows two minutes, with one pause. Verify: gap between messages and behaviour of the stroke count stand in the design (D0); the recording lies in `test/fixtures/`. Tasks 1.2 to 1.4 do not have to wait for it.
- [x] 1.2 `strokeClock.ts` (D0) and a simulator that knows the exact moment of each catch. Verify: tests reach the figures of the table in D0 for messages every 0.1, 1 and 2 s, with doubled, missing and late messages, a count that starts anew, and at ×100; the recording of 1.1 runs through once it is there.
- [x] 1.3 `StrokeAnimator` follows the clock (D0a), joined in `app.ts` and `world.ts`; without a count as before. Verify: tests: never backwards, at most 20 % faster or slower, at rest after a missing stroke, one catch and one finish per stroke; the tests of even camera speed and hull motion still pass.
- [x] 1.4 Shift per protocol and `?stroke=<ms>` (D0b); Readme. Verify: test of the parameter; in the browser the oars move by the given time.
- [ ] 1.5 By the user: film handle and tablet for a minute; set the shift for FTMS. Verify: over 20 strokes in the film the catch in the picture is typically within 0.2 s of the pull.

## 2. Recordings

- [x] 2.1 Choose the recordings (design D1), licence read on the page of each one. Verify: every entry of `src/sound/soundList.ts` has address, author and licence CC0 or public domain.
- [x] 2.2 `npm run build:sounds` in `tools/build-sounds/`: cut, blend loops, even out loudness, encode (D2); Readme. Verify: running it twice gives the same files; all together are below 1 MB.
- [x] 2.3 Test of the finished files. Verify: `test/sounds.test.ts` fails for a listed file that is missing, a file not listed, and more than 1 MB in total; the build step refuses clipping and a step in level at the joint of a loop.
- [x] 2.4 `sounds` as an asset folder in `plugin.ts` and `_headers`; recordings on the page of sources. Verify: after `npm run build` the files carry a checksum and load from the preview server; `test/sources.test.ts` fails for a recording without an entry.

## 3. What can be heard

- [x] 3.1 `heard()` of the world with strokes, speed, ships, gulls, camera and deck overhead (D3, D8). Verify: tests: catch and finish are reported once each per stroke, the deck only under a bridge, in both directions; no change in drawing time with `?debug=1`.
- [x] 3.2 `mixer.ts`: volume, side and single sounds (D4, D5, D8). Verify: tests for every scenario of `ride-sounds` that concerns volume, side, gulls at night, moored ships, horns between 120 and 400 m once per pass, and at most two strokes per second at ×100.

## 4. Playing

- [x] 4.1 `player.ts`: context, loops, single sounds, late loading with repeats (D6, D7). Verify: tests with a stand-in for Web Audio: a failed file leaves the others playing and is tried again; with "Aus" nothing is loaded; the context is closed at the end of the page.
- [x] 4.2 Join it to the ride in `app.ts`: start, pause, lost connection, finish, back to the start screen, hidden page. Verify: tests of these states; in the browser the picker of the rowing machine still opens and `?sim=1` starts to sound with the first tap.

## 5. Menu and button

- [x] 5.1 Choice "Geräusche" in the second menu, remembered (D9). Verify: tests in `test/hud.test.ts` for the three choices, an unknown stored value and blocked storage; pictures of the menu at phone and tablet size.
- [x] 5.2 Sound button and key G during the ride; Readme (menu, keys). Verify: tests for off and on with "Nur Umgebung"; pictures at phone and tablet size show it clear of values and pause button.

## 6. Whole

- [x] 6.1 Record the mixed sound in the browser on each route, clear and in rain, with a ship passing and under a bridge. Verify: no clipping, no jump in level, ships louder on their side, silence in menus and at the finish.
- [x] 6.2 Drawing time with sound on against off, by turns in the same browser. Verify: at most 2 % more on average at medium; all tests pass.
- [ ] 6.3 By the user, on the tablet and the rowing machine: a ride of ten minutes with "Alles" and "Nur Umgebung", with loudspeaker and headphones, with music from another app. Verify: volumes fit each other, no repetition stands out, splashes come with the own pull and do not disturb; otherwise adjust the figures in `mixer.ts` or the first choice (design, Risks).
