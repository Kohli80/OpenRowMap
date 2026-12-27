## ADDED Requirements

### Requirement: Landmarks of Sydney

The app SHALL draw the Sydney Opera House, the Sydney Harbour Bridge and Pyrmont Bridge as models of their own, and SHALL name the sights along the route in both directions.

#### Scenario: Leaving Farm Cove

- **WHEN** the boat leaves Farm Cove
- **THEN** the shells of the Opera House stand in front of the arch of the Harbour Bridge

### Requirement: Position of the sun

A route SHALL be able to set the direction of the sun; without it the sun stands as on the other routes.

#### Scenario: Southern hemisphere

- **WHEN** the user rows in Sydney at noon
- **THEN** sky, light, shade and haze have the sun in the north

### Requirement: Ships of the harbour

On the Sydney Harbour route the app SHALL show ferries, catamarans and motorboats under way, and a cruise ship and ferries at the quays. Ships SHALL keep clear of the boat, land, piers and bridges.

#### Scenario: Under the Harbour Bridge

- **WHEN** a ferry passes under the Harbour Bridge
- **THEN** it touches no part of the bridge

#### Scenario: Other routes

- **WHEN** the user rows on another route
- **THEN** no ferry of Sydney appears
