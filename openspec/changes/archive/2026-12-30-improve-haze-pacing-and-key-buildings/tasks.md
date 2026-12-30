# Tasks

## 1. Light and water

- [x] 1.1 Haze per colour channel with sun tint (H1). Verify: screenshots at 1500 m, 5000 m and 9000 m in all moods; no edge at the horizon.
- [x] 1.2 Mean Fresnel reflectance of distant water (H2). Verify: screenshots.

## 2. Speed

- [x] 2.1 Resolution controller (H3). Verify: unit tests.
- [x] 2.2 Frame time against the previous build at the same places (H9): 2 to 7 % more at a fixed resolution.
- [x] 2.3 Check on the Android tablet: a sim run at 30 fps or more, and which resolution it settles on. (User, on the tablet.)

## 3. Key buildings

- [x] 3.1 Slices to skins, steep glass roofs, round walls and domes (H4, H5). Verify: unit tests.
- [x] 3.2 Mariendom, Pöstlingberg, churches, Schloss roofs, Brucknerhaus (H6, H7). Verify: unit tests.
- [x] 3.3 Rebuild both routes. Verify: only `landmarks.json` and `parts.bin` change. (Colour of the Mariendom and the towers of the Alter Dom were applied to `landmarks.json` afterwards with the build's own `placeTower`.)
- [x] 3.4 Screenshots of the key buildings; Mariendom, Pöstlingberg, Schloss, Brucknerhaus, Lentos, Alter Dom and the Gherkin compared with photographs.

## 4. Checks

- [x] 4.1 Readme, tsc, tests, build, `openspec validate --strict`.
