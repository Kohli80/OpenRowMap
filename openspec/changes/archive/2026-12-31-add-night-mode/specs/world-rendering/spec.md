# Spec Delta

## MODIFIED Requirements

### Requirement: Light moods
The system SHALL offer the light moods midday, morning and evening, on the route Linz – Ottensheim also night, changeable at runtime, that set sky, haze, mist over the water and light colour consistently while keeping the sun direction.

#### Scenario: Morning
- **WHEN** the morning mood is chosen
- **THEN** mist lies over the water, and distant terrain fades into the colour of the horizon

#### Scenario: Night
- **WHEN** the night mood is chosen
- **THEN** sky, haze, land and water turn dark blue together, without a bright edge where land or haze meets the sky

#### Scenario: Other moods stay
- **WHEN** morning, midday or evening is chosen after the night
- **THEN** the world looks as it did before the night mood existed, without any light that belongs to the night

### Requirement: Filmic light
The system SHALL use tone mapping that rolls off highlights without crushing dark areas, and in the moods of the day SHALL light the world mainly from the sun, so that slopes, crowns and building walls show their form while the photo colours keep their overall brightness.

#### Scenario: Wooded slope
- **WHEN** the camera looks at a wooded slope by day
- **THEN** sunlit and shaded sides of the crowns differ clearly, and bright areas do not clip to white

## REMOVED Requirements

### Requirement: Eisenbahnbrücke lit in the evening
**Reason**: The bridge is to shine in the light mood "Nacht" only.
**Migration**: Replaced by "Eisenbahnbrücke lit at night".

## ADDED Requirements

### Requirement: Eisenbahnbrücke lit at night
In the light mood "Nacht", and only then, the arches of the Eisenbahnbrücke in Linz SHALL be lit white from below, and small lamps SHALL shine along its paths. The light SHALL stand still.

#### Scenario: At night
- **WHEN** the light mood is "Nacht" and the boat approaches the bridge
- **THEN** the arches stand out white from the sky, brighter near the deck than at their tops, lamps line the paths, and the water mirrors both

#### Scenario: By day
- **WHEN** the light mood is "Morgen", "Mittag" or "Abend"
- **THEN** the bridge stands in the light of the sun alone, without light of its own

#### Scenario: Light mood changed during the ride
- **WHEN** the user changes the light mood while the bridge is in sight
- **THEN** its light goes on or off with it, without loading the route again

### Requirement: Blue hour
The mood "Nacht" SHALL show the time shortly after sunset: a deep blue sky that is a little lighter where the sun has set, a few stars, no sun and no shadows thrown by it. Banks, bridges and rower SHALL stay recognisable without any lamp near them.

#### Scenario: Unlit stretch
- **WHEN** the boat is at night on a stretch without houses
- **THEN** waterline, trees, hills and the rower with the oars can be told apart

#### Scenario: Rain or fog at night
- **WHEN** rain or light fog is chosen together with the night
- **THEN** sky and haze stay dark, the stars are gone, and lights far away fade into the haze

### Requirement: Lit windows
At night part of the windows of houses, offices and towers SHALL be lit, in differing warm and cool tones, and the lit windows SHALL stay the same during the whole ride.

#### Scenario: House near the bank
- **WHEN** the boat passes a house at night
- **THEN** single lit and dark windows can be made out, with curtains and window bars as by day

#### Scenario: Town in the distance
- **WHEN** houses are too far away for single windows
- **THEN** their fronts shimmer faintly as a whole, without flicker and without a visible border where single windows begin

#### Scenario: Buildings without windows
- **WHEN** a tank, a hall without windows or a church is in sight
- **THEN** no windows of flats shine in it

### Requirement: Lit bridges at night
At night bridges that are floodlit in reality SHALL be lit in the way photographs show it, and other bridges for road or foot traffic SHALL have rows of lamps. The light SHALL stand still.

#### Scenario: Known bridges
- **WHEN** the boat comes at night towards the Nibelungenbrücke or the Eisenbahnbrücke
- **THEN** its shape stands out by its light, in the colour photographs show

#### Scenario: Other road bridge
- **WHEN** a road bridge without known floodlights is in sight
- **THEN** evenly spaced lamps mark its deck

#### Scenario: Under the bridge
- **WHEN** the boat rows under a lit bridge
- **THEN** no lamp hangs free in the air, and piers and underside stay visible

### Requirement: Street lamps
At night lamps SHALL shine along the streets on both banks, and the asphalt below them SHALL be brighter than between them.

#### Scenario: Quay with a street
- **WHEN** the boat passes a street at the bank at night
- **THEN** evenly spaced lamps follow its course, each with a patch of light on the street

### Requirement: Floodlit sights
At night the sights that are floodlit in reality SHALL be lit, brightest where their floodlights stand. The changing colours of the Ars Electronica Center and the glow of the Lentos and the Quadrill SHALL shine at night as in the evening.

#### Scenario: Linz
- **WHEN** the boat passes the river front of Linz at night
- **THEN** the castle stands lit above the town, and Ars Electronica Center and Lentos shine on both banks

#### Scenario: Ottensheim
- **WHEN** the boat reaches Ottensheim at night
- **THEN** its castle stands lit above the houses

### Requirement: Lights of ships and vehicles
At night ships SHALL show lit windows and navigation lights, red to port, green to starboard and white at mast and stern, and cars SHALL show white light ahead and red light behind. The rowing boat SHALL carry one small white light.

#### Scenario: Ship comes towards the boat
- **WHEN** a ship approaches at night
- **THEN** its red and green lights are on the right sides, and it is seen early enough to be recognised as a ship

#### Scenario: Traffic on a bridge
- **WHEN** cars cross a bridge at night
- **THEN** white and red lights move along the deck

### Requirement: Lights in the water
At night the water SHALL mirror lights as streaks that waves lengthen towards the viewer and break up. This SHALL hold at every quality level, also at those without a mirror image by day.

#### Scenario: Lit bridge ahead
- **WHEN** the boat rows towards a lit bridge
- **THEN** its lights reach towards the boat on the water and move with the waves

#### Scenario: Lowest quality level
- **WHEN** the quality level has no mirror image by day
- **THEN** the water mirrors lamps, lit bridges and lit walls at night, and the app loads as fast as before

### Requirement: Night does not slow the ride
The night SHALL NOT raise the drawing time of a frame noticeably, and SHALL cost nothing in the other moods.

#### Scenario: Night against midday
- **WHEN** drawing times of the mood "Nacht" and "Mittag" are measured by turns at the same places of Linz, at medium quality
- **THEN** the night takes on average at most 10 % longer

#### Scenario: Other moods
- **WHEN** drawing times at midday are measured before and after this change
- **THEN** the difference is on average at most 3 %
