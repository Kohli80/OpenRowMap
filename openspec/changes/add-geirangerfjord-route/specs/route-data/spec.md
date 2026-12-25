## ADDED Requirements

### Requirement: Geirangerfjord route

The app SHALL offer a route of 18.5 to 20.5 km from the Sunnylvsfjord to Geiranger, built from measured heights, a satellite picture and OpenStreetMap, and SHALL name these sources.

#### Scenario: Choosing the route

- **WHEN** the user chooses "Norwegen: Geirangerfjord" on the start screen
- **THEN** the session starts on the Sunnylvsfjord and ends in front of Geiranger

#### Scenario: Water all the way

- **WHEN** the boat follows the route from start to end
- **THEN** it is always at least 150 m from the shore and at sea level

### Requirement: Waterfalls in the route data

A route SHALL be able to hold waterfalls as lines from top to bottom with a width and, where known, a name.

#### Scenario: Route without waterfalls

- **WHEN** a route has no file of waterfalls
- **THEN** it loads and shows none
