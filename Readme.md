# OpenRowMap

Turn your Bluetooth rowing machine into a trip on a real river. You row at home, and on the tablet in front of you a sculling boat glides through a 3D world made from open map and height data: with every stroke you move on, under real bridges and past real sights.

**[Start the app: openrowmap.pages.dev](https://openrowmap.pages.dev)** – free, no installation, no account. Without a rowing machine, choose **Start simulation** to look around.

![Lentos and Ars Electronica Center in Linz at night, seen from the boat](docs/screenshots/linz-night.jpg)

### Routes

| | |
|---|---|
| ![Tower Bridge](docs/screenshots/london.jpg)<br>**London:** Westminster to Tower Bridge, 4.1 km | ![Sydney Opera House and Harbour Bridge](docs/screenshots/sydney.jpg)<br>**Sydney:** Farm Cove to Darling Harbour, 4.4 km |
| ![Geirangerfjord](docs/screenshots/geirangerfjord.jpg)<br>**Norway:** Geirangerfjord, 19.7 km | ![Start screen with the four routes](docs/screenshots/start.jpg)<br>**Linz** to Ottensheim on the Danube, 13.5 km (picture above), and the start screen with all routes |

Every route can also be rowed the other way round.

### Features

- **Your values in sight:** pace, stroke rate, distance and time, heart rate and power if the machine sends them, and the way still to go.
- **In time with you:** boat and oars follow your strokes, as far as the machine reports them.
- **A living river:** ships, ferries, traffic on the bridges, people and animals on the banks. Sights are named as you pass them.
- **Light, weather and sound:** morning, noon or evening, in Linz also night; clear, mist or rain; sounds of water, strokes and surroundings.
- **Seven languages:** German, English, Spanish, French, Portuguese, Chinese and Hindi.
- **Open source** under the [GPL-3.0](LICENSE), made with open data.

### What you need

- **A browser with Web Bluetooth**, best Chrome on an Android tablet; on iPad and iPhone the browser Bluefy. The simulation needs no Bluetooth.
- **A rowing machine with Bluetooth.** The standard FTMS has been tried with two machines. Concept2 PM5, iConsole+, FitShow and SmartRow are built in, but not tested on a real machine yet; see [Rowing machines and Bluetooth protocols](#rowing-machines-and-bluetooth-protocols).

Choose a route, tap **Connect rowing machine** and pull the handle: the ride begins with the first stroke.

**Something wrong, or an idea?** [Tell us on GitHub](https://github.com/Kohli80/OpenRowMap/issues/new/choose), or use the links on the page **About the app**.

## Development

All requirements are kept in OpenSpec: what the app does in [`openspec/specs/`](openspec/specs/), planned and finished changes in [`openspec/changes/`](openspec/changes/).

### Prerequisites

- Node.js (developed with v26) and npm
- For testing on the tablet: Android platform-tools (`adb`), here at `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe`
- Chrome on the Android tablet (Web Bluetooth only works in Chrome/Edge)
- On iPad and iPhone the browser [Bluefy](https://apps.apple.com/app/bluefy-web-ble-browser/id1492822055) from the App Store; Safari, Chrome and Edge have no Web Bluetooth there

### npm scripts

| Command | What it does |
|---|---|
| `npm install` | Install dependencies |
| `npm run dev` | Dev server on `http://localhost:5173` (fixed port) |
| `npm run build` | Type-check and build the static site into `dist/` |
| `npm run preview` | Serve the built `dist/` locally |
| `npm run build:bridges -- <id>` | Renew bridge heights, roads beyond the bridges and streets of a route |
| `npm run build:roads -- <id>` | Smooth the heights of the roads again and fit the ground to them |
| `npm test` | Run unit tests once (Vitest) |
| `npm run test:models` | Check all 3D models, about a minute; only by hand, not part of `npm test` or the build |
| `npm run check:models -- "<name>"` | Look for holes, loose parts and flicker in a new 3D model and write pictures of it ([more](#check-of-the-3d-models)) |
| `npm run build:sounds` | Cut and encode the sounds again ([more](#sounds)) |
| `npm run test:watch` | Run unit tests in watch mode |

[CLAUDE.md](CLAUDE.md) describes how to run all tests quickly on Windows, how to serve the built app and how to check it in a browser without a window.

### Running on the Android tablet (USB + `adb reverse`)

Web Bluetooth needs a secure context. The tablet opens the PC's dev server as `localhost`, which counts as secure, so no certificates are needed.

1. On the tablet: enable *Developer options* and *USB debugging*, then connect it to the PC by USB and allow debugging when it asks.
2. On the PC:
   ```powershell
   & "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" devices        # tablet should be listed as "device"
   & "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" reverse tcp:5173 tcp:5173
   npm run dev
   ```
3. On the tablet, open Chrome at `http://localhost:5173`.
4. Debugging: on the PC, open `chrome://inspect` in Chrome to see the tablet's tab, its console and its frame rate.

`adb reverse` is lost when the cable is unplugged. Run it again after reconnecting.

### Published assets

`npm run build` packs the `.bin` files without loss (differences between neighbouring values, then deflate; `src/assets/packFormat.ts`), because hosts send them uncompressed, and adds a checksum to the names of all files in `models/`, `routes/`, `sounds/` and `textures/` (`tools/build-assets/plugin.ts`). Browsers may therefore keep them for good (`public/_headers`). `public/` itself stays unpacked. Load these files with `fetchAsset` or `fetchBinary` from `src/assets/assets.ts`, never with plain `fetch`.

### Cloudflare Pages

The app is published at <https://openrowmap.pages.dev>. It is served over HTTPS, so Bluetooth and the screen wake lock work there without a cable. The site is public.

- **By hand:** `npm run build`, then `npx wrangler@latest pages deploy dist --project-name openrowmap --branch main` (needs `npx wrangler@latest login` once).
- **On every push to `main`:** [.github/workflows/deploy.yml](.github/workflows/deploy.yml) runs the tests and the build. It also deploys once the repository secrets `CLOUDFLARE_API_TOKEN` (permission *Cloudflare Pages: Edit*) and `CLOUDFLARE_ACCOUNT_ID` are set.

### Simulated rower

Append `?sim=1` to the URL to drive the app with a simulated rower instead of Bluetooth, for example `http://localhost:5173/?sim=1`. `&speed=10` runs the simulation ten times faster to check a whole route quickly (maximum 100).

The simulator rows at about 24 strokes/min and a pace of about 2:10 /500m with small variations, pauses for 20 s every 4 minutes, and glides to a stop in the pauses like a water rower. Its made-up pulse climbs from 72 to about 140 while rowing and falls in the pauses. It sends real FTMS Rower Data packets through the same parser as the Bluetooth connection will.

### Route data

The app loads a prepared route from `public/routes/<id>/` and needs no map or elevation service at runtime. The files are committed, so a normal checkout works without building them.

To rebuild a route (needs internet on the first run; several minutes from the cache):

```powershell
npm run build:route -- linz-ottensheim
```

- **Definition:** [tools/build-route/routes/linz-ottensheim.json](tools/build-route/routes/linz-ottensheim.json) holds the start and end points, search area, corridor width, grid size and expected length.
- **Output:** `public/routes/linz-ottensheim/`, containing `route.json` (metadata and attribution, format version 5), `path.bin`, `terrain.bin`, `water.bin`, `buildings.bin`, `vegetation.bin`, `crossings.json`, `landmarks.json`, `paths.json`, `ortho/` (`base.avif` for the whole terrain at 8 m per pixel, `detail/<row>_<col>.avif` at 0.8 m per pixel for 1,280 m chunks within 1.5 km of the river) and `trees/<row>_<col>.bin` (trees and shrubs per 1,280 m chunk). The app loads the detail images and tree files while rowing.
- **Checks:** the script prints checks (length, start/end, path on water, water level, heights, size budget: at most 10 MB loaded at start-up and 60 MB in total) and exits with an error if one fails.
- **Debug output:** `tools/build-route/cache/<id>/preview.png` is a top-down view with terrain, water and route. `debug.geojson` can be opened in geojson.io. `ortho-base.jpg` shows the OSM river outline (red) and the route (yellow) over the photo, `ortho-check.jpg` the outline over the detail image at the start, to check the alignment.
- **Building appearance:** for each OSM building the build stores kind, storeys, roof shape, roof height and wall colour (`tools/build-route/lib/buildings.ts`):
  - **Height:** `height`, else measured in the laser scan (the 90th percentile of surface minus terrain at 1 m points at least 1 m inside the footprint, 2–200 m), else `building:levels` × 3 m + 1 m, else a value by building type. The check "measured building heights" requires at least half of the untagged buildings in the laser scan to get a measured height.
  - **Storeys:** `building:levels`, else from the wall height (3 m per storey).
  - **Roof:** `roof:shape` where tagged; gabled, gambrel and saltbox become gabled, and hipped, half-hipped, pyramidal and mansard become hipped. Any other value is flat.
  - **Untagged roofs:** houses, farms, barns and `building=yes` with at most 3 storeys get a pitched roof if the footprint is at most 400 m², has at most 4 storeys and fills at least 80 % of its smallest bounding rectangle. That roof is gabled when the rectangle is at least 1.6 times as long as wide, otherwise hipped.
  - **Roof height:** `roof:height`, else `roof:levels` × 2.5 m, else from a 38° pitch, at 1.5–6 m. The walls stay at least 2.5 m tall.
  - **Wall colour:** `building:colour` (`#rgb`, `#rrggbb` or a colour name; strong colours are softened), otherwise plaster tones, or grey and metal tones for industrial buildings and sheds, chosen by the OSM id.
  - **In the app:** pitched roofs carry the orthophoto. Walls show one row of windows per storey, with shop windows on some ground floors, and the windows fade with distance. Storeys that do not fit the measured height (over 4.4 m each) are replaced by storeys of about 3.4 m. Panes have frames and mirror the sky differently. Buildings whose ground rises more than 20 m under their outline (across a cliff) are left out. Industrial buildings, garages and sheds have no window rows, and churches have tall windows. Walls get darker towards the ground and into inside corners.
- **Start:** the route starts on the Danube 2 km below the Nibelungenbrücke, just below the VOEST-Brücke, so the rower passes under the VOEST-Brücke, the Eisenbahnbrücke and the Nibelungenbrücke along the Linz river front. The check "bridge order" requires the VOEST-Brücke within the first 600 m and the Nibelungenbrücke at 1.8–2.2 km.
- **Landmarks:** [tools/build-route/routes/linz-ottensheim.landmarks.json](tools/build-route/routes/linz-ottensheim.landmarks.json) is a hand-written list:
  - **`buildings`:** OSM elements (`w<id>` or `r<id>`) drawn with their own model instead of the generic building (up to 2.5 km from the river):
    - `lentos`: the Lentos, a model of its own ([src/world/lentos.ts](src/world/lentos.ts)): a long block behind panes printed with the name of the museum, an open passage under it, and blue light behind the glass in the evening and at night;
    - `aec`: the Ars Electronica Center, a model of its own ([src/world/arsElectronica.ts](src/world/arsElectronica.ts)), placed by `main` (the corners of the cube): the leaning cube, the forecourt with its ramps and the hall under the stairs. Every pane of the facade has its own light; four light shows of 18 s follow each other (one flowing colour, a rainbow with waves, a mosaic, rising columns), stronger in the evening, at night and under clouds;
    - `linzCastle`: the Linzer Schloss, a model of its own ([src/world/linzCastle.ts](src/world/linzCastle.ts)): four wings under one hipped roof without towers, windows in the fronts to the river and to the town, the sloping foot of the corner, the end of the south wing of 2009 and the wall of the terrace. Heights are absolute, from the laser scan; courtyards and far sides are plain, because nobody on the river sees them;
    - `ottensheimCastle`: Schloss Ottensheim, a model of its own ([src/world/ottensheimCastle.ts](src/world/ottensheimCastle.ts)): the round tower with its lantern, the square tower with battlements and four turrets, two wings, the garden house and the wall of the terrace;
    - `bruckner`: the Brucknerhaus, a model of its own ([src/world/brucknerhaus.ts](src/world/brucknerhaus.ts)): the curved foyer, whose glass shows columns, gallery and wall behind it and is lit in the evening and at night, and the hall with bronze ribs;
    - `quadrill`: the Quadrill Tower, a model of its own ([src/world/quadrill.ts](src/world/quadrill.ts)): overlapping mirroring panes, each row moved by half a pane, bronze strips between them, a dark cut around the corner to the river and a lobby on columns; in the evening and at night some panes are lit;
    - `rathaus`: the Neues Rathaus, a model of its own ([src/world/linzTownHall.ts](src/world/linzTownHall.ts)), with `main` as the corners of its high block: storeys of concrete and glass that step back like terraces, plants on their edges, a roof of black ribs, an open courtyard;
    - `bands`: storeys of white bands and turquoise windows (Tabakfabrik);
    - `stone`: walls in the given colour with a hipped roof over each wing, also around courtyards.
  - **`towers`:** towers of buildings and churches at their measured place `[lat, lon]`, with size, height above the ground there, `spire` (`needle`, `pyramid`, `onion`, `helm`, `flat`, `battlement`), colours and, for round ones, `sides`. Places and heights are read off the laser scan. An empty list means no tower.
  - **`drop`:** pieces of a landmark that OSM maps a second time as a building.
  - **`bare`:** areas without trees and shrubs, where the laser scan shows overhanging walls and ramps like plants.
  - **`churches`:** every OSM church, cathedral and chapel gets arched windows and a tower with clock and belfry at the west end of its footprint, with a pointed spire, a pyramid roof or an onion dome. This list overrides:
    - tower height, spire, size, twin towers or no tower (`tower: 0`);
    - `front: "east"`: towers at the east end;
    - `color`, `roofColor`, `height` and `roofHeight` of the nave;
    - `model`: a model of its own (`src/world/greatChurches.ts`), `mariendom` (neo-Gothic, stepped tower with a stone spire, flying buttresses) or `poestling` (white and pale rose front towards Linz, two black helms).
  - **`bridges`:** gives crossings a structure by name, or by a point and radius for bridges without a name in OSM:
    - `girder`: steel side girders with stone piers (Nibelungenbrücke);
    - `arch`: steel arches above the deck (Eisenbahnbrücke);
    - `cableStayed`: pylons with parallel cables (VOEST-Brücke and its bypass bridges);
    - `suspension`: cables anchored in the slopes, without pylons (Donautalbrücke);
    - `weir`: gate houses on the weir (Kraftwerk Ottensheim-Wilhering).
    - Bridges with the parameter `light` are floodlit in the light mood "Nacht", and only then ([src/world/bridgeLight.ts](src/world/bridgeLight.ts)): an `arch` (Eisenbahnbrücke) glows white, brightest near the deck, with 84 lamps along its paths; a `girder` (Nibelungenbrücke) has white panels and warm pier heads; a `cableStayed` bridge (VOEST-Brücke) has lit masts and cables and a white line along the deck. No light sources are added.

  - **`layouts`:** known places of piers and pylons, in metres along and across an axis (`tools/build-route/lib/bridgeLayout.ts`). The VOEST-Brücke has one river pier, which carries its pylon, and each bypass two; positions and heights are read off the laser scan and agree with the published spans (215 + 72 + 60 + 60 m, bypass main span 132 m). `npm run build:bridges` applies them.

  No pier or pylon stands within 25 m of the rowing path. A typo in the list stops the build; an element that is not found prints a warning.
- **Terrain:** a 10 m grid. Within 1.3 km of the path the heights come from the BEV laser scan terrain model (mean of 9 points ±3 m around each vertex), blending into the elevation tiles by 1.5 km. Under the river the ground is lowered 2 m below the water level as before.
- **Ground occlusion:** the detail images within 1 km of the path are darkened under crowns and next to buildings (canopy over 2.5 m, blurred over about 4 m, up to 45 % darker). The app casts no further shadows on this ground: the photo already shows them.
- **Trees and shrubs:** from the BEV airborne laser scan (`als` in the route definition), within 1 km of the path:
  - **Canopy height:** surface model minus terrain model on a 1 m grid, median-filtered, and 0 on water, building and landmark footprints (grown by 2 m) and bridge decks. The build reads only the 512 m blocks it needs from the 7 GB files and caches them (about 330 MB for this route).
  - **Trees:** local maxima of at least 3 m, in a window that grows with height; crown radius from where the canopy drops below 55 % of the top; colour from the orthophoto. Narrow, dark crowns are conifers. Flat tops (unmapped roofs) and anything over 45 m (pylons, chimneys) are not trees.
  - **Shrubs:** canopy of 0.8–3 m outside crowns, one per 3 m cell.
  - **Checks:** median tree height 10–30 m, no tree over 50 m, at least 100 trees per hectare in OSM forest. If the files would exceed the total budget, shrubs and then short trees beyond 600 m from the path are dropped.
  - **Debug:** `canopy.png` shows the canopy height in green, masked water in blue, footprints in red and decks in brown.
  - **In the app:** tree files load in the background near the boat (2 at a time). Trees and shrubs (within 150 m) are quads that turn to the camera, with pictures of eight broadleaf shapes, two conifers and two bushes. These pictures are drawn beforehand from thousands of leaves (`npm run build:trees`, see [Trees](#trees)), with normals and self-shading, so they are lit by the sun. Colours come from the photo, lifted towards a warm green. Beyond 800 m only every third tree is drawn, wider. Trees sway in the wind. Close meadows get fine brightness variation that fades out by 160 m.
  - **Fallback:** routes without laser scan data place trees in the OSM forest mask (`vegetation.bin`).
- **Cycle paths:** OSM cycleways and ways with `bicycle=designated`, on land within 300 m of the rowing path, without bridges and tunnels, joined into lines of at least 300 m (`paths.json`). The app lets cyclists ride on them.
- **Bridge heights and streets:** `npm run build:bridges -- <route id>` renews only these; both route builds run it at the end.
  - **Danube:** decks follow the laser scan surface. The build fits the curve most points lie on, so arches, cables and vehicles do not count (`tools/build-route/lib/bridgeDecks.ts`).
  - **Thames:** deck heights in the definition follow the [clearances of the Port of London Authority](https://pla.co.uk/node/464).
  - **Check:** `test/clearance.test.ts` sends every ship under every bridge as drawn and requires 0.3 m of room.
- **After a change of the landmark list:** `node tools/build-route/build.ts linz-ottensheim --buildings` rebuilds only `buildings.bin` and `landmarks.json`, in about a minute.
- **Cache:** downloads are cached in `tools/build-route/cache/` (not committed), so rebuilds run offline. Delete the folder to fetch fresh data.

### Rower

`npm run build:rower` creates the rower's body, `public/models/rower.bin`. It is only needed to change the body or the clothes (`SHAPES` and `COLOURS` in [tools/build-rower/build.ts](tools/build-rower/build.ts)). The body comes from the bundled assets of [MakeHuman](https://github.com/makehumancommunity/makehuman), released under CC0 1.0; downloads are cached in `tools/build-rower/cache/`. The stroke is in `src/world/rower.ts`, the ships are in `src/world/shipModels.ts`.

### Surfaces

`npm run build:surfaces` creates `public/textures/surfaces.avif`: eight photo-scanned surfaces (plaster, brick, concrete, stone, steel, sheet metal, wood, roof tiles) from [Poly Haven](https://polyhaven.com), released under CC0. Red and green hold the relief, blue the brightness, so walls, bridges and ships keep their own colours. The list is in [src/world/surfaceList.ts](src/world/surfaceList.ts), the shader in `src/world/surfaces.ts`; downloads are cached in `tools/build-surfaces/cache/`. Roof details (`src/world/roofDetails.ts`) and bridge railings are drawn only nearby and not in the water's mirror (`src/world/fineDetail.ts`).

### Trees

`npm run build:trees` draws the pictures of the trees (`src/world/treeAtlas.ts`) into `public/textures/trees.bin`. Run it after a change to that file; `test/treeAtlas.test.ts` fails when the two differ.

### Sounds

What is heard follows from what is seen: `world.heard` tells of strokes, speed, ships, gulls and bridges overhead, `src/sound/mixer.ts` makes volumes, sides and single sounds of it (no Web Audio, so all rules are tested), and `src/sound/player.ts` plays them. Files are loaded after the first picture and only when sound is on. Sound must not begin in the tap that asks for the rowing machine: Chrome then does not open its picker (`joined` in `src/app.ts`).

`npm run build:sounds` makes `public/sounds/` (0.7 MB) from the list in [src/sound/soundList.ts](src/sound/soundList.ts): cut, filtered, evened out, loops blended at their ends. It needs [ffmpeg](https://ffmpeg.org/), in the PATH or named by the environment variable `FFMPEG`; the finished files are committed, so nobody else needs it. The recordings are CC0, from [BigSoundBank](https://bigsoundbank.com/). Ship engines are made in code by the same tool, as no free recording was found. A new recording must be CC0 or in the public domain and gets its use in `src/hud/sources.ts`.

### Strokes in time with the rower

Oars, boat and splashes follow the single strokes of the rower, as far as the machine counts them (`src/rower/strokeClock.ts`). A machine tells its count only in its next message, so the clock carries an expected moment from stroke to stroke and corrects it with each new count. Reckoned with strokes that vary by 5 %, picture and pull are typically 0.1 s apart when the machine reports at once and 0.15 to 0.2 s when it reports once a second. The oars catch up by going at most a fifth faster or slower. Without a stroke count they follow the stroke rate alone.

**Not tried on a real machine yet.** It is not known at which point of the stroke a machine counts, so the oars may be early or late by always the same time. To find it:

1. Film handle and tablet together for a minute, and read off how much later than the pull the blades go in.
2. Try the opposite with `?stroke=<ms>`: `?stroke=300` means that the machine counts 300 ms after the start of the pull, and shows the oars 300 ms earlier.
3. Enter the value as `strokeShift` of the protocol in `src/rower/protocols/`.

With `?debug=1`, **Kopieren** also gives every packet of the last two and a half minutes with its time. Saved as `test/fixtures/mr380-strokes.txt`, it is checked by `test/strokeClock.test.ts`.

### Traffic

Cars, buses, lorries, trains, trams and people cross the bridges on both routes (`src/world/bridgeTraffic.ts`). What runs over a bridge follows from OpenStreetMap on the Danube and from its name and width on the Thames (`src/route/bridgeUse.ts`). The way goes on beyond the bridge along the real road or track (700 m on the Danube, 380 m in London, 45 m into tunnels), and vehicles fade in and out at its ends. Within 190 m of the boat the vehicles are drawn from detailed models (`src/world/vehicleModels.ts`), further away from simple ones.

Streets on both banks come from OpenStreetMap (`streets.json`, drawn by `src/world/streets.ts`): main roads within 520 m of the rowing path, through streets within 420 m, side streets within 230 m. Their traffic is typical for the rank of the street, not counted.

The measured ground jumps by metres where a road runs along a slope, so the route build gives every road an even height course (`tools/build-route/lib/roads.ts`): outliers do not count, short ups and downs vanish, and streets meet at the same height. The ground under the roads is then cut away or filled up to fit. `tools/build-route/ground/` keeps the measured heights at the changed places, so running the step again starts from them.

Along the Thames, lamps stand on the embankment wall and people walk behind it (`src/world/quay.ts`).

### City route: the Thames in London

`london-thames` runs 4.1 km from 100 m before Westminster Bridge to 100 m after Tower Bridge, under eleven bridges. It has its own build, because the sights matter more here than the landscape and there is no laser scan or free aerial photo in it:

```powershell
npm run build:city -- london-thames
```

- **Definition:** [tools/build-route/routes/london-thames.city.json](tools/build-route/routes/london-thames.city.json) lists the bridges in rowing order (ends, width, deck heights, style and colours), the London Eye, corrected tags, elements to leave out, water colour and ship lanes.
- **Buildings:** OSM building parts ([Simple 3D Buildings](https://wiki.openstreetmap.org/wiki/Simple_3D_Buildings)) with their own heights, roof shapes, colours and materials (`parts.bin`), for example the Palace of Westminster, St Paul's, the Shard, the Tower of London and HMS Belfast. Other buildings are drawn as on the Danube. Moored ships and pontoons, which OSM maps only as outlines, get a simple hull or pier.
- **Curved towers:** OSM maps them as piles of slices. The app joins at least four matching slices to one smooth skin (`src/world/loft.ts`), for example One Blackfriars and City Hall. Wider steps count as terraces and stay. Steep glass roofs, as on the Shard, are drawn as facades. The Gherkin has a lattice of its own (`src/world/bullet.ts`). 20 Fenchurch Street, the Walkie-Talkie, is a model of its own (`src/world/walkieTalkie.ts`), because its map parts leave columns standing free beside the tower.
- **Surfaces:** `surfaces` in the definition chooses the walls of a building by OSM id: `gothic`, `classic` (two storeys of pilasters and arched windows, St Paul's), `palace` (an arcade under storeys of framed windows, for example Custom House), `strata` (concrete terraces over dark glass, National Theatre), `windows` or `plain`.
- **Corrections:** `tags`, `partTags` and `colours` replace mapped heights and colours that are missing or wrong. `pieces` adds what is not mapped: turrets, domes, chimneys, the front of the Royal Festival Hall, the barrel roof of Hay's Galleria. Their sizes are read off photographs. `signs` puts the clock on Shell Mex House and O X O on the OXO Tower (`src/world/signs.ts`).
- **Own models:** the bridges (`src/world/cityBridges.ts`) and the London Eye (`src/world/wheel.ts`). Piers stand where OSM maps them, else at even spans.
- **HMS Belfast:** the app replaces the boxes of the map with its own model in the same places (`src/world/belfast.ts`).
- **Ground:** a picture drawn from OSM (roads, parks, squares, roofs), not a photo. Embankment walls replace stones and reeds.
- **Simplified:** the tidal Thames has one fixed level (2.2 m above sea level). Its bridges have the published clearances, with mean high water taken as 4.0 m above sea level. Building heights without a tag are guessed from the building type. Facades are generic windows, not the real ones.

### City route: Sydney Harbour

`sydney-harbour` runs 4.4 km from Farm Cove round the Opera House, under the Harbour Bridge, past Walsh Bay and Barangaroo and under Pyrmont Bridge into Darling Harbour. It uses the build of London, `npm run build:city -- sydney-harbour`, with [its own definition](tools/build-route/routes/sydney-harbour.city.json). What is different from London:

- **Course:** `course` gives the line of the boat, because a harbour has no centreline in OSM. `ground` is the area of terrain, `dem: "australia"` takes its heights from the 5 m laser scan model of Geoscience Australia (`lib/australianHeights.ts`).
- **Wharves:** with `pierTop` the build draws the piers of OSM and stands the buildings over water on them. `canopies` draws roofs as roofs on posts, as at the ferry wharves.
- **Own models:** the Sydney Opera House (`src/world/operaHouse.ts`; as in reality, all shells are cut from one sphere of 75.2 m radius; its bronze glass is the wall pattern `mullions`, which mirrors the sky without clouds, because on curved glass they look like marble), the Harbour Bridge and Pyrmont Bridge (`src/world/sydneyBridges.ts`), the ferries (`src/world/sydneyFerry.ts`) and the museum ships in Darling Harbour (`src/world/museumShips.ts`: HMB Endeavour, HMAS Onslow and HMAS Vampire at the places of their outlines in OSM, which are left out of the route by `drop`). Likewise the towers of Barangaroo (`src/world/barangaroo.ts`: the three International Towers and Crown Sydney) and those one sees from Farm Cove (`src/world/skyline.ts`: Sydney Tower, Chifley Tower, Aurora Place). `models` in `route.json` names the ones that belong to a route.
- **Southern hemisphere:** `sunAzimuth` puts the sun in the north. `vehicles: "left"` lets cars drive on the left without the red buses and black cabs of London.
- **Ships:** ferries, catamarans and motorboats under way, a cruise ship at Circular Quay and two ferries at their wharves (`moored`). `shipMargin` keeps ships under way out of Darling Harbour, which is too narrow for them. At the other end ferries do not follow the route into Farm Cove, where they would have to vanish in front of the boat: before the Opera House they leave it and sail past Fort Denison out of sight (`shipsLeave`).
- **Simplified:** no tide. Other moored ships of the map are plain hulls with deckhouses. Heights without a tag and facades are guessed as in London.

Data sources:

| Data | Source | Licence |
|---|---|---|
| River centreline (`waterway=river`) and water areas (`natural=water` + `water=river`) | OpenStreetMap via the Overpass API (with mirror fallback) | © OpenStreetMap contributors, ODbL |
| Orthophoto | [basemap.at](https://basemap.at) `bmaporthofoto30cm`, WMTS tiles at zoom 14 (base) and 17 (detail), at most 4 requests at once | Datenquelle: basemap.at, CC BY 4.0 |
| Terrain, trees and building heights (laser scan) | [BEV](https://data.bev.gv.at) airborne laser scan, surface (DSM) and terrain (DTM) models at 1 m, Cloud Optimized GeoTIFF in EPSG:3035, read by byte range | © BEV – Bundesamt für Eich- und Vermessungswesen, CC BY 4.0 |
| Geirangerfjord: elevation, heights of trees and houses | [Høydedata](https://hoydedata.no/), WCS of Kartverket, 1 m | © Kartverket, CC BY 4.0 |
| Geirangerfjord: ground colours | [Sentinel-2 on AWS](https://registry.opendata.aws/sentinel-2-l2a-cogs/), July 2026 | contains modified Copernicus Sentinel data 2026 |
| Geirangerfjord: coast, streams, houses, roads | OpenStreetMap via the Overpass API | © OpenStreetMap contributors, ODbL |
| London: buildings, river, roads, trees, parks | OpenStreetMap via the Overpass API | © OpenStreetMap contributors, ODbL |
| London: elevation | [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) (Mapzen), Terrarium tiles at zoom 14 | © Environment Agency copyright and/or database right 2015. All rights reserved. Open Government Licence v3.0 |
| Sydney: coast, piers, buildings, roads, trees, parks | OpenStreetMap via the Overpass API | © OpenStreetMap contributors, ODbL |
| Sydney: elevation | Digital Elevation Model 5 Metre Grid of Australia derived from LiDAR, WCS of [Geoscience Australia](https://www.ga.gov.au/) | © Commonwealth of Australia (Geoscience Australia) 2015, CC BY 4.0 |
| Elevation | [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) (Mapzen), Terrarium tiles at zoom 13. In Austria they are based on the DGM Österreich (10 m). | © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich, CC BY 3.0 AT |
| Surfaces of walls, bridges and ships | [Poly Haven](https://polyhaven.com) | CC0 1.0 |

The attribution is stored in `route.json` and shown at the bottom of the app. The page **Über die App** lists every source with its licence: data, textures, models, libraries, protocols and literature. Add whatever is newly used to `src/hud/sources.ts`; `test/sources.test.ts` checks that no route credit, surface or shipped library is missing.

### Fjord route: the Geirangerfjord

`geirangerfjord` runs 19.7 km from the Sunnylvsfjord, just outside the mouth of the Geirangerfjord, to Geiranger. Its build measures almost everything:

```
npm run build:fjord -- geirangerfjord
```

- **Definition:** [tools/build-route/routes/geirangerfjord.fjord.json](tools/build-route/routes/geirangerfjord.fjord.json) holds the rowing line, the satellite scenes, names and widths of falls, sights made of single pieces, corrected tags, ship lanes and ships lying still. `--fast` rebuilds everything except ground pictures and trees in about 20 seconds.
- **Heights:** terrain, trees and houses from the 1 m height models of the Norwegian mapping authority (`lib/heightService.ts`).
- **Ground:** a Sentinel-2 picture (10 m) with its light removed (`lib/fjordGround.ts`), refined with a pattern that follows the measured ground.
- **Waterfalls:** wherever a mapped stream drops steeply for more than 35 m (`lib/falls.ts`). The widths of the famous falls are estimated from photographs.
- **Own models:** ships in `src/world/fjordShips.ts`, falling water in `src/world/falls.ts`, sights in the definition.

### Adding a route

So that a new route is right and fast from the beginning:

1. **Definition and build** like one of the three routes: `build:route` (countryside), `build:city` (quay walls) or `build:fjord` (mountains). Use a 10 m grid and 1,280 m chunks; ground whose width and depth are multiples of 1,280 m is best, because narrower chunks at the edge cannot use the lighter ground mesh.
2. **Bridges, streets:** `build:bridges` and `build:roads`. Tags and heights are corrected in the definition, not in the output.
3. **`npm run build:seen -- <id>`** as the last step, and again after every change to path, ground, water or buildings. It takes half a minute (London, Sydney) to seven minutes (fjord). Without `seen.bin` the route works but draws much ground and many houses for nothing; `test/optimised.test.ts` fails when it is missing or out of date.
4. **Register** the route in `src/route/routes.ts`, its course in `src/route/courses.ts` and its sights in `src/world/sights.ts`.
5. **Mountains or city?** `banks.kind` in `route.json` decides: `rock` draws the 10 m ground further out, looks 16 km far and never cuts the view short in mist; `quay` opens the ground along the walls.
6. **Models of your own** (sights, ships): merge them into few meshes with one material, put small parts on their own with `fineDetail`, let nothing hang below the ground or inside other bodies, and leave out faces that nobody can see. Corners of equal faces are shared. **Every new or changed model goes through the check of the next section.**
7. **Check** with `?debug=1&quality=medium` at several places, both ways. The four routes need on average, for all passes together, 490,000 (fjord), 610,000 (Sydney), 620,000 (London) and 640,000 (Linz) triangles in 160 to 220 draw calls. A route far above that has something that is drawn without being seen. Look for holes in the ground with the camera moved as far aside and up as it goes, and compare rain, mist and the mirror in the water.

What brought how much, measured on a laptop at medium (graphics card time of a frame, before to after): London 11.0 to 8.3 ms, Linz 8.4 to 6.1 ms, fjord 9.9 to 6.2 ms (at high 15.4 to 10.0 ms). The mirror holds about half as many triangles as the main picture, so what is left out counts there again.

### Check of the 3D models

Ships, buildings, bridges and vehicles are made in code, from faces that show from one side only. A missing or turned face is a hole one looks through. So every newly made model is checked once, by itself, with `npm run check:models -- "<name>"`. Nothing is checked in `npm test`, the build or the deployment; `npm run test:models` (`test/models/`) goes through all models when someone wants that. What the check finds:

| Finding | Meaning |
|---|---|
| `hole` | From some side one looks at the back of a face: something is open, or a face is turned the wrong way. |
| `loose` | A part touches nothing that stands on the ground or in the water: it hangs in the air. |
| `flicker` | Two colours lie so close behind each other that they flicker at the distance of the boat. |
| `broken` | A corner is not a number, or the light falls on the wrong side of a face. |

Only what the rower can see counts: each model has the closest distance from which it is seen, and is looked at from 12 sides at 5 heights (in `test:models` 6 sides).

For a **new model**:

1. Add it to `tools/check-models/catalogue.ts` with its ground and its closest distance. If it was forgotten, `npm run test:models` fails for every function that draws with a `Mesher` and is not reached from there.
2. Run `npm run check:models -- "<name>"`. It lists the findings with their place and writes a sheet with eight views to `node_modules/.cache/models` (`--out=<folder>` for another place): holes are magenta, loose parts cyan, flickering faces yellow.
3. Correct the cause, until it says `sound`, and **look at the sheet**: the check does not know whether a mast stands in the right place or a window beside its wall.
4. `tools/check-models/accepted.ts` is for findings that nobody can see, each with its reason. It is not for faults that are hard to correct.

What usually goes wrong: a tower, funnel or box without lid or floor; panes and portholes set at a fixed distance from the middle although the hull narrows; masts that end above the roof; a sloping roof without an underside, seen from the river; strips and clocks less than a few centimetres in front of a wall far away. The gap two faces need grows with the square of the distance: 1 mm at 30 m, 10 cm at 300 m (`depthStep`).

Faults that come from the map are corrected in `tools/build-route/routes/<id>.city.json`: `tags` for heights (a roof that floats above a tower mapped too low), `plates` for thin parts that lie in nearly one plane (the clocks of Big Ben).

Not checked: ground, trees, people, animals and quay walls. Every building of London named in `src/world/sights.ts` is in the catalogue. Of the other houses and building parts from the map only some of every shape are.

### Using the app

All menus are a white board at the left edge; the river stays in sight beside it, with the boat in the middle of the free part.

- **Start screen:** all routes with the course of their river (all drawn to the same scale), length and usual time (at 2:10 /500 m). The chosen route has the button **Diese Strecke rudern**. Choosing another one loads the app again with it, and the device remembers it; a connected rowing machine and fullscreen stay (see [Two pages](#two-pages)). The start screen comes at once and the route loads behind it, in small pieces, so that the page answers taps meanwhile (`src/breathe.ts`). Until it is there, a turning ring shows at the chosen route and, in the second menu, on the button that starts a ride.
- **Umgekehrt fahren** turns the chosen route round, for example Ottensheim to Linz, on the Danube then with the current. The direction is remembered for each route. Only the boat goes the other way: ships keep their directions, and distance counts from the other end (`backwards` in `src/route/route.ts`).
- **Second menu:** light (**Morgen**, **Mittag**, **Abend**, in Linz also **Nacht**), weather (**Klar**, **Nebel**, **Regen**), sounds (**Alles**, **Nur Umgebung** without the strokes, **Aus**), the switch **Namen im Bild zeigen**, then **Rudergerät verbinden** (Web Bluetooth) or **Simulation starten**. While a rowing machine is connected, **Losrudern mit …** takes the place of connecting, and **Trennen** ends the connection. All choices are remembered. With another light only colours, haze and brightness change; the sun direction stays, because the shadows in the orthophoto fit only that one. **Nacht** is the blue hour after sunset, without sun and shadows; a route without it shows **Abend** when **Nacht** was chosen on another one (`NIGHT_ROUTES` in [src/world/atmosphere.ts](src/world/atmosphere.ts)).
- **While rowing:** pace /500 m and stroke rate at the bottom left, distance and time at the bottom right, all in one size; the pulse above the pace and the power above the time, each only once the machine has sent it (`src/rower/effort.ts`), a dash when the pulse is lost; at the top left the river with the boat on it, the way still to go and the next bridge from 1 km on. Starting a ride switches to fullscreen and landscape and keeps the screen awake, where the browser allows it. The screen also stays on in fullscreen without a ride (`src/tabletMode.ts`).
- **Names in the picture:** sights are named one at a time for 6 seconds, each once in a ride, in white without a plate, with a thin line to the place (`src/world/sights.ts` lists them with the stretch on which they can be seen, for each direction; `src/hud/sightName.ts` finds the place for the name).
- **Sound:** the button with the loudspeaker beside the pause button turns the sound off and on. The menus and the finish are silent; during a pause only the surroundings are heard. The iPad is silent when its mute switch is on.
- **Pause:** the button at the top right stops distance and time. On a rowing machine the next stroke goes on, in the simulation the button **Weiterrudern**.
- **Lost connection:** the ride stands still and the board offers **Neu verbinden**. When it is lost outside a ride, there is no message; the second menu then offers connecting again.
- **Finish:** a summary, whose button leads back to the start screen.
- **Language:** German, English, Spanish, French, Portuguese, Chinese or Hindi, at the bottom of the start screen; at first that of the browser, English for all others. See [Languages](#languages).
- **Über die App**, at the bottom of the start screen, tells version, day and commit of the build (**Kopieren** takes them along with the name of the browser) and the licence, with links to the source code on GitHub and to its forms for problems and ideas (`.github/ISSUE_TEMPLATE/`; version and browser are filled in), then lists all sources and licences, with links and the licence texts of the libraries. **Zurück** or Esc leads back. A plus behind the commit marks a build with changes that were not committed.

The rivers in the menus come from `src/route/courses.ts`, because they show before a route is loaded; `test/courses.test.ts` compares them with the routes. The typeface is Barlow Semi Condensed (OFL), shipped with the app. The icon is `public/icon.svg`; `public/apple-touch-icon.png` is the same boat for home screens.

On the river the boat meets a barge and is overtaken by an excursion ship and a motorboat. Ships keep to their own lanes at least 8 m from the boat's centre line, and under bridges they stay inside the 25 m that are free of piers. Where the boat's arch is narrow, the Thames cruiser takes another one. The flags at the stern of barge and excursion ship wave (`src/world/shipFlag.ts`). Swans, gulls and cyclists are decoration as well; nothing of this affects the session.

At Ottensheim the cable ferry crosses in front of the boat ([src/world/cableFerry.ts](src/world/cableFerry.ts)): two pontoons with a deck, wheelhouse, cars and people, on a rope that runs along a cable between two masts. Its line and landings come from OpenStreetMap, its measures from the laser scan and photographs. It is far faster than the real one, or nobody would see it cross. `FerryTimetable` decides without any drawing when it goes: only when the boat is at most 340 m away, no ship is coming, and the crossing would be over before even a boat at 7 m/s comes within 25 m. Otherwise it waits at its landing. Near its line the other ships keep as close to the rowing path as under a bridge (`narrows` in `src/world/traffic.ts`), so that they pass clear of the landings.

Within a stroke the boat gets a little faster while the blades pull and loses speed to the water while they are carried back; the bow rises at the catch and dips at the finish (`src/world/hullMotion.ts`). Only the picture shows this: the mean speed and all values stay those of the rowing machine.

The camera itself goes evenly, whatever the machine reports: whole metres, messages in bursts, metres that count only while the blades pull (`src/world/distanceSmoother.ts`). Otherwise ships alongside would seem to brake and speed up with every stroke. For this the picture runs about 3 to 4 seconds behind the rowing machine, and the boat glides on for a few seconds after the last stroke. The values of the ride are not delayed.

Ducks, cormorants and people with dogs live along both routes, grey herons on the Danube (`src/world/animals.ts`). Two guests are rare and dive when the boat comes close: a beaver on the Danube at 4.9, 8.1 and 11.6 km, a seal on the Thames at 1.5 and 3.2 km.

#### Two pages

A Bluetooth connection belongs to its page and ends with it, but the 3D world is made for one route and is freed by loading a page again. So there are two pages:

- **`index.html`** (`src/frame.ts`) stays. It holds the Bluetooth connection, fullscreen, the history and the address, and shows the other page in a frame. It loads neither three.js nor the menus.
- **`ride.html`** (`src/main.ts`) is the app with menus and world. Another route or direction loads only this one again. It can also be opened by itself, with the same parameters; the connection then ends with every change of the route.

The app finds the page around it through `src/host.ts`. Whatever it listens to there has to end with its page (`pageEnd`), otherwise the old world stays in memory. Each page has its own copy of every class, so `instanceof` does not work between them (`connectOutcome` in `src/rower/connectError.ts`).

A connection lasts until **Trennen**, **Anderes Gerät wählen**, closing or reloading the whole page, or until the machine ends it. What is rowed in the menus does not count.

#### Rowing machines and Bluetooth protocols

Under **Protokoll** the second menu offers **Automatisch** or one of these. FTMS Rudergerät has been tried with two rowing machines; every other one carries the word *ungetestet* there and in the connection label.

| Protocol | Machines | Status |
|---|---|---|
| FTMS Rudergerät | Bluetooth standard (Rower Data 0x2AD1): many newer machines, WaterRower with ComModule | tried with two rowing machines |
| Concept2 PM5 | Concept2 RowErg; choose *Connect* on the monitor | ungetestet |
| iConsole+ | Skandika, Christopeit, Toorx, Odin, Merach NovaRow R50 and others | ungetestet; packets recorded from an Odin R700 are decoded correctly |
| FitShow / FitPlus | Names FS-…, MRK-… (Merach), XWROW-… | ungetestet |
| SmartRow | WaterRower with the SmartRow pulley; firmware V3 is locked and not supported | ungetestet |
| FTMS als Fahrrad | Rowers whose module reports an exercise bike (0x2AD2) | ungetestet |
| Leistungsmesser | Devices that send watts only (Cycling Power 0x1818) | ungetestet |

- **Automatic choice:** the services and the name of the device decide which protocol starts first. If no data come for 12 s, the others join in one by one; the one that shows strokes stays and is used again for **Neu verbinden**.
- **Missing values:** where a machine sends no distance, it is worked out from pace or watts (P = 2.8 v³); a missing pace comes from the distance or the watts (`src/rower/metricsCompleter.ts`).
- **Rower not in the list:** after a failed attempt a button shows all Bluetooth devices.
- **After a test with a real machine:** set `tested: true` for that protocol in `src/rower/protocols/`; the word disappears everywhere.

With `?debug=1` the panel **Bluetooth-Diagnose** shows the way to the connection: browser, picker, radio link (3 tries), services and characteristics with their rights, protocols tried, commands sent, the first packets in hex with the values read from them, and at which step it failed with a hint. **Kopieren** puts everything on the clipboard, with the end of the attempt before. If the device speaks no known protocol or sends no rowing data, the diagnosis listens to all its characteristics. The browser shows only services the app has asked for, so a service that is missing there may still exist.

Bluefy, a browser with Web Bluetooth for iPad and iPhone, refuses UUIDs given as short numbers, so the app always writes them in full (`pickerOptions` in `src/rower/protocols/index.ts`); every failure and a closed picker come as a bare `2`. If a browser refuses the picker at once in this way, the app asks again, at last without a filter (`simplerOptions`). With full UUIDs the list of devices opens on an iPad (tried on 31 December 2026); a connection to a rowing machine has not been tried there yet.

If the browser cannot use Bluetooth (no Web Bluetooth, not HTTPS/localhost, Bluetooth off), a window says so when the app starts, once per visit: what is missing on this browser and system, what to do about it, and the system requirements (`src/rower/platform.ts`, `src/hud/bluetoothDialog.ts`). Whether Bluetooth works is tested, not guessed from the name of the browser; the name only chooses the words. In the second menu the connect button is then disabled, with a link to the same window. The simulation is still available.

Camera, with the mouse or on a touch screen:

| Action | Effect |
|---|---|
| Drag, one finger | Turns the view around the boat and moves it up or down; it stays there while the boat goes on |
| Mouse wheel, two fingers | Nearer or further away |
| Double click, double tap | Back to the usual place behind the boat, and in or out of fullscreen |

In Sydney, where the city lies on one side all the way, the usual view is turned 25° towards it: to the left on the way to Darling Harbour, to the right on the way back (`viewTurn` in `src/route/routes.ts`). The stretches in `src/world/sights.ts` reckon with this view.

The way back of the browser (button or gesture on a tablet) leads from a ride, the second menu, the finish or the sources to the start screen, and only from there away from the page (`src/backButton.ts`). In fullscreen the first step back may only leave fullscreen.

The browser remembers for each route and direction where a ride was left unfinished (`src/session/savedRide.ts`): distance, time and strokes, every five seconds and when the ride or the page is left. For a route with such a ride the start screen offers **Weiterrudern** or **Von vorne beginnen**. Reaching the end clears it. The first 50 m are not saved, and the simulation never replaces a ride on a rowing machine. `?sim=1` always begins at the start.

Keyboard:

| Key | Effect |
|---|---|
| Arrow Up / Arrow Down | Simulation faster / slower, in the steps 1×, 2×, 5×, 10×, 20×, 50×, 100×. The connection label shows the factor (e.g. "Simulation ×10"). Session time and distance continue without a jump. No effect with a real rower. |
| L | Next light: Mittag, Morgen, Abend, in Linz also Nacht |
| W | Next weather: Klar, Nebel, Regen |
| G | Sound off and on |
| Esc | Ends the session, stops the simulation or the Bluetooth connection and shows the start screen. In fullscreen the first Esc only leaves fullscreen. |

### Debug parameters

| Parameter | Effect |
|---|---|
| `?sim=1` | Start the simulated rower right away, without the start screen |
| `?reverse=1` | Row the route from its end to its start; `?reverse=0` the usual way |
| `&speed=N` | Simulation N times faster (1-100) |
| `?at=3500` | Show the world standing at 3500 m along the route, without a rower, to check views |
| `?route=london-thames` | Route for this visit: `linz-ottensheim`, `london-thames`, `geirangerfjord` or `sydney-harbour`; without it the one chosen last, at first the Danube |
| `?light=morning` | Light mood for this visit: `morning`, `noon`, `evening` or (Linz only) `night` |
| `?weather=rain` | Weather for this visit: `clear`, `mist` or `rain` |
| `?stroke=300` | Ms from the start of the pull to the moment at which the machine counts the stroke ([more](#strokes-in-time-with-the-rower)) |
| `?debug=1` | Overlay with frames per second, resolution (pixels drawn, share of the quality level's full resolution), screen size and pixel ratio, quality level, detail textures held, draw calls and triangles of the whole frame and of each pass (shade from above, mirror with the ships' shadows, main picture), trees, session state and raw rower data; panel **Bluetooth-Diagnose** with every step of the connection |
| `?quality=low\|basic\|medium\|high` | Force a quality level and turn off the automatic adjustment of quality and resolution |
| `?view=x,y,z,tx,ty,tz` | Fixed camera at the boat position plus (x, y, z) metres (east, up, south), looking at the boat plus (tx, ty, tz); combine with `?at=` to look at the banks |

Rendering: neutral tone mapping, which keeps the photo colours. Near-black slopes in the photo are lifted to a dark green, and the banks up to a few metres above the water become riprap with patches of moss, wet and dark at the waterline. Within 400 m of the boat, single stones and reeds stand along the shore (`src/world/bank.ts`). Steep slopes and bare embankments, where the photo is stretched, get grass and rock projected from the side (`src/world/meadow.ts`). The waves behind the boat and the ships come from ship-wave theory (Michell, Kelvin), worked out beforehand for each hull and speed; each stroke leaves puddles with two whirls, foam, drips and rings that spread like real water waves (`src/world/waveTables.ts`, `src/world/water.ts`). `npm run build:waves` works the tables out again (`public/models/waves.bin`). The terrain is drawn at 20 m and switches to the full 10 m grid for chunks within 700 m of the camera (back beyond 900 m; in the fjord 1.5 and 1.8 km), everywhere with only as many triangles as its shape needs (see [What is drawn](#what-is-drawn)). The water is lighter and calmer within 25 m of the banks. Clouds drift on a layer 1,500 m up and show in the water reflection.

Shadows: the sun never moves, so `src/world/shade.ts` draws the world around the boat from above and works out, for every spot, the height above which the sun reaches it and how much sky is open. All lit materials read this picture; it is renewed every 100 m, a stage per frame. Boat, rower and ships use an ordinary shadow map. Cornices, sills and balconies of houses by the river (`src/world/wallDetails.ts`) follow the same rules as the facade shader (`src/world/facade.ts`); change both together.

Weather: `conditions` in `src/world/atmosphere.ts` turns a light mood into fog or rain. Clouds spread the sun's light, so shadows get soft. Rain (`src/world/rain.ts`) falls in a box around the camera, not under bridges and roofs; the water shows rings where drops fall, and ground, decks and roofs are darker and mirror the sky.

Night (Linz only): `src/world/nightLight.ts` switches everything that shines, and `nightOnly` hides by day what is drawn at night alone. Windows light up in the facade shader (`src/world/facade.ts`), a fixed share of rooms by kind of house. Lamps of bridges and streets are points (`src/world/lamps.ts`) in squares of 400 m; there are no light sources, the asphalt under a lamp is brightened by its own shader. Bridges without the parameter `light` get lamps if people drive or walk on them. Landmarks with the parameter `light` are floodlit (`src/world/floodlight.ts`). Ships carry navigation lights on corners of their models, with the arcs of the rules, and vehicles head and tail lights (`src/world/shipLights.ts`). At **low** and **basic**, which have no mirror image by day, the water gets a small one at night, drawn in every other frame (`reflectionAt` in `src/world/quality.ts`).

Haze: it scatters blue light most, so distant hills turn blue before they fade, and it is warmer towards the sun (`installHaze` in `src/world/atmosphere.ts`). Sky and haze share the formula.

Resolution: below 40 fps the app draws fewer pixels, in steps down to 70 %, and goes up again a step every 3 seconds when there is room; after a step that was too much it waits twice as long (`src/world/resolutionController.ts`). If fewer pixels do not help, it goes back to 100 %.

Quality levels: the app starts at **medium** on touch devices and **high** otherwise. If the frame rate stays below 30 fps for 5 seconds although the resolution can do no more, it drops one level (never back up during a session). **high** has a fine mirror image in the water, 12 detail images and trees up to 1,600 m; **medium** a smaller mirror image, 8 images and 1,100 m; **basic** is medium with only the sky's colours in the water; **low** has 5 images, 400 m and a pixel ratio of 1. At medium, low buildings far away are not mirrored (`src/world/mirrored.ts`).

#### What is drawn

The graphics card gets only what can show. A new kind of object has to follow the same rules, or it costs time on every tablet.

- **Never seen from the river:** `npm run build:seen` looks around from every 25 m of the way, up to 10 m above the water and 20 m beside the boat, and writes to `seen.bin` which cells of ground, which houses and which parts of the river bed never show (`src/route/seen.ts`). In each mesh the triangles are sorted: seen, seen only from high above, river bed. While the camera stays within these limits, only the first part is drawn; above them everything but the river bed; for the shade picture all of it (`Part` in `src/world/groundMesh.ts`).
- **Ground:** triangles of different size, off by at most 0.5 m from 0 m, 1.2 m from 1.8 km and 3 m from 4.5 km, always less than a pixel or so; near the boat 0.1 m. Shoreline, streets (10 m grid) and chunk borders stay as they are, so nothing floats and no cracks open.
- **Long meshes along the river** (water, quay, bridges) are sorted along the way; of each only the stretch in the picture is drawn (`src/world/riverRange.ts`).
- **Vehicles and people on bridges and streets** only where the camera looks. Parapets, chimneys and cornices only within about 650 m.
- **Mirror in the water:** no flat roofs, no small parts, no cyclists; no houses that rise less than 5 cm above the river per metre of distance from the way (`src/world/buildings.ts`); stones and reeds only within about 150 and 220 m, and trees within 1 km (fewer trees would leave islands without a mirror image); ground one step coarser, from 600 m on two (`src/world/terrain.ts`). In Linz that is a quarter to a third fewer triangles in the mirror than with whole houses, stones and ground. Drawing the mirror only in every other frame at medium and high was tried on a device and rejected: no real gain.
- **Order:** boat, ships, water, everything else, the ground from near to far, the sky. What is hidden then costs next to nothing. Set `renderOrder` on meshes, never on groups.
- **Transparent and double-sided** materials (waterfalls) need `forceSinglePass`, or three.js draws them twice.
- **Rain** needs no shadow map, because clouds let no clear shadow through. In **mist and rain** the view ends where the haze hides everything, but not in the fjord: there distant ridges stand out against the sky.
- **Buffers that change** are sent only as far as they are filled (`src/world/upload.ts`). Things that stand still have `matrixAutoUpdate` off. The world matrices are worked out once per frame in `src/world/world.ts`, not by three.js for each picture: whatever moves has to be moved before that.
- **Failed downloads** of trees and detail images are repeated after 2 s, then ever later up to a minute, while others go on (`src/assets/retry.ts`); after 45 s without an answer a download counts as failed.

Start: all shaders are compiled before the first picture (`src/world/warmUp.ts`), so it does not stand still there.

## Installed AI Tools & Skills

### Languages

German and English stand side by side where they are used: `t('noch {0}', '{0} to go', way)` from [src/i18n.ts](src/i18n.ts). Write them as plain strings, with `{0}` for a value. Spanish, French, Portuguese (of Portugal), Chinese (simplified) and Hindi have a file each in `src/languages`, by the English text, which is loaded only when the language is chosen; `test/i18n.test.ts` fails when a text is missing or left over there. The shipped typeface has neither Chinese nor Devanagari characters; there the typeface of the device steps in. For another language add a file and an entry in `LANGUAGES` and `TEXTS`. Call `t` when a text is shown, not in a constant of a module, or a change of language does not reach it. Words that stay on the page belong into `labels` of `src/hud/hud.ts`. The quotations in this Readme are the German texts, and the tests run in German; `test/i18n.test.ts` looks for German left over in the English menus. Names of sights and bridges stay as they are in the country, and the connection log of `?debug=1` stays German.

### Licence

The code and the 3D models made for the app are under the [GNU General Public License, version 3](LICENSE) (`GPL-3.0-only`): free to use, change and pass on, commercially too, as long as the source code goes along under the same licence. Maps, textures, sounds and the shipped libraries keep the licences listed on the page **Über die App** (`src/hud/sources.ts`); data derived from OpenStreetMap are under the ODbL.

### OpenSpec (spec-driven development)

- **Source:** [Fission-AI/OpenSpec](https://github.com/Fission-AI/OpenSpec), npm package `@fission-ai/openspec`
- **CLI install (global):** `npm install -g @fission-ai/openspec@latest` (v2.4.1)
- **Project init:** `openspec init --tools claude --scope project`
- **Created:**
  - `openspec/`: `config.yaml` (schema: spec-driven), `specs/`, `changes/`, `changes/archive/`
  - Skills in `.claude/skills/` (mirrored in `.agents/skills/`):
    `openspec`, `openspec-propose`, `openspec-explore`, `openspec-apply-change`,
    `openspec-update-change`, `openspec-verify-change`, `openspec-sync-specs`,
    `openspec-archive-change`, `openspec-onboard`
- **Usage:** start a change with `/openspec-propose "your idea"`. More workflows (new, continue, ff, bulk-archive) can be enabled with `openspec config profile`.

### Install log

| Date       | Action    | Item                          |
|------------|-----------|-------------------------------|
| 2026-12-20 | Installed | OpenSpec CLI v2.4.1 + 9 skills |
| 2026-12-26 | Installed | Skills `game-ui-frontend` (openai/plugins) and `threejs-game-ui-designer` (majidmanzarpour/threejs-game-skills), shortened |
