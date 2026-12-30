## ADDED Requirements

### Requirement: Compact published assets
The production build SHALL publish binary assets packed without loss and SHALL give every route, model and texture file a name containing a checksum of its content, so that browsers can keep it without asking again.

#### Scenario: Packed file
- **WHEN** the app loads a packed binary asset
- **THEN** the unpacked content is byte for byte the file in `public/`

#### Scenario: Second visit
- **WHEN** the app is opened again and no asset has changed
- **THEN** route, model and texture files come from the browser's cache without a request to the host

#### Scenario: Development server
- **WHEN** the app runs on the development server
- **THEN** the unpacked files are loaded under their own names
