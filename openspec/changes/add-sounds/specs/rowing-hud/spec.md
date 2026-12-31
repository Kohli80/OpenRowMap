# Spec Delta

## ADDED Requirements

### Requirement: Choice of sounds
The second menu SHALL offer the choice "Geräusche" with "Alles", "Nur Umgebung" and "Aus", at first "Alles". "Nur Umgebung" SHALL leave out the strokes only. The choice SHALL be remembered on the device.

#### Scenario: Only the surroundings
- **WHEN** the user chooses "Nur Umgebung" and rows
- **THEN** water, gulls, rain and ships are heard, but no strokes

#### Scenario: Remembered
- **WHEN** the user has chosen "Aus" and opens the app again
- **THEN** "Aus" is chosen and the ride is silent

#### Scenario: Unknown or blocked storage
- **WHEN** the stored choice is unknown or cannot be read
- **THEN** "Alles" is chosen and the app works as usual

### Requirement: Sound button during the ride
During a ride a button beside the pause button, and the key G, SHALL turn the sound off and on. The button SHALL show whether sound is on. Turning it on SHALL bring back the kind of sound chosen last.

#### Scenario: Off and on again
- **WHEN** the user has chosen "Nur Umgebung" and taps the button twice
- **THEN** the sound goes off and comes back without strokes

#### Scenario: The menu knows
- **WHEN** the user turns the sound off during the ride and opens the second menu afterwards
- **THEN** "Aus" is chosen there

#### Scenario: Values stay readable
- **WHEN** the button is shown on a phone or a tablet in landscape
- **THEN** it covers neither the values nor the pause button, and can be hit with a finger
