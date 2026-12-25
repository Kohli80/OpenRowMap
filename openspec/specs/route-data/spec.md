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
