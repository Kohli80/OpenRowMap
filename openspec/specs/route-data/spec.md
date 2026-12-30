# route-data Specification

## Purpose
Defines the prepared route asset that describes a real river stretch (path, water area, terrain, metadata) and how it is built from open data and loaded by the app.

## Requirements

### Requirement: City route on the Thames
The app SHALL contain the route `london-thames`, which runs from 100 m before Westminster Bridge to 100 m after Tower Bridge, stays on the water, and keeps the boat and the passing ships clear of all bridge piers.

#### Scenario: Start and end
- **WHEN** the route asset is built
- **THEN** the path crosses the axis of Westminster Bridge at 100 m and that of Tower Bridge 100 m before its end

### Requirement: Building parts
A route asset MAY hold building parts, each with bottom and top height, roof shape, roof height, surface and colours, taken from the OSM building parts of a building. Where parts cover a building, its plain outline SHALL NOT be drawn as well.

#### Scenario: Tower with a spire
- **WHEN** a building is mapped with parts of different heights and roof shapes
- **THEN** the asset holds every part at its own height

### Requirement: Route asset carries building appearance
For each building the route asset SHALL store its kind, storey count, roof shape (flat, gabled or hipped), roof height and wall colour. The build SHALL take these from OpenStreetMap tags where present and derive them otherwise.

#### Scenario: Tagged roof shape
- **WHEN** an OSM building in the corridor has `roof:shape=hipped`
- **THEN** the asset stores it with a hipped roof

#### Scenario: Untagged small house
- **WHEN** an OSM building tagged `building=house` with a footprint of 120 m² that is close to a rectangle has no `roof:shape`
- **THEN** the asset stores it with a gabled roof and a roof height that fits its width

#### Scenario: Untagged large or irregular building
- **WHEN** an OSM building without `roof:shape` has a footprint over 400 m², more than four storeys, or an outline far from a rectangle
- **THEN** the asset stores it with a flat roof

#### Scenario: Tagged wall colour
- **WHEN** an OSM building has `building:colour=white` or `building:colour=#e0d8c0`
- **THEN** the asset stores that colour as the wall colour

#### Scenario: Untagged wall colour
- **WHEN** an OSM building has no `building:colour`
- **THEN** the asset stores a colour from a palette that fits its kind, chosen deterministically per building

#### Scenario: Storey count
- **WHEN** an OSM building has `height=15` and no `building:levels`
- **THEN** the asset stores a storey count derived from its wall height

### Requirement: Older route assets are rejected
The system SHALL reject route assets whose format version is older than the one it reads, with a message naming the version, instead of drawing buildings without their appearance data.

#### Scenario: Version 2 asset
- **WHEN** the app loads a route asset of format version 2
- **THEN** loading fails with a message that format version 2 is not supported

### Requirement: Route starts below the VOEST-Brücke
The Linz–Ottensheim route SHALL start on the Danube centreline 2 km downstream of the Nibelungenbrücke, so that the rower passes under the VOEST-Brücke, the Eisenbahnbrücke and the Nibelungenbrücke before reaching Urfahr.

#### Scenario: Bridges in rowing order
- **WHEN** the route asset is built
- **THEN** the path passes the VOEST-Brücke within the first 600 m and the Nibelungenbrücke between 1.8 km and 2.2 km, and the build check fails otherwise

### Requirement: Route asset carries landmarks
The route asset SHALL carry a list of landmarks: for each, its kind, its footprint in local coordinates and the parameters of its model. Landmarks SHALL come from a hand-written list per route, matched to OSM buildings by id, and from every OSM church, cathedral and chapel, which gets a tower. A building drawn as a landmark SHALL NOT also appear among the generic buildings.

#### Scenario: Named landmark
- **WHEN** the landmark list names the OSM way of the Lentos Kunstmuseum
- **THEN** the asset contains a landmark of kind `lentos` with that footprint, and the generic buildings do not contain it

#### Scenario: Church tower
- **WHEN** an OSM building is tagged `building=church` and is not in the landmark list
- **THEN** the asset contains a church landmark with a tower at the end of the building's long axis, and a tower height that grows with the building's length

#### Scenario: Missing landmark
- **WHEN** an OSM id in the landmark list is not found in the downloaded buildings
- **THEN** the build prints a warning naming the landmark and continues

### Requirement: Crossings carry a bridge style
Each crossing SHALL carry an optional style (`girder`, `arch`, `cableStayed`, `suspension`, `weir`), set from the landmark list by bridge name or by a point near the bridge. Crossings without a style keep the plain slab.

#### Scenario: Styled bridge
- **WHEN** the landmark list gives the VOEST-Brücke the style `cableStayed`
- **THEN** every crossing named "VOEST-Brücke" or "Bypass VOEST-Brücke" carries that style and its parameters

#### Scenario: Older route assets are rejected
- **WHEN** the app loads a route asset of format version 3
- **THEN** it reports an unsupported route format instead of drawing it

### Requirement: Route asset carries trees from laser scan data
Where laser scan data covers the route, the route asset SHALL carry the trees and shrubs within 1 km of the path, detected from the canopy height (surface model minus terrain model), one file per terrain chunk. Each tree SHALL have position, height, crown radius, type and a colour from the aerial photo; each shrub position, height and radius. No tree or shrub SHALL stand on a building or in the water.

#### Scenario: Riverbank wood
- **WHEN** the laser scan shows a row of trees along the bank that is not mapped as forest in OSM
- **THEN** the asset contains those trees at their measured positions and heights

#### Scenario: Building with a high roof
- **WHEN** a building's roof stands 15 m above the ground
- **THEN** no tree is detected on the building's footprint

#### Scenario: Plausible trees
- **WHEN** the route asset is built
- **THEN** the build checks that the median tree height is between 10 and 30 m, that no tree is taller than 50 m, and that the forest areas along the route hold at least 100 trees per hectare, and fails otherwise

### Requirement: Laser scan data is attributed and cached
The build SHALL read only the blocks of the laser scan files it needs, SHALL cache them on disk so rebuilds work offline, and the asset SHALL name the laser scan source and licence in its attribution.

#### Scenario: Rebuild offline
- **WHEN** the route is built a second time without network access
- **THEN** the build reads the laser scan blocks from the cache and produces the same trees

#### Scenario: Attribution
- **WHEN** the app shows the route's attribution
- **THEN** it names the BEV airborne laser scan data under CC BY 4.0

### Requirement: Older route assets are rejected for vegetation
The app SHALL reject route assets of format version 4 or older.

#### Scenario: Version 4 asset
- **WHEN** the app loads a route asset of format version 4
- **THEN** it reports an unsupported route format instead of drawing it

### Requirement: Cycle paths
The route build SHALL write the OSM cycle paths near the river as lines on the local plane, without bridges and tunnels.

#### Scenario: Build
- **WHEN** the route is built
- **THEN** `paths.json` holds only lines of at least 300 m close to the river, and `route.json` refers to it

### Requirement: Terrain from the laser scan terrain model
The route asset SHALL hold terrain heights at 10 m cells. Within 1.5 km of the path the heights SHALL come from the laser scan terrain model where it is available, blending into the elevation tiles further out, and the riverbed SHALL stay below the water level as before.

#### Scenario: Riverbank dam
- **WHEN** a flood dam or towpath runs along the bank
- **THEN** the terrain grid shows it as a ridge instead of a smooth slope

#### Scenario: No step at the edge of the laser scan area
- **WHEN** the terrain crosses the 1.5 km limit
- **THEN** the heights change smoothly, without a step

### Requirement: Ground under trees is shaded in the detail imagery
Where laser scan data covers the route, the build SHALL darken the detail orthophotos on the ground under tree crowns and next to buildings, and SHALL NOT add cast shadows, which the photo already holds.

#### Scenario: Riverbank wood
- **WHEN** the detail image of a bank with trees is built
- **THEN** the ground under the crowns is darker than the open meadow next to it

### Requirement: Building heights from the laser scan
Where laser scan data covers a building, the build SHALL use the measured height of its roof above the ground, unless the OSM data tags a height. Measured heights below 2 m or above 200 m SHALL be ignored.

#### Scenario: Untagged apartment block
- **WHEN** an apartment block has neither a height nor a number of levels in OSM
- **THEN** its height in the asset is the one measured by the laser scan

#### Scenario: Plausible heights
- **WHEN** the route asset is built
- **THEN** the build reports how many buildings got a measured height, and fails if fewer than half of the buildings in the laser scan area did

### Requirement: Church overrides
The route build SHALL accept, for each listed church, a model of its own, a wall colour and towers at the east end, and SHALL fail on unknown models.

#### Scenario: Church facing east
- **WHEN** a church is listed with `"front": "east"`
- **THEN** its towers stand at the east end of its outline

### Requirement: Compact published assets
The production build SHALL publish binary assets packed without loss and SHALL give every route, model and texture file a name containing a checksum of its content, so that browsers can keep it without asking again.

#### Scenario: Packed file
- **WHEN** the app loads a packed binary asset
- **THEN** the unpacked content is byte for byte the file in `public/`

#### Scenario: Second visit
- **WHEN** the app is opened again and no asset has changed
- **THEN** route, model and texture files come from the browser's cache without a request to the host

#### Scenario: Development server
- **WHEN** the app runs on the development server
- **THEN** the unpacked files are loaded under their own names

### Requirement: Geirangerfjord route

The app SHALL offer a route of 18.5 to 20.5 km from the Sunnylvsfjord to Geiranger, built from measured heights, a satellite picture and OpenStreetMap, and SHALL name these sources.

#### Scenario: Choosing the route

- **WHEN** the user chooses "Norwegen: Geirangerfjord" on the start screen
- **THEN** the session starts on the Sunnylvsfjord and ends in front of Geiranger

#### Scenario: Water all the way

- **WHEN** the boat follows the route from start to end
- **THEN** it is always at least 150 m from the shore and at sea level

### Requirement: Waterfalls in the route data

A route SHALL be able to hold waterfalls as lines from top to bottom with a width and, where known, a name.

#### Scenario: Route without waterfalls

- **WHEN** a route has no file of waterfalls
- **THEN** it loads and shows none

### Requirement: Sydney Harbour route

The app SHALL offer a route of 4.3 to 4.6 km from Farm Cove past the Sydney Opera House, under the Harbour Bridge, past Walsh Bay and Barangaroo to Darling Harbour, built from OpenStreetMap and the laser scan heights of Geoscience Australia, and SHALL name these sources.

#### Scenario: Choosing the route

- **WHEN** the user chooses "Farm Cove bis Darling Harbour" on the start screen
- **THEN** the session starts in Farm Cove and ends in Darling Harbour behind Pyrmont Bridge

#### Scenario: Clear water

- **WHEN** the boat follows the route from start to end
- **THEN** boat and oars touch no land, pier or moored ship

### Requirement: Route asset is built offline from open data
The system SHALL provide a build step that produces a self-contained static route asset from OpenStreetMap river data and an elevation model, so the app needs no map or terrain service at runtime.

#### Scenario: Building the Linz to Ottensheim route
- **WHEN** the route build is run for the Linz to Ottensheim definition
- **THEN** it writes a route asset containing the river centreline, river water area, terrain heightmap and route metadata

#### Scenario: App runs without map services
- **WHEN** the app is used while OpenStreetMap and elevation services are unreachable
- **THEN** the route still loads and renders fully from the static asset

### Requirement: Route path follows the river centreline in rowing direction
The route path SHALL follow the river centreline from the start point to the end point in the rowing direction and SHALL have a known total length in metres.

#### Scenario: Upstream route direction
- **WHEN** the Linz to Ottensheim route is loaded
- **THEN** distance 0 m is at the Nibelungenbruecke in Linz and the maximum distance is at the Ottensheim-Wilhering power plant

### Requirement: Distance maps to a position and heading
The system SHALL resolve any distance between 0 and the route length to a position and a heading on the route path; distances beyond the length SHALL resolve to the end point.

#### Scenario: Distance in the middle of the route
- **WHEN** the position for 5000 m is requested
- **THEN** a point on the centreline 5000 m along the path is returned with the path's local direction as heading

#### Scenario: Distance past the end
- **WHEN** a distance greater than the route length is requested
- **THEN** the end point is returned

### Requirement: Route asset carries attribution
The route asset SHALL include attribution text for every data source used, and the app SHALL display it.

#### Scenario: Attribution shown
- **WHEN** the route is loaded
- **THEN** the app shows attribution for OpenStreetMap contributors, the elevation data provider and basemap.at

### Requirement: Route asset carries aerial imagery
The route asset SHALL include orthophoto imagery covering the whole terrain at a base resolution of at most 10 m per pixel, and detail imagery of at most 1 m per pixel for every terrain area within 1.5 km of the route path.

#### Scenario: Imagery for the Linz to Ottensheim route
- **WHEN** the route build is run for the Linz to Ottensheim definition
- **THEN** the asset contains a base image covering the full terrain and detail images for every terrain area within 1.5 km of the river centreline

#### Scenario: Imagery matches the terrain
- **WHEN** the imagery is placed on the terrain
- **THEN** features visible in the photo, such as the riverbank, roads and bridges, lie within 5 m of their position in OpenStreetMap

### Requirement: Route asset carries buildings
The route asset SHALL include the footprint and height of every OpenStreetMap building within 1.5 km of the route path. Where OSM gives no height, the build SHALL derive one from the number of levels or the building type.

#### Scenario: Building with tagged levels
- **WHEN** an OSM building within the corridor has `building:levels=4` and no `height`
- **THEN** the asset stores it with a height derived from four levels

#### Scenario: Building outside the corridor
- **WHEN** an OSM building lies more than 1.5 km from the route path
- **THEN** it is not in the asset

### Requirement: Route asset carries vegetation areas
The route asset SHALL mark where the terrain within the corridor is forest or wood according to OpenStreetMap, at a resolution of at most 10 m.

#### Scenario: Forested riverbank
- **WHEN** an OSM forest or wood area touches the river within the corridor
- **THEN** the asset marks that area as vegetation

### Requirement: Route asset carries river crossings
The route asset SHALL include every OpenStreetMap bridge, weir and dam that crosses the water area of the route, with its outline across the water and the height of its deck or crest.

#### Scenario: Bridge at the start
- **WHEN** the Linz to Ottensheim route is built
- **THEN** the asset contains the Nibelungenbruecke as a crossing at the start of the route

### Requirement: Route asset size stays within budget
The data the app needs before a session starts SHALL total at most 10 MB, and the whole route asset SHALL total at most 60 MB.

#### Scenario: Built Linz to Ottensheim asset
- **WHEN** the Linz to Ottensheim asset is built
- **THEN** the build reports the start-up size and the total size, and fails if either exceeds its budget
