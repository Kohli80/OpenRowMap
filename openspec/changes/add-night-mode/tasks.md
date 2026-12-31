# Tasks

Route Linz – Ottensheim only (design D2a). Each group is published when it is done. Every new 3D part is checked with `npm run check:models` as in CLAUDE.md.

## 1. Mood "Nacht"

- [x] 1.1 Trial outside the repository or behind the address only: colours of the blue hour, darkened ground, no sun. Verify: pictures of Linz, the wooded valley and Ottensheim, near and far, at the bank and in mid-river, look like dusk and not like a darkened day. If not, stop and revise D1 or D6.
- [x] 1.2 Mood `night` in `atmosphere.ts` with its own dark targets for fog and rain (D7), sky with afterglow and stars, no sun and no shadows of it. Verify: unit tests: values of the three other moods and all their weathers are unchanged; rain and fog at night stay darker than the evening; stars only in clear weather.
- [x] 1.3 `nightLight.ts` with `eveningLight` and `nightLight` (D3), used by Lentos, Ars Electronica Center and Quadrill (evening and night) and Eisenbahnbrücke (night only). Verify: tests for all four moods; pictures at "Abend" are the same as before but for the dark Eisenbahnbrücke.
- [x] 1.4 Choice "Nacht" in the second menu, key L, `?light=night`, stored choice, on Linz only; Readme. Verify: a test that other routes do not offer it and show "Abend" instead; tests of `appParams` and of an unknown stored value; pictures of the menu at phone and tablet size; metrics and notices readable at night.

## 2. Houses

- [x] 2.1 Lit windows in the facade material, near and far, by kind of house (D4). Verify: pictures of Linz near and far; a series of pictures from a moving boat shows no flicker and no border; tanks, halls and churches stay without flat windows.
- [x] 2.2 The same for towers and models of their own that have materials or windows of their own (glass towers, Neues Rathaus, Brucknerhaus foyer, Quadrill). Verify: a picture of each from the river.

## 3. Lamps, bridges and streets

- [x] 3.1 Lamps as shared sets of points, cut into stretches (D5). Verify: unit test of number and spacing; far stretches are not drawn.
- [x] 3.2 How the bridges of Linz are lit, from photographs, with sources, in the hand lists and `crossings.json` (D9). Verify: tests: every bridge has an entry or falls under the rule; railway-only bridges have no lamps.
- [x] 3.3 Floodlight of these bridges. Verify: pictures against photographs from both directions and from below; no lamp hangs free; "Abend" shows no lit bridge.
- [x] 3.4 Lamps along the streets and light on the asphalt. Verify: pictures of the quays in Linz and Ottensheim; lamps stand beside the street, not on it.

## 4. Sights

- [ ] 4.1 List of the sights that are floodlit in reality, from photographs with sources, at most eight. Verify: the list stands in the design.
- [ ] 4.2 Their floodlight. Verify: a picture of each from the river, against photographs; names of sights still readable.

## 5. Ships, vehicles, boat

- [ ] 5.1 Lit windows and navigation lights of all ships, including moored ones, the cable ferry. Verify: unit test: red to port, green to starboard for every kind of ship; pictures of a ship ahead and one overtaking.
- [ ] 5.2 Head and tail lights of the vehicles on bridges and streets; the white light of the rowing boat. Verify: pictures; white ahead and red behind in both directions of travel.

## 6. Water

- [ ] 6.1 Lights in the mirror image at medium and high (D8). Verify: pictures below the Nibelungenbrücke and Eisenbahnbrücke; the streaks move with the waves.
- [ ] 6.2 Light of lamps on the water at low and basic. Verify: pictures at both levels.

## 7. Whole

- [ ] 7.1 Drawing time: night against midday, and midday against the version before, old and new open in the same browser and shown by turns. Verify: on average at most 10 % and 3 % more at medium in Linz.
- [ ] 7.2 Linz in both directions, all four moods with all three weathers; one look at each other route at "Abend". Verify: pictures without bright edges, free-hanging lights or black areas; all tests pass.
- [ ] 7.3 On the tablet: a ride at night in Linz. Verify: even picture, everything readable, the rower easy to see.
