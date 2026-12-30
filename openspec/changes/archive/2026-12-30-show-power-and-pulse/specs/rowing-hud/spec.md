## ADDED Requirements

### Requirement: Power and pulse

The HUD SHALL show power in watts above the time and the pulse above the pace, each only when the rowing machine sends it.

#### Scenario: Only one of the two

- **WHEN** the machine sends watts but no pulse
- **THEN** the watts stand above the time, nothing stands for the pulse, and no other value moves

#### Scenario: Pulse lost

- **WHEN** there was a pulse and none has come for 10 s, or the machine sends 0
- **THEN** a dash stands in its place

#### Scenario: Finish

- **WHEN** a ride with power or pulse reaches the end of the route
- **THEN** the finish shows the average of each that was sent
