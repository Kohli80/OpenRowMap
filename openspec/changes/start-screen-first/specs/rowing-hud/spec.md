## ADDED Requirements

### Requirement: Start screen before the route loads
The app SHALL show the start screen with the choice of the route as soon as the page opens, before the route and its 3D world are loaded, unless `?sim=1` or `?at=` is given. The buttons that start a ride SHALL be disabled until the route is loaded.

#### Scenario: Opening the page
- **WHEN** the page opens
- **THEN** the start screen offers all routes, with the one chosen last marked, and says that the route is loading

#### Scenario: Another route
- **WHEN** the user chooses another route while the marked one is still loading
- **THEN** the app loads the chosen route without waiting for the first one

#### Scenario: Loaded
- **WHEN** the route is loaded
- **THEN** the buttons that start a ride can be used, and light and weather chosen meanwhile are in effect

#### Scenario: Not loaded
- **WHEN** the route cannot be loaded
- **THEN** the start screen says so and still offers the other routes

### Requirement: Way back of the browser
Going back in the browser SHALL lead from a ride, the finish screen or the list of sources to the start screen, and only from the start screen away from the page. Choosing another route SHALL NOT add a step to the way back.

#### Scenario: Back during a ride
- **WHEN** the user goes back during a ride with the simulation or a rowing machine
- **THEN** the ride ends and the start screen appears

#### Scenario: Back on the start screen
- **WHEN** the user goes back on the start screen
- **THEN** the browser leaves the page

#### Scenario: Fullscreen
- **WHEN** the browser uses the first step back to leave fullscreen
- **THEN** the ride goes on, and the next step back leads to the start screen
