# Design

## Decisions

- **Separate build script.** The Danube build depends on laser scan data and an aerial photo that London does not have in the same form. `build-city.ts` shares the libraries but not the steps.
- **Building parts instead of hand-made models.** The sights are mapped in OSM in detail, so one renderer for the Simple 3D Buildings roof shapes covers them all. Only what OSM cannot describe well is modelled by hand: bridges and the London Eye.
- **Drawn ground.** No freely licensed aerial photo of London was found. The ground is drawn from OSM roads, parks and roofs.
- **No laser scan.** The Environment Agency service refused automated requests (HTTP 429). Heights come from OSM tags and elevation tiles.
- **Fixed water level.** The tide changes the level by up to about 7 m; the route uses 2.2 m above sea level, a middling high water.
- **Open terrain at the quay.** Terrain cells that slope from the bank into the river bed are left out and covered by the wall and its paved strip, so nothing pokes through the wall.
- **Choosing a route reloads the page.** The whole world depends on the route, and a reload needs no code to take it down.

## Risks

- Building heights without tags are guessed, so ordinary houses can be too high or too low.
- The London view has more triangles than the Danube at some places; the automatic quality level covers slow tablets. The route was tested on the tablet, without recorded frame rates.
