# ftms-connection Specification

## Purpose
Provides live rowing metrics to the app, either from a real FTMS rowing machine over Web Bluetooth or from a simulated rower for development.

## Requirements

### Requirement: Simulation speed from the keyboard
While the simulated rower runs, the system SHALL raise the simulation speed one step with Arrow Up and lower it one step with Arrow Down, using the steps 1, 2, 5, 10, 20, 50 and 100 simulated seconds per real second. Session time and rowed distance SHALL continue from their current values without a jump, and the connection label SHALL show the current factor.

#### Scenario: Speed raised
- **WHEN** the simulation runs at 1× and the user presses Arrow Up twice
- **THEN** the simulation runs at 5×, the label reads "Simulation ×5" and the elapsed time keeps counting from where it was

#### Scenario: Speed at the limit
- **WHEN** the simulation runs at 100× and the user presses Arrow Up
- **THEN** the speed stays at 100×

#### Scenario: Speed between steps
- **WHEN** the simulation was started with `?speed=3` and the user presses Arrow Down
- **THEN** the simulation runs at 2×

#### Scenario: Real rower connected
- **WHEN** a Bluetooth rower is the source and the user presses Arrow Up
- **THEN** nothing changes

### Requirement: Connect to an FTMS rower on user action
The system SHALL start a Bluetooth connection only after an explicit user action and SHALL offer only devices advertising the Fitness Machine service (0x1826).

#### Scenario: User connects the rower
- **WHEN** the user taps "Connect rower" and selects the rowing machine in the browser's device picker
- **THEN** the system connects, subscribes to Rower Data (0x2AD1) notifications and shows a connected state

#### Scenario: User cancels the device picker
- **WHEN** the user dismisses the device picker without selecting a device
- **THEN** the system stays disconnected and the connect action remains available

### Requirement: Report unsupported browsers
The system SHALL detect when Web Bluetooth is unavailable or the page is not in a secure context and SHALL tell the user instead of offering a connection that cannot work.

#### Scenario: Browser without Web Bluetooth
- **WHEN** the app is opened in a browser that does not support Web Bluetooth
- **THEN** the system shows a message naming Chrome on Android or desktop as supported and still offers the simulated rower

### Requirement: Parse Rower Data notifications
The system SHALL decode each Rower Data notification according to its flags field and SHALL update only the metrics present in that notification, keeping the last known value of the others.

#### Scenario: Notification with stroke data present
- **WHEN** a notification arrives with flag bit 0 cleared
- **THEN** the system reads stroke rate and stroke count from it

#### Scenario: Metrics split across notifications
- **WHEN** one notification carries stroke rate and the next carries total distance and pace
- **THEN** the combined current metrics contain stroke rate, total distance and pace

#### Scenario: Field not supported by the rower
- **WHEN** the rower never sends a given field (for example power)
- **THEN** that metric is reported as unavailable rather than zero

### Requirement: Total distance is the authoritative progress value
The system SHALL use the rower-reported total distance as the progress value for the session, measured from the distance at session start.

#### Scenario: Rower monitor already shows distance at connect
- **WHEN** the rower reports 350 m total distance at the moment the session starts
- **THEN** session progress starts at 0 m and increases by the rower's further distance

### Requirement: Handle disconnects
The system SHALL detect a lost connection, show it to the user, freeze session progress, and offer to reconnect without losing the session's progress.

#### Scenario: Connection drops mid-session
- **WHEN** the Bluetooth connection is lost during a session
- **THEN** the boat stops, a "disconnected" notice with a reconnect action appears, and progress resumes from the same position after reconnecting

### Requirement: Simulated rower
The system SHALL provide a simulated rower, enabled by a URL parameter, that produces metrics in the same form as a real rower, including stroke rate, pace and steadily increasing total distance.

#### Scenario: Simulation enabled
- **WHEN** the app is opened with `?sim=1`
- **THEN** no Bluetooth connection is required and the boat moves along the route at a plausible rowing pace
