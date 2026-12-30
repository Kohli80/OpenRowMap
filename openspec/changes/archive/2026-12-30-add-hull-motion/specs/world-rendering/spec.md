## ADDED Requirements

### Requirement: The boat moves with each stroke

The boat SHALL get faster while the blades pull and slower while they are carried back, around the speed that the rower reports, and SHALL rock gently with the stroke. It SHALL NOT move backwards or ahead of the distance rowed.

#### Scenario: Recovery

- **WHEN** the blades leave the water and are carried back
- **THEN** the boat loses a little speed until the next catch, more at a higher speed

#### Scenario: Rocking

- **WHEN** the rower rows
- **THEN** the bow is a few centimetres higher at the catch than at the finish, while banks and camera move steadily

#### Scenario: Stop

- **WHEN** the rower stops rowing
- **THEN** the boat glides to the distance rowed and lies level and still
