# Correct the sights in shape and colour

## Why

A check of 56 sights on both routes against photographs and the laser scan showed many wrong ones. In Linz, church
towers had guessed heights and places (a low modern church got a tower of 60 m), all onion domes were too fat and too
green, the Ars Electronica Center filled its whole outline of 200 m with glass, and the Neues Rathaus had no courtyard.
In London, sights without mapped parts were drawn as generic houses: Royal Festival Hall orange, the Savoy brick with
bands of windows, Custom House an office block.

## What Changes

- Towers in Linz, Urfahr, Puchenau, Wilhering and Ottensheim stand where the laser scan shows them, with its heights;
  new tops (slim onion, helm, flat, battlement) and round shafts.
- Ars Electronica Center as a cube with a rising deck, Neues Rathaus around its courtyard, Tabakfabrik with bands of
  turquoise windows, both castles, abbey and bridgehead buildings in their real colours.
- London sights get their materials and heights, hipped roofs over wings and courtyards, and the parts that are not
  mapped: turrets, domes, chimneys, a glass front, a barrel roof, the clock of Shell Mex House, the letters O X O.
- Two new wall patterns: stone fronts with an arcade, and concrete terraces.
- `build.ts --buildings` rebuilds only buildings and landmarks, in a minute instead of twelve.

## Impact

- Affected specs: world-rendering
- Affected code: `src/world/landmarks.ts`, `wingRoof.ts`, `parts.ts`, `facade.ts`, `signs.ts`, `src/route/routeFormat.ts`,
  `tools/build-route/`, both hand lists and the built routes
- Sizes of the added London pieces are read off photographs, not surveyed.
