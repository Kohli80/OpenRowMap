## ADDED Requirements

### Requirement: Sights of a city route
The system SHALL draw building parts with their roof shapes and surfaces, the bridges with their own structure, and observation wheels with rim, spokes, capsules and legs.

#### Scenario: Passing the sights
- **WHEN** the boat travels the London route
- **THEN** the Palace of Westminster, the London Eye, St Paul's, the Shard and Tower Bridge can be recognised

### Requirement: Embankment walls
On routes whose banks are quays the system SHALL draw vertical walls along the water instead of stones and reeds, and no terrain SHALL show in front of the walls.

#### Scenario: City bank
- **WHEN** the boat passes a bank of the London route
- **THEN** a wall rises from the water up to the street
