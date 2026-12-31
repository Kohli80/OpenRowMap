# Design

## Context

See proposal.md for the motivation. What shapes the approach:

- `setMood` in `world.ts` already changes colours, haze and light at runtime; shaders hold the colours as live uniforms.
- The facade shader (`facade.ts`) knows every pane by a fixed random number, together with curtains, blinds and the kind of house. It fades from single panes to an average (`vis`) with distance.
- `bridgeLight.ts` lights one bridge: steel that glows by itself and lamps as points. Its switch is `eveningLight`, which is really the light of the Lentos in `arsElectronica.ts`.
- `conditions` mixes fog and rain with fixed light greys. At night that would give a bright sky.
- The ground is an aerial photograph with the shadows of the midday sun in it.
- A mirror image of the scene exists only at medium and high; low and basic mirror the colour of the sky alone.
- The sky is painted last, over everything transparent. Lights therefore have to be solid, with cut-out edges (learnt from the bridge lamps).

## Goals / Non-Goals

**Goals:**

- Each group of tasks can be published by itself, and the picture is complete after each.
- One place decides which light is on in which mood.

**Non-Goals:**

- Correct light physics: no lamp lights its surroundings beyond what D5 describes.
- A change of the other moods.

## Decisions

### D1: Blue hour, not a black night
The sky stays deep blue, about 20 minutes after sunset. All lights already shine at full strength, while banks, trees and rower can still be seen. A black night would hide the rower and most of the world built so far, and the shadows in the aerial photograph would look wrong next to a moon elsewhere in the sky. On the fjord, with hardly any lamps, a black night would leave almost nothing to see. How dark it is lies in the figures of one mood; making it darker later is a change of these figures, not of the approach.

### D2: "Nacht" is a mood of its own beside "Abend"
Alternative: turn "Abend" into the night. Rejected, because the low warm sun is liked and the lights of "Abend" have just been built. What shines at "Abend" stays as it is there and also shines at night.

### D2a: Linz first
The night is offered only on routes named in one list (`NIGHT_ROUTES`), at first Linz – Ottensheim. On other routes the choice has three entries as before, and a night chosen in Linz shows there as "Abend"; the stored choice is kept, so the night is back with the next ride in Linz. Lights in shared materials (house windows, streets) work on every route, but their looks are only checked in Linz. Another route joins the list once its bridges and sights have their light.

### D3: One module for lights that depend on the mood
A new `src/world/nightLight.ts` holds the live values `eveningLight` (evening and night) and `nightLight` (night only) and is set by `setMood`. The materials take both by reference, as they do today. `arsElectronica.ts` no longer owns the switch. The Eisenbahnbrücke takes `nightLight`: it was lit at "Abend" until now and is to shine at night only. With `nightLight` at 0 each shader skips its night part, so the other moods look the same to the pixel and cost the same.

### D4: Surfaces glow by themselves, no light sources
Real light sources cost time for every pixel of every material, dozens of them far too much for a tablet. Lit windows, steel and walls are instead added after the lighting, as with the Eisenbahnbrücke.

- **Windows:** the number of the pane decides whether it is lit; the share depends on the kind of house (homes about 35 %, offices about 25 % in whole groups, ground floors with shops more). Curtains and blinds dim the light. The average for far away uses the same shares, so there is no step at the border.
- **Floodlight:** an attribute or a formula of the height gives the strength, brightest near the floodlights.

### D5: Lamps as points, their light on the ground in the asphalt
All lamps of a route (bridges, streets, landings) lie in one or a few sets of points, cut into stretches so that far ones are left out. They keep a least size in pixels and grow fainter with haze. The street's material brightens the asphalt around each lamp from the distance along the street, without any extra geometry. Grass and pavement beside it stay dark.

### D6: The ground
The aerial photograph is darkened, turned towards blue and given less contrast, so that the midday shadows in it recede. No sun means no shadows drawn by the app either: the night counts as overcast for `shade.ts`. Whether the photograph passes as a landscape at dusk is the greatest risk, so it is the first thing to be looked at, with trial pictures of the route in Linz, before anything else is built.

### D7: Weather mixes towards dark greys at night
`conditions` takes the target colours for fog and rain from the mood instead of fixed values. The three moods of the day get today's values.

### D8: Light on the water
At medium and high the mirror image already holds the lights. Its small resolution loses points, so lamps are drawn larger there. The waves smear the picture upwards and downwards as now, more strongly at night. Low and basic have no mirror image by day; at night they get a small one (0.3 of the picture, drawn in every other frame, low houses far away left out). Painted streaks below the lamps were tried first and rejected: they looked like blobs, and lit walls such as the Ars Electronica Center were not mirrored at all.

### D9: Which bridge and which sight is lit how
A parameter `light` in the hand lists, as with the Eisenbahnbrücke, now with a kind and a colour. The kinds come from photographs of each bridge, with their sources noted beside them. Bridges without an entry get lamps if they carry a road or a path, and none if they carry only trains. Sides that cannot be seen from the river get no light, as everywhere in the world.

The style of the bridge gives the kind of light, so the parameter stays a mere `light: 1`:

| Bridge | Light | Photograph (Wikimedia Commons, looked at only) |
|---|---|---|
| Eisenbahnbrücke | arches white from below, 84 lamps | from the change model-linz-landmarks |
| Nibelungenbrücke | side girders white, panel by panel between the ribs (at times blue), pier heads warm, double-armed warm lamps, white lamps on the railing | "Nibelungenbruecke, Linz (P1130926).jpg", "Nibelungenbrücke in Linz bei Nacht.jpg", "The Danube river at night (8427467516).jpg" |
| VOEST-Brücke with bypass | masts and cables softly warm white, a white line along the deck, orange street lamps | "Linz Voest Brücke von der neuen Eisenbahnbrücke-5927.jpg" |
| Donautalbrücke, paths and small bridges | no photograph at night found: lamps by the rule | |
| Kraftwerk Ottensheim-Wilhering | no photograph at night found: lamps on the gate houses | |

The sights with floodlight (`light: 1` in the hand list), warm white, brightest at the foot:

| Sight | Shown by |
|---|---|
| Linzer Schloss, Brückenkopfgebäude West and Ost, Stadtpfarrkirche, Alter Dom | the photographs of the Nibelungenbrücke above, which show the old town behind it (Wikimedia Commons) |
| Pöstlingbergkirche, Schloss Ottensheim | no photograph at night found in Wikimedia Commons or by web search; lit as an assumption, because they are the landmarks of their stretch |
| Mariendom | dark in "The Danube river at night (8427467516).jpg", so not lit |
| Stift Wilhering | nothing found, so not lit |

### D10: Ships and vehicles
Window areas and lamps of the models get an attribute that says how strongly they shine at night. The models themselves stay as they are, so they need no new check unless a lamp is added as a new part.

## Risks / Trade-offs

- [The aerial photograph looks like a darkened day] → trial pictures first (task 1.1); if it fails, stop and revise D6.
- [Thousands of small lights flicker in the distance] → least size for points, averages for windows; check moving pictures, not only still ones.
- [Bright windows look like stickers] → strength below white, different tones, a little of the pane's reflection stays.
- [The night costs time on the tablet] → no light sources, everything behind one switch; measured before the last group is finished.
- [White text of the display over bright windows] → check at the brightest places of Linz.
- [Measuring frame times on the developer's laptop varied by several percent] → old and new open side by side in one browser, by turns, with many turns.

## Measured

Time of the graphics card per frame, medium, 1920 × 1200, two pages in the same browser by turns, on a laptop. Midday against the version before the night mode (which already includes the smaller mirror image): +1.2, +2.4, +0.3 and 0.0 % at 600, 1650, 4000 and 9000 m, on average 1 %. Night against midday: -2.6, +2.5 and +0.8 % at 600, 1650 and 9000 m, on average 0.2 %.

## Migration Plan

Each group is published by itself. A stored choice of the light mood stays valid. To go back, take the entry "Nacht" out of the choice; an unknown stored mood already falls back to "Mittag".
