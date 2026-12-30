# Six sights of Linz as models of their own, and light on the Eisenbahnbrücke

## Why

The Ars Electronica Center has had a model of its own since December 2026, and the sights around it now fall behind. Seen from the boat, the Linzer Schloss looks like a block of flats with a red roof, the Lentos is a grey wall of tiles, the Brucknerhaus a flat grey drum, and the Neues Rathaus a brown block. All of them stand 130 to 190 m from the rowing line. The Eisenbahnbrücke, which is floodlit in the evening, stays dark in the app.

## What Changes

In this order, each finished and published by itself:

1. **Linzer Schloss:** wings around two courtyards with their real roofs, towers and gate, the bastion walls towards the Danube, and the new south wing of steel and glass as far as it shows from the river.
2. **Lentos:** a shell of glass panes in front of the concrete walls, with the printed name of the museum, the open passage with its ceiling, and light behind the glass in the evening.
3. **Brucknerhaus:** the curved two-storey glass foyer with its supports and roof edge, and the hall rising behind it.
4. **Neues Rathaus:** the stepped terraces with bands of concrete, rows of windows and planted edges, around the courtyard.
5. **Schloss Ottensheim:** the present shape refined: towers, roofs, windows and terrace walls.
6. **Eisenbahnbrücke in the evening:** the three arches lit white from below, small lamps along the paths, both mirrored in the water. Its shape stays as it is.
7. **Quadrill:** the tower of 109 m at the Tabakfabrik with its pixel-like facade, instead of a plain grey block.
8. **Cable ferry at Ottensheim:** the car ferry on its cable between Ottensheim and Wilhering, crossing in front of the boat on the quiet last stretch.

Not included: other sights (Stift Wilhering, bridgehead buildings), interiors, and changes to the Ars Electronica Center.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `world-rendering`: how these sights look from the boat, the crossing ferry, and the Eisenbahnbrücke in the evening.

## Impact

- New: one file per building in `src/world/`, with tests.
- New for the ferry: its model and its timetable in `src/world/`; changed for it: `traffic.ts`.
- Changed: `src/world/landmarks.ts`, `src/world/bridgeStyles.ts` and `crossings.ts` (light of the bridge), `src/route/routeFormat.ts`, `tools/build-route/lib/landmarks.ts`, the hand list `linz-ottensheim.landmarks.json`, the built route files of Linz, `tools/check-models/catalogue.ts`, `src/world/sights.ts` where heights change, Readme.
- No new dependencies. The other routes stay as they are.
