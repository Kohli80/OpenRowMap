## ADDED Requirements

### Requirement: Menus beside the picture

The menus SHALL cover only a board at the left edge and leave the boat in sight in the middle of the rest.

#### Scenario: Choice of the route

- **WHEN** the start screen shows
- **THEN** it lists every route with the course of its river, length and usual time, before any route has loaded

### Requirement: Names of sights in the picture

The app SHALL name sights in the picture while the boat comes past, one at a time, each once in a ride, for about 6 seconds, without covering the values.

#### Scenario: Two sights on the same stretch

- **WHEN** two sights are in sight at the same time
- **THEN** the second is named only after the first name has gone

#### Scenario: Switched off

- **WHEN** the user has switched off the names
- **THEN** no name appears, also after the next start of the app

### Requirement: Next bridge

The HUD SHALL name the next bridge and the distance to it from 1 km on.

#### Scenario: Bridge ahead

- **WHEN** the boat is 350 m before the Nibelungenbrücke
- **THEN** the HUD shows "Nibelungenbrücke in 350 m"

### Requirement: Pause

The ride SHALL be paused with a button. Distance and time stand still until the user goes on.

#### Scenario: Going on with a stroke

- **WHEN** the ride is paused and the rowing machine reports a new stroke at least 1.5 s later
- **THEN** the ride goes on, and nothing counted during the pause is added

#### Scenario: Simulation

- **WHEN** a simulated ride is paused
- **THEN** only the button goes on with it

### Requirement: Routes in both directions

Every route SHALL be offered in both directions, each with its own unfinished ride.

#### Scenario: Turned round

- **WHEN** the user turns Linz to Ottensheim round
- **THEN** the boat starts at Ottensheim, Linz is the goal, and the direction is remembered for this route

#### Scenario: Saved rides

- **WHEN** a ride was left in one direction and the route is turned round
- **THEN** the other direction starts at its own beginning, and the first ride stays saved
