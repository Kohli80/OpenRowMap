# Proposal

## Why

The route starts right at the Nibelungenbrücke, so the first view of Linz is from underneath a bridge and the river front of the city lies behind the boat. Starting 2 km further downstream, below the VOEST-Brücke, lets the rower approach the city: under the VOEST-Brücke, past the harbour, under the new Eisenbahnbrücke, along the Lentos, Brucknerhaus and Ars Electronica Center, and then under the Nibelungenbrücke.

Those landmarks are what make the route recognisable, but today they look like every other building: extruded footprints with a window pattern. Bridges are flat concrete slabs, whether they are a 1940 steel girder bridge, a cable-stayed bridge with a 69 m pylon or a steel arch bridge. Churches have no towers, so the skyline has no Mariendom, no Pöstlingbergkirche and no church spires in Urfahr or Ottensheim.

## What Changes

- **Start 2 km downstream:** the route starts on the Danube centreline 2 km below the Nibelungenbrücke (just below the VOEST-Brücke). The route asset is rebuilt; it becomes about 2 km longer.
- **Landmark buildings:** a hand-written landmark list per route names OSM buildings that get their own model instead of the generic extrusion:
  - Lentos Kunstmuseum: long glass box with the open passage underneath.
  - Ars Electronica Center: glass building with a softly glowing, slowly changing LED facade.
  - Brucknerhaus: low building with a long curved glass front.
  - Neues Rathaus: stepped terraces with green roofs.
  - Brückenkopfgebäude, Linzer Schloss, Schloss Ottensheim, Stift Wilhering: stone or plaster colours and hipped roofs.
  - Mariendom: 134 m neo-Gothic tower with a pointed spire.
  - Pöstlingbergkirche: twin towers on the hill.
- **Church towers everywhere:** every OSM church, cathedral and chapel gets a tower at its front end, with a spire, a pyramid roof or an onion dome, sized by the building. The landmark list can override height and shape.
- **Bridge types:** named bridges get a model of their type instead of the plain slab:
  - Nibelungenbrücke: steel girder with stone piers.
  - Eisenbahnbrücke (2021): steel arches above the deck with hangers.
  - VOEST-Brücke and its two bypass bridges: cable-stayed with a pylon at the bank and harp cables.
  - Donautalbrücke (A26): suspension bridge without pylons, cables anchored in the slopes.
  - Kraftwerk Ottensheim-Wilhering: weir piers with gate houses.
- **BREAKING:** route format version 4. The asset gains `landmarks.json`, and crossings carry an optional style. Assets of version 3 are rejected and the Linz–Ottensheim asset is rebuilt.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `route-data`: the route starts 2 km below the Nibelungenbrücke; the asset carries landmarks and bridge styles.
- `world-rendering`: landmark buildings, church towers and bridge types are drawn with their own models.

Both capabilities have no main spec yet; they are introduced by changes that are still open (`add-danube-rowing-mvp`, `add-realistic-world`, `add-realistic-buildings`). This change therefore uses ADDED requirements only.

## Impact

- `tools/build-route/routes/linz-ottensheim.json`: new start, wider search box, length range.
- `tools/build-route/routes/linz-ottensheim.landmarks.json` (new): the landmark list.
- `tools/build-route/lib/landmarks.ts` (new), `tools/build-route/build.ts`: match landmarks, place church towers, style crossings, new checks.
- `src/route/routeFormat.ts`, `src/route/route.ts`: format version 4, landmarks, crossing styles.
- `src/world/landmarks.ts` (new), `src/world/bridgeStyles.ts` (new), `src/world/crossings.ts`, `src/world/world.ts`.
- `public/routes/linz-ottensheim/`: rebuilt.
- Readme, tests. Frame rate on the tablet must stay within the existing budget; landmark geometry adds a few thousand triangles.