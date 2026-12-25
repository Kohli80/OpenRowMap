## ADDED Requirements

### Requirement: Ships fit under the bridges

Bridge decks SHALL have measured or published heights, and no ship SHALL touch a bridge on its way.

#### Scenario: Ship passes a bridge

- **WHEN** a ship passes under any bridge of a route
- **THEN** at least 0.3 m stay free between the ship and every part of the bridge

### Requirement: Traffic does not appear or vanish suddenly

Vehicles on bridges SHALL come from and leave along the real roads or tracks beyond the bridge, and SHALL fade in and out at the ends of their way and at the limit of sight.

#### Scenario: Tram leaves the bridge

- **WHEN** a tram reaches the end of the bridge
- **THEN** it goes on along its tracks into the city and fades away there

#### Scenario: Bend in the road

- **WHEN** a vehicle goes round a bend
- **THEN** it turns evenly without jumping sideways

### Requirement: Streets on both banks

Streets that OpenStreetMap maps near the river SHALL be drawn on both banks, with traffic that fits their rank, direction and the side of the road used in the country.

#### Scenario: Main road and side street

- **WHEN** a main road and a side street lie beside the river
- **THEN** the main road carries dense traffic with lorries and buses, the side street a car now and then

#### Scenario: One-way street

- **WHEN** a street is one-way in OpenStreetMap
- **THEN** all its vehicles go in that direction

### Requirement: The user can move the camera

The user SHALL be able to turn, raise and zoom the camera around the boat by mouse and by touch, and to reset it.

#### Scenario: Drag

- **WHEN** the user drags with the mouse or one finger
- **THEN** the view turns around the boat and stays there while the boat goes on, never below ground or water

#### Scenario: Reset

- **WHEN** the user double-clicks or double-taps
- **THEN** the camera returns to its usual place behind the boat
