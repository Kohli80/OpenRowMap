# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: Stylised world from the route asset`
- TO: `### Requirement: Realistic world from the route asset`

## MODIFIED Requirements

### Requirement: Realistic world from the route asset
The system SHALL render the terrain from the route heightmap covered with the route's aerial imagery, and a water surface shaped by the route's river area, with distant scenery faded by haze.

#### Scenario: Route loaded
- **WHEN** the Linz to Ottensheim route finishes loading
- **THEN** the view shows the river between its real banks with the surrounding hills of the valley, coloured by the aerial photo

### Requirement: Usable frame rate on a mid-range Android tablet
The system SHALL keep motion smooth on a mid-range Android tablet in Chrome, targeting at least 30 frames per second during a session.

#### Scenario: Rowing session on the tablet
- **WHEN** a session runs on the target Android tablet
- **THEN** the frame rate stays at or above 30 fps for the whole route

#### Scenario: Frame rate too low
- **WHEN** the frame rate stays below 30 fps for 5 seconds at the current quality level
- **THEN** the app lowers the quality level by one step, until the lowest level is reached

## ADDED Requirements

### Requirement: Sharp imagery near the boat
The system SHALL show detail imagery for the terrain around the boat and SHALL load it while rowing, so that the ground within 500 m of the boat is never shown only at base resolution for more than 5 seconds.

#### Scenario: Rowing into a new area
- **WHEN** the boat moves towards terrain that has only the base image loaded
- **THEN** the detail image for that area appears before the boat is within 500 m of it, on a normal home network

#### Scenario: Memory stays bounded
- **WHEN** a session covers the whole route
- **THEN** detail images far behind the boat are released, so the number held at once stays bounded

### Requirement: Buildings in 3D
The system SHALL show the route's buildings as 3D blocks standing on the terrain, with roofs coloured by the aerial photo.

#### Scenario: Passing Linz
- **WHEN** the boat is in the first kilometre of the Linz to Ottensheim route
- **THEN** the buildings of Linz rise above the riverbank, and none float above or sink fully into the terrain

### Requirement: Trees on forested banks
The system SHALL show 3D trees in the route's vegetation areas near the boat, so that forested banks have a tree silhouette when seen from the water.

#### Scenario: Forested bank
- **WHEN** the boat passes a bank marked as vegetation
- **THEN** trees of varying size stand on that bank within at least 400 m of the boat at the lowest quality level

### Requirement: Bridges and weirs in 3D
The system SHALL show each river crossing in the route asset as a 3D structure spanning the water.

#### Scenario: Start of the route
- **WHEN** a session starts at 0 m on the Linz to Ottensheim route
- **THEN** the Nibelungenbruecke spans the river at the boat's position

### Requirement: Living water surface
The system SHALL render the water with moving waves, sun glints and a colour close to the real river, and SHALL show reflections of sky and banks at the highest quality level.

#### Scenario: Calm rowing
- **WHEN** the boat is on the river at any quality level
- **THEN** the water surface visibly moves and catches light from the sun

#### Scenario: Highest quality
- **WHEN** the quality level is high
- **THEN** the banks, buildings and sky are mirrored in the water, distorted by the waves

### Requirement: Boat and oars disturb the water
The system SHALL show a V-shaped wake behind the moving boat that grows with its speed, and SHALL show ripples spreading from where the blades enter and leave the water on each stroke. The ripples SHALL stay where they formed while the boat moves on.

#### Scenario: Rowing steadily
- **WHEN** the boat moves at rowing speed
- **THEN** a V-shaped wake trails behind it, and each stroke leaves a pair of spreading ripples on both sides that fall behind the boat and fade within seconds

#### Scenario: Boat at rest
- **WHEN** the boat stops and the oars rest
- **THEN** no new wake or ripples form and the existing ones fade out

### Requirement: Sky with sun and haze
The system SHALL render a sky with a visible sun position, light the scene from that sun, and fade distant scenery towards the horizon colour of the sky.

#### Scenario: Looking along the valley
- **WHEN** distant hills are visible
- **THEN** they fade into a haze that matches the sky colour at the horizon

### Requirement: Selectable quality level
The system SHALL support the quality levels low, medium and high, SHALL choose one automatically by default, and SHALL use the level given in the `quality` URL parameter when present, without lowering it automatically.

#### Scenario: Forced quality
- **WHEN** the app is opened with `?quality=low`
- **THEN** it renders at the low level for the whole session, regardless of frame rate
