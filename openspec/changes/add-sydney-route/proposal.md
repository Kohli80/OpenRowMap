# Route through Sydney Harbour

## Why

A fourth route takes the user to a harbour with two of the best known buildings of the world: Farm Cove, Sydney Opera House, Harbour Bridge, Walsh Bay, Barangaroo, Darling Harbour.

## What Changes

- New route `sydney-harbour`, 4.4 km, in both directions.
- The city build of London learns what a harbour needs: a given course, a given area, piers with buildings on them, roofs on posts, heights from the Australian laser scan.
- Own models: Sydney Opera House, Harbour Bridge, Pyrmont Bridge, ferries, the museum ships HMB Endeavour, HMAS Onslow and HMAS Vampire, the International Towers, Crown Sydney, Sydney Tower, Chifley Tower and Aurora Place.
- The sun stands in the north. Cars drive on the left without the buses and cabs of London.
- Ferries, catamarans and motorboats under way; a cruise ship and two ferries at Circular Quay.
- The menus name the city or country of every route.
- The drawing of the course in the menus and while rowing is limited in height, because this course is higher than wide and would cover the picture.

## Capabilities

### Modified Capabilities

- `route-data`: the new route and its data.
- `world-rendering`: the models, the position of the sun, traffic and ships of the harbour.

## Impact

- New: `src/world/operaHouse.ts`, `src/world/sydneyBridges.ts`, `src/world/sydneyFerry.ts`, `tools/build-route/lib/australianHeights.ts`, `public/routes/sydney-harbour/`.
- Changed: city build, route format, traffic, sun, sky, haze and shade, bridge traffic, names of sights, sources page. The files of the other routes stay as they are.
