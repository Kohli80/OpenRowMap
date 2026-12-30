# Design

## Context

- `openTrip()` in `src/app.ts` calls `location.replace()`. A Web Bluetooth connection belongs to its document and cannot survive that.
- `endRide()` calls `source.disconnect()`, on every way back to the start screen.
- The 3D world has no teardown: loading the page again is what frees its memory.
- `BleRowerSource` does not depend on the route. `BackButton` already takes its window as a parameter.
- Target: Chrome on an Android tablet.

## Goals / Non-Goals

**Goals:**
- The world's code stays as it is; its memory is still freed by loading a document.
- The addresses in `src/appParams.ts` stay valid.

**Non-Goals:**
- A teardown of the world.
- Several rowing machines at once.

## Decisions

### D1: Outer page with an iframe
`index.html` becomes a small page that stays, with one same-origin iframe that fills it and shows `ride.html`, today's app. Choosing a route replaces only the document in the iframe.

- *World exchanged without loading:* needs a teardown of every geometry, texture and listener, and every later object would have to keep to it. What is forgotten fills the tablet's memory.
- *Connecting again after loading, `getDevices()`:* not generally available in Chrome as far as known, and it would drop the connection rather than keep it.

### D2: The outer page owns what must last
It creates one `BleRowerSource` and offers it to the inner page in a typed host object, together with its window for history, address and fullscreen. It loads neither three.js nor the HUD.

`ride.html` opened by itself makes its own host from its own window, so that it works without a frame, and tests need none.

### D3: Everything that needs a tap goes through the outer window
`requestDevice` and `requestFullscreen` are called on the outer window, synchronously within the tap in the iframe. By the HTML standard a tap in a frame also activates the pages around it. Task 1.1 proves this on the tablet before anything else is built.

`TabletMode` asks and watches the outer document: `document.fullscreenElement` of the inner page is empty when the outer one fills the screen. Orientation goes the same way. The wake lock belongs to the inner page itself, which asks for it again when it starts.

### D4: Listeners end with the inner page
The host hands out subscriptions tied to the current inner page and removes them all on its `pagehide`, before the next page subscribes. This covers Bluetooth, `popstate`, `fullscreenchange` and `visibilitychange`. Otherwise the old document, with its whole 3D world, could not be freed.

### D5: Errors told apart by a field
Both pages load their own copy of the classes, so `instanceof ConnectError` is false across the frame. The errors get a `kind` field, checked by helper functions; `app.ts` uses only those. Within `bleRower.ts` nothing crosses the frame, so its own checks can stay.

### D6: Leaving a ride and disconnecting are two things
`endRide()` stops listening. It disconnects a simulation, and a Bluetooth source that is not yet connected. An established connection is ended only by "Trennen", "Anderes Gerät wählen" or closing the app.

`useSource()` takes over the state that is there: with an established connection no state change follows, so label, session and "no data" notice are set at once. Each ride makes a new `Session`, which already counts from the first total that is reported.

### D7: Address and way back
The inner page replaces its own document, which adds no step to the history. The outer address follows with `history.replaceState`, so that reloading shows the same route. `BackButton` gets the outer window. Address parameters are passed on to the iframe unchanged.

## Risks / Trade-offs

- [The tap in the frame does not count for the device picker or fullscreen] → Trial 1.1 on the tablet first. If it fails, stop and revise this design.
- [Old inner pages stay in memory] → D4; heap and graphics memory compared over ten changes of route.
- [Keys go nowhere after a change of route] → the frame gets the focus after every load.
- [Published file names: `tools/build-assets/plugin.ts` may expect one page] → both pages checked in the published build.
- [The connected machine uses its battery in the menu] → accepted; it sleeps by itself, and there is "Trennen".
- [Browser scripts look for screens in the outer page] → recipe in `CLAUDE.md` adapted; `ride.html` can also be opened directly.

## Migration Plan

Published as usual. Saved rides and settings stay, as the origin does not change. To go back, publish the version before.
