## ADDED Requirements

### Requirement: Route choice
The start screen SHALL offer the available routes and mark the current one. The choice SHALL be remembered on the device, and `?route=` SHALL override it. Without a choice the Danube route SHALL be used.

#### Scenario: Choosing London
- **WHEN** the user chooses "Themse: London" on the start screen
- **THEN** the app loads the London route and shows its start screen

#### Scenario: Unknown route
- **WHEN** `?route=` names a route that does not exist
- **THEN** the route chosen last, or the Danube, is loaded
