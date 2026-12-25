## ADDED Requirements

### Requirement: Still objects throw sun shadows

Terrain, buildings, bridges, quays and trees around the boat SHALL throw shadows on water, ground, walls and each other that fit the direction of the sun, except on surfaces whose photo already shows shadows.

#### Scenario: Passing a bridge

- **WHEN** the boat comes under a bridge
- **THEN** the water below lies in the shadow of the deck, shifted away from the sun

#### Scenario: Ground from the aerial photo

- **WHEN** the ground is drawn from the aerial photo
- **THEN** no second shadow is laid over it

#### Scenario: Device cannot draw the picture

- **WHEN** the device cannot draw into pictures with fractional heights
- **THEN** the world is lit as if in the open, without an error

### Requirement: Less light where less sky is open

Light from the sky SHALL be weaker in alleys, under decks and at the foot of walls than in the open.

#### Scenario: Narrow alley

- **WHEN** two tall houses stand close together
- **THEN** the walls between them get darker towards the ground

### Requirement: Moving objects throw shadows

The boat, the rower and ships near the boat SHALL throw shadows that move with them on medium and high quality.

#### Scenario: Rowing stroke

- **WHEN** the rower pulls the oars
- **THEN** the shadows of arms and oars move along

### Requirement: Shadows do not cause stutter

The picture of shadows SHALL be renewed in stages spread over several frames after the first one.

#### Scenario: Boat has moved on

- **WHEN** the boat has moved 100 m since the last picture
- **THEN** a new one is worked out a stage per frame and shown once complete

### Requirement: Houses by the river have shape

Houses near the river SHALL have cornices, sills or balconies as real shapes where their drawn facade shows them, the same on every visit.

#### Scenario: Block of flats

- **WHEN** a block of flats faces the river within 140 m of the rowing path
- **THEN** balconies stand out from its wall in front of the drawn loggias
