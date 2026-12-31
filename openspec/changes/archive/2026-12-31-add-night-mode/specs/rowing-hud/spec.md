# Spec Delta

## MODIFIED Requirements

### Requirement: Light mood choice
The start screen SHALL offer the light moods "Morgen", "Mittag" and "Abend", on the route Linz – Ottensheim also "Nacht", and SHALL remember the choice on the device.

#### Scenario: Choosing evening
- **WHEN** the user taps "Abend" and reloads the app
- **THEN** the world is shown in the evening mood

#### Scenario: Choosing night
- **WHEN** the user taps "Nacht"
- **THEN** the world behind the menu changes to night at once, and the next visit starts with it

#### Scenario: Route without a night
- **WHEN** "Nacht" was chosen in Linz and the user opens another route
- **THEN** that route offers three light moods and is shown in the evening mood, and Linz is shown at night again on the next visit

#### Scenario: Reading the display at night
- **WHEN** a ride runs in the mood "Nacht"
- **THEN** all metrics, notices and names of sights can be read as well as by day
