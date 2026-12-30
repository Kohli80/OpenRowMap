## ADDED Requirements

### Requirement: Detailed vehicles nearby

The app SHALL draw road vehicles near the boat from detailed models and distant ones from simple models of about the same size. A vehicle SHALL NOT vanish when it changes from one to the other.

#### Scenario: Under a road bridge

- **WHEN** the boat is close to a road bridge
- **THEN** cars, vans, buses and lorries on it show panes, lamps, plates and rims in their own colours

### Requirement: Vehicles without holes

The app SHALL draw every pixel of a vehicle that is not fading in or out.

#### Scenario: Bus on a bridge

- **WHEN** a bus crosses a bridge at full strength
- **THEN** no dots of the background show through it
