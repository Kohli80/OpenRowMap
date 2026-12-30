## ADDED Requirements

### Requirement: Trees stand where they really stand
The system SHALL draw the trees and shrubs from the route asset at their positions, with their heights, crown radii and photo colours, loading the tree data of the chunks near the boat during the ride. Routes without tree data SHALL keep the trees from the forest mask.

#### Scenario: Bank between Linz and Ottensheim
- **WHEN** the boat passes a stretch of bank with trees in the laser scan data
- **THEN** trees of different heights and crown widths line the bank, with colours that match the aerial photo next to them

#### Scenario: Chunks load during the ride
- **WHEN** the boat approaches a chunk whose tree data is not loaded yet
- **THEN** the tree data loads in the background, without stalling the frame loop

### Requirement: Crowns look soft and move in the wind
The system SHALL shade broadleaf crowns as rounded volumes without visible facets, keep conifers pointed, draw shrubs as low irregular clumps, and move crowns slightly in the wind with a phase per tree.

#### Scenario: Close trees
- **WHEN** a tree stands within 50 m of the camera
- **THEN** its crown shows no flat-shaded facets and sways by a few centimetres, out of step with its neighbours

### Requirement: Meadows show detail near the camera
The system SHALL add fine grass and soil variation to green terrain near the camera, fading out with distance, without changing the average colour of the aerial photo.

#### Scenario: Meadow on the bank
- **WHEN** the camera looks at a meadow 30 m away
- **THEN** the meadow shows fine variation instead of a smooth blur, and its colour matches the photo further away

#### Scenario: Frame rate
- **WHEN** the new vegetation is drawn on the tablet
- **THEN** the frame rate stays within the existing budget