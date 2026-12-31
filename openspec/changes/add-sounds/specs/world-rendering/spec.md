# Spec Delta

## MODIFIED Requirements

### Requirement: Stroke-synchronised oars
The system SHALL move the boat's oars in time with the strokes that the rower makes, as far as the machine counts them, and otherwise at the current stroke rate. It SHALL hold them still when no strokes are being made.

#### Scenario: Stroke rate available
- **WHEN** the stroke rate is 24 strokes per minute
- **THEN** the oars complete 24 cycles per minute

#### Scenario: Machine that counts strokes
- **WHEN** the rower makes even strokes, their lengths varying by about 5 %, the machine reports its stroke count once a second, and five strokes have passed
- **THEN** the blades in the picture enter the water within 0.2 s of the start of the pull in at least half of the strokes, and within 0.5 s in nine of ten

#### Scenario: Catching up
- **WHEN** the oars in the picture are ahead of the rower or behind
- **THEN** they come into time by moving a little slower or faster, without a jump and without going backwards

#### Scenario: Rower stops
- **WHEN** no new stroke is counted although the next one is long overdue
- **THEN** the oars go to rest, even if the machine still reports a stroke rate

#### Scenario: Machine without a stroke count
- **WHEN** the machine reports a stroke rate but no stroke count
- **THEN** the oars move at that rate, not necessarily in time with the rower
