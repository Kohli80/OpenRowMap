# Spec Delta

## MODIFIED Requirements

### Requirement: Light mood choice
The start screen SHALL offer the light moods "Morgen", "Mittag", "Abend" and "Nacht" and SHALL remember the choice on the device.

#### Scenario: Choosing evening
- **WHEN** the user taps "Abend" and reloads the app
- **THEN** the world is shown in the evening mood

#### Scenario: Choosing night
- **WHEN** the user taps "Nacht"
- **THEN** the world behind the menu changes to night at once, and the next visit starts with it

#### Scenario: Reading the display at night
- **WHEN** a ride runs in the mood "Nacht"
- **THEN** all metrics, notices and names of sights can be read as well as by day
