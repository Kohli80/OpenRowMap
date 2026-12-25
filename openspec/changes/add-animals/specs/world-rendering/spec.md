## ADDED Requirements

### Requirement: Animals on and beside the river

The app SHALL show ducks, cormorants and people with dogs on both routes, and grey herons on the Danube. They SHALL NOT stand or swim in the lanes of the boat or the ships.

#### Scenario: Rowing past

- **WHEN** the boat passes a family of ducks or a cormorant on its perch
- **THEN** they are at least 13 m from the line of the boat

### Requirement: Rare guests

The app SHALL show a beaver at a few places on the Danube and a seal at a few places on the Thames, and let them dive when the boat comes close.

#### Scenario: Beaver ahead

- **WHEN** the boat comes within 9 m of the beaver
- **THEN** it slaps the water and dives

#### Scenario: Ship nearby

- **WHEN** a ship is within 45 m of the guest
- **THEN** the guest stays under water
