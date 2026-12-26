## ADDED Requirements

### Requirement: Go on with an unfinished ride

The app SHALL remember in the browser, for each route, distance, time and strokes of a ride that was left before the end, and SHALL ask on the start screen whether to go on with it or to start again.

#### Scenario: Route with an unfinished ride

- **WHEN** the start screen shows a route on which a ride was left after at least 50 m
- **THEN** it names distance and time of that ride and offers to go on or to start again

#### Scenario: Going on

- **WHEN** the user goes on and rows
- **THEN** distance, time and averages continue from the saved ride, whatever the monitor shows

#### Scenario: Page closed during a ride

- **WHEN** the page is closed or reloaded during a ride
- **THEN** the ride is offered the next time

#### Scenario: Simulation

- **WHEN** a ride on a rowing machine is saved and the simulation runs on the same route
- **THEN** the saved ride stays as it was

#### Scenario: Finish

- **WHEN** a ride reaches the end of the route
- **THEN** its route has no unfinished ride any more

### Requirement: From the finish to the start screen

The finish screen SHALL lead to the start screen.

#### Scenario: Summary read

- **WHEN** the user presses the button of the finish screen
- **THEN** the start screen appears with the choice of the route
