# ftms-connection Specification

## Purpose
Provides live rowing metrics to the app, either from a real FTMS rowing machine over Web Bluetooth or from a simulated rower for development.

## Requirements

### Requirement: Simulation speed from the keyboard
While the simulated rower runs, the system SHALL raise the simulation speed one step with Arrow Up and lower it one step with Arrow Down, using the steps 1, 2, 5, 10, 20, 50 and 100 simulated seconds per real second. Session time and rowed distance SHALL continue from their current values without a jump, and the connection label SHALL show the current factor.

#### Scenario: Speed raised
- **WHEN** the simulation runs at 1× and the user presses Arrow Up twice
- **THEN** the simulation runs at 5×, the label reads "Simulation ×5" and the elapsed time keeps counting from where it was

#### Scenario: Speed at the limit
- **WHEN** the simulation runs at 100× and the user presses Arrow Up
- **THEN** the speed stays at 100×

#### Scenario: Speed between steps
- **WHEN** the simulation was started with `?speed=3` and the user presses Arrow Down
- **THEN** the simulation runs at 2×

#### Scenario: Real rower connected
- **WHEN** a Bluetooth rower is the source and the user presses Arrow Up
- **THEN** nothing changes
