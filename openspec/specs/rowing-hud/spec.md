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
