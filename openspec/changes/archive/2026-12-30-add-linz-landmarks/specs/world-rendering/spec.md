## ADDED Requirements

### Requirement: Landmark buildings have their own models
The system SHALL draw each landmark from the route asset with the model of its kind instead of the generic building, so that the landmarks along the Linz river front are recognisable from the boat.

#### Scenario: Lentos
- **WHEN** the boat passes the Lentos Kunstmuseum
- **THEN** it appears as a long glass box with an open passage through its lower part

#### Scenario: Ars Electronica Center
- **WHEN** the boat passes the Ars Electronica Center
- **THEN** it appears as a glass building whose facade glows in slowly changing colours

#### Scenario: Neues Rathaus
- **WHEN** the boat passes the Neues Rathaus in Urfahr
- **THEN** it appears as stepped terraces with green roofs

### Requirement: Churches have towers
The system SHALL draw a tower for each church landmark, with a pointed spire, a pyramid roof or an onion dome, so that church towers stand out of the roofscape.

#### Scenario: Mariendom on the skyline
- **WHEN** the camera looks south across Linz from the river
- **THEN** the tower of the Mariendom rises well above the surrounding roofs with a pointed spire

#### Scenario: Twin towers
- **WHEN** the boat passes below the Pöstlingberg
- **THEN** the Pöstlingbergkirche on the hilltop shows two towers

### Requirement: Bridges are drawn by type
The system SHALL draw a crossing with a bridge style using the structure of that type, while the deck stays where the route asset puts it and no part stands closer than the pier clearance to the rowing path.

#### Scenario: Cable-stayed bridge
- **WHEN** the boat approaches the VOEST-Brücke
- **THEN** a pylon stands at one bank and cables run from it to the deck

#### Scenario: Arch bridge
- **WHEN** the boat approaches the Eisenbahnbrücke
- **THEN** steel arches rise above the deck with hangers down to it

#### Scenario: Suspension bridge without pylons
- **WHEN** the boat approaches the Donautalbrücke
- **THEN** main cables run from the slopes on both banks down towards the middle of the deck, with hangers, and no pylons

#### Scenario: Frame rate
- **WHEN** the landmarks and bridge types are drawn on the tablet
- **THEN** the frame rate stays within the existing budget