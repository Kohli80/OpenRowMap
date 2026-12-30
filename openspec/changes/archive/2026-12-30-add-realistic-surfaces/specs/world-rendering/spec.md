## ADDED Requirements

### Requirement: Surfaces show their material

Walls, bridges, quays and ships SHALL show the grain and relief of their material while keeping their own colour, and SHALL be drawn in plain colours if the pictures cannot be loaded.

#### Scenario: Under a bridge

- **WHEN** the boat passes under a concrete bridge
- **THEN** girders, cross beams and the grain of the concrete are visible, with moving light from the waves

#### Scenario: Foot of a pier

- **WHEN** a pier or quay wall stands in the water
- **THEN** its foot is dark and greenish up to about half a metre above the water

### Requirement: Buildings have depth and varied rooflines

Buildings near the river SHALL have windows set back with shadows from the sun, and roofs with parapets, housings, chimneys or dormers that stay the same on every visit.

#### Scenario: Colour from the map

- **WHEN** the map data gives a building's colour
- **THEN** its walls keep that colour

### Requirement: Ships look used and inhabited

Ships SHALL show window frames, fenders, a waterline and wear fitting their kind, and the excursion ship SHALL carry passengers.

#### Scenario: Barge passes

- **WHEN** a barge passes the boat
- **THEN** its hull shows rust streaks, tyres hung over the side and corrugated hold walls

### Requirement: Fine parts do not burden distant views

Roof details and railings SHALL be drawn only near the viewer and not in the water's mirror.

#### Scenario: Distant bridge

- **WHEN** a bridge is further away than the range of its fine parts
- **THEN** its railings and girders are not drawn
