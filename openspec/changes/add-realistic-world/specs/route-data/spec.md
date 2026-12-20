# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Route asset carries attribution
The route asset SHALL include attribution text for every data source used, and the app SHALL display it.

#### Scenario: Attribution shown
- **WHEN** the route is loaded
- **THEN** the app shows attribution for OpenStreetMap contributors, the elevation data provider and basemap.at
