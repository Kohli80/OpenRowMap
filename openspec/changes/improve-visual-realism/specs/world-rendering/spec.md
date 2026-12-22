## ADDED Requirements

### Requirement: Terrain level of detail
The system SHALL draw terrain chunks near the camera at the full 10 m resolution and the others at 20 m, without visible cracks between them, and SHALL place trees on the terrain at the full resolution.

#### Scenario: Passing a bank
- **WHEN** the boat passes a bank with a dam
- **THEN** the dam is visible in the terrain near the boat, and no gaps open between chunks of different resolution

### Requirement: Filmic light
The system SHALL use tone mapping that rolls off highlights without crushing dark areas, and SHALL light the world mainly from the sun, so that slopes, crowns and building walls show their form while the photo colours keep their overall brightness.

#### Scenario: Wooded slope
- **WHEN** the camera looks at a wooded slope
- **THEN** sunlit and shaded sides of the crowns differ clearly, and bright areas do not clip to white

### Requirement: Shallow water near the banks
The system SHALL draw water near the banks lighter and murkier than in mid-river, with calmer waves.

#### Scenario: Close to the bank
- **WHEN** the boat passes within 20 m of a bank
- **THEN** the water between boat and bank turns gradually lighter and calmer towards the bank

### Requirement: Clouds in the sky
The system SHALL draw a sky with a haze towards the sun and drifting clouds, and the water reflection SHALL show them.

#### Scenario: Looking up the river
- **WHEN** the camera looks along the river
- **THEN** clouds are visible above the horizon and in the water reflection, and they move slowly

#### Scenario: Frame rate
- **WHEN** the world is drawn on the tablet
- **THEN** the frame rate stays within the existing budget