## ADDED Requirements

### Requirement: Cycle paths
The route build SHALL write the OSM cycle paths near the river as lines on the local plane, without bridges and tunnels.

#### Scenario: Build
- **WHEN** the route is built
- **THEN** `paths.json` holds only lines of at least 300 m close to the river, and `route.json` refers to it
