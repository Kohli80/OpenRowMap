# Route through the Geirangerfjord

## Why

Both routes so far follow rivers through towns. A third one through the Geirangerfjord offers mountains, waterfalls and cruise ships, in the same detail.

## What Changes

- New route `geirangerfjord`, 19.7 km: from the Sunnylvsfjord just outside the mouth of the Geirangerfjord to Geiranger.
- Its own build from open data: terrain and heights of trees and houses from the Norwegian mapping authority, ground colours from a satellite picture, streams, houses and roads from OpenStreetMap.
- Waterfalls that run down the walls with spray at the foot, among them the Seven Sisters, the Suitor and the Bridal Veil.
- Rock walls with slabs, seep streaks and green ledges, seaweed at the waterline, shadows of whole mountains, clearer air.
- Ships of the fjord: cruise ship, coastal ship, car ferry, sightseeing catamaran and rigid inflatable boat under way; two cruise ships, a ferry and small boats lying still at Geiranger.
- Sights: church, hotels, floating pier with its blue pontoons, quays, viewpoint on the Eagle Road, the farms Skageflå, Knivsflå, Blomberg and Matvika.
- Seals and sea eagles; no swans, buoys or beavers. The fjord has no current.

The open sea lies about 100 km away at Ålesund; the route leaves that part out.

## Capabilities

### Modified Capabilities

- `route-data`: the new route and its data.
- `world-rendering`: waterfalls, rock walls, mountain shadows, ships that lie still.

## Impact

- New: `tools/build-route/build-fjord.ts` with its libraries, `src/world/falls.ts`, `src/world/fjordShips.ts`, `public/routes/geirangerfjord/`.
- Changed: route format (falls, ships at rest, rocky banks), terrain, ground shader, shade, haze, water, traffic, animals, birds.
