# Design

## Context

The world renderer already has the usual savings: merged meshes, tiles, terrain levels of detail, sky drawn last. The next gains are in light, in reacting to a slow device, and in the buildings people recognise.

## Goals / Non-Goals

**Goals:** visible depth over the valley, a steady frame rate on the tablet, key buildings that match photographs in outline, proportions and colour.

**Non-Goals:** photographic textures, interiors, real-time shadows, KTX2 textures.

## Decisions

### H1: Haze per colour channel
Extinction grows with 0.85 : 1 : 1.4 for red, green and blue, and the haze takes 45 % of the warm sun haze towards the sun (after Quilez, *Better Fog*). It uses the distance to the eye instead of the view depth, so it does not change when the camera turns. The ratios are chosen by eye; pure Rayleigh scattering would be about 1 : 1.8 : 4, too blue for a valley. `sky.ts` uses the same function, so no edge shows at the horizon.

### H2: Waves too small to draw
Short waves fade with distance. Their slope variance goes into the mean Fresnel reflectance of Bruneton, Neyret and Holzschuch (2010), eq. 26: R + (1 − R)(1 − cos θ)^(5 exp(−2.69 σ)) / (1 + 22.7 σ^1.5). With σ = 0 this is Schlick's formula, so near water is unchanged.

### H3: Resolution before quality
Steps of 100, 90, 80 and 70 % of the level's pixel ratio, one per second below 45 fps. It goes up again after 10 s close to the best frame rate seen; each failed try doubles the wait, up to 160 s. If 70 % gains less than a tenth, pixels are not the limit: the resolution returns to 100 %. Only when it is exhausted does the quality level drop as before. `?quality=` turns both off.

Rejected: drawing the reflection only every other frame. It halves the mean cost, but long and short frames alternate, which is seen as judder.

### H4: Slices to skins
OSM maps curved towers as piles of slices with their real outlines. At least four slices with matching outlines, whose points move by less than 0.9 of the slice height, are joined through the middles of the slices. Wider steps are real terraces and stay. Turns below 38° are shaded round.

### H5: Pattern coordinates
Facade patterns take their place from a vertex attribute (metres along the wall, height) instead of the world position, so they run around curved walls.

### H6: Mariendom and Pöstlingberg basilica
Modelled after the photographs and descriptions in the German Wikipedia articles, viewed for reference only; nothing of them is in the app.
- **Mariendom:** tower 134.7 m (survey of 2018: 134.69 m), 60 m across the transept, stone spire from about half the height, slate roofs, ridge turret, flying buttresses. Length and transept position come from the mapped outline. Eaves (22 m) and ridge (35 m) are read off a photograph.
- **Pöstlingberg:** the double-tower front faces east to Linz, white and pale rose, with black helms. The tower height of 48 m is estimated from a photograph and the mapped width of the front.

### H7: Roofs over wings
The roof height grows with the distance to the nearest edge of the outline, so every wing gets its own ridge, also around courtyards. The mesh is refined over its longest edges (Rivara) only where a ridge or valley bends it, which always ends and leaves no gaps. Splitting any bent edge instead ran without end on the real outlines.

### H8: The Gherkin
OSM has round slices under a 110 m high glass dome. This shape, found by its proportions, is drawn as the lattice of the real frame: 18 diagonals each way that turn 5° per floor, six dark light wells between them, a dark collar and a clear cap (after a photograph in the English Wikipedia; it names the six shafts and the triangulated frame, the number of diagonals and the turn per floor are from memory). Other glass domes are now glass as well, without the ribs of a lead roof.

### H9: Cost of the additions
Measured on the development PC (Chrome, 2560 × 1440, quality high, resolution fixed, median of 9 alternating runs, old build against new build):

| Place | Old | New | Change |
|---|---|---|---|
| Linz 1500 m | 21.0 ms | 22.4 ms | +6.5 % |
| Linz 5000 m | 20.8 ms | 21.2 ms | +2.3 % |
| London 1500 m | 22.7 ms | 23.3 ms | +2.9 % |

The first version cost up to 9 % more. Three changes brought that down: landmarks merged per 1500 m tile instead of for the whole route, clocks and louvres of the common church towers only within about 1500 m, and cheaper shaders (sun tint per vertex, haze colours converted on the CPU, no `exp` in the Fresnel term). Single runs vary by about 5 %. At a fixed resolution the new build is therefore not faster; on a slow device H3 has to make up for it.

## Risks / Trade-offs

- **Estimates:** heights marked above as estimated may be some metres off.
- **Slices:** a tower whose slices change their number of points keeps a small step there (20 Fenchurch Street, side fins).

## Open Questions

None.
