## ADDED Requirements

### Requirement: Even speed of the camera

While the rower keeps the speed, the camera SHALL move at an even speed, within 0.45 m/s of the true one, whatever the rhythm of the strokes and of the machine's reports. It MUST NOT go backwards or pass the last reported distance.

#### Scenario: Machine that counts only in the drive

- **WHEN** the rower keeps 3.9 m/s at 24 strokes per minute, the machine counts metres only while the blades pull, and 30 s have passed since the start
- **THEN** the camera moves at 3.45 to 4.35 m/s

#### Scenario: Strokes of different length

- **WHEN** the reported stroke rate changes from stroke to stroke between 22 and 26
- **THEN** the camera keeps the same limits

#### Scenario: Start and pause

- **WHEN** the rower starts from rest or goes on after a pause
- **THEN** the boat has gone at least 2.5 m after 3 s

#### Scenario: Any place on the route

- **WHEN** boat or ship moves along the path at a steady speed
- **THEN** each frame takes it about as far as the one before
