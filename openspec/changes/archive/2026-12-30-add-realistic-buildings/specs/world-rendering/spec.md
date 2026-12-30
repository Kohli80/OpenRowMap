# Spec Delta

## ADDED Requirements

### Requirement: Building facades show windows
The system SHALL draw rows of windows on building walls, one row per storey, with a ground floor that differs from the floors above. Window size, spacing and tint SHALL vary between buildings. Industrial buildings, garages and sheds SHALL show few or no windows. Windows SHALL fade into the wall colour with distance instead of flickering.

#### Scenario: Block of flats with tagged levels
- **WHEN** a building with five storeys stands within 200 m of the boat
- **THEN** its walls show five rows of windows, the lowest row looking different from the four above

#### Scenario: Warehouse
- **WHEN** a building of kind warehouse or industrial is in view
- **THEN** its walls show no regular rows of windows

#### Scenario: Distant buildings
- **WHEN** buildings more than about 500 m away are in view while the boat moves
- **THEN** their walls show an even colour without flickering window patterns

### Requirement: Pitched roofs on small houses
The system SHALL draw a gabled or hipped roof on buildings whose route data gives a pitched roof shape, with the ridge along the longer side of the footprint. The roof SHALL keep showing the aerial photo. All other buildings SHALL keep a flat roof.

#### Scenario: House in Puchenau
- **WHEN** a detached house with a pitched roof shape in the route data is in view
- **THEN** it shows two or four sloping roof faces meeting at a ridge above the walls, coloured by the aerial photo

#### Scenario: Large flat-roofed building
- **WHEN** a building whose route data gives a flat roof is in view
- **THEN** its roof is flat at the building's top

### Requirement: Building bases and inner corners are shaded
The system SHALL darken building walls towards the ground and towards inside corners of the footprint, so buildings appear to stand on the terrain.

#### Scenario: Wall meets the ground
- **WHEN** a building wall is in view in daylight
- **THEN** the lowest metre or two of the wall is darker than the wall above

#### Scenario: L-shaped building
- **WHEN** a building with an L-shaped footprint is in view
- **THEN** the walls next to its inside corner are darker close to the corner than farther along the wall

### Requirement: Building wall colours
The system SHALL colour each building's walls with the wall colour from the route data.

#### Scenario: Tagged colour
- **WHEN** the route data gives a building a wall colour of white
- **THEN** that building's walls are white, apart from windows and shading

#### Scenario: Neighbouring houses
- **WHEN** several houses without a tagged colour stand next to each other
- **THEN** they do not all have the same wall colour
