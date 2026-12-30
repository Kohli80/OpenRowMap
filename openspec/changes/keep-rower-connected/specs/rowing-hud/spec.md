# Spec Delta

## ADDED Requirements

### Requirement: Second menu with a connected rowing machine
While a rowing machine is connected, the second menu SHALL offer to start rowing with it, by its name, in place of connecting, and SHALL still offer light, weather, names of sights and the simulation.

#### Scenario: Starting
- **WHEN** a machine named "MR380" is connected and the user opens the second menu
- **THEN** it offers "Losrudern mit MR380", and one tap starts the ride without a device picker

#### Scenario: Machine without a name
- **WHEN** the connected machine reports no name
- **THEN** the button reads "Losrudern"

#### Scenario: State shown in the ride
- **WHEN** a ride starts on a connection that is already established
- **THEN** the HUD shows the machine as connected from the beginning

#### Scenario: Connection lost while the menu is open
- **WHEN** the connection is lost while the second menu is open
- **THEN** the menu changes to connecting, and the choices made stay

### Requirement: Disconnect button
While a rowing machine is connected, the second menu SHALL offer a button "Trennen" that ends the connection.

#### Scenario: Disconnecting
- **WHEN** the user presses "Trennen"
- **THEN** the machine is disconnected, the second menu stays open, and connecting and the choice of the protocol are offered again

### Requirement: Fullscreen outlasts the choice of a route
The app SHALL stay in fullscreen when another route or direction is chosen in fullscreen.

#### Scenario: Another route in fullscreen
- **WHEN** the app fills the screen and the user chooses another route
- **THEN** it still fills the screen while the route loads and afterwards

## MODIFIED Requirements

### Requirement: Return to the start screen with Esc
The system SHALL end the current session when the user presses Esc, stop the simulated rower or stop listening to the connected one, which stays connected, leave tablet session mode and show the start screen. When the start screen is already shown, Esc SHALL do nothing.

#### Scenario: Esc during a simulated session
- **WHEN** a simulated session runs and the user presses Esc
- **THEN** the simulation stops, the live metrics are hidden and the start screen offers the Bluetooth and simulation actions again

#### Scenario: Esc in fullscreen
- **WHEN** the page is in fullscreen and the user presses Esc
- **THEN** the browser leaves fullscreen first, and a second Esc shows the start screen
