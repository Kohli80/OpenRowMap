# Proposal

## Why

The world is geographically right but still shows rendering flaws and feels empty:
- **Water:** the reflection has jagged edges and breaks thin bridge cables into dots, and fine straight creases run through the foreground. The boat casts no shadow.
- **Sky:** the clouds look like flat, smeared patches, and the water mirrors them.
- **Glass and trees:** glass facades look tiled instead of reflective, and the crowns are all round and alike.
- **Mood and life:** it is always midday, and nothing moves on the river except the boat.

## What Changes

- **Reflection:** multisampled, with blur that grows with distance.
- **Waves:** noise without creases at the cell borders.
- **Boat shadow:** hull, rower and oars darken the water on the side away from the sun.
- **Clouds:** more detail, soft edges and a shaded side.
- **Glass:** windows and glass facades mirror the sky depending on the viewing angle.
- **Trees:** more crown shapes with uneven outlines, darker undersides and more colour variation.
- **Light moods:** midday (default), morning with mist over the water, and evening. The sun direction stays, because the shadows in the orthophoto fit only that one.
- **Life:** ships that keep clear of the boat and the bridge piers, swans, gulls, and cyclists on the real cycle paths from OSM.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `world-rendering`: reflection, boat shadow, clouds, glass, trees, light moods, ships, birds and cyclists.
- `route-data`: cycle paths near the river.
- `rowing-hud`: choice of the light mood on the start screen.

## Impact

- **App:** `src/world/` (new `atmosphere.ts`, `traffic.ts`, `birds.ts`, `cyclists.ts`), start screen, `?light=`.
- **Build:** new `lib/cyclePaths.ts`; new optional asset file `paths.json`. The format version stays 5.
- **Performance:** no extra render pass. Frame rate is compared with the previous build at the same places; the tablet still has to be checked.
