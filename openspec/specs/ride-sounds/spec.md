# ride-sounds Specification

## Purpose

Lets the rower hear the river during a ride: the boat, the blades, the weather, the birds and the ships around it, in keeping with the picture.

## Requirements

### Requirement: Sound of the water at the hull
During a ride the app SHALL play the sound of water at the hull, which grows louder and livelier with the speed of the boat.

#### Scenario: Setting off
- **WHEN** the boat goes from standing to its usual speed
- **THEN** a quiet lapping turns smoothly into a rushing, without a step or a click

#### Scenario: Gliding to a stop
- **WHEN** the rower stops and the boat glides on
- **THEN** the rushing fades with the speed of the boat in the picture

### Requirement: Sound of the strokes
The app SHALL play a splash when the blades in the picture enter the water and another when they leave it. Repeated strokes SHALL NOT sound identical.

#### Scenario: In time with the picture
- **WHEN** the blades in the picture enter or leave the water
- **THEN** the splash is heard within 0.1 s of it, apart from delays of the loudspeaker

#### Scenario: In time with the rower
- **WHEN** the rower pulls evenly on a machine that counts strokes
- **THEN** the splash of the catch is heard as close to the own pull as the oars in the picture are

#### Scenario: No strokes
- **WHEN** the oars rest
- **THEN** no splash is heard

#### Scenario: Fast simulation
- **WHEN** the simulation runs so fast that strokes follow each other within less than half a second
- **THEN** splashes are left out, so that at most two strokes per second are heard

### Requirement: Calls of gulls
The app SHALL play single calls of gulls at irregular intervals, from the direction in which the flock flies in the picture.

#### Scenario: Flock on the left
- **WHEN** a gull calls while the flock is on the left of the picture
- **THEN** the call is louder on the left

#### Scenario: Night
- **WHEN** the light mood shown is "Nacht"
- **THEN** no gull calls

### Requirement: Sound of the rain
In the weather "Regen" the app SHALL play a steady patter of rain. Under a bridge it SHALL be clearly quieter.

#### Scenario: Weather changes during the ride
- **WHEN** the user changes the weather from or to "Regen"
- **THEN** the patter fades in or out within about 2 seconds

#### Scenario: Under a bridge
- **WHEN** the boat passes under a bridge in the rain
- **THEN** the patter becomes quieter under the deck and returns behind it

### Requirement: Sound of ships
The app SHALL play the engines of ships under way near the boat, louder the closer they are and from the side on which they are. Large ships, ferries and motorboats SHALL sound different.

#### Scenario: A barge meets the boat
- **WHEN** a barge comes towards the boat and passes it
- **THEN** its engine swells, moves past on its side and fades away

#### Scenario: Moored ship
- **WHEN** the boat passes a moored ship
- **THEN** no engine is heard from it

#### Scenario: Turned camera
- **WHEN** the user turns the view round the boat
- **THEN** ships and gulls are heard from the side on which they are in the new view

### Requirement: Horns of large ships
A large ship SHALL sound its horn at most once each time it passes, only while it is between 120 m and 400 m from the boat, and never at a volume that drowns all other sounds.

#### Scenario: Not at close quarters
- **WHEN** a large ship is less than 120 m from the boat
- **THEN** it does not start to sound its horn

### Requirement: Silence outside the ride
The app SHALL be silent in the menus, at the finish and while its page is hidden. While a ride stands still, the surroundings SHALL go on and the strokes SHALL stop.

#### Scenario: Pause
- **WHEN** the ride is paused
- **THEN** no strokes are heard, and gulls, rain and ships go on

#### Scenario: End of the ride
- **WHEN** the ride is finished or the user goes back to the start screen
- **THEN** all sound fades out within a second

#### Scenario: Another app in front
- **WHEN** the page is hidden
- **THEN** all sound stops, and it returns with the page if the ride is still open

### Requirement: Sound never holds up the ride
Sound SHALL NOT delay the start of a ride or the first picture, and a ride SHALL go on without it when it cannot be loaded or played.

#### Scenario: Download fails
- **WHEN** a sound cannot be loaded
- **THEN** the ride goes on without a message, the other sounds play, and the download is tried again later

#### Scenario: Sound is switched off
- **WHEN** the choice is "Aus" from the start
- **THEN** no sound files are downloaded

#### Scenario: Browser waits for a tap
- **WHEN** a ride starts without a tap and the browser refuses sound
- **THEN** the sound starts with the next tap or key

### Requirement: Free recordings
Every recording in the app SHALL be CC0 or in the public domain and SHALL be listed with its author and address on the page of sources and licences.

#### Scenario: Recording without an entry
- **WHEN** a sound file is added without an entry on the page
- **THEN** the tests fail
