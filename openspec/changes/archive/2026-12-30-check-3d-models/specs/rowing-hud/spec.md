## ADDED Requirements

### Requirement: Tell when no rowing machine can be connected

When the app starts, it SHALL test whether this browser can connect to a rowing machine. If not, a window SHALL tell what is missing here, what to do about it, and the system requirements. It shows once per visit and again on request from the second menu.

#### Scenario: Browser without Web Bluetooth

- **WHEN** the app is opened in Firefox on Windows
- **THEN** the window names Firefox, advises Chrome or Edge and lists the requirements; the simulation can still be started

#### Scenario: Bluetooth is off

- **WHEN** the browser fits but no Bluetooth is available
- **THEN** the window says so, and after switching it on "Noch einmal prüfen" closes the window

#### Scenario: Everything there

- **WHEN** a connection is possible
- **THEN** no window shows

### Requirement: Fullscreen by double tap

A double tap or double click on the picture SHALL switch between fullscreen and window, besides bringing the camera back. While the app is in fullscreen the screen MUST stay on, with or without a ride, where the browser allows it.

#### Scenario: Fullscreen without a ride

- **WHEN** the user double taps the picture in the menu
- **THEN** the app fills the screen and the display does not turn off

#### Scenario: Back to the window

- **WHEN** the user double taps again and no ride is under way
- **THEN** fullscreen ends and the display may turn off again
