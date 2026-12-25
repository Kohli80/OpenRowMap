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
