## ADDED Requirements

### Requirement: Sydney Harbour route

The app SHALL offer a route of 4.3 to 4.6 km from Farm Cove past the Sydney Opera House, under the Harbour Bridge, past Walsh Bay and Barangaroo to Darling Harbour, built from OpenStreetMap and the laser scan heights of Geoscience Australia, and SHALL name these sources.

#### Scenario: Choosing the route

- **WHEN** the user chooses "Farm Cove bis Darling Harbour" on the start screen
- **THEN** the session starts in Farm Cove and ends in Darling Harbour behind Pyrmont Bridge

#### Scenario: Clear water

- **WHEN** the boat follows the route from start to end
- **THEN** boat and oars touch no land, pier or moored ship
