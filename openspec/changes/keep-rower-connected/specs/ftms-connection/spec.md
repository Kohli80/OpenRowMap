# Spec Delta

## ADDED Requirements

### Requirement: Connection outlasts the ride
The system SHALL keep an established Bluetooth connection to the rowing machine when a ride ends or is left, and when another route or direction is chosen, until the user disconnects, chooses another device or closes the app, or the machine itself ends it.

#### Scenario: Another route
- **WHEN** a rowing machine is connected, the user leaves the ride and chooses another route
- **THEN** the machine is still connected once the route has loaded, and no device picker has appeared

#### Scenario: Other direction
- **WHEN** a rowing machine is connected and the user turns the route round
- **THEN** the machine is still connected

#### Scenario: After the finish
- **WHEN** a ride reaches the end of the route and the user goes to the start screen
- **THEN** the machine is still connected

#### Scenario: Simulation in between
- **WHEN** a rowing machine is connected and the user starts the simulation
- **THEN** only the simulation moves the boat, and the machine is still connected afterwards

#### Scenario: Left while connecting
- **WHEN** the user goes back to the start screen before the connection is established
- **THEN** the attempt is cancelled

#### Scenario: App closed or reloaded
- **WHEN** the user closes the app or reloads the whole page
- **THEN** the connection ends

### Requirement: Rowing between rides does not count
The system SHALL count only what is rowed after a ride has started on a connection that is already established.

#### Scenario: Rowed in the menu
- **WHEN** the machine reports 2,000 m at the end of one ride and 2,150 m when the next one starts
- **THEN** the next ride begins at 0 m, or at its saved distance, and grows only by what is rowed from then on

### Requirement: Connection lost outside a ride
The system SHALL NOT interrupt the user when the connection is lost outside a ride on the rowing machine, and SHALL offer connecting again in the second menu.

#### Scenario: Machine falls asleep in the menu
- **WHEN** the machine ends the connection while the start screen or the second menu is open
- **THEN** no error notice appears, and the second menu offers connecting

#### Scenario: Lost while the route loads
- **WHEN** the machine ends the connection while another route is loading
- **THEN** the second menu offers connecting, not starting with that machine
