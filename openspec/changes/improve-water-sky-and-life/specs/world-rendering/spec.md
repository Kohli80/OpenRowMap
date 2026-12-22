## ADDED Requirements

### Requirement: Smooth water reflection
The system SHALL draw the water reflection without jagged edges, blurring it with distance, and SHALL draw waves without straight creases.

#### Scenario: Bridge cables
- **WHEN** a cable-stayed bridge is mirrored in the water
- **THEN** its cables appear as soft lines, not as rows of dots

### Requirement: Boat shadow
The system SHALL darken the water where boat, rower and oars block the sun.

#### Scenario: Rowing
- **WHEN** the boat is drawn at any quality level
- **THEN** a soft shadow lies on the water on the side away from the sun and moves with the oars

### Requirement: Reflective glass
The system SHALL let glass facades and windows mirror the sky more strongly at flat viewing angles.

#### Scenario: Passing a glass building
- **WHEN** the boat passes the Lentos
- **THEN** the mirrored sky on its facade changes with the viewing angle

### Requirement: Varied trees
The system SHALL draw broadleaf trees in at least eight shapes with uneven outlines, darker towards the ground.

#### Scenario: Wooded bank
- **WHEN** the boat passes a wooded bank
- **THEN** neighbouring trees differ in outline and colour

### Requirement: Light moods
The system SHALL offer the light moods midday, morning and evening, changeable at runtime, that set sky, haze, mist over the water and light colour consistently while keeping the sun direction.

#### Scenario: Morning
- **WHEN** the morning mood is chosen
- **THEN** mist lies over the water, and distant terrain fades into the colour of the horizon

### Requirement: Ships
The system SHALL let ships travel on the river that never overlap the boat, each other or bridge piers.

#### Scenario: Meeting a ship under a bridge
- **WHEN** a ship passes the boat under a bridge
- **THEN** its hull stays between the boat's oars and the piers

### Requirement: Birds and cyclists
The system SHALL show swans on the water, gulls in the air and cyclists on the cycle paths near the river.

#### Scenario: Route without cycle paths
- **WHEN** the route has no cycle path file
- **THEN** the world loads without cyclists
