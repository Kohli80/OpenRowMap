## ADDED Requirements

### Requirement: Known piers stand where they are

Where the landmark list names the piers and pylons of a bridge, the app SHALL draw these and no others.

#### Scenario: VOEST-Brücke

- **WHEN** the boat approaches the VOEST-Brücke
- **THEN** one pier of the main bridge stands in the river and carries its pylon, and each bypass has two river piers

#### Scenario: Footpath beside a road

- **WHEN** a footpath runs beside the road on the same bridge
- **THEN** both rest on the same pier
