# Spec Delta

## ADDED Requirements

### Requirement: Church overrides
The route build SHALL accept, for each listed church, a model of its own, a wall colour and towers at the east end, and SHALL fail on unknown models.

#### Scenario: Church facing east
- **WHEN** a church is listed with `"front": "east"`
- **THEN** its towers stand at the east end of its outline
