## ADDED Requirements

### Requirement: Only what shows is drawn

The app SHALL leave out ground, river bed and houses that cannot be seen from the river while the camera is at most 10 m above the water and 20 m beside the boat. The picture MUST NOT show holes from any camera the user can choose, and shadows MUST stay the same.

#### Scenario: Usual camera

- **WHEN** the boat is anywhere on a route and the camera is within the limits
- **THEN** the picture is the same as with everything drawn

#### Scenario: High camera

- **WHEN** the user moves the camera higher or further away
- **THEN** ground and houses behind the first rows are there from the first frame on

#### Scenario: Changed route

- **WHEN** path, ground, water or buildings of a route have changed and the list was not worked out again
- **THEN** a test fails

### Requirement: Failed downloads are repeated

A tree file or detail image that fails to load, or gives no answer for 45 s, SHALL be requested again after a wait that grows from 2 s to a minute. It MUST NOT hold up other files.

#### Scenario: One broken file

- **WHEN** a file near the boat cannot be loaded
- **THEN** the files further away load meanwhile
