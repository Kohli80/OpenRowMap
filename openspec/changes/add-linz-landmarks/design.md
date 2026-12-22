# Design

## Context

- The route build projects everything into local metres around `def.start` (x east, z south). It writes the generic buildings to `buildings.bin` and the bridges, weirs and dams to `crossings.json`.
- At runtime, `buildings.ts` extrudes the generic buildings: facade shader, pitched roofs. `crossings.ts` draws each crossing segment as a slab with railings and piers.
- OSM has the landmarks with names, for example `w13959723` Lentos, `w31340724` Ars Electronica Center, `r366654` Neues Rathaus, `w13961069` Mariendom and `w90522176` Pöstlingbergkirche. Nearly all churches have no height tags.
- Bridge shapes were looked up; the user allowed searching the web for this:
  - **VOEST-Brücke (1972):** cable-stayed with one steel pylon of about 69 m, a 215 m main span and short back spans on one bank. The two bypass bridges beside it repeat the shape.
  - **Eisenbahnbrücke (2021, Marc Mimram):** about 400 m long, more than 31 m wide, three steel arches; its forms echo the old bridge.
  - **Nibelungenbrücke (1940):** steel girder bridge.
  - **Donautalbrücke (A26):** single-span suspension bridge of 305 m without pylons; the cables are anchored in the rock of the slopes. Clearance is 14 m above mean water.
  - **Lentos:** a glass box about 130 m long with a passage underneath.
  - **Brucknerhaus:** curved glass front, 135 m long and 11 m high.
  - **Ars Electronica Center:** glass shell with about 1,100 LED-lit panes.
  - **Neues Rathaus (1985):** a "walkable hill" of terraces.
  - **Mariendom:** tower of 134.8 m.

## Goals / Non-Goals

- **Goals:**
  - The river front of Linz and the church towers are recognisable from the boat.
  - Every bridge on the route has a structure of its type.
  - The asset stays within budget and the frame rate within the tablet budget.
- **Non-goals:**
  - Exact architectural models or textures from photos; the models are procedural, built from a few parameters.
  - Bridges outside the route corridor.
  - Night lighting.

## Decisions

### L1: New start point
- **Start:** 48.321202, 14.303256, which is 2,000 m downstream of the nearest centreline node to the Nibelungenbrücke along the OSM waterway (measured from the cached data). The label is "Linz, unterhalb der VOEST-Brücke".
- **Search box:** its east edge moves from 14.32 to 14.33.
- **Length range:** becomes 13–16 km.
- **Checks:** a new one, "bridge order", finds the distance along the path where each named bridge crosses it. It requires the VOEST-Brücke within 600 m and the Nibelungenbrücke within 1.8–2.2 km. The old "start bridge" check is replaced.
- **Origin:** the projection origin moves with the start, so all local coordinates change; the asset is rebuilt in full.

### L2: Landmark list per route
`tools/build-route/routes/<id>.landmarks.json` is hand-written:

```json
{
  "buildings": [{ "osm": "w13959723", "kind": "lentos", "height": 22, "params": { ... } }, ...],
  "churches": { "w13961069": { "tower": 134.8, "spire": "needle" }, ... },
  "bridges": [{ "name": "VOEST-Brücke", "style": "cableStayed", "params": { "pylon": 69 } }, { "near": [48.3137, 14.2906], "radius": 250, "style": "arch", "params": { "arches": 3 } }, ...]
}
```

- **Matching:** buildings are matched by OSM type+id. A matched building leaves the generic list.
- **Churches:** every OSM way or relation with `building` = church, cathedral or chapel becomes a church landmark, with or without an entry in `churches`.
- **Bridges:** matched by exact name, or by all crossings within `radius` metres of `near`. The Eisenbahnbrücke's OSM ways carry no bridge name.

### L3: Church towers placed at build time
- **Placement:** the tower stands at the end of the footprint's minimum-area rectangle that lies further west, because churches face east, so the front is west. It is centred across the width.
- **Size and height:**
  - Square side: min(0.45 × width, 12 m).
  - Height: chapel 12 m; church clamp(1.4 × length, 25, 60) m; cathedral 1.6 × that. Overrides come from the list.
- **Spire:** by hash of the OSM id. 50 % pointed spire (needle), 30 % onion dome, 20 % pyramid. Override from the list.
- **Twin towers:** `twin: true` places two towers side by side across the front.
- **Body:** the church body keeps its footprint with a steep gabled roof (50°) over the rectangle.

### L4: Asset format version 4
- `landmarks.json` holds an array of `{ kind, name?, rings, base, height, roofHeight?, color?, params }` in local coordinates. Church params carry `tower: { x, z, size, height, spire, twin?, ux, uz }`.
- `crossings.json` entries gain an optional `style` and `params`.
- `route.json` names format version 4. The loader rejects versions other than 4, as before.

### L5: Runtime landmark models
`src/world/landmarks.ts` builds one geometry per landmark from small helpers:
- `extrude`: footprint to prism.
- `hipRoof`: over the minimum-area rectangle; reuses the roof code from `buildings.ts`.
- `tower`: square shaft with louvre band and clock face colour, plus a spire:
  - needle: a tall 8-sided pyramid of 2.5 × the shaft side;
  - pyramid: a 4-sided pyramid of 1 × side;
  - onion: a lathe profile (bulb, neck, lantern, point).
- `terraces`: the footprint inset step by step (polygon offset by moving vertices along the bisectors) with green tops.
- `glass`: walls with vertical mullions; tinted glass reflecting sky colour via a small Phong material with specular highlights.

Kinds:
- **`lentos`:** the minimum-area rectangle split along its length. The middle third is lifted to leave a 7 m high passage, with solid end blocks.
- **`aec`:** a glass prism whose roof slopes down towards the river. Its emissive colour cycles slowly through hues via a time uniform.
- **`bruckner`:** footprint extrusion to 11 m, glass walls, flat roof.
- **`rathaus`:** terraces, 4 steps of 3.5 m inset by 6 m.
- **`stone`:** plaster or stone colour with a hipped roof; used for the Brückenkopfgebäude, Schloss and Stift.
- **`church`:** as in L3.

Materials:
- One vertex-coloured Lambert material for everything opaque.
- One glass material (Phong, vertex colours, specular, slightly emissive for AEC via an attribute).
- All landmarks are merged into these two meshes, so draw calls stay constant.

### L6: Bridge styles
`src/world/bridgeStyles.ts`. For a group of crossings with the same style and parameters, it computes the bridge axis: the principal direction of all points, the extent along it and the deck height from the crossings. It adds the structure; decks and railings stay as today. The pier clearance to the rowing path applies to all new piers and pylons.

- **`girder` (Nibelungenbrücke):** deep steel side girders (2.5 m, dark green-grey) along each deck edge. Two river piers of stone placed outside the pier clearance; none if no position is clear.
- **`arch` (Eisenbahnbrücke):** `arches` arches over the river part, each spanning an equal share of the distance between the banks. Two arch ribs (one per deck edge), a parabolic rise of span/7, vertical hangers every 8 m, light grey steel. There are no piers at arch feet within the pier clearance; the arches stand on the deck.
- **`cableStayed` (VOEST and bypass):**
  - **Pylon side:** the pylon stands at the bank where the bridge extends further over land. The river span is the one from the pylon to the far bank.
  - **Pylon:** a single A-frame pylon of `pylon` metres above the deck, steel grey.
  - **Cables:** a harp of 8 cables per side from the pylon to the deck, both into the main span and into the back span.
  - **Bypass bridges:** one pylon per group of same-named crossings, so they get one pylon each beside the main bridge.
- **`suspension` (Donautalbrücke):** two main cables per deck edge. They run from anchor points 40 m beyond each end of the deck, at deck height + 25 m (the slopes), and sag to 2 m above the deck at mid-span, with hangers every 10 m. There are no pylons.
- **`weir` (Kraftwerk):** gate houses (boxes with a hipped roof) on top of the dam outline, every 24 m along its long axis.

Cables are thin boxes (0.25 m) in the opaque mesh; no lines, since line width is not portable.

## Risks / Trade-offs

- **Hand-placed parameters may not match reality closely:** the photos were described, not measured. Mitigation: the parameters live in one JSON file and are easy to tune after looking at screenshots.
- **More ortho detail tiles and buildings in the harbour area:** the startup size grows a little. Mitigation: the budget check still applies (≤10 MB startup).
- **The landmark geometry adds triangles:** estimate below 40k for all churches and landmarks. Mitigation: merged meshes, measured fps.
## Implementation notes

- **Route rebuild:** length 13.49 km. The VOEST-Brücke is crossed at 266 m and the Nibelungenbrücke at 1907 m. Startup size 3.6 MB, total 19.2 MB.
- **Landmarks in the asset:** 11 named landmarks and 48 churches, 47 of them with a tower; the Martinskirche has none.
  - **Pöstlingbergkirche:** about 1.7 km from the river, so listed landmarks use a 2.5 km corridor instead of 1.5 km.
- **Nibelungenbrücke:** matched by a point and radius instead of by name. Its unnamed side ways (footways, tram) otherwise kept plain piers in the river.
- **VOEST bypass bridges:** each has a single mast with one central cable plane (`mast: 1`). With three A-frames and six cable planes the view from the start was too busy.
- **Generic piers:** styled bridges keep them only on dry land; the style brings its own river piers.
- **Ars Electronica Center:** its facade glow was dimmed after the first screenshots (HSL lightness 0.09), so it reads as tinted glass in daylight.
- **Overpass fallback:** during the rebuild all three Overpass instances failed. Two of them answered HTTP 200 with an HTML error page, which was then cached. Now:
  - `fetchCached` takes a validator, and Overpass answers must be JSON;
  - `maps.mail.ru` is a fourth mirror.
- **Frame rate:** GPU (ANGLE d3d11, 2560 × 1600 at DSF 2), view from the start onto the VOEST-Brücke, alternating runs with and without landmarks and bridge structures. Median 37.1 fps with (7 runs) and 37.7 fps without (6 runs), so the difference is within the noise. Landmarks add 9,780 triangles.