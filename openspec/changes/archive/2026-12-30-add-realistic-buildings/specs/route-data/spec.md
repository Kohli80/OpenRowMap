# Spec Delta

## ADDED Requirements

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
