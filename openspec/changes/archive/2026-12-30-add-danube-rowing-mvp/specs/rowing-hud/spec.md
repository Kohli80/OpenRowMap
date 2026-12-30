# Spec Delta

## Purpose

Shows the rower live metrics and route progress during a session, readable from the rowing seat, and summarises the session when the route is completed.

## ADDED Requirements

### Requirement: Live metrics display
The system SHALL show session distance, current pace per 500 m, stroke rate and elapsed time during a session, updated as new rower data arrives.

#### Scenario: Rowing in progress
- **WHEN** the rower reports a pace of 2:10 /500m and 22 strokes per minute
- **THEN** the HUD shows "2:10 /500m" and "22 spm" alongside distance and elapsed time

#### Scenario: Metric unavailable
- **WHEN** the rower does not provide a metric
- **THEN** the HUD shows a placeholder for it instead of a misleading zero

### Requirement: Route progress display
The system SHALL show the remaining distance to the end of the route and the route's name.

#### Scenario: Mid-route
- **WHEN** session distance is 4000 m on a route of 13000 m
- **THEN** the HUD shows 9.0 km remaining

### Requirement: Session timing follows rowing activity
Elapsed time SHALL start with the first stroke of the session and SHALL be paused while the rower is disconnected.

#### Scenario: Waiting before the first stroke
- **WHEN** the rower is connected but no stroke has been made
- **THEN** elapsed time stays at 0:00

### Requirement: Finish screen
The system SHALL show a finish screen when session distance reaches the route length, with total distance, total time, average pace and average stroke rate, and SHALL offer to start a new session.

#### Scenario: Reaching Ottensheim
- **WHEN** session distance reaches the end of the Linz to Ottensheim route
- **THEN** the boat stops at the end point and the finish screen shows the session summary

### Requirement: Tablet session mode
The system SHALL let the user enter fullscreen landscape mode and SHALL keep the screen awake during a session where the browser allows it.

#### Scenario: Session started on the tablet
- **WHEN** the user starts a session on the Android tablet
- **THEN** the app goes fullscreen and the screen does not turn off while rowing
