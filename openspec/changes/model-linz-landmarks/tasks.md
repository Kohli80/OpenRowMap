# Tasks

Every building, and the light of the bridge, is a group of its own and is published when its group is done. Only what can be seen from the river gets details; the other sides are closed and plain (D9).

## 1. Linzer Schloss

- [x] 1.1 Measure outline and heights in the laser scan, look at photographs, take pictures from the boat in both directions as they are now. Verify: measures with their sources stand as constants in `src/world/linzCastle.ts`.
- [x] 1.2 Model `linzCastle`: wings under one hipped roof, foot and terrace wall on the slope, end of the south wing; courtyards and far sides plain; entry in the hand list and route files built again. Verify: unit tests of heights (at most 2 m from the scan) and main parts; `npm run build:seen -- linz-ottensheim`; `test/optimised.test.ts`.
- [x] 1.3 Check of the model: `npm run check:models -- "Linzer Schloss"`. Verify: it says `sound`, and the sheet of pictures agrees with photographs.
- [x] 1.4 In the app: pictures from both directions, camera moved as far as it goes, noon and evening; name of the sight at the right height. Readme. Verify: pictures agree with the spec, no holes, no trees in walls; all tests pass.

## 2. Lentos

- [x] 2.1 Measure outline and heights in the laser scan, look at photographs, take pictures from the boat in both directions as they are now. Verify: measures with their sources stand as constants in `src/world/lentos.ts`.
- [x] 2.2 Model `lentos`: panes with joints and print that fade with distance, passage open to the town, evening light that the water mirrors (D3, D4); entry in the hand list and route files built again. Verify: unit tests of heights (at most 2 m from the scan) and main parts; `npm run build:seen -- linz-ottensheim`; `test/optimised.test.ts`.
- [x] 2.3 Check of the model: `npm run check:models -- "Lentos"`. Verify: it says `sound`, and the sheet of pictures agrees with photographs.
- [x] 2.4 In the app: pictures from both directions, camera moved as far as it goes, noon and evening; name of the sight at the right height. Readme. Verify: pictures agree with the spec, no holes, no trees in walls; all tests pass.

## 3. Brucknerhaus

- [x] 3.1 Measure outline and heights in the laser scan, look at photographs, take pictures from the boat in both directions as they are now. Verify: measures with their sources stand as constants in `src/world/brucknerhaus.ts`.
- [x] 3.2 Model `bruckner`: smooth curve of glass, supports, roof edge, depth behind the glass, hall; entry in the hand list and route files built again. Verify: unit tests of heights (at most 2 m from the scan) and main parts; `npm run build:seen -- linz-ottensheim`; `test/optimised.test.ts`.
- [x] 3.3 Check of the model: `npm run check:models -- "Brucknerhaus"`. Verify: it says `sound`, and the sheet of pictures agrees with photographs.
- [x] 3.4 In the app: pictures from both directions, camera moved as far as it goes, noon and evening; name of the sight at the right height. Readme. Verify: pictures agree with the spec, no holes, no trees in walls; all tests pass.

## 4. Neues Rathaus

- [x] 4.1 Measure outline and heights in the laser scan, look at photographs, take pictures from the boat in both directions as they are now. Verify: measures with their sources stand as constants in `src/world/linzTownHall.ts`.
- [x] 4.2 Model `rathaus`: steps, bands of concrete and windows, plants on the edges, courtyard; entry in the hand list and route files built again. Verify: unit tests of heights (at most 2 m from the scan) and main parts; `npm run build:seen -- linz-ottensheim`; `test/optimised.test.ts`.
- [x] 4.3 Check of the model: `npm run check:models -- "Neues Rathaus"`. Verify: it says `sound`, and the sheet of pictures agrees with photographs.
- [x] 4.4 In the app: pictures from both directions, camera moved as far as it goes, noon and evening; name of the sight at the right height. Readme. Verify: pictures agree with the spec, no holes, no trees in walls; all tests pass.

## 5. Schloss Ottensheim

- [x] 5.1 Measure outline and heights in the laser scan, look at photographs, take pictures from the boat in both directions as they are now. Verify: measures with their sources stand as constants in `src/world/ottensheimCastle.ts`.
- [x] 5.2 Model `ottensheimCastle`: towers, long wing, roofs, terrace walls; entry in the hand list and route files built again. Verify: unit tests of heights (at most 2 m from the scan) and main parts; `npm run build:seen -- linz-ottensheim`; `test/optimised.test.ts`.
- [x] 5.3 Check of the model: `npm run check:models -- "Schloss Ottensheim"`. Verify: it says `sound`, and the sheet of pictures agrees with photographs.
- [x] 5.4 In the app: pictures from both directions, camera moved as far as it goes, noon and evening; name of the sight at the right height. Readme. Verify: pictures agree with the spec, no holes, no trees in walls; all tests pass.

## 6. Eisenbahnbrücke in the evening

- [ ] 6.1 Look at photographs of the bridge at night: colour, which parts are lit, places of the lamps. Verify: what was found stands with its source in `design.md`; if the light is not white, ask the user.
- [ ] 6.2 Light of arches, hangers and lamps by a parameter of this bridge in the hand list, following the light mood (D7). Verify: unit tests that only this bridge has it, and only in the evening; `npm run build:bridges -- linz-ottensheim` if the route files need it.
- [ ] 6.3 In the app: pictures from both directions and from under the bridge, all three light moods, all weathers, changed during a ride; Readme. Verify: pictures agree with the spec, the water mirrors the light; all tests pass.

## 7. Quadrill

- [ ] 7.1 Outline from OpenStreetMap, published height, photographs of the finished facade; does the laser scan show it already? Verify: measures with their sources stand as constants in `src/world/quadrill.ts`.
- [ ] 7.2 Model `quadrill`: foot, storeys, pattern of the facade, top; entry in the hand list and route files built again. Verify: unit tests of height and outline; `npm run build:seen -- linz-ottensheim`; `test/optimised.test.ts`.
- [ ] 7.3 Check of the model: `npm run check:models -- "Quadrill"`. Verify: it says `sound`, and the sheet of pictures agrees with photographs.
- [ ] 7.4 In the app: pictures from both directions, noon and evening; named in `src/world/sights.ts`. Readme. Verify: pictures agree with the spec; all tests pass.

## 8. Cable ferry at Ottensheim

- [ ] 8.1 Places of landings, towers and cable, measures of the ferry from the aerial picture, laser scan and photographs. Verify: they stand as constants with their sources; the line crosses the rowing path once, on water only.
- [ ] 8.2 Timetable (D8). Verify: unit tests in both directions at 1 to 6 m/s, with sudden stops and sprints, a boat standing on the line, and the simulation at 100 times: never closer than 25 m; at rowing speeds it crosses in sight of the boat.
- [ ] 8.3 Other ships and the ferry keep clear of each other and pass under the cable. Verify: unit tests; `test/clearance.test.ts`.
- [ ] 8.4 Model: hull, ramps, wheelhouse, cars and people on deck; cable, towers and landings. Check: `npm run check:models -- "Ottensheim ferry"`. Verify: it says `sound`, and the sheet of pictures agrees with photographs.
- [ ] 8.5 In the app: a crossing from both directions; Readme. Verify: pictures agree with the spec; all tests pass.

## 9. Whole

- [ ] 9.1 Drawing time against the version before, by turns in the same browser, at several places between 500 m and 2,300 m. Verify: on average at most 5 % more at medium.
- [ ] 9.2 On the tablet: ride along the river front of Linz and to the finish at Ottensheim, noon and evening. Verify: even picture, all six sights recognised, the Eisenbahnbrücke lit in the evening, the ferry seen crossing.
