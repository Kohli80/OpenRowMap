# OpenRowMap: working notes

What the app does and how it is built is in [Readme.md](Readme.md). This file holds what is needed to test and check it, on Windows, without finding it out again.

## Tests

- **One file:** `npm test -- test/session.test.ts`
- **Everything, in about 50 s:** three independent parts at the same time. In Git Bash, from the root of the repository:

  ```bash
  cd "$PWD" && out=$(mktemp -d)
  npx tsc --noEmit
  for i in 1 2 3; do npx vitest run --shard=$i/3 --maxWorkers=4 > "$out/$i.txt" 2>&1 & done; wait
  grep -hE "FAIL|Error|Tests |Test Files" "$out"/*.txt
  ```

  Keep `--maxWorkers=4`; without it the three parts start far too many processes. The slow one is `test/clearance.test.ts` (ships under all bridges).
- `npm run test:models` checks all 3D models. Run it only when the user asks for it; it is not part of `npm test`, the build or the deployment.
- **All files fail with "no tests", `Cannot read properties of undefined (reading 'config')` or "failed to find the runner":** nothing is wrong with the code. The shell stands in `c:\…` with a small drive letter, and Vitest loads itself twice. Run `cd "$PWD"` in Git Bash first (as above), or use PowerShell.
- Three tests are skipped on purpose.

## Test server

- **While developing:** `npm run dev`, <http://localhost:5173>. The port is fixed, because the tablet expects it.
- **The app as published:** `npm run build`, then `npm run preview -- --port 4173 --strictPort --host 127.0.0.1`, <http://127.0.0.1:4173>.
- Run either in the background and stop it afterwards by its own process id.
- Build only into `dist/`. With another `--outDir`, `tools/build-assets/plugin.ts` does not rename the files, and every route ends in 404.
- Do not open `dist/index.html` as a file; it needs a server.

## Check in the browser

Useful addresses (all in `src/appParams.ts`):

| Address | Shows |
|---|---|
| `/?route=linz-ottensheim` | start screen; also `london-thames`, `geirangerfjord`, `sydney-harbour` |
| `&reverse=1` | the route rowed from its end to its start; `at` then counts from there too |
| `/?sim=1&speed=8` | simulated ride at once, without the start screen, always from the start of the route |
| `/?speed=100` | start screen; a simulation started there reaches the end in about 40 s |
| `/?at=3000&view=x,y,z,tx,ty,tz` | world standing still at 3 km, camera beside the boat |
| `&quality=low`, `&debug=1` | quick to load; frame rate and connection |

At `speed=8` the barge meets the boat after about 8 s, and the excursion ship passes after about 15 s.

Pictures and clicks without a visible window: `npm install puppeteer-core` in a temporary folder outside the repository (it uses the Chrome that is installed), start the preview server, then for example:

```js
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'], // else WebGL runs on the processor
});
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('ERROR', e.message));
  await page.setViewport({ width: 1280, height: 800 });
  await page.goto('http://127.0.0.1:4173/?route=linz-ottensheim&sim=1&speed=8');
  // The app runs in a frame of index.html, which is loaded again for every route: look the frame up again after a change.
  const app = await page.waitForFrame((f) => /\/ride(\.html)?(\?|$)/.test(f.url()), { timeout: 20_000 });
  // The world is there when the boat moves.
  await app.waitForFunction(() => /[1-9]/.test(document.querySelector('[data-metric=distance] .value')?.textContent ?? ''), { timeout: 60_000 });
  await page.screenshot({ path: 'shot.jpg', type: 'jpeg' });
} finally {
  await browser.close();
}
```

Clicks and queries go to `app`, pictures and keys to `page`. Simpler, when the frame does not matter: open `/ride.html?…` directly. A browser without a window speaks English: for the German texts choose `de` with `app.select('[data-action=language]', 'de')`. Always give waits a time limit: if the route does not load, the page waits for ever. Screens carry `data-screen` (`start`, `connect`, `finish`, `sources`), a ride that stands still `data-notice` (`pause`, `disconnected`, `reconnecting`, `no-data`). Choices carry `data-route`, `data-ride` (`start`, `resume`, `restart`), `data-light`, `data-weather`, `data-sound` (`all`, `surroundings`, `off`), `data-action` (`reverse`, `bluetooth`, `row`, `disconnect`, `simulation`, `names`, `language`, `sources`, `copy-version`); the pause button is `.hud-pause`, the sound button `.hud-sound`.

Names of sights: `.hud-sight.shown .name` is there for only 6 s after `?at=…` has loaded, then the next one comes after 3 s. After a change to `src/world/sights.ts` look at each one in the app, at the start and the end of its stretch; bridges in front of a sight are not in the tests.

## New routes and new objects

Before building or changing a route read "Adding a route" in [Readme.md](Readme.md), before adding anything to the world "What is drawn". In short:

- After every change to path, ground, water or buildings run `npm run build:seen -- <id>` in the background (up to 7 minutes); `test/optimised.test.ts` tells when it was forgotten.
- A model needs windows and fine parts only on the sides that can be seen from the river; the others are closed and plain.
- To change only houses or landmarks of Linz: `npm run build:route -- linz-ottensheim --buildings` (1 minute; the whole build takes 10). It loses the bases of houses that `build:roads` has lowered (`test/buildings.test.ts` fails): keep the old records of `buildings.bin` and only take out or add the changed ones.
- Houses and ground that a new camera could see from more than 10 m above the water or 20 m beside the boat need new limits in `src/route/seen.ts`.
- **Every newly made 3D model** (ship, building, bridge, vehicle) must be checked before it counts as finished, without being asked: add it to `tools/check-models/catalogue.ts`, run `npm run check:models -- "<name>"` until it says `sound`, and look at the sheet of pictures it writes (Read tool). Check only the new model, not existing or changed ones. See "Check of the 3D models" in the Readme.
- Copies of a still object take over its fixed matrix: call `updateMatrix()` after placing one.
- Compare `draw calls` and `triangles` in `?debug=1` with the figures given there.
- When comparing speed, let old and new take turns in the same browser and measure at several places along the ride: single runs differ by 20 %, and one place can mislead.

## Version

Raise the third digit with every commit, as part of that commit: `npm version patch --no-git-tag-version` (changes `package.json` and `package-lock.json`). First and second digit only when the user says so. The app shows the version on **Über die App**.

## Publishing

`npm run build`, then `npx wrangler@latest pages deploy dist --project-name openrowmap --branch main`. Afterwards compare the published `index.html` with `dist/index.html`.
