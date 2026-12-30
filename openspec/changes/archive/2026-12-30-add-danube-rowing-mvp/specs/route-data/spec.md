# Spec Delta

## Purpose

Defines the prepared route asset that describes a real river stretch (path, water area, terrain, metadata) and how it is built from open data and loaded by the app.

## ADDED Requirements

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
- **THEN** the app shows attribution for OpenStreetMap contributors and the elevation data provider
