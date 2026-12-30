# Tasks

## 1. Trial

- [ ] 1.1 Smallest possible outer page with an iframe, outside `src/`, published only as a preview of its own (https://bluetooth-versuch.openrowmap.pages.dev), not on the live address: a tap inside opens the device picker and fullscreen of the outer page, and the connection outlasts loading the iframe again. Verify: on an Android phone or tablet with the rowing machine. If it fails, stop and revise the design.

## 2. Outer page

- [x] 2.1 Errors with a `kind` field and helper functions, used in `app.ts` (D5). Verify: unit test with an error that is no instance of the class.
- [x] 2.2 Host object with `BleRowerSource`, outer window and subscriptions that end with the inner page; own host without a frame (D2, D4). Verify: unit tests, among them that no listener is left after `pagehide`.
- [x] 2.3 `index.html` as outer page, `ride.html` with today's app, both in the build; parameters passed on, focus after loading. Verify: `npm run dev` and the published build in Chrome with `?route=…`, `?sim=1`, `?at=…`, and `ride.html` directly; the outer page does not load three.js.
- [x] 2.4 `BackButton`, address and `openTrip()` through the host (D7). Verify: `test/backButton.test.ts`; in Chrome: change the route twice, then back leaves the page; reloading keeps the route.
- [x] 2.5 `TabletMode` through the host (D3). Verify: `test/tabletMode.test.ts`; in Chrome fullscreen stays when the route changes.
- [x] 2.6 Readme: the two pages. `CLAUDE.md`: browser recipe. Verify: the recipe runs as written.

## 3. Connection that stays

- [x] 3.1 `endRide()` keeps an established connection and cancels one under way; `useSource()` takes over the state that is there; "Anderes Gerät wählen" disconnects (D6). Verify: tests with `test/fakeBluetooth.ts` for ride left, finish, simulation in between, left while connecting.
- [x] 3.2 Metres and strokes from the menu do not count. Verify: unit test with 2,000 m and 2,150 m, new and saved ride.
- [x] 3.3 Second menu: "Losrudern mit ‹Gerätename›", "Trennen", and back to connecting when the connection is lost, without a notice. Verify: `test/hud.test.ts`; pictures of both states in tablet size.
- [x] 3.4 Readme: how long the connection lasts. Verify: agrees with the specs.

## 4. Whole

- [x] 4.1 All tests and `tsc`. Verify: no failures.
- [x] 4.2 Memory over ten changes of route in Chrome. Verify: heap and graphics memory do not grow from change to change.
- [ ] 4.3 On the tablet with the rowing machine: ride, other route, "Losrudern", turned round, finish, machine asleep in the menu, "Trennen". Verify: as in the specs, without a second device picker.
