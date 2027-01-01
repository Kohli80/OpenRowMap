# rowing-hud Specification

## Purpose
Shows the rower live metrics and route progress during a session, readable from the rowing seat, and summarises the session when the route is completed.

## Requirements

### Requirement: Return to the start screen with Esc
The system SHALL end the current session when the user presses Esc, stop the simulated rower or stop listening to the connected one, which stays connected, leave tablet session mode and show the start screen. When the start screen is already shown, Esc SHALL do nothing.

#### Scenario: Esc during a simulated session
- **WHEN** a simulated session runs and the user presses Esc
- **THEN** the simulation stops, the live metrics are hidden and the start screen offers the Bluetooth and simulation actions again

#### Scenario: Esc in fullscreen
- **WHEN** the page is in fullscreen and the user presses Esc
- **THEN** the browser leaves fullscreen first, and a second Esc shows the start screen

### Requirement: Route choice
The start screen SHALL offer the available routes and mark the current one. The choice SHALL be remembered on the device, and `?route=` SHALL override it. Without a choice the Danube route SHALL be used.

#### Scenario: Choosing London
- **WHEN** the user chooses "Themse: London" on the start screen
- **THEN** the app loads the London route and shows its start screen

#### Scenario: Unknown route
- **WHEN** `?route=` names a route that does not exist
- **THEN** the route chosen last, or the Danube, is loaded

### Requirement: Sources and licences page
The start screen SHALL offer a page that lists every source the app uses: map and height data of all routes, textures, models, program libraries, protocol references and literature. Each entry SHALL say what it is used for, and SHALL name the licence where the source is part of the app. The page SHALL contain the credit lines of all routes and the full licence texts of the bundled libraries.

#### Scenario: Opening the page
- **WHEN** the user taps "Über die App" on the start screen
- **THEN** the page appears in place of the start screen and can be scrolled by finger, mouse wheel and arrow keys

#### Scenario: Going back
- **WHEN** the page is open and the user taps "Zurück" or presses Esc
- **THEN** the start screen appears again

#### Scenario: Links
- **WHEN** the user taps an underlined source or licence
- **THEN** its page opens in a new tab and the app stays as it is

#### Scenario: New source
- **WHEN** a route names a credit line, or the app bundles a library, that is missing on the page
- **THEN** the tests fail

### Requirement: Version and licence of the app
The page about the app SHALL begin with the version, the day and the commit of the build, which can be copied together with the name of the browser, and with the licence of the app (GPL-3.0), a link to its text and a link to the source code.

#### Scenario: Reporting a problem
- **WHEN** the user taps "Kopieren" beside the version
- **THEN** version, day, commit and browser are in the clipboard, or the version is selected where there is no access to it

### Requirement: Reporting problems and ideas
The page about the app SHALL offer a link for reporting a problem and one for suggesting an idea. Each SHALL open a form of its own on GitHub in a new tab. The page SHALL say that an account is needed there and that the report is public. The app SHALL NOT send anything by itself.

#### Scenario: Reporting a problem on GitHub
- **WHEN** the user taps "Fehler melden"
- **THEN** the form for problems opens with version, day, commit and browser filled in, and nothing is sent until the user submits it

#### Scenario: Suggesting an idea
- **WHEN** the user taps "Idee vorschlagen"
- **THEN** the form for ideas opens

### Requirement: Choice of the language
The start screen SHALL offer German, English, Spanish, French, Portuguese, simplified Chinese and Hindi, each by its own name. At first the app SHALL take the first language of the browser that it speaks, else English. The choice SHALL be remembered on the device.

#### Scenario: Changing the language
- **WHEN** the user chooses "English"
- **THEN** menus, values, messages, numbers and sources are in English at once, without loading the route again or losing the rowing machine

#### Scenario: Language that the app does not speak
- **WHEN** the browser asks for Norwegian only
- **THEN** the app starts in English

#### Scenario: Texts of a language cannot be loaded
- **WHEN** the user chooses a language while there is no connection
- **THEN** the app goes on in English

#### Scenario: Credits
- **WHEN** the app is in another language than German
- **THEN** the credit lines of the sources stay word for word as their owners ask

### Requirement: Sign that the route is loading
While the route loads, the app SHALL show a turning ring with a few words at the chosen route on the start screen and on the button that starts a ride in the second menu. It SHALL appear only after about 0.3 s and SHALL NOT move anything else on the board.

#### Scenario: Slow connection
- **WHEN** the route takes longer to load
- **THEN** the ring is in sight on a phone without scrolling the start screen, and the choices can be used

#### Scenario: Loaded
- **WHEN** the route is loaded
- **THEN** the ring gives way to length and usual time, and to the name of the button

### Requirement: Start screen before the route loads
The app SHALL show the start screen with the choice of the route as soon as the page opens, before the route and its 3D world are loaded, unless `?sim=1` or `?at=` is given. The buttons that start a ride SHALL be disabled until the route is loaded.

#### Scenario: Opening the page
- **WHEN** the page opens
- **THEN** the start screen offers all routes, with the one chosen last marked, and says that the route is loading

#### Scenario: Another route
- **WHEN** the user chooses another route while the marked one is still loading
- **THEN** the app loads the chosen route without waiting for the first one

#### Scenario: Loaded
- **WHEN** the route is loaded
- **THEN** the buttons that start a ride can be used, and light and weather chosen meanwhile are in effect

#### Scenario: Not loaded
- **WHEN** the route cannot be loaded
- **THEN** the start screen says so and still offers the other routes

### Requirement: Way back of the browser
Going back in the browser SHALL lead from a ride, the finish screen or the list of sources to the start screen, and only from the start screen away from the page. Choosing another route SHALL NOT add a step to the way back.

#### Scenario: Back during a ride
- **WHEN** the user goes back during a ride with the simulation or a rowing machine
- **THEN** the ride ends and the start screen appears

#### Scenario: Back on the start screen
- **WHEN** the user goes back on the start screen
- **THEN** the browser leaves the page

#### Scenario: Fullscreen
- **WHEN** the browser uses the first step back to leave fullscreen
- **THEN** the ride goes on, and the next step back leads to the start screen

### Requirement: Go on with an unfinished ride

The app SHALL remember in the browser, for each route, distance, time and strokes of a ride that was left before the end, and SHALL ask on the start screen whether to go on with it or to start again.

#### Scenario: Route with an unfinished ride

- **WHEN** the start screen shows a route on which a ride was left after at least 50 m
- **THEN** it names distance and time of that ride and offers to go on or to start again

#### Scenario: Going on

- **WHEN** the user goes on and rows
- **THEN** distance, time and averages continue from the saved ride, whatever the monitor shows

#### Scenario: Page closed during a ride

- **WHEN** the page is closed or reloaded during a ride
- **THEN** the ride is offered the next time

#### Scenario: Simulation

- **WHEN** a ride on a rowing machine is saved and the simulation runs on the same route
- **THEN** the saved ride stays as it was

#### Scenario: Finish

- **WHEN** a ride reaches the end of the route
- **THEN** its route has no unfinished ride any more

### Requirement: From the finish to the start screen

The finish screen SHALL lead to the start screen.

#### Scenario: Summary read

- **WHEN** the user presses the button of the finish screen
- **THEN** the start screen appears with the choice of the route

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

### Requirement: Power and pulse

The HUD SHALL show power in watts above the time and the pulse above the pace, each only when the rowing machine sends it.

#### Scenario: Only one of the two

- **WHEN** the machine sends watts but no pulse
- **THEN** the watts stand above the time, nothing stands for the pulse, and no other value moves

#### Scenario: Pulse lost

- **WHEN** there was a pulse and none has come for 10 s, or the machine sends 0
- **THEN** a dash stands in its place

#### Scenario: Finish

- **WHEN** a ride with power or pulse reaches the end of the route
- **THEN** the finish shows the average of each that was sent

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

### Requirement: Menus beside the picture

The menus SHALL cover only a board at the left edge and leave the boat in sight in the middle of the rest.

#### Scenario: Choice of the route

- **WHEN** the start screen shows
- **THEN** it lists every route with the course of its river, length and usual time, before any route has loaded

### Requirement: Names of sights in the picture

The app SHALL name sights in the picture while the boat comes past, one at a time, each once in a ride, for about 6 seconds, without covering the values.

#### Scenario: Two sights on the same stretch

- **WHEN** two sights are in sight at the same time
- **THEN** the second is named only after the first name has gone

#### Scenario: Switched off

- **WHEN** the user has switched off the names
- **THEN** no name appears, also after the next start of the app

### Requirement: Next bridge

The HUD SHALL name the next bridge and the distance to it from 1 km on.

#### Scenario: Bridge ahead

- **WHEN** the boat is 350 m before the Nibelungenbrücke
- **THEN** the HUD shows "Nibelungenbrücke in 350 m"

### Requirement: Pause

The ride SHALL be paused with a button. Distance and time stand still until the user goes on.

#### Scenario: Going on with a stroke

- **WHEN** the ride is paused and the rowing machine reports a new stroke at least 1.5 s later
- **THEN** the ride goes on, and nothing counted during the pause is added

#### Scenario: Simulation

- **WHEN** a simulated ride is paused
- **THEN** only the button goes on with it

### Requirement: Routes in both directions

Every route SHALL be offered in both directions, each with its own unfinished ride.

#### Scenario: Turned round

- **WHEN** the user turns Linz to Ottensheim round
- **THEN** the boat starts at Ottensheim, Linz is the goal, and the direction is remembered for this route

#### Scenario: Saved rides

- **WHEN** a ride was left in one direction and the route is turned round
- **THEN** the other direction starts at its own beginning, and the first ride stays saved

### Requirement: Second menu with a connected rowing machine
While a rowing machine is connected, the second menu SHALL offer to start rowing with it, by its name, in place of connecting, and SHALL still offer light, weather, names of sights and the simulation.

#### Scenario: Starting
- **WHEN** a machine named "MR380" is connected and the user opens the second menu
- **THEN** it offers "Losrudern mit MR380", and one tap starts the ride without a device picker

#### Scenario: Machine without a name
- **WHEN** the connected machine reports no name
- **THEN** the button reads "Losrudern"

#### Scenario: State shown in the ride
- **WHEN** a ride starts on a connection that is already established
- **THEN** the HUD shows the machine as connected from the beginning

#### Scenario: Connection lost while the menu is open
- **WHEN** the connection is lost while the second menu is open
- **THEN** the menu changes to connecting, and the choices made stay

### Requirement: Disconnect button
While a rowing machine is connected, the second menu SHALL offer a button "Trennen" that ends the connection.

#### Scenario: Disconnecting
- **WHEN** the user presses "Trennen"
- **THEN** the machine is disconnected, the second menu stays open, and connecting and the choice of the protocol are offered again

### Requirement: Fullscreen outlasts the choice of a route
The app SHALL stay in fullscreen when another route or direction is chosen in fullscreen.

#### Scenario: Another route in fullscreen
- **WHEN** the app fills the screen and the user chooses another route
- **THEN** it still fills the screen while the route loads and afterwards

### Requirement: Choice of sounds
The second menu SHALL offer the choice "Geräusche" with "Alles", "Nur Umgebung" and "Aus", at first "Alles". "Nur Umgebung" SHALL leave out the strokes only. The choice SHALL be remembered on the device.

#### Scenario: Only the surroundings
- **WHEN** the user chooses "Nur Umgebung" and rows
- **THEN** water, gulls, rain and ships are heard, but no strokes

#### Scenario: Remembered
- **WHEN** the user has chosen "Aus" and opens the app again
- **THEN** "Aus" is chosen and the ride is silent

#### Scenario: Unknown or blocked storage
- **WHEN** the stored choice is unknown or cannot be read
- **THEN** "Alles" is chosen and the app works as usual

### Requirement: Sound button during the ride
During a ride a button beside the pause button, and the key G, SHALL turn the sound off and on. The button SHALL show whether sound is on. Turning it on SHALL bring back the kind of sound chosen last.

#### Scenario: Off and on again
- **WHEN** the user has chosen "Nur Umgebung" and taps the button twice
- **THEN** the sound goes off and comes back without strokes

#### Scenario: The menu knows
- **WHEN** the user turns the sound off during the ride and opens the second menu afterwards
- **THEN** "Aus" is chosen there

#### Scenario: Values stay readable
- **WHEN** the button is shown on a phone or a tablet in landscape
- **THEN** it covers neither the values nor the pause button, and can be hit with a finger
