## ADDED Requirements

### Requirement: Sound models

Ships, buildings, bridges and vehicles made in code SHALL have no holes, no parts that hang in the air and no flickering faces from any side and distance from which the rower can see them. Every such model MUST be part of the automatic check.

#### Scenario: Faulty model

- **WHEN** a model has an open side, a loose part or two colours in one plane
- **THEN** a test fails and names the model, the kind of fault and its place

#### Scenario: Forgotten model

- **WHEN** a new function draws a model and is not in the catalogue
- **THEN** a test fails and names the function

### Requirement: Moored ships lie in their places

Each moored ship SHALL lie where the route has it, on water, clear of other ships and of houses.

#### Scenario: Several of a kind

- **WHEN** a route has five moored motorboats
- **THEN** five motorboats lie in five places

### Requirement: Foam fades

Foam of the oars, of the boat and of ships SHALL become paler and thinner over several seconds and MUST NOT vanish at once.

#### Scenario: Stroke

- **WHEN** the blade has left the water
- **THEN** its foam drifts with the water and has faded away after about 14 seconds
