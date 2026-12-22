# Tasks

## 1. Building data in the route build

- [x] 1.1 Building record with kind, storey count, roof shape, roof height and wall colour; encode/decode and route format version 3, version 2 rejected (D1). Verify: unit tests round-trip the new record and `parseRoute` rejects a version 2 meta with a message naming the version.
- [x] 1.2 Kind mapping, storey count, `building:colour` parsing with the colour-name table and the palettes by kind (D6). Verify: unit tests cover `#rgb`, `#rrggbb`, a colour name, an unknown value, softened saturated colours, the same palette colour for the same OSM id, and the storey count from `height=15`.
- [x] 1.3 Roof decision: explicit `roof:shape` mapping, minimum-area bounding rectangle, the implicit pitched-roof rule, gabled vs hipped and roof height with the 2.5 m wall minimum (D2). Verify: unit tests for a tagged hipped roof, a 120 m² rectangular house (gabled, height from width), an L-shaped house under 80 % fill (flat), a 500 m² building (flat) and a five-storey block (flat).
- [x] 1.4 Wire the new attributes into the route build and rebuild the Linz–Ottensheim asset; add build checks for the share of pitched roofs and the size budget. Verify: `npm run build:route` passes all checks; the log reports how many buildings got gabled, hipped and flat roofs and how many had a tagged colour; total size stays within 60 MB.

## 2. Roofs at runtime

- [x] 2.1 Gabled and hipped roof geometry over the widened bounding rectangle, gable walls in the wall material, correct slope normals, uv/uv1 for the orthophoto; walls end at the eave height (D3). Verify: unit tests check that roof faces face upwards and outwards, the ridge lies at the building top along the long side, a hipped ridge is shorter than the rectangle, and no roof point over the footprint lies below the eave (only the overhang dips below it).
- [x] 2.2 Check the roofs in the browser. Verify: screenshots near Puchenau and Ottensheim (`?at=…&debug=1`) show pitched roofs carrying the photo on houses and flat roofs on large buildings, with no roof floating above or cut by its walls.

## 3. Façades, shading and colours

- [x] 3.1 Wall attributes (position along the wall, height above ground, storey height, kind, seed, wall length, concave start/end corners) and the wall material with windows, ground floor, distance fade, base and inner-corner shading and wall colours (D4, D5, D6). Verify: unit tests check the concave-corner flags on an L-shaped outline and the attribute values on a simple box; tsc passes.
- [x] 3.2 Check the façades in the browser. Verify:
  - screenshots in Linz and Urfahr show window rows matching storeys, a distinct ground floor, darker wall bases and inside corners, and varied wall colours;
  - industrial buildings show no regular window rows;
  - a moving `?sim=1` view shows no flickering windows in the distance.
- [x] 3.3 Frame rate. Verify: with a 4× CPU throttle at high quality, the fps with the new buildings stays within 10 % of the value before (same view, two runs each); the result is noted in design.md.
- [x] 3.4 Document building appearance (roof rule, colours, windows) in the Readme. Verify: the Readme section describes the tags used and the fallback rules as implemented.

## 4. Integration

- [x] 4.1 Final run. Verify: `npx tsc --noEmit`, `npx vitest run`, `npm run build` and `openspec validate add-realistic-buildings --strict` succeed, and the rebuilt asset is committed with the app.
- [ ] 4.2 Ride on the tablet. Verify: the frame rate stays at or above 30 fps with automatic quality, and the level it settles on is noted. (Needs the tablet.)

## Workflow follow-up

- Archive `add-danube-rowing-mvp` and `add-realistic-world` before this change, since its spec deltas add to capabilities they introduce.
