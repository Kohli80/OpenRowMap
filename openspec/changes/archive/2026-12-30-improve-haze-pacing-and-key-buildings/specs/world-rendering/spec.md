# Spec Delta

## ADDED Requirements

### Requirement: Aerial perspective
The system SHALL fade distant scenery into a haze that builds up faster for blue than for red light, is warmer towards the sun, and has the colour of the sky at the horizon in every direction.

#### Scenario: Looking along the valley
- **WHEN** hills at different distances are visible
- **THEN** farther hills look bluer and paler than nearer ones, and no edge shows where the terrain meets the sky

### Requirement: Resolution adapts before quality
The system SHALL lower the rendering resolution in steps when the frame rate is too low, SHALL lower the quality level only when the resolution can do no more, and SHALL raise the resolution again when there is room.

#### Scenario: Heavy stretch
- **WHEN** the frame rate falls below 45 fps for a while and recovers later
- **THEN** the picture gets slightly softer and then sharp again, with the same scenery

#### Scenario: Forced quality
- **WHEN** the app is opened with `?quality=high`
- **THEN** resolution and quality level stay fixed

### Requirement: Smooth curved towers
The system SHALL draw towers that are mapped as piles of slices as one smooth surface, and SHALL keep real terraces.

#### Scenario: Passing One Blackfriars
- **WHEN** the boat passes One Blackfriars
- **THEN** its curved glass outline shows no steps

### Requirement: Recognisable key buildings
The system SHALL draw the key buildings with their characteristic outline, proportions and colours: the Shard, St Paul's, the Gherkin, the Mariendom, the Pöstlingberg basilica, the Linzer Schloss and the Brucknerhaus.

#### Scenario: Skyline of Linz
- **WHEN** the Mariendom and the Pöstlingberg are in view
- **THEN** the Mariendom shows a stepped tower with a slender stone spire, and the basilica two black helms on the front facing Linz
