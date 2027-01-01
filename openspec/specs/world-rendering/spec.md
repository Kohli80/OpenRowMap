# world-rendering Specification

## Purpose
Renders the stylised 3D world for a route and moves the boat and camera through it according to rowed distance, smoothly enough to feel like rowing.

## Requirements

### Requirement: Sights of a city route
The system SHALL draw building parts with their roof shapes and surfaces, the bridges with their own structure, and observation wheels with rim, spokes, capsules and legs.

#### Scenario: Passing the sights
- **WHEN** the boat travels the London route
- **THEN** the Palace of Westminster, the London Eye, St Paul's, the Shard and Tower Bridge can be recognised

### Requirement: Embankment walls
On routes whose banks are quays the system SHALL draw vertical walls along the water instead of stones and reeds, and no terrain SHALL show in front of the walls.

#### Scenario: City bank
- **WHEN** the boat passes a bank of the London route
- **THEN** a wall rises from the water up to the street

### Requirement: Known piers stand where they are

Where the landmark list names the piers and pylons of a bridge, the app SHALL draw these and no others.

#### Scenario: VOEST-Brücke

- **WHEN** the boat approaches the VOEST-Brücke
- **THEN** one pier of the main bridge stands in the river and carries its pylon, and each bypass has two river piers

#### Scenario: Footpath beside a road

- **WHEN** a footpath runs beside the road on the same bridge
- **THEN** both rest on the same pier

### Requirement: The boat moves with each stroke

The boat SHALL get faster while the blades pull and slower while they are carried back, around the speed that the rower reports, and SHALL rock gently with the stroke. It SHALL NOT move backwards or ahead of the distance rowed.

#### Scenario: Recovery

- **WHEN** the blades leave the water and are carried back
- **THEN** the boat loses a little speed until the next catch, more at a higher speed

#### Scenario: Rocking

- **WHEN** the rower rows
- **THEN** the bow is a few centimetres higher at the catch than at the finish, while banks and camera move steadily

#### Scenario: Stop

- **WHEN** the rower stops rowing
- **THEN** the boat glides to the distance rowed and lies level and still

### Requirement: Flags on river ships wave

The flags at the stern of the barge and the excursion ship SHALL wave in the wind, tied to their staff and without stretching.

#### Scenario: Ship passes

- **WHEN** a barge or an excursion ship passes the boat
- **THEN** waves run through its flag from the staff to the free end

### Requirement: Excursion ship without loose parts

Every part of the excursion ship SHALL rest on another one, and people SHALL NOT reach through roofs or awnings.

#### Scenario: Pennants

- **WHEN** the excursion ship passes the boat
- **THEN** its line of pennants runs from the mast to a staff on the foredeck

### Requirement: 20 Fenchurch Street

The Walkie-Talkie SHALL be one closed tower that widens towards its head, with fins that run up its west and east sides and over its roof. Nothing MUST stand free beside it.

#### Scenario: Seen from the river

- **WHEN** the boat is before Tower Bridge
- **THEN** the tower shows without columns at its corners and without jagged dark stains

### Requirement: Building facades show windows
The system SHALL draw rows of windows on building walls, one row per storey, with a ground floor that differs from the floors above. Window size, spacing and tint SHALL vary between buildings. Industrial buildings, garages and sheds SHALL show few or no windows. Windows SHALL fade into the wall colour with distance instead of flickering.

#### Scenario: Block of flats with tagged levels
- **WHEN** a building with five storeys stands within 200 m of the boat
- **THEN** its walls show five rows of windows, the lowest row looking different from the four above

#### Scenario: Warehouse
- **WHEN** a building of kind warehouse or industrial is in view
- **THEN** its walls show no regular rows of windows

#### Scenario: Distant buildings
- **WHEN** buildings more than about 500 m away are in view while the boat moves
- **THEN** their walls show an even colour without flickering window patterns

### Requirement: Pitched roofs on small houses
The system SHALL draw a gabled or hipped roof on buildings whose route data gives a pitched roof shape, with the ridge along the longer side of the footprint. The roof SHALL keep showing the aerial photo. All other buildings SHALL keep a flat roof.

#### Scenario: House in Puchenau
- **WHEN** a detached house with a pitched roof shape in the route data is in view
- **THEN** it shows two or four sloping roof faces meeting at a ridge above the walls, coloured by the aerial photo

#### Scenario: Large flat-roofed building
- **WHEN** a building whose route data gives a flat roof is in view
- **THEN** its roof is flat at the building's top

### Requirement: Building bases and inner corners are shaded
The system SHALL darken building walls towards the ground and towards inside corners of the footprint, so buildings appear to stand on the terrain.

#### Scenario: Wall meets the ground
- **WHEN** a building wall is in view in daylight
- **THEN** the lowest metre or two of the wall is darker than the wall above

#### Scenario: L-shaped building
- **WHEN** a building with an L-shaped footprint is in view
- **THEN** the walls next to its inside corner are darker close to the corner than farther along the wall

### Requirement: Building wall colours
The system SHALL colour each building's walls with the wall colour from the route data.

#### Scenario: Tagged colour
- **WHEN** the route data gives a building a wall colour of white
- **THEN** that building's walls are white, apart from windows and shading

#### Scenario: Neighbouring houses
- **WHEN** several houses without a tagged colour stand next to each other
- **THEN** they do not all have the same wall colour

### Requirement: Landmark buildings have their own models
The system SHALL draw each landmark from the route asset with the model of its kind instead of the generic building, so that the landmarks along the Linz river front are recognisable from the boat.

#### Scenario: Lentos
- **WHEN** the boat passes the Lentos Kunstmuseum
- **THEN** it appears as a long glass box with an open passage through its lower part

#### Scenario: Ars Electronica Center
- **WHEN** the boat passes the Ars Electronica Center
- **THEN** it appears as a glass building whose facade glows in slowly changing colours

#### Scenario: Neues Rathaus
- **WHEN** the boat passes the Neues Rathaus in Urfahr
- **THEN** it appears as stepped terraces with green roofs

### Requirement: Churches have towers
The system SHALL draw a tower for each church landmark, with a pointed spire, a pyramid roof or an onion dome, so that church towers stand out of the roofscape.

#### Scenario: Mariendom on the skyline
- **WHEN** the camera looks south across Linz from the river
- **THEN** the tower of the Mariendom rises well above the surrounding roofs with a pointed spire

#### Scenario: Twin towers
- **WHEN** the boat passes below the Pöstlingberg
- **THEN** the Pöstlingbergkirche on the hilltop shows two towers

### Requirement: Bridges are drawn by type
The system SHALL draw a crossing with a bridge style using the structure of that type, while the deck stays where the route asset puts it and no part stands closer than the pier clearance to the rowing path.

#### Scenario: Cable-stayed bridge
- **WHEN** the boat approaches the VOEST-Brücke
- **THEN** a pylon stands at one bank and cables run from it to the deck

#### Scenario: Arch bridge
- **WHEN** the boat approaches the Eisenbahnbrücke
- **THEN** steel arches rise above the deck with hangers down to it

#### Scenario: Suspension bridge without pylons
- **WHEN** the boat approaches the Donautalbrücke
- **THEN** main cables run from the slopes on both banks down towards the middle of the deck, with hangers, and no pylons

#### Scenario: Frame rate
- **WHEN** the landmarks and bridge types are drawn on the tablet
- **THEN** the frame rate stays within the existing budget

### Requirement: Trees stand where they really stand
The system SHALL draw the trees and shrubs from the route asset at their positions, with their heights, crown radii and photo colours, loading the tree data of the chunks near the boat during the ride. Routes without tree data SHALL keep the trees from the forest mask.

#### Scenario: Bank between Linz and Ottensheim
- **WHEN** the boat passes a stretch of bank with trees in the laser scan data
- **THEN** trees of different heights and crown widths line the bank, with colours that match the aerial photo next to them

#### Scenario: Chunks load during the ride
- **WHEN** the boat approaches a chunk whose tree data is not loaded yet
- **THEN** the tree data loads in the background, without stalling the frame loop

### Requirement: Crowns look soft and move in the wind
The system SHALL shade broadleaf crowns as rounded volumes without visible facets, keep conifers pointed, draw shrubs as low irregular clumps, and move crowns slightly in the wind with a phase per tree.

#### Scenario: Close trees
- **WHEN** a tree stands within 50 m of the camera
- **THEN** its crown shows no flat-shaded facets and sways by a few centimetres, out of step with its neighbours

### Requirement: Meadows show detail near the camera
The system SHALL add fine grass and soil variation to green terrain near the camera, fading out with distance, without changing the average colour of the aerial photo.

#### Scenario: Meadow on the bank
- **WHEN** the camera looks at a meadow 30 m away
- **THEN** the meadow shows fine variation instead of a smooth blur, and its colour matches the photo further away

#### Scenario: Frame rate
- **WHEN** the new vegetation is drawn on the tablet
- **THEN** the frame rate stays within the existing budget

### Requirement: Smooth water reflection
The system SHALL draw the water reflection without jagged edges, blurring it with distance, and SHALL draw waves without straight creases.

#### Scenario: Bridge cables
- **WHEN** a cable-stayed bridge is mirrored in the water
- **THEN** its cables appear as soft lines, not as rows of dots

### Requirement: Boat shadow
The system SHALL darken the water where boat, rower and oars block the sun.

#### Scenario: Rowing
- **WHEN** the boat is drawn at any quality level
- **THEN** a soft shadow lies on the water on the side away from the sun and moves with the oars

### Requirement: Reflective glass
The system SHALL let glass facades and windows mirror the sky more strongly at flat viewing angles.

#### Scenario: Passing a glass building
- **WHEN** the boat passes the Lentos
- **THEN** the mirrored sky on its facade changes with the viewing angle

### Requirement: Varied trees
The system SHALL draw broadleaf trees in at least eight shapes with uneven outlines, darker towards the ground.

#### Scenario: Wooded bank
- **WHEN** the boat passes a wooded bank
- **THEN** neighbouring trees differ in outline and colour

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

### Requirement: Ships
The system SHALL let ships travel on the river that never overlap the boat, each other or bridge piers.

#### Scenario: Meeting a ship under a bridge
- **WHEN** a ship passes the boat under a bridge
- **THEN** its hull stays between the boat's oars and the piers

### Requirement: Birds and cyclists
The system SHALL show swans on the water, gulls in the air and cyclists on the cycle paths near the river.

#### Scenario: Route without cycle paths
- **WHEN** the route has no cycle path file
- **THEN** the world loads without cyclists

### Requirement: Terrain level of detail
The system SHALL draw terrain chunks near the camera at the full 10 m resolution and the others at 20 m, without visible cracks between them, and SHALL place trees on the terrain at the full resolution.

#### Scenario: Passing a bank
- **WHEN** the boat passes a bank with a dam
- **THEN** the dam is visible in the terrain near the boat, and no gaps open between chunks of different resolution

### Requirement: Filmic light
The system SHALL use tone mapping that rolls off highlights without crushing dark areas, and in the moods of the day SHALL light the world mainly from the sun, so that slopes, crowns and building walls show their form while the photo colours keep their overall brightness.

#### Scenario: Wooded slope
- **WHEN** the camera looks at a wooded slope by day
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

### Requirement: Aerial perspective
The system SHALL fade distant scenery into a haze that builds up faster for blue than for red light, is warmer towards the sun, and has the colour of the sky at the horizon in every direction.

#### Scenario: Looking along the valley
- **WHEN** hills at different distances are visible
- **THEN** farther hills look bluer and paler than nearer ones, and no edge shows where the terrain meets the sky

### Requirement: Resolution adapts before quality
The system SHALL lower the rendering resolution in steps when the frame rate is too low, SHALL lower the quality level only when the resolution can do no more, and SHALL raise the resolution again when there is room.

#### Scenario: Heavy stretch
- **WHEN** the frame rate falls below 40 fps for a while and recovers later
- **THEN** the picture gets slightly softer and then sharp again, with the same scenery

#### Scenario: Forced quality
- **WHEN** the app is opened with `?quality=high`
- **THEN** resolution and quality level stay fixed

### Requirement: Smooth curved towers
The system SHALL draw towers that are mapped as piles of slices as one smooth surface, and SHALL keep real terraces.

#### Scenario: Passing One Blackfriars
- **WHEN** the boat passes One Blackfriars
- **THEN** its curved glass outline shows no steps

### Requirement: Recognisable key buildings
The system SHALL draw the key buildings with their characteristic outline, proportions and colours: the Shard, St Paul's, the Gherkin, the Mariendom, the Pöstlingberg basilica, the Linzer Schloss and the Brucknerhaus.

#### Scenario: Skyline of Linz
- **WHEN** the Mariendom and the Pöstlingberg are in view
- **THEN** the Mariendom shows a stepped tower with a slender stone spire, and the basilica two black helms on the front facing Linz

### Requirement: Human rower
The system SHALL draw the rower as a human body whose hands stay on the oar handles and whose feet stay in the shoes through the whole stroke, with the legs pushing before the back swings and the arms pull.

#### Scenario: One stroke
- **WHEN** the rower rows a stroke
- **THEN** the knees extend first, the back swings next and the elbows bend last, and no limb stretches or leaves its joint

### Requirement: Recognisable ships
The system SHALL draw the barge, the excursion ship and the motorboat with shaped hulls, windows and deck equipment typical of their kind.

#### Scenario: Meeting the barge
- **WHEN** the barge passes the boat
- **THEN** its raised bow, hatch covers, wheelhouse and stern flag can be told apart

### Requirement: Waves behind hulls follow ship-wave theory

The rowing boat and every ship SHALL draw a wave pattern that fits its length and its speed through the water.

#### Scenario: Rowing boat under way

- **WHEN** the boat moves at rowing speed
- **THEN** feathered waves spread from bow and stern inside a wedge of about 19.5 degrees to each side, with a narrow smooth lane and a few bubbles behind the stern

#### Scenario: Fast motorboat

- **WHEN** a motorboat passes at 8 m/s
- **THEN** its wake looks clearly narrower than that of a slow ship

#### Scenario: Boat at rest

- **WHEN** the boat does not move
- **THEN** it makes no wake

### Requirement: Blades disturb the water

Each stroke SHALL leave a splash at the catch, a puddle with two whirls at the finish and drips during the recovery, all carried by the current, with rings in which long waves run ahead of short ones.

#### Scenario: Finish of a stroke

- **WHEN** the blades leave the water
- **THEN** a smooth puddle with wound-up foam and widening rings stays behind on each side and fades within 6 seconds

### Requirement: Ships leave foam and a turbulent wake

Ships under way SHALL show foam at the bow, white crests where their waves are steep, and churned water behind the stern that turns into a smooth, pale lane.

#### Scenario: Passing cruiser

- **WHEN** a cruiser overtakes the boat
- **THEN** its stern foam breaks up into the pattern of bubbles with distance, while the lane stays calmer than the river around it

### Requirement: Surfaces show their material

Walls, bridges, quays and ships SHALL show the grain and relief of their material while keeping their own colour, and SHALL be drawn in plain colours if the pictures cannot be loaded.

#### Scenario: Under a bridge

- **WHEN** the boat passes under a concrete bridge
- **THEN** girders, cross beams and the grain of the concrete are visible, with moving light from the waves

#### Scenario: Foot of a pier

- **WHEN** a pier or quay wall stands in the water
- **THEN** its foot is dark and greenish up to about half a metre above the water

### Requirement: Buildings have depth and varied rooflines

Buildings near the river SHALL have windows set back with shadows from the sun, and roofs with parapets, housings, chimneys or dormers that stay the same on every visit.

#### Scenario: Colour from the map

- **WHEN** the map data gives a building's colour
- **THEN** its walls keep that colour

### Requirement: Ships look used and inhabited

Ships SHALL show window frames, fenders, a waterline and wear fitting their kind, and the excursion ship SHALL carry passengers.

#### Scenario: Barge passes

- **WHEN** a barge passes the boat
- **THEN** its hull shows rust streaks, tyres hung over the side and corrugated hold walls

### Requirement: Fine parts do not burden distant views

Roof details and railings SHALL be drawn only near the viewer and not in the water's mirror.

#### Scenario: Distant bridge

- **WHEN** a bridge is further away than the range of its fine parts
- **THEN** its railings and girders are not drawn

### Requirement: Bridges carry traffic

Road, railway, tram and foot bridges SHALL carry moving traffic that fits their use, without vehicles overlapping within a lane.

#### Scenario: Road bridge in London

- **WHEN** the boat nears a Thames road bridge
- **THEN** cars and red double-decker buses drive on the left and people walk on the pavements

#### Scenario: Bridge far away

- **WHEN** a bridge is more than 1,400 m away
- **THEN** its traffic is not drawn

### Requirement: The embankment is alive

In a city with quay walls, lamps SHALL stand along the wall and people SHALL walk behind it.

#### Scenario: Along the Thames

- **WHEN** the boat passes the embankment
- **THEN** lamps with globes stand on the wall at even distances

### Requirement: HMS Belfast is recognisable

The ship SHALL show her turrets, bridge, two funnels and two tripod masts at the places given by the map.

#### Scenario: Passing the ship

- **WHEN** the boat passes HMS Belfast
- **THEN** none of the boxes of the map are visible in her place

### Requirement: Still objects throw sun shadows

Terrain, buildings, bridges, quays and trees around the boat SHALL throw shadows on water, ground, walls and each other that fit the direction of the sun, except on surfaces whose photo already shows shadows.

#### Scenario: Passing a bridge

- **WHEN** the boat comes under a bridge
- **THEN** the water below lies in the shadow of the deck, shifted away from the sun

#### Scenario: Ground from the aerial photo

- **WHEN** the ground is drawn from the aerial photo
- **THEN** no second shadow is laid over it

#### Scenario: Device cannot draw the picture

- **WHEN** the device cannot draw into pictures with fractional heights
- **THEN** the world is lit as if in the open, without an error

### Requirement: Less light where less sky is open

Light from the sky SHALL be weaker in alleys, under decks and at the foot of walls than in the open.

#### Scenario: Narrow alley

- **WHEN** two tall houses stand close together
- **THEN** the walls between them get darker towards the ground

### Requirement: Moving objects throw shadows

The boat, the rower and ships near the boat SHALL throw shadows that move with them on medium and high quality.

#### Scenario: Rowing stroke

- **WHEN** the rower pulls the oars
- **THEN** the shadows of arms and oars move along

### Requirement: Shadows do not cause stutter

The picture of shadows SHALL be renewed in stages spread over several frames after the first one.

#### Scenario: Boat has moved on

- **WHEN** the boat has moved 100 m since the last picture
- **THEN** a new one is worked out a stage per frame and shown once complete

### Requirement: Houses by the river have shape

Houses near the river SHALL have cornices, sills or balconies as real shapes where their drawn facade shows them, the same on every visit.

#### Scenario: Block of flats

- **WHEN** a block of flats faces the river within 140 m of the rowing path
- **THEN** balconies stand out from its wall in front of the drawn loggias

### Requirement: Ships fit under the bridges

Bridge decks SHALL have measured or published heights, and no ship SHALL touch a bridge on its way.

#### Scenario: Ship passes a bridge

- **WHEN** a ship passes under any bridge of a route
- **THEN** at least 0.3 m stay free between the ship and every part of the bridge

### Requirement: Traffic does not appear or vanish suddenly

Vehicles on bridges SHALL come from and leave along the real roads or tracks beyond the bridge, and SHALL fade in and out at the ends of their way and at the limit of sight.

#### Scenario: Tram leaves the bridge

- **WHEN** a tram reaches the end of the bridge
- **THEN** it goes on along its tracks into the city and fades away there

#### Scenario: Bend in the road

- **WHEN** a vehicle goes round a bend
- **THEN** it turns evenly without jumping sideways

### Requirement: Streets on both banks

Streets that OpenStreetMap maps near the river SHALL be drawn on both banks, with traffic that fits their rank, direction and the side of the road used in the country.

#### Scenario: Main road and side street

- **WHEN** a main road and a side street lie beside the river
- **THEN** the main road carries dense traffic with lorries and buses, the side street a car now and then

#### Scenario: One-way street

- **WHEN** a street is one-way in OpenStreetMap
- **THEN** all its vehicles go in that direction

### Requirement: The user can move the camera

The user SHALL be able to turn, raise and zoom the camera around the boat by mouse and by touch, and to reset it.

#### Scenario: Drag

- **WHEN** the user drags with the mouse or one finger
- **THEN** the view turns around the boat and stays there while the boat goes on, never below ground or water

#### Scenario: Reset

- **WHEN** the user double-clicks or double-taps
- **THEN** the camera returns to its usual place behind the boat

### Requirement: The usual view is turned towards the city in Sydney

On the Sydney route the usual view SHALL be from slightly aside behind the boat, turned towards the city, in both directions.

#### Scenario: Both directions

- **WHEN** the boat rows from Farm Cove to Darling Harbour, or back
- **THEN** the view is turned 25° to the left, or on the way back 25° to the right, and a reset returns to this view

### Requirement: Choice of weather

The user SHALL be able to choose clear weather, light fog or rain together with every light mood, and the app SHALL remember the choice on the device.

#### Scenario: Choosing rain

- **WHEN** the user chooses rain on the start screen
- **THEN** the world behind it changes at once, and the next visit starts with rain

### Requirement: Light fog

In light fog distant things SHALL fade away within about 1.5 km, while both banks stay visible.

#### Scenario: Looking along the river

- **WHEN** the weather is light fog
- **THEN** buildings beyond 1 km are faint and shadows are soft

### Requirement: Rain

In the rain drops SHALL fall around the camera and leave rings on the water, except under bridges, and open ground SHALL look wet.

#### Scenario: Under a bridge

- **WHEN** the boat lies under a bridge in the rain
- **THEN** no drops fall there and the water below shows no rings

#### Scenario: Fast simulation

- **WHEN** the simulation runs at many times the speed
- **THEN** the rain still falls at its usual pace

### Requirement: Animals on and beside the river

The app SHALL show ducks, cormorants and people with dogs on both routes, and grey herons on the Danube. They SHALL NOT stand or swim in the lanes of the boat or the ships.

#### Scenario: Rowing past

- **WHEN** the boat passes a family of ducks or a cormorant on its perch
- **THEN** they are at least 13 m from the line of the boat

### Requirement: Rare guests

The app SHALL show a beaver at a few places on the Danube and a seal at a few places on the Thames, and let them dive when the boat comes close.

#### Scenario: Beaver ahead

- **WHEN** the boat comes within 9 m of the beaver
- **THEN** it slaps the water and dives

#### Scenario: Ship nearby

- **WHEN** a ship is within 45 m of the guest
- **THEN** the guest stays under water

### Requirement: Detailed vehicles nearby

The app SHALL draw road vehicles near the boat from detailed models and distant ones from simple models of about the same size. A vehicle SHALL NOT vanish when it changes from one to the other.

#### Scenario: Under a road bridge

- **WHEN** the boat is close to a road bridge
- **THEN** cars, vans, buses and lorries on it show panes, lamps, plates and rims in their own colours

### Requirement: Vehicles without holes

The app SHALL draw every pixel of a vehicle that is not fading in or out.

#### Scenario: Bus on a bridge

- **WHEN** a bus crosses a bridge at full strength
- **THEN** no dots of the background show through it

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

### Requirement: Mirror image on tablets
At quality level `medium` and above, the water SHALL mirror banks, trees, bridges and buildings. The system SHALL leave out only what the waves hide: small parts, thin riggers and oar shafts, and low buildings far away.

#### Scenario: Rowing on a tablet
- **WHEN** the app runs at level `medium` beside a wooded bank
- **THEN** the trees show in the water below the bank

#### Scenario: Tall building far away
- **WHEN** a tower stands far away but high above the water at level `medium`
- **THEN** its mirror image stays in the water

### Requirement: Mirror image given up first
When the frame rate stays too low at level `medium`, the system SHALL drop to level `basic`, which has no mirror image but the same trees and detail images, before it drops to `low`.

#### Scenario: Slow tablet
- **WHEN** the frame rate stays below 30 fps for 5 seconds at level `medium` although the resolution can do no more
- **THEN** the app continues at level `basic`, with trees up to 1,100 m

### Requirement: Shaders ready before the first picture
The system SHALL compile the shaders of the world before it shows the first picture, and SHALL wait at most 20 seconds for them.

#### Scenario: Start of a route
- **WHEN** a route has loaded
- **THEN** the shaders of the world and of its mirror image are compiled before the first picture appears

### Requirement: Lighter terrain far away
Beyond 2.3 km the system SHALL draw flat ground with fewer triangles. This SHALL move no vertex of the ground by more than 2.5 m and SHALL open no cracks.

#### Scenario: Mountains in the fjord
- **WHEN** a mountain face lies 5 km away
- **THEN** its ridges and cliffs keep their shape and no gap shows between the parts of the terrain

### Requirement: Streets have an even height course

Streets on the banks and roads beyond the bridges SHALL rise and fall evenly, without the steps and outliers of the measured ground, and vehicles SHALL follow the asphalt.

#### Scenario: Road at the foot of a slope

- **WHEN** the measured ground under a road jumps by some metres from one point to the next
- **THEN** the road keeps an even course, and vehicles on it neither jump nor tilt suddenly

#### Scenario: Streets meet

- **WHEN** a side street joins a main road
- **THEN** both have the same height there

#### Scenario: Ground beside the road

- **WHEN** the course lies below or above the measured ground
- **THEN** the ground is cut away or filled up, so that it neither covers the asphalt nor leaves an open gap below it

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

### Requirement: Sound models

Ships, buildings, bridges and vehicles made in code SHALL have no holes, no parts that hang in the air and no flickering faces from any side and distance from which the rower can see them. Every newly made model MUST be checked before it is published. The check MUST NOT run with the normal tests, the build or the deployment.

#### Scenario: Faulty model

- **WHEN** a new model is checked and has an open side, a loose part or two colours in one plane
- **THEN** the check names the model, the kind of fault and its place

#### Scenario: Build

- **WHEN** the app is tested, built and deployed
- **THEN** no 3D model is checked

### Requirement: Moored ships lie in their places

Each moored ship SHALL lie where the route has it, on water, clear of other ships and of houses.

#### Scenario: Several of a kind

- **WHEN** a route has five moored motorboats
- **THEN** five motorboats lie in five places

### Requirement: Foam fades

Foam of the oars, of the boat and of ships SHALL become paler and thinner over several seconds and MUST NOT vanish at once.

#### Scenario: Stroke

- **WHEN** the blade has left the water
- **THEN** its foam drifts with the water and has faded away after about 14 seconds

### Requirement: Landmarks of Sydney

The app SHALL draw the Sydney Opera House, the Sydney Harbour Bridge and Pyrmont Bridge as models of their own, and SHALL name the sights along the route in both directions.

#### Scenario: Leaving Farm Cove

- **WHEN** the boat leaves Farm Cove
- **THEN** the shells of the Opera House stand in front of the arch of the Harbour Bridge

### Requirement: Museum ships in Darling Harbour

The app SHALL draw HMB Endeavour, HMAS Onslow and HMAS Vampire as models of their own at their berths, in their real size and with the bow to the south-west.

#### Scenario: Entering Darling Harbour

- **WHEN** the boat passes the maritime museum
- **THEN** the masts of the Endeavour, the submarine and the destroyer can be told apart

### Requirement: Towers of Sydney

The app SHALL draw the International Towers, Crown Sydney, Sydney Tower, Chifley Tower and Aurora Place as models of their own in their real height.

#### Scenario: Skyline from Farm Cove

- **WHEN** one looks from Farm Cove over the Royal Botanic Garden
- **THEN** the golden turret of Sydney Tower, the stepped crown of Chifley Tower and the sail of Aurora Place can be told apart

### Requirement: Position of the sun

A route SHALL be able to set the direction of the sun; without it the sun stands as on the other routes.

#### Scenario: Southern hemisphere

- **WHEN** the user rows in Sydney at noon
- **THEN** sky, light, shade and haze have the sun in the north

### Requirement: Ships of the harbour

On the Sydney Harbour route the app SHALL show ferries, catamarans and motorboats under way, and a cruise ship and ferries at the quays. Ships SHALL keep clear of the boat, land, piers and bridges. Ferries SHALL NOT vanish in sight of the boat at Farm Cove.

#### Scenario: Ferry near Farm Cove

- **WHEN** a ferry comes past the Opera House while the boat rows to or from Farm Cove
- **THEN** it turns east and sails on into the open harbour until it is out of sight

#### Scenario: Under the Harbour Bridge

- **WHEN** a ferry passes under the Harbour Bridge
- **THEN** it touches no part of the bridge

#### Scenario: Other routes

- **WHEN** the user rows on another route
- **THEN** no ferry of Sydney appears

### Requirement: Sights look like the real ones
The sights along both routes SHALL have the main shape and the main colours of the real buildings. Where a laser scan
exists, the places and heights of their towers SHALL come from it.

#### Scenario: Church tower in Linz
- **WHEN** a church with a measured tower is drawn
- **THEN** the tower stands at the measured place and its height differs by at most 4 m from the scan

#### Scenario: Church without a tower
- **WHEN** the scan shows no tower at a listed church
- **THEN** no tower is drawn

#### Scenario: Ars Electronica Center
- **WHEN** the viewer looks at the Ars Electronica Center from the river
- **THEN** a glass cube of about 35 m, leaning towards the bridge, stands behind its forecourt and ramps and beside the low hall with stairs on its roof

#### Scenario: Lights of the Ars Electronica Center
- **WHEN** the boat passes the Ars Electronica Center
- **THEN** every pane of its facade glows in a colour of its own, the colours move and change without a jump, and the water mirrors them
- **AND** they stand out more in the evening than at noon

#### Scenario: Sight in London without mapped parts
- **WHEN** a listed sight has no building parts in OpenStreetMap
- **THEN** it is drawn with its listed material, height and roof, not as a generic house

#### Scenario: Roof over wings
- **WHEN** a building with wings or a courtyard has a hipped or mansard roof
- **THEN** the roof follows the wings and leaves the courtyard open

#### Scenario: Known signs
- **WHEN** the viewer passes Shell Mex House or the OXO Tower
- **THEN** the clock and the letters O X O are visible on the tower

### Requirement: Even speed of the camera

While the rower keeps the speed, the camera SHALL move at an even speed, within 0.45 m/s of the true one, whatever the rhythm of the strokes and of the machine's reports. It MUST NOT go backwards or pass the last reported distance.

#### Scenario: Machine that counts only in the drive

- **WHEN** the rower keeps 3.9 m/s at 24 strokes per minute, the machine counts metres only while the blades pull, and 30 s have passed since the start
- **THEN** the camera moves at 3.45 to 4.35 m/s

#### Scenario: Strokes of different length

- **WHEN** the reported stroke rate changes from stroke to stroke between 22 and 26
- **THEN** the camera keeps the same limits

#### Scenario: Start and pause

- **WHEN** the rower starts from rest or goes on after a pause
- **THEN** the boat has gone at least 2.5 m after 3 s

#### Scenario: Any place on the route

- **WHEN** boat or ship moves along the path at a steady speed
- **THEN** each frame takes it about as far as the one before

### Requirement: Realistic world from the route asset
The system SHALL render the terrain from the route heightmap covered with the route's aerial imagery, and a water surface shaped by the route's river area, with distant scenery faded by haze.

#### Scenario: Route loaded
- **WHEN** the Linz to Ottensheim route finishes loading
- **THEN** the view shows the river between its real banks with the surrounding hills of the valley, coloured by the aerial photo

### Requirement: Boat follows rowed distance
The system SHALL place the boat on the river at the route position for the current session distance, facing along the route heading.

#### Scenario: Rower reports progress
- **WHEN** session distance increases from 1000 m to 1010 m
- **THEN** the boat moves 10 m further along the river

### Requirement: Smooth motion between updates
The system SHALL move the boat continuously at display frame rate between rower updates, without visible jumps at each update and without moving backwards.

#### Scenario: Updates arrive about once per second
- **WHEN** distance updates arrive roughly once per second while rowing steadily
- **THEN** the boat glides continuously rather than stepping forward once per second

#### Scenario: Rowing stops
- **WHEN** the reported distance stops increasing
- **THEN** the boat slows to a stop within a few seconds at the last reported position, never overshooting it noticeably

### Requirement: Stroke-synchronised oars
The system SHALL move the boat's oars in time with the strokes that the rower makes, as far as the machine counts them, and otherwise at the current stroke rate. It SHALL hold them still when no strokes are being made.

#### Scenario: Stroke rate available
- **WHEN** the stroke rate is 24 strokes per minute
- **THEN** the oars complete 24 cycles per minute

#### Scenario: Machine that counts strokes
- **WHEN** the rower makes even strokes, their lengths varying by about 5 %, the machine reports its stroke count once a second, and five strokes have passed
- **THEN** the blades in the picture enter the water within 0.2 s of the start of the pull in at least half of the strokes, and within 0.5 s in nine of ten

#### Scenario: Catching up
- **WHEN** the oars in the picture are ahead of the rower or behind
- **THEN** they come into time by moving a little slower or faster, without a jump and without going backwards

#### Scenario: Rower stops
- **WHEN** no new stroke is counted although the next one is long overdue
- **THEN** the oars go to rest, even if the machine still reports a stroke rate

#### Scenario: Machine without a stroke count
- **WHEN** the machine reports a stroke rate but no stroke count
- **THEN** the oars move at that rate, not necessarily in time with the rower

### Requirement: Chase camera
The system SHALL show the boat from a camera behind and above it that follows the route heading smoothly.

#### Scenario: River bend
- **WHEN** the boat passes a bend in the river
- **THEN** the camera turns with the river gradually, without sudden rotation

### Requirement: Usable frame rate on a mid-range Android tablet
The system SHALL keep motion smooth on a mid-range Android tablet in Chrome, targeting at least 30 frames per second during a session.

#### Scenario: Rowing session on the tablet
- **WHEN** a session runs on the target Android tablet
- **THEN** the frame rate stays at or above 30 fps for the whole route

#### Scenario: Frame rate too low
- **WHEN** the frame rate stays below 30 fps for 5 seconds at the current quality level
- **THEN** the app lowers the quality level by one step, until the lowest level is reached

### Requirement: Sharp imagery near the boat
The system SHALL show detail imagery for the terrain around the boat and SHALL load it while rowing, so that the ground within 500 m of the boat is never shown only at base resolution for more than 5 seconds.

#### Scenario: Rowing into a new area
- **WHEN** the boat moves towards terrain that has only the base image loaded
- **THEN** the detail image for that area appears before the boat is within 500 m of it, on a normal home network

#### Scenario: Memory stays bounded
- **WHEN** a session covers the whole route
- **THEN** detail images far behind the boat are released, so the number held at once stays bounded

### Requirement: Buildings in 3D
The system SHALL show the route's buildings as 3D blocks standing on the terrain, with roofs coloured by the aerial photo.

#### Scenario: Passing Linz
- **WHEN** the boat is in the first kilometre of the Linz to Ottensheim route
- **THEN** the buildings of Linz rise above the riverbank, and none float above or sink fully into the terrain

### Requirement: Trees on forested banks
The system SHALL show 3D trees in the route's vegetation areas near the boat, so that forested banks have a tree silhouette when seen from the water.

#### Scenario: Forested bank
- **WHEN** the boat passes a bank marked as vegetation
- **THEN** trees of varying size stand on that bank within at least 400 m of the boat at the lowest quality level

### Requirement: Bridges and weirs in 3D
The system SHALL show each river crossing in the route asset as a 3D structure spanning the water.

#### Scenario: Start of the route
- **WHEN** a session starts at 0 m on the Linz to Ottensheim route
- **THEN** the Nibelungenbruecke spans the river at the boat's position

### Requirement: Living water surface
The system SHALL render the water with moving waves, sun glints and a colour close to the real river, and SHALL show reflections of sky and banks at the highest quality level.

#### Scenario: Calm rowing
- **WHEN** the boat is on the river at any quality level
- **THEN** the water surface visibly moves and catches light from the sun

#### Scenario: Highest quality
- **WHEN** the quality level is high
- **THEN** the banks, buildings and sky are mirrored in the water, distorted by the waves

### Requirement: Boat and oars disturb the water
The system SHALL show a V-shaped wake behind the moving boat that grows with its speed through the water. On each stroke it SHALL show a small splash where each blade enters the water and, where it leaves, a puddle: two swirls at the blade ends with irregular ripples spreading from them. Splashes, puddles and ripples SHALL drift with the water while the boat moves on.

#### Scenario: Rowing steadily
- **WHEN** the boat moves at rowing speed
- **THEN** a V-shaped wake trails behind it, and each stroke leaves a pair of puddles on both sides that fall behind the boat, drift downstream and fade within seconds

#### Scenario: Shape of a puddle
- **WHEN** a puddle has just formed after a stroke
- **THEN** it shows two swirls side by side across the boat's direction of travel, and its ripples are not perfect circles

#### Scenario: Boat at rest
- **WHEN** the boat stops and the oars rest
- **THEN** no new wake or ripples form and the existing ones fade out

### Requirement: River current moves the water
The system SHALL let the water surface, ripples and puddles drift downstream along the river at a constant current. The boat's progress along the route SHALL keep following the rower's distance.

#### Scenario: Watching the water at rest
- **WHEN** the boat rests on the river
- **THEN** the small waves and any remaining puddles drift downstream, towards Linz, at about walking pace

#### Scenario: Rowing against the current
- **WHEN** the rower covers 500 m on the machine
- **THEN** the boat advances 500 m along the route, whatever the current

### Requirement: Blades hold in the water during the drive
The system SHALL move the oars during the drive so that each blade stays almost in place in the water, slipping back only a little while the boat moves past it, instead of moving forward with the boat.

#### Scenario: Drive at rowing speed
- **WHEN** the boat moves at rowing speed and the blades are in the water
- **THEN** each blade moves less than 0.6 m relative to the water from catch to finish, and that movement is towards the stern

### Requirement: Sky with sun and haze
The system SHALL render a sky with a visible sun position, light the scene from that sun, and fade distant scenery towards the horizon colour of the sky.

#### Scenario: Looking along the valley
- **WHEN** distant hills are visible
- **THEN** they fade into a haze that matches the sky colour at the horizon

### Requirement: Selectable quality level
The system SHALL support the quality levels low, medium and high, SHALL choose one automatically by default, and SHALL use the level given in the `quality` URL parameter when present, without lowering it automatically.

#### Scenario: Forced quality
- **WHEN** the app is opened with `?quality=low`
- **THEN** it renders at the low level for the whole session, regardless of frame rate

### Requirement: Measures of the modelled sights of Linz
The Linzer Schloss, the Lentos, the Brucknerhaus, the Neues Rathaus and Schloss Ottensheim SHALL stand on their mapped outlines, with the heights of their main parts taken from the laser scan.

#### Scenario: Height of a main part
- **WHEN** the top of a roof, terrace or tower of one of these sights is compared with the laser scan
- **THEN** it differs by at most 2 m

### Requirement: Linzer Schloss
The Linzer Schloss SHALL appear as a castle on its rock: a high plastered block under one hipped roof without towers, with the sloping foot of its corner and the wall of the terrace below it towards the Danube. Sides that cannot be seen from the river MAY be plain.

#### Scenario: Seen from the river
- **WHEN** the boat passes the castle in either direction
- **THEN** long plastered fronts with rows of single windows, the hipped roof, the stone corner, the gate towards the town and the walls on the slope can be told apart

#### Scenario: New south wing
- **WHEN** a part of the south wing shows from the river
- **THEN** it appears as a modern building of metal and glass, different from the old wings

### Requirement: Lentos
The Lentos SHALL appear as a long, level block behind a shell of glass panes that mirrors the sky, with an open passage under its middle through which one sees the town.

#### Scenario: By day
- **WHEN** the boat passes the Lentos at noon
- **THEN** single panes and the repeated name of the museum can be made out nearby, and the glass mirrors the sky

#### Scenario: In the evening
- **WHEN** the light mood is "Abend"
- **THEN** the shell glows from within, evenly and without moving, and the water mirrors it

### Requirement: Brucknerhaus
The Brucknerhaus SHALL appear with a curved two-storey foyer of glass towards the Danube, divided by supports under a projecting roof edge, and with the closed hall rising behind it.

#### Scenario: Seen from the river
- **WHEN** the boat passes the Brucknerhaus
- **THEN** the glass front follows one smooth curve, the foyer shows depth behind the glass, and the hall stands out from it in shape and material

### Requirement: Neues Rathaus
The Neues Rathaus SHALL appear as stepped terraces around a courtyard, with bands of concrete, bands of windows between them, and plants on the terraces.

#### Scenario: Seen from the river
- **WHEN** the boat approaches the Nibelungenbrücke
- **THEN** the steps can be counted, and green shows along their edges

### Requirement: Schloss Ottensheim
Schloss Ottensheim SHALL appear with its towers, its long wing and the walls of its terraces above the houses of the bank.

#### Scenario: Seen near the finish
- **WHEN** the boat passes the castle
- **THEN** towers, wing and terrace walls can be told apart by shape and material

### Requirement: Quadrill
The Quadrill at the Tabakfabrik SHALL appear as a slim tower on its mapped outline, 109 m high, whose facade is a pattern of overlapping, mirroring panes, moved from row to row, with bronze strips between them.

#### Scenario: Seen from the river
- **WHEN** the boat comes past the Tabakfabrik
- **THEN** the tower stands out above the town with its real outline, its height differs by at most 2 m from the published one, and storeys and pattern of the facade can be made out

### Requirement: Cable ferry at Ottensheim
On the Linz route a car ferry SHALL cross the Danube between its landings at Ottensheim and Wilhering, held by a cable above the river, and SHALL lie at a landing between two crossings.

#### Scenario: Boat comes to the ferry
- **WHEN** the boat comes near the ferry, rowed in either direction and at any speed a rowing machine reaches
- **THEN** the ferry crosses in front of the boat while it is in sight

#### Scenario: Simulation at high speed
- **WHEN** the simulation runs at up to 100 times the usual speed
- **THEN** the ferry still never touches the boat, even if it then stays at its landing

### Requirement: Ferry keeps clear
The ferry SHALL never come closer than 25 m to the boat, and other ships SHALL NOT pass through the ferry or its cable.

#### Scenario: Boat stops in the way of the ferry
- **WHEN** the boat stands still on the line of the ferry
- **THEN** the ferry waits at its landing until the way is free

#### Scenario: Another ship
- **WHEN** a barge or an excursion ship is near the line of the ferry
- **THEN** the ferry waits, and the ship passes under the cable

### Requirement: Modelled sights do not slow the ride
The six models, the ferry and the light of the bridge SHALL NOT raise the drawing time of a frame on the Linz route noticeably, and fine parts SHALL be drawn only near the boat.

#### Scenario: Linz river front
- **WHEN** drawing times before and after are measured by turns at the same places between 500 m and 2,300 m, at medium quality
- **THEN** the average is at most 5 % higher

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
