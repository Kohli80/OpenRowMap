## ADDED Requirements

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