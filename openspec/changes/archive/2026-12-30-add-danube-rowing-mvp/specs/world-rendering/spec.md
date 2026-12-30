# Spec Delta

## Purpose

Renders the stylised 3D world for a route and moves the boat and camera through it according to rowed distance, smoothly enough to feel like rowing.

## ADDED Requirements

### Requirement: Stylised world from the route asset
The system SHALL render low-poly terrain from the route heightmap and a water surface shaped by the route's river area, with distant scenery faded by fog.

#### Scenario: Route loaded
- **WHEN** the Linz to Ottensheim route finishes loading
- **THEN** the view shows the river between its real banks with the surrounding hills of the valley

### Requirement: Boat follows rowed distance
The system SHALL place the boat on the river at the route position for the current session distance, facing along the route heading.

#### Scenario: Rower reports progress
- **WHEN** session distance increases from 1000 m to 1010 m
- **THEN** the boat moves 10 m further along the river

### Requirement: Smooth motion between updates
The system SHALL move the boat continuously at display frame rate between rower updates, without visible jumps at each update and without moving backwards.

#### Scenario: Updates arrive about once per second
- **WHEN** distance updates arrive roughly once per second while rowing steadily
- **THEN** the boat glides continuously rather than stepping forward once per second

#### Scenario: Rowing stops
- **WHEN** the reported distance stops increasing
- **THEN** the boat slows to a stop within a few seconds at the last reported position, never overshooting it noticeably

### Requirement: Stroke-synchronised oars
The system SHALL animate the boat's oars at the current stroke rate and SHALL hold them still when no strokes are being made.

#### Scenario: Stroke rate available
- **WHEN** the stroke rate is 24 strokes per minute
- **THEN** the oars complete 24 cycles per minute

### Requirement: Chase camera
The system SHALL show the boat from a camera behind and above it that follows the route heading smoothly.

#### Scenario: River bend
- **WHEN** the boat passes a bend in the river
- **THEN** the camera turns with the river gradually, without sudden rotation

### Requirement: Usable frame rate on a mid-range Android tablet
The system SHALL keep motion smooth on a mid-range Android tablet in Chrome, targeting at least 30 frames per second during a session.

#### Scenario: Rowing session on the tablet
- **WHEN** a session runs on the target Android tablet
- **THEN** the frame rate stays at or above 30 fps for the whole route
