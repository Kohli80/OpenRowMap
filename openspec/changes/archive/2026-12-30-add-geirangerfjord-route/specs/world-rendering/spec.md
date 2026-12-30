## ADDED Requirements

### Requirement: Waterfalls

The app SHALL draw the waterfalls of a route as moving water that follows the ground, never climbs, and throws up spray where a large fall lands.

#### Scenario: Passing the Seven Sisters

- **WHEN** the boat passes the Seven Sisters
- **THEN** several bands of water run down the wall into the fjord, wider at the foot than at the top

### Requirement: Rock walls and mountain shadows

On a route with rocky banks the app SHALL draw steep ground as rock with ledges instead of a stretched picture, and SHALL let mountains shade the opposite wall and the water.

#### Scenario: Wall away from the sun

- **WHEN** a mountain stands between the sun and a wall or the water
- **THEN** that place is lit by the sky only

### Requirement: Ships of the fjord

On the Geirangerfjord the app SHALL show cruise ships, a coastal ship, a car ferry, a sightseeing catamaran and a rigid inflatable boat under way, and ships lying still at Geiranger. Ships under way SHALL keep clear of the boat, of each other, of the shore and of the ships lying still.

#### Scenario: Meeting a cruise ship

- **WHEN** a cruise ship comes towards the boat
- **THEN** it passes at least 100 m to the side

#### Scenario: Other routes

- **WHEN** the user rows on the Danube or the Thames
- **THEN** none of these ships appear
