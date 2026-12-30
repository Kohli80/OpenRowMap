## ADDED Requirements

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