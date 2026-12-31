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

#### Scenario: iPad or iPhone
- **WHEN** the app is opened on an iPad or iPhone in a browser without Web Bluetooth
- **THEN** the message names the browser Bluefy from the App Store as the way to connect a rowing machine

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
The system SHALL provide a simulated rower, enabled by a URL parameter, that produces metrics in the same form as a real rower, including stroke rate, pace, steadily increasing total distance and a made-up pulse that rises with the effort and falls in pauses.

#### Scenario: Simulation enabled
- **WHEN** the app is opened with `?sim=1`
- **THEN** no Bluetooth connection is required and the boat moves along the route at a plausible rowing pace

### Requirement: Common rowing machine protocols
The system SHALL connect to rowing machines that speak FTMS Rower Data, Concept2 PM5, iConsole+, FitShow / FitPlus, SmartRow, FTMS Indoor Bike Data or Cycling Power. In automatic mode it SHALL choose by the services and the name of the device, SHALL bring in the next suitable protocol when none has sent anything for 12 s, and SHALL keep the one that shows strokes. A better suited protocol that shows them within 5 s goes before a fallback.

#### Scenario: Protocol found
- **WHEN** the user connects a device with the Concept2 rowing service in automatic mode
- **THEN** the PM5 protocol starts, even if the device offers FTMS as well

#### Scenario: First protocol stays silent
- **WHEN** a device with the shared service 0xFFF0 does not answer in FitShow for 12 s
- **THEN** the system also speaks iConsole+ to it and keeps the protocol that brings data

#### Scenario: Fallback sends zeros at rest
- **WHEN** a power meter service on an FTMS rower sends 0 W before the first stroke, and both show the strokes afterwards
- **THEN** the system keeps FTMS

#### Scenario: Device hangs up during the greeting
- **WHEN** the device ends the radio link before the protocol has started
- **THEN** the attempt counts as failed and the reason is shown, not "Verbunden"

#### Scenario: Protocol chosen by the user
- **WHEN** the user has chosen "SmartRow" on the start screen
- **THEN** only this protocol is tried, and the choice is remembered on the device

#### Scenario: Rower missing in the picker
- **WHEN** a connection attempt did not lead to a rower
- **THEN** the start screen also offers a picker that shows all Bluetooth devices

### Requirement: Untested protocols are labelled
The system SHALL add "ungetestet" to the name of every protocol that has not been tried with a real machine, on the start screen, in the connection label and where the diagnosis reports the state of a protocol.

#### Scenario: Untested protocol in use
- **WHEN** a rower is connected over FTMS and FTMS has not been tried with a real machine
- **THEN** the connection label reads "Verbunden · FTMS Rudergerät (ungetestet)"

### Requirement: Missing distance and pace
The system SHALL work out the distance from pace or power, and the pace from distance or power, when a machine does not send them, and SHALL use the machine's own values when it does. A distance or pace that stays at 0 while somebody rows counts as not sent.

#### Scenario: Machine sends watts only
- **WHEN** a device sends a steady 179 W and neither pace nor distance
- **THEN** the pace shows about 2:05 per 500 m and the boat moves at about 4 m/s

### Requirement: Connection diagnosis
With `?debug=1` the system SHALL show each step of the Bluetooth connection as it happens: browser, device picker, radio link, services with characteristics, protocols, commands and raw packets. On a failure it SHALL mark the step that failed, with the browser's error and a hint where one is known, and SHALL let the user copy the whole log together with that of the attempt before.

#### Scenario: Radio link fails
- **WHEN** the device does not accept the connection in three tries
- **THEN** the step "Verbinden" is marked as failed, the log holds all three tries with their errors, and the start screen names the step

#### Scenario: Connected without data
- **WHEN** the device is connected but sends no rowing data for 12 s
- **THEN** the app tells the user and offers the way back to the start screen, and the diagnosis goes on with the next protocol or listens to all characteristics

#### Scenario: Unknown device
- **WHEN** the device offers none of the known services
- **THEN** the log lists the visible services, and in debug mode the packets the device sends

### Requirement: Connection outlasts the ride
The system SHALL keep an established Bluetooth connection to the rowing machine when a ride ends or is left, and when another route or direction is chosen, until the user disconnects, chooses another device or closes the app, or the machine itself ends it.

#### Scenario: Another route
- **WHEN** a rowing machine is connected, the user leaves the ride and chooses another route
- **THEN** the machine is still connected once the route has loaded, and no device picker has appeared

#### Scenario: Other direction
- **WHEN** a rowing machine is connected and the user turns the route round
- **THEN** the machine is still connected

#### Scenario: After the finish
- **WHEN** a ride reaches the end of the route and the user goes to the start screen
- **THEN** the machine is still connected

#### Scenario: Simulation in between
- **WHEN** a rowing machine is connected and the user starts the simulation
- **THEN** only the simulation moves the boat, and the machine is still connected afterwards

#### Scenario: Left while connecting
- **WHEN** the user goes back to the start screen before the connection is established
- **THEN** the attempt is cancelled

#### Scenario: App closed or reloaded
- **WHEN** the user closes the app or reloads the whole page
- **THEN** the connection ends

### Requirement: Rowing between rides does not count
The system SHALL count only what is rowed after a ride has started on a connection that is already established.

#### Scenario: Rowed in the menu
- **WHEN** the machine reports 2,000 m at the end of one ride and 2,150 m when the next one starts
- **THEN** the next ride begins at 0 m, or at its saved distance, and grows only by what is rowed from then on

### Requirement: Connection lost outside a ride
The system SHALL NOT interrupt the user when the connection is lost outside a ride on the rowing machine, and SHALL offer connecting again in the second menu.

#### Scenario: Machine falls asleep in the menu
- **WHEN** the machine ends the connection while the start screen or the second menu is open
- **THEN** no error notice appears, and the second menu offers connecting

#### Scenario: Lost while the route loads
- **WHEN** the machine ends the connection while another route is loading
- **THEN** the second menu offers connecting, not starting with that machine
