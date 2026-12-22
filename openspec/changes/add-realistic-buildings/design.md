# Design

## Context

- **Build:** the route build reads OSM buildings, derives a height (`height` tag, else levels × 3 m + 1 m, else by type) and places each on the terrain: base 1 m below the lowest ground point under the outline, top = highest point + height.
- **Storage:** `buildings.bin` is a Float32 stream of base, top and rings; it holds 12,748 buildings in 0.9 MB.
- **Runtime:** `src/world/buildings.ts` merges walls (MeshLambert with vertex colours from a fixed plaster palette) and flat earcut roofs (chunk terrain material, so roofs show the orthophoto) per terrain chunk.
- **Constraints:**
  - The tablet budget of the realistic-world change applies: 30 fps with automatic quality, no new render pass.
  - Startup and total asset size budgets of 10 MB and 60 MB apply.
  - Main specs for `world-rendering` and `route-data` do not exist yet, so the spec deltas only add requirements.

## Goals / Non-Goals

**Goals:**
- Recognisable houses, flats and industrial buildings from the chase camera, using only OSM tags and the orthophoto that are already used.
- Appearance decided at build time, geometry and shading at runtime, so the asset stays small.

**Non-Goals:**
- Façade or roof textures from photos, and hand-made landmark models.
- Roof shapes other than flat, gabled and hipped (no mansard, skillion or dome): those buildings get the nearest of the three.
- Roof overhangs that follow irregular outlines exactly, dormers and chimneys.
- Real shadows from the sun, which would need a shadow-map pass.
- Lit windows at night.

## Decisions

### D1. Building record and format version 3
- **Record:** each building gets five extra floats before its rings:
  - kind code (residential, house, commercial, industrial, small, religious, other);
  - storey count (whole number, at least 1);
  - roof shape code (0 flat, 1 gabled, 2 hipped);
  - roof height in metres;
  - wall colour as a packed 24-bit RGB integer, which a Float32 holds exactly.
- **Size:** this adds about 0.25 MB.
- **Version:** `ROUTE_FORMAT_VERSION` becomes 3 and version 2 is rejected, like version 1 before.
- **Alternative:** a separate `buildings-attr.bin` next to an unchanged `buildings.bin`. Rejected: two files that must stay in step, for no gain, since the asset is rebuilt anyway.

### D2. Roof decision at build time
- **Explicit tags:**
  - `roof:shape` gabled or hipped is used as tagged;
  - pyramidal, half-hipped and gambrel become hipped or gabled;
  - flat, skillion, dome, onion and others become flat.
- **Implicit pitched roof:** otherwise a pitched roof is chosen only when all of these hold:
  - the kind is house or small residential (house, detached, semidetached_house, terrace, bungalow, farm, barn, `yes` with at most 3 levels);
  - the footprint is at most 400 m²;
  - it has at most 4 storeys;
  - the outline fills at least 80 % of its minimum-area bounding rectangle.
- **Gabled or hipped:** gabled when the rectangle is at least 1.6 times as long as wide, else hipped.
- **Roof height:**
  - from `roof:height`, else `roof:levels` × 2.5 m;
  - else from the half width of the rectangle at a 38° pitch, clamped to 1.5–6 m.
- **Wall height:** the total height stays the building height, so walls end at top − roof height. The wall is kept at least 2.5 m tall; where it would be lower, the roof height is reduced.
- **Why at build time:** the build has the tags and the outline in metres, and the runtime should not repeat the bounding-rectangle search for 12,000 buildings.
- **Alternative:** a straight skeleton over the real outline. Rejected: complex and slow for a small visual gain at this distance. The 80 % fill rule keeps the rectangle close to the outline.

### D3. Roof geometry at runtime
- **Rectangle:** the minimum-area bounding rectangle is recomputed from the outer ring (rotating calipers over the convex hull, cheap per building) and widened by 0.3 m on each side as an eave overhang.
- **Gabled:** two sloping quads, with the ridge along the long axis at top height, plus two triangular gable walls in the wall material.
- **Hipped:** two trapezoids and two triangles, with the ridge shortened by the half width at each end.
- **Walls:** they keep following the real outline up to the eave height.
- **Material:** roof faces use the chunk terrain material with uv/uv1 from their x/z like flat roofs today, so the photo of the real roof lands on them. Slope normals are set correctly so the sun shades the two sides differently.

### D4. Façade shader
- **Material:** walls get a custom material instead of MeshLambert, built with `onBeforeCompile` on MeshLambertMaterial so lighting and fog stay as they are.
- **Per-vertex attributes:**
  - `wallUV`: distance along the outline in metres, and height above the building's ground (base + 1 m);
  - `facade`: storey height, kind code, per-building seed, wall height up to the eave;
  - `corner`: shading values, see D5.
- **Fragment shader:**
  - storey index = floor(height / storey height);
  - a window cell every 2.6–3.6 m along the wall (seeded per building), window 45–60 % of the cell width and 45–55 % of the storey height;
  - the ground floor uses wider openings or none (seeded);
  - glass tint between dark blue-grey and dark green-grey with a slight sky reflection term;
  - small, industrial and religious kinds suppress the regular rows (religious gets tall narrow windows instead).
- **Distance fade:** the window pattern blends into the averaged wall colour (wall colour × average glass share) by screen-space derivative of `wallUV`. Once a window cell is smaller than about 4 px it fades out, so distant facades do not alias.
- **Cost:** the fragment work is a few floor/step operations per pixel; no texture fetch.
- **Alternative:** a façade texture atlas. Rejected: needs assets and mipmaps, repeats visibly, and costs texture bandwidth on the tablet.

### D5. Shaded bases and inner corners
- **Base:** in the shader, the wall darkens by up to 35 % over the lowest 1.5 m above the ground (`wallUV.y`).
- **Inner corners:** at load time each outline vertex is marked concave or not (cross product of the neighbouring edges against the ring's orientation). Each wall quad carries its own length and whether its start and end corners are concave. The shader darkens by up to 30 % within 1.2 m of a concave end.
- **Why:** this cannot be done with plain per-vertex colours, because a wall quad spans the full height and length, and linear interpolation would smear the darkening across the whole wall.
- **Alternative:** screen-space ambient occlusion. Rejected: an extra pass every frame.

### D6. Wall colours
- **Parsing:** at build time `building:colour` is parsed as `#rgb`, `#rrggbb` or a CSS colour name (a small table of the names that occur in OSM: white, beige, yellow, grey/gray, red, brown, orange, pink, cream, …). Anything else counts as untagged.
- **Untagged:** a palette picked by a hash of the OSM id:
  - plaster tones for residential, house, commercial and religious;
  - grey, white-grey and pale-blue metal tones for industrial and small.
- **Brightness:** tagged colours are kept, but very saturated ones are softened (mixed 20 % towards grey) so they sit with the photo-lit roofs.
- **Why at build time:** the OSM id is stable, so a rebuild keeps each building's colour.

### Implementation notes
- **Roofs:** gabled 2,812, hipped 4,306 and flat 5,630 of the 12,748 buildings on Linz–Ottensheim; 95 have a tagged wall colour.
- **Walls:** each wall vertex carries `wallUV`, `wallFacade` (storey height, kind code + 0.9 × seed, wall length, wall height) and `wallCorner`. The material is `MeshLambertMaterial` with vertex colours, extended through `onBeforeCompile` (`src/world/facade.ts`).
- **Frame-rate check (task 3.3):**
  - The SwiftShader comparison used for the wake no longer worked: after a Chrome update (159) the headless software renderer ran at 1–2 fps for every build, with or without this change.
  - The check therefore used headless Chrome on the hardware GPU (ANGLE D3D11), rendering about 3840 × 2400 pixels so that fragment work limits the frame rate. The view was a raised camera looking at the Urfahr bank at 500 m, at high quality.
  - Result: 46 and 49 fps with the façades, against 49 fps without them, which is within 10 %.

## Risks / Trade-offs

- [The custom wall shader costs more than Lambert on the tablet] → No texture reads and simple maths. Measure at high with the 4× CPU-throttle comparison used for the wake (within 10 %); the automatic quality fallback remains.
- [Pitched roofs over a bounding rectangle overhang L-shaped or irregular outlines] → The 80 % fill rule; everything else stays flat.
- [OSM heights for houses include the roof only sometimes] → Roof height is subtracted from the total height, with the wall kept at least 2.5 m. Houses with only `building:levels` get levels × 3 m + roof height, so the roof sits on top of the storeys.
- [The window grid on walls that are not a multiple of the cell width ends in a cut window] → The cell width is adjusted per wall so a whole number of cells fits.
- [Breaking format change] → The asset is rebuilt in the same change; the loader names the unsupported version.

## Migration Plan

Rebuild `public/routes/linz-ottensheim` with the new build and commit it together with the app. To roll back, revert both together.
