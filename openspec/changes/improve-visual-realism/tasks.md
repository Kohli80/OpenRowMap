# Tasks

## 1. Light

- [x] 1.1 Shared sun (`src/world/sun.ts`, G1), ACES tone mapping and light balance (G5). Verify: screenshots at Urfahr, Puchenau and Ottensheim before and after; the terrain keeps its mean brightness, crowns and walls show light and shade.

## 2. Terrain

- [ ] 2.1 Build: 10 m grid with heights from the DTM within 1.5 km (G3). Verify: route build checks pass, including no terrain above the water near the path; the preview shows dams.
- [ ] 2.2 App: terrain level of detail without cracks (G4). Verify: unit test that the edges of a 10 m mesh match the 20 m mesh; screenshots of a bank; fps.

## 3. Ground occlusion

- [ ] 3.1 Bake the ground occlusion into the detail imagery (G2). Verify: unit test of the occlusion on a synthetic crown; the detail image of a bank wood shows shaded ground under the crowns.

## 4. Buildings

- [ ] 4.1 Building heights from the laser scan (G8), with the build check. Verify: unit test on a synthetic box building; the build reports the measured share; screenshots of the Linz river front.

## 5. Water and sky

- [ ] 5.1 Shallow water near the banks (G6). Verify: unit test of the shore distance; screenshot near a bank.
- [ ] 5.2 Sky gradient and clouds (G7). Verify: screenshot with clouds in the sky and in the reflection.

## 6. Checks

- [ ] 6.1 Readme, tsc, tests, build, `openspec validate --strict`, fps against the previous build at three places. Verify: all pass; fps within 10 %.
- [ ] 6.2 Check on the Android tablet: a sim run at 30 fps or more. (User, on the tablet.)