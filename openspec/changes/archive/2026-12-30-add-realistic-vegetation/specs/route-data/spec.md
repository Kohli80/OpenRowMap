## ADDED Requirements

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