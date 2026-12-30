# Spec Delta

## ADDED Requirements

### Requirement: Measures of the modelled sights of Linz
The Linzer Schloss, the Lentos, the Brucknerhaus, the Neues Rathaus and Schloss Ottensheim SHALL stand on their mapped outlines, with the heights of their main parts taken from the laser scan.

#### Scenario: Height of a main part
- **WHEN** the top of a roof, terrace or tower of one of these sights is compared with the laser scan
- **THEN** it differs by at most 2 m

### Requirement: Linzer Schloss
The Linzer Schloss SHALL appear as a castle on its rock: a high plastered block under one hipped roof without towers, with the sloping foot of its corner and the wall of the terrace below it towards the Danube. Sides that cannot be seen from the river MAY be plain.

#### Scenario: Seen from the river
- **WHEN** the boat passes the castle in either direction
- **THEN** long plastered fronts with rows of single windows, the hipped roof, the stone corner, the gate towards the town and the walls on the slope can be told apart

#### Scenario: New south wing
- **WHEN** a part of the south wing shows from the river
- **THEN** it appears as a modern building of metal and glass, different from the old wings

### Requirement: Lentos
The Lentos SHALL appear as a long, level block behind a shell of glass panes that mirrors the sky, with an open passage under its middle through which one sees the town.

#### Scenario: By day
- **WHEN** the boat passes the Lentos at noon
- **THEN** single panes and the repeated name of the museum can be made out nearby, and the glass mirrors the sky

#### Scenario: In the evening
- **WHEN** the light mood is "Abend"
- **THEN** the shell glows from within, evenly and without moving, and the water mirrors it

### Requirement: Brucknerhaus
The Brucknerhaus SHALL appear with a curved two-storey foyer of glass towards the Danube, divided by supports under a projecting roof edge, and with the closed hall rising behind it.

#### Scenario: Seen from the river
- **WHEN** the boat passes the Brucknerhaus
- **THEN** the glass front follows one smooth curve, the foyer shows depth behind the glass, and the hall stands out from it in shape and material

### Requirement: Neues Rathaus
The Neues Rathaus SHALL appear as stepped terraces around a courtyard, with bands of concrete, bands of windows between them, and plants on the terraces.

#### Scenario: Seen from the river
- **WHEN** the boat approaches the Nibelungenbrücke
- **THEN** the steps can be counted, and green shows along their edges

### Requirement: Schloss Ottensheim
Schloss Ottensheim SHALL appear with its towers, its long wing and the walls of its terraces above the houses of the bank.

#### Scenario: Seen near the finish
- **WHEN** the boat passes the castle
- **THEN** towers, wing and terrace walls can be told apart by shape and material

### Requirement: Eisenbahnbrücke lit in the evening
In the light mood "Abend" the arches of the Eisenbahnbrücke in Linz SHALL be lit white from below, and small lamps SHALL shine along its paths. The light SHALL stand still.

#### Scenario: In the evening
- **WHEN** the light mood is "Abend" and the boat approaches the bridge
- **THEN** the arches stand out white from the sky, brighter near the deck than at their tops, lamps line the paths, and the water mirrors both

#### Scenario: By day
- **WHEN** the light mood is "Morgen" or "Mittag"
- **THEN** the bridge looks as it did before, without light of its own

#### Scenario: Light mood changed during the ride
- **WHEN** the user changes the light mood while the bridge is in sight
- **THEN** its light goes on or off with it, without loading the route again

#### Scenario: Other bridges
- **WHEN** another bridge is in sight in the evening
- **THEN** it looks as it did before

### Requirement: Quadrill
The Quadrill at the Tabakfabrik SHALL appear as a slim tower on its mapped outline, 109 m high, whose facade is a pattern of overlapping, mirroring panes, moved from row to row, with bronze strips between them.

#### Scenario: Seen from the river
- **WHEN** the boat comes past the Tabakfabrik
- **THEN** the tower stands out above the town with its real outline, its height differs by at most 2 m from the published one, and storeys and pattern of the facade can be made out

### Requirement: Cable ferry at Ottensheim
On the Linz route a car ferry SHALL cross the Danube between its landings at Ottensheim and Wilhering, held by a cable above the river, and SHALL lie at a landing between two crossings.

#### Scenario: Boat comes to the ferry
- **WHEN** the boat comes near the ferry, rowed in either direction and at any speed a rowing machine reaches
- **THEN** the ferry crosses in front of the boat while it is in sight

#### Scenario: Simulation at high speed
- **WHEN** the simulation runs at up to 100 times the usual speed
- **THEN** the ferry still never touches the boat, even if it then stays at its landing

### Requirement: Ferry keeps clear
The ferry SHALL never come closer than 25 m to the boat, and other ships SHALL NOT pass through the ferry or its cable.

#### Scenario: Boat stops in the way of the ferry
- **WHEN** the boat stands still on the line of the ferry
- **THEN** the ferry waits at its landing until the way is free

#### Scenario: Another ship
- **WHEN** a barge or an excursion ship is near the line of the ferry
- **THEN** the ferry waits, and the ship passes under the cable

### Requirement: Modelled sights do not slow the ride
The six models, the ferry and the light of the bridge SHALL NOT raise the drawing time of a frame on the Linz route noticeably, and fine parts SHALL be drawn only near the boat.

#### Scenario: Linz river front
- **WHEN** drawing times before and after are measured by turns at the same places between 500 m and 2,300 m, at medium quality
- **THEN** the average is at most 5 % higher
