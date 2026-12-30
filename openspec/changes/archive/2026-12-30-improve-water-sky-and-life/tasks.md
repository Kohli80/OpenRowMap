# Tasks

## 1. Water

- [x] 1.1 Multisampled reflection that blurs with distance. Verify: bridge cables at the start appear as soft lines.
- [x] 1.2 Waves without creases: integer hash for the noise cells. Verify: no straight lines at 1500 m, 5000 m and 9000 m.
- [x] 1.3 Boat shadow. Verify: screenshots at high and low quality.

## 2. Sky and light

- [x] 2.1 Clouds with detail, soft edges and shade. Verify: screenshots.
- [x] 2.2 Light moods with mist, `?light=`, start screen and key L. Verify: unit tests; screenshots of all three.

## 3. Glass and trees

- [x] 3.1 Glass mirrors the sky. Verify: screenshot at the Lentos.
- [x] 3.2 Eight broadleaf shapes, darker undersides, more colours. Verify: atlas test; screenshot of a wooded bank.

## 4. Life

- [x] 4.1 Ships with wakes. Verify: unit tests for lanes, piers and jumps; simulation at 10x.
- [x] 4.2 Swans and gulls. Verify: unit test for the swans' places; screenshots.
- [x] 4.3 Cycle paths in the route build and cyclists. Verify: unit tests; the build changes no other asset; screenshot.

## 5. Checks

- [x] 5.1 Readme, tsc, tests, build, `openspec validate --strict`.
- [x] 5.2 Check on the Android tablet: a sim run at 30 fps or more, and which quality level it settles on. (User, on the tablet.)
