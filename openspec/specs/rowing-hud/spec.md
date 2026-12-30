# rowing-hud Specification

## Purpose
Shows the rower live metrics and route progress during a session, readable from the rowing seat, and summarises the session when the route is completed.

## Requirements

### Requirement: Return to the start screen with Esc
The system SHALL end the current session when the user presses Esc, stop the rower source (simulated or Bluetooth), leave tablet session mode and show the start screen. When the start screen is already shown, Esc SHALL do nothing.

#### Scenario: Esc during a simulated session
- **WHEN** a simulated session runs and the user presses Esc
- **THEN** the simulation stops, the live metrics are hidden and the start screen offers the Bluetooth and simulation actions again

#### Scenario: Esc in fullscreen
- **WHEN** the page is in fullscreen and the user presses Esc
- **THEN** the browser leaves fullscreen first, and a second Esc shows the start screen

### Requirement: Route choice
The start screen SHALL offer the available routes and mark the current one. The choice SHALL be remembered on the device, and `?route=` SHALL override it. Without a choice the Danube route SHALL be used.

#### Scenario: Choosing London
- **WHEN** the user chooses "Themse: London" on the start screen
- **THEN** the app loads the London route and shows its start screen

#### Scenario: Unknown route
- **WHEN** `?route=` names a route that does not exist
- **THEN** the route chosen last, or the Danube, is loaded

### Requirement: Sources and licences page
The start screen SHALL offer a page that lists every source the app uses: map and height data of all routes, textures, models, program libraries, protocol references and literature. Each entry SHALL say what it is used for, and SHALL name the licence where the source is part of the app. The page SHALL contain the credit lines of all routes and the full licence texts of the bundled libraries.

#### Scenario: Opening the page
- **WHEN** the user taps "Quellen & Lizenzen" on the start screen
- **THEN** the page appears in place of the start screen and can be scrolled by finger, mouse wheel and arrow keys

#### Scenario: Going back
- **WHEN** the page is open and the user taps "Zurück" or presses Esc
- **THEN** the start screen appears again

#### Scenario: Links
- **WHEN** the user taps an underlined source or licence
- **THEN** its page opens in a new tab and the app stays as it is

#### Scenario: New source
- **WHEN** a route names a credit line, or the app bundles a library, that is missing on the page
- **THEN** the tests fail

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
