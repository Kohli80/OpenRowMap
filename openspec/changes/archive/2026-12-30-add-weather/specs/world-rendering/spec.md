## ADDED Requirements

### Requirement: Choice of weather

The user SHALL be able to choose clear weather, light fog or rain together with every light mood, and the app SHALL remember the choice on the device.

#### Scenario: Choosing rain

- **WHEN** the user chooses rain on the start screen
- **THEN** the world behind it changes at once, and the next visit starts with rain

### Requirement: Light fog

In light fog distant things SHALL fade away within about 1.5 km, while both banks stay visible.

#### Scenario: Looking along the river

- **WHEN** the weather is light fog
- **THEN** buildings beyond 1 km are faint and shadows are soft

### Requirement: Rain

In the rain drops SHALL fall around the camera and leave rings on the water, except under bridges, and open ground SHALL look wet.

#### Scenario: Under a bridge

- **WHEN** the boat lies under a bridge in the rain
- **THEN** no drops fall there and the water below shows no rings

#### Scenario: Fast simulation

- **WHEN** the simulation runs at many times the speed
- **THEN** the rain still falls at its usual pace
