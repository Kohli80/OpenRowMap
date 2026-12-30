# Design

## Context

- `appendLandmark()` in `src/world/landmarks.ts` draws every landmark by its `kind`. Lentos, Brucknerhaus and Neues Rathaus have simple shapes there, both castles use the common kind `stone`.
- `src/world/arsElectronica.ts` is the pattern to follow: a file of its own, places in metres along and across the building, heights from the laser scan, panes with a material that glows.
- All landmarks end in a few merged meshes (opaque, glass, windows, arches, detail, glow). That keeps draw calls low.
- Distances to the rowing line: Neues Rathaus 127 m, Schloss Ottensheim 129 m, Lentos 139 m, Linzer Schloss 157 m, Brucknerhaus 190 m.

What a first search confirmed: the Lentos is 130 m long, with 1,800 panes that carry the repeated print "kunstmuseum lentos", 80 cm in front of the walls, and can be lit from within ([baunetzwissen](https://www.baunetzwissen.de/glas/objekte/kultur/kunstmuseum-lentos-in-linz-71456)). The Linzer Schloss has four storeys and two courtyards; its south wing of 2009 is steel and glass ([structurae](https://structurae.net/de/bauwerke/linzer-schloss)). The Brucknerhaus is a segment of a circle with a two-storey foyer ([Austria-Forum](https://austria-forum.org/af/AustriaWiki/Brucknerhaus)). Schloss Ottensheim is a long complex with two terraces and a tower wing in the east ([oberoesterreich.at](https://www.oberoesterreich.at/oesterreich-poi/detail/400683/schloss-ottensheim.html?type=2026)). Colours of the Lentos at night, the towers of both castles and the supports of the Brucknerhaus were not confirmed; photographs decide.

The Eisenbahnbrücke has many floodlights set into the ground for effect and 84 LED bollard lights along its ways ([tips.at](https://www.tips.at/nachrichten/linz/land-leute/543141-neue-eisenbahnbruecke-erstrahlt-in-vollem-glanz)). That the light is white is what the user says; no source found states the colour. In the app it is drawn by the style `arch` in `src/world/bridgeStyles.ts`, in light grey steel without light of its own.

The Quadrill is 109 m high to the parapet, with 28 storeys above ground ([tabakfabrik-linz.at](https://tabakfabrik-linz.at/en/?p=24412)); level bands dissolve into a pattern of pixels ([zechner.com](https://zechner.com/en/projects/tabakfabrik-linz-neubau3-2/)). OpenStreetMap has its outline as an office building with a height of 108 m. It is newer than the laser scan may be, so its measures come from the map and from what is published. New kind `quadrill`; the lower buildings around it stay generic.

## Goals / Non-Goals

**Goals:**
- Recognisable from the boat and from every place the camera can move to.
- Each building can be published by itself.

**Non-Goals:**
- Sides that cannot be seen from the river; they stay closed but plain (D9).
- Photographs as textures.

## Decisions

### D1: One file and one `kind` per building
As with the Ars Electronica Center. New kinds `linzCastle` and `ottensheimCastle`; `lentos`, `bruckner` and `rathaus` keep their names and get a new drawing. *Alternative:* more parameters for `stone`; the castles have too little in common for that.

### D2: Measure first, then model
Outline from OpenStreetMap, heights of roofs, terraces and towers from the laser scan, everything else from photographs. The measures stand as constants at the top of the file, with their source. Photographs are only looked at and not put into the repository.

### D3: Existing meshes, no new ones
The models draw into the meshes that are there. The evening light of the Lentos needs a material that follows the light mood; the glow mesh of the Ars Electronica Center is extended for it if its shader allows a still colour per building, otherwise the Lentos gets one mesh more. Its colour comes from photographs; if they show several, one still colour is chosen. It does not move, so that the Ars Electronica Center opposite stays the one with a show.

Result: the shader allows it. Of the photographs at night three show the Lentos in blue and three in red; blue was chosen, because the Ars Electronica Center often is red and violet. The foyer of the Brucknerhaus is lit in the evening by the same material, as photographs show it.

### D4: Print and pane joints in the shader or as a small pattern
1,800 panes as geometry would cost triangles for something visible only nearby. Joints and print come from the material and fade with distance, so that they do not flicker.

### D5: Fine parts go into the detail mesh
Window frames, rails, supports and plants on the terraces are drawn only near the boat, as elsewhere.

### D6: Walls and roofs instead of terrain
The bastion and terrace walls belong to the model and reach into the ground. The terrain is not changed. Trees that the laser scan shows inside walls or terraces go through the list `bare`.

### D11: The Quadrill as it was built
The published design speaks of level bands that dissolve into pixels. Photographs of the finished tower on Wikimedia Commons show something else: large panes that overlap like shingles, moved by half a pane from row to row, bronze strips between them, and a dark cut at about the ninth row around the corner to the river. The model and the spec follow the photographs. The laser scan is older than the tower; its height is the published one.

### D7: Light of the bridge as a glow of the steel
The arches and hangers get a share of white light that shows only in the evening and falls off with the height above the deck. The lamps are small bright points on the rail. No real light sources: each would cost time for every pixel. It is switched on by a parameter of this bridge in the hand list, not for the style `arch` as a whole. The bridge takes the same way to follow the light mood as the Lentos (D3), so that both need one solution.

Found on 2026-12-30: 84 bollard lights and many floodlights set into the ground for effect ([tips.at](https://www.tips.at/nachrichten/linz/land-leute/543141-neue-eisenbahnbruecke-erstrahlt-in-vollem-glanz)). No source and no free photograph names the colour; the user knows it as white, so it is white. The model has the 84 lamps, on the railings of both outer paths.

### D8: Ferry with a timetable that looks at the boat
The ferry has two landings and one straight line. It sets off when the boat is so far away that the crossing is over before the boat comes within 25 m; otherwise it waits at its landing. A ferry under way that would come too close slows down and stops short of the rowing line. The decision is a function of its own, without drawing, so that tests can go through all speeds. It crosses in 5 to 10 minutes in reality ([oberoesterreich.at](https://www.oberoesterreich.at/oesterreich-poi/detail/430016557/drahtseilbruecke-autofaehre-querfaehre-ottensheim-wilhering.html?type=2026)); in the app it goes faster, about as the other ships, or nobody would see it cross.

Places of landings and ferry line are not in the map data that is cached; they come from OpenStreetMap (ways 24374998, 90650875 and 90650876), the measures of ferry and masts from the laser scan and photographs. It starts only when the boat is at most 340 m away: with 450 m it crossed so far ahead that it was small in the picture, with 300 m ships kept it at its landing more often. Ship lanes pass there today, so ships and ferry have to know of each other.

### D9: Details only where the river shows them
Decided by the user on 2026-12-30, for all models: only the part that can be seen from the route is modelled. Courtyards, sides towards town and hill, and parts hidden by other buildings get plain closed walls, or are left out where nothing shows. What shows is decided by pictures from the boat in both directions.

### D10: The Linzer Schloss has no towers
Laser scan and photographs show one hipped roof over all wings, without a tower. The spec had assumed towers.

## Risks / Trade-offs

- [Houses on the bank hide much of the Linzer Schloss] → pictures from both directions before modelling; detail only where it shows.
- [Laser scan older than a building part, or smoothed at edges] → compare with photographs; note the source beside the measure.
- [Glow and mirror cost time on the tablet] → measured by turns with the version before (D3, last requirement of the spec).
- [White arches lose their shape, or outshine the Ars Electronica Center] → strength falls off with height; pictures with both in sight.
- [Ferry and boat meet when the rower changes speed suddenly] → distance checked every frame, not only at departure; tests with sudden stops and sprints.
- [`seen.bin` leaves out what now stands higher] → `npm run build:seen -- linz-ottensheim` after every change of the route files.
- [The change `keep-rower-connected` also touches the app] → no file in common except the Readme.

## Migration Plan

Each building, and the light of the bridge, is published when its group of tasks is done. To go back, take back the commit of that group; its route files belong to the same commit.
