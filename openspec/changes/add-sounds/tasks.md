# Tasks

## 1. Recordings

- [ ] 1.1 Choose the recordings (design D1), licence read on the page of each one. Verify: every entry of `src/sound/soundList.ts` has address, author and licence CC0 or public domain.
- [ ] 1.2 `npm run build:sounds` in `tools/build-sounds/`: cut, blend loops, even out loudness, encode (D2); Readme. Verify: running it twice gives the same files; all together are below 1 MB.
- [ ] 1.3 Test of the finished files. Verify: `test/sounds.test.ts` fails for a listed file that is missing, a file not listed, and more than 1 MB in total; the build step refuses clipping and a step in level at the joint of a loop.
- [ ] 1.4 `sounds` as an asset folder in `plugin.ts` and `_headers`; recordings on the page of sources. Verify: after `npm run build` the files carry a checksum and load from the preview server; `test/sources.test.ts` fails for a recording without an entry.

## 2. What can be heard

- [ ] 2.1 `heard()` of the world with strokes, speed, ships, gulls, camera and deck overhead (D3, D8). Verify: tests: catch and finish are reported once each per stroke, the deck only under a bridge, in both directions; no change in drawing time with `?debug=1`.
- [ ] 2.2 `mixer.ts`: volume, side and single sounds (D4, D5, D8). Verify: tests for every scenario of `ride-sounds` that concerns volume, side, gulls at night, moored ships, horns between 120 and 400 m once per pass, and at most two strokes per second at ×100.

## 3. Playing

- [ ] 3.1 `player.ts`: context, loops, single sounds, late loading with repeats (D6, D7). Verify: tests with a stand-in for Web Audio: a failed file leaves the others playing and is tried again; with "Aus" nothing is loaded; the context is closed at the end of the page.
- [ ] 3.2 Join it to the ride in `app.ts`: start, pause, lost connection, finish, back to the start screen, hidden page. Verify: tests of these states; in the browser the picker of the rowing machine still opens and `?sim=1` starts to sound with the first tap.

## 4. Menu and button

- [ ] 4.1 Choice "Geräusche" in the second menu, remembered (D9). Verify: tests in `test/hud.test.ts` for the three choices, an unknown stored value and blocked storage; pictures of the menu at phone and tablet size.
- [ ] 4.2 Sound button and key G during the ride; Readme (menu, keys). Verify: tests for off and on with "Nur Umgebung"; pictures at phone and tablet size show it clear of values and pause button.

## 5. Whole

- [ ] 5.1 Record the mixed sound in the browser on each route, clear and in rain, with a ship passing and under a bridge. Verify: no clipping, no jump in level, ships louder on their side, silence in menus and at the finish.
- [ ] 5.2 Drawing time with sound on against off, by turns in the same browser. Verify: at most 2 % more on average at medium; all tests pass.
- [ ] 5.3 By the user, on the tablet and the rowing machine: a ride of ten minutes with "Alles" and "Nur Umgebung", with loudspeaker and headphones, with music from another app. Verify: volumes fit each other, no repetition stands out, strokes do not disturb; otherwise adjust the figures in `mixer.ts` or the first choice (design, Risks).
