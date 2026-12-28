## ADDED Requirements

### Requirement: Sights look like the real ones
The sights along both routes SHALL have the main shape and the main colours of the real buildings. Where a laser scan
exists, the places and heights of their towers SHALL come from it.

#### Scenario: Church tower in Linz
- **WHEN** a church with a measured tower is drawn
- **THEN** the tower stands at the measured place and its height differs by at most 4 m from the scan

#### Scenario: Church without a tower
- **WHEN** the scan shows no tower at a listed church
- **THEN** no tower is drawn

#### Scenario: Ars Electronica Center
- **WHEN** the viewer looks at the Ars Electronica Center from the river
- **THEN** a glass cube of about 35 m, leaning towards the bridge, stands behind its forecourt and ramps and beside the low hall with stairs on its roof

#### Scenario: Lights of the Ars Electronica Center
- **WHEN** the boat passes the Ars Electronica Center
- **THEN** every pane of its facade glows in a colour of its own, the colours move and change without a jump, and the water mirrors them
- **AND** they stand out more in the evening than at noon

#### Scenario: Sight in London without mapped parts
- **WHEN** a listed sight has no building parts in OpenStreetMap
- **THEN** it is drawn with its listed material, height and roof, not as a generic house

#### Scenario: Roof over wings
- **WHEN** a building with wings or a courtyard has a hipped or mansard roof
- **THEN** the roof follows the wings and leaves the courtyard open

#### Scenario: Known signs
- **WHEN** the viewer passes Shell Mex House or the OXO Tower
- **THEN** the clock and the letters O X O are visible on the tower
