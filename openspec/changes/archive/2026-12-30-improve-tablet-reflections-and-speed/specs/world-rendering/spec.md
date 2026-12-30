# world-rendering Delta Specification

## ADDED Requirements

### Requirement: Mirror image on tablets
At quality level `medium` and above, the water SHALL mirror banks, trees, bridges and buildings. The system SHALL leave out only what the waves hide: small parts, thin riggers and oar shafts, and low buildings far away.

#### Scenario: Rowing on a tablet
- **WHEN** the app runs at level `medium` beside a wooded bank
- **THEN** the trees show in the water below the bank

#### Scenario: Tall building far away
- **WHEN** a tower stands far away but high above the water at level `medium`
- **THEN** its mirror image stays in the water

### Requirement: Mirror image given up first
When the frame rate stays too low at level `medium`, the system SHALL drop to level `basic`, which has no mirror image but the same trees and detail images, before it drops to `low`.

#### Scenario: Slow tablet
- **WHEN** the frame rate stays below 30 fps for 5 seconds at level `medium` although the resolution can do no more
- **THEN** the app continues at level `basic`, with trees up to 1,100 m

### Requirement: Shaders ready before the first picture
The system SHALL compile the shaders of the world before it shows the first picture, and SHALL wait at most 20 seconds for them.

#### Scenario: Start of a route
- **WHEN** a route has loaded
- **THEN** the shaders of the world and of its mirror image are compiled before the first picture appears

### Requirement: Lighter terrain far away
Beyond 2.3 km the system SHALL draw flat ground with fewer triangles. This SHALL move no vertex of the ground by more than 2.5 m and SHALL open no cracks.

#### Scenario: Mountains in the fjord
- **WHEN** a mountain face lies 5 km away
- **THEN** its ridges and cliffs keep their shape and no gap shows between the parts of the terrain
