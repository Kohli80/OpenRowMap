# world-rendering Specification

## Purpose
Renders the stylised 3D world for a route and moves the boat and camera through it according to rowed distance, smoothly enough to feel like rowing.

## Requirements

### Requirement: Sights of a city route
The system SHALL draw building parts with their roof shapes and surfaces, the bridges with their own structure, and observation wheels with rim, spokes, capsules and legs.

#### Scenario: Passing the sights
- **WHEN** the boat travels the London route
- **THEN** the Palace of Westminster, the London Eye, St Paul's, the Shard and Tower Bridge can be recognised

### Requirement: Embankment walls
On routes whose banks are quays the system SHALL draw vertical walls along the water instead of stones and reeds, and no terrain SHALL show in front of the walls.

#### Scenario: City bank
- **WHEN** the boat passes a bank of the London route
- **THEN** a wall rises from the water up to the street

### Requirement: Known piers stand where they are

Where the landmark list names the piers and pylons of a bridge, the app SHALL draw these and no others.

#### Scenario: VOEST-Brücke

- **WHEN** the boat approaches the VOEST-Brücke
- **THEN** one pier of the main bridge stands in the river and carries its pylon, and each bypass has two river piers

#### Scenario: Footpath beside a road

- **WHEN** a footpath runs beside the road on the same bridge
- **THEN** both rest on the same pier

### Requirement: The boat moves with each stroke

The boat SHALL get faster while the blades pull and slower while they are carried back, around the speed that the rower reports, and SHALL rock gently with the stroke. It SHALL NOT move backwards or ahead of the distance rowed.

#### Scenario: Recovery

- **WHEN** the blades leave the water and are carried back
- **THEN** the boat loses a little speed until the next catch, more at a higher speed

#### Scenario: Rocking

- **WHEN** the rower rows
- **THEN** the bow is a few centimetres higher at the catch than at the finish, while banks and camera move steadily

#### Scenario: Stop

- **WHEN** the rower stops rowing
- **THEN** the boat glides to the distance rowed and lies level and still

### Requirement: Flags on river ships wave

The flags at the stern of the barge and the excursion ship SHALL wave in the wind, tied to their staff and without stretching.

#### Scenario: Ship passes

- **WHEN** a barge or an excursion ship passes the boat
- **THEN** waves run through its flag from the staff to the free end

### Requirement: Excursion ship without loose parts

Every part of the excursion ship SHALL rest on another one, and people SHALL NOT reach through roofs or awnings.

#### Scenario: Pennants

- **WHEN** the excursion ship passes the boat
- **THEN** its line of pennants runs from the mast to a staff on the foredeck

### Requirement: 20 Fenchurch Street

The Walkie-Talkie SHALL be one closed tower that widens towards its head, with fins that run up its west and east sides and over its roof. Nothing MUST stand free beside it.

#### Scenario: Seen from the river

- **WHEN** the boat is before Tower Bridge
- **THEN** the tower shows without columns at its corners and without jagged dark stains
