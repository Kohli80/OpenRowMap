# rowing-hud Specification Delta

## ADDED Requirements

### Requirement: Sources and licences page
The start screen SHALL offer a page that lists every source the app uses: map and height data of all routes, textures, models, program libraries, protocol references and literature. Each entry SHALL say what it is used for, and SHALL name the licence where the source is part of the app. The page SHALL contain the credit lines of all routes and the full licence texts of the bundled libraries.

#### Scenario: Opening the page
- **WHEN** the user taps "Quellen & Lizenzen" on the start screen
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
