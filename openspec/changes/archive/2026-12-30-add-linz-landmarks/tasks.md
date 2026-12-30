# Tasks

## 1. Start below the VOEST-Brücke

- [x] 1.1 Move the start to 48.321202, 14.303256 ("Linz, unterhalb der VOEST-Brücke"), widen the search box east to 14.33 and set the length range to 13–16 km (L1). Verify: the route build passes its checks.
- [x] 1.2 Replace the "start bridge" check with "bridge order" (VOEST-Brücke within 600 m, Nibelungenbrücke within 1.8–2.2 km). Verify: unit test for the crossing-distance helper; the build reports both distances.

## 2. Landmark data in the route asset

- [x] 2.1 Add the landmark list `linz-ottensheim.landmarks.json` (L2) with the Lentos, AEC, Brucknerhaus, Neues Rathaus, Brückenkopfgebäude, Linzer Schloss, Schloss Ottensheim, Stift Wilhering, Mariendom, Pöstlingbergkirche, the named bridges and the Kraftwerk. Verify: the build matches every entry or warns.
- [x] 2.2 Match landmark buildings, place church towers (L3) and remove matched buildings from the generic list. Verify: unit tests for tower placement (west end, size, height rules, twin) and matching.
- [x] 2.3 Write `landmarks.json` and crossing styles, route format version 4 (L4). Verify: route tests decode version 4 and reject version 3.

## 3. Landmark models at runtime

- [x] 3.1 Add the shape helpers (tower with needle, pyramid and onion spires; terraces; glass walls) and the church model (L5). Verify: unit tests for the geometry (tower height, spire top, terrace steps), screenshot of the Mariendom and Urfahr churches.
- [x] 3.2 Add the kinds `lentos`, `aec`, `bruckner`, `rathaus`, `stone` and the glass material. Verify: screenshots of the Linz river front from the boat.

## 4. Bridge types

- [x] 4.1 Add bridge grouping and axis estimation, plus the `girder` and `arch` styles (L6). Verify: unit test of the axis and the pier clearance; screenshots of the Nibelungenbrücke and the Eisenbahnbrücke.
- [x] 4.2 Add the `cableStayed`, `suspension` and `weir` styles. Verify: screenshots of the VOEST-Brücke, the Donautalbrücke and the Kraftwerk.

## 5. Checks

- [x] 5.1 Update the Readme (start, landmark list, bridge styles, format version 4), run tsc, tests, build and `openspec validate --strict`, and measure fps on the GPU against the previous build. Verify: all pass; fps within 5 % of before.
- [x] 5.2 Check on the Android tablet: the river front from the start to the Nibelungenbrücke at 30 fps or more. (User, on the tablet.)