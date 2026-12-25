# Design

- **One texture for all surfaces.** Eight pictures of 512 px as layers of a texture array. Red and green hold the relief, blue the brightness around the mean, so every building keeps its own colour. A vertex attribute `surface` picks the layer, guessed from the face's colour unless set by hand (`Mesher.surface`); no extra draw calls.
- **Projection.** Along the axis a face looks along most, in metres, so no texture coordinates are needed.
- **No rooms behind windows.** Interior mapping (van Dongen) and the parallax windows of Forza Horizon 4 pay off close up; Playground Games fades them to a flat picture when windows are small on screen. Here a window is about 12 to 20 px high, so depth, shadows, blinds and differing panes are drawn instead.
- **Fine parts cost triangles twice**, as the water mirror draws the scene again. Roof details and railings are therefore on a layer the mirror camera does not see, in pieces that vanish with distance (`fineDetail.ts`).
- **Ship models** stay our own: no suitable free model was found at Poly Haven.
