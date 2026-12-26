# Spec Delta

## ADDED Requirements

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
