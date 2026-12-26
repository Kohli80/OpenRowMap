import type { AppParams } from './appParams';
import { primeAsset } from './assets/assets';
import { BackButton } from './backButton';
import { stopWork } from './breathe';
import { createDebugMetrics } from './hud/debugMetrics';
import { Hud } from './hud/hud';
import { loadRoute, routeDir, type LoadedRoute } from './route/route';
import { DEFAULT_ROUTE, ROUTES, isRouteId, type RouteId } from './route/routes';
import { ConnectionPanel } from './hud/connectionPanel';
import { BleRowerSource, ConnectAbortedError, ConnectError, PickerCancelledError, checkBluetoothSupport, type BluetoothSupport } from './rower/bleRower';
import { PROTOCOLS, isProtocolChoice, protocolLabel, type ProtocolChoice } from './rower/protocols';
import { MetricsStore, type RowerSource } from './rower/rowerSource';
import { SimRowerSource, stepSimSpeed } from './rower/simRower';
import { clearRide, loadRide, saveRide } from './session/savedRide';
import { ScaledClock } from './session/scaledClock';
import { Session } from './session/session';
import { TabletMode } from './tabletMode';
import { DistanceSmoother } from './world/distanceSmoother';
import { QualityController, defaultQuality } from './world/qualityController';
import { ResolutionController } from './world/resolutionController';
import { LIGHT_MOODS, WEATHERS, isLightMood, isWeather, type LightMood, type Weather } from './world/atmosphere';
import { createWorld, primeWorld, type World } from './world/world';

const HUD_INTERVAL_MS = 250;
/** How often a ride under way is saved, in case the browser is closed without notice. */
const SAVE_INTERVAL_MS = 5000;
const LIGHT_KEY = 'openrowmap.light';
const WEATHER_KEY = 'openrowmap.weather';
const ROUTE_KEY = 'openrowmap.route';
const PROTOCOL_KEY = 'openrowmap.protocol';
const AUTO_HINT = 'Erkennt am Gerät, welches Protokoll es spricht';
const LIGHT_LABELS: Record<LightMood, string> = { morning: 'Morgen', noon: 'Mittag', evening: 'Abend' };
const WEATHER_LABELS: Record<Weather, string> = { clear: 'Klar', mist: 'Leichter Nebel', rain: 'Regen' };

/** The light mood chosen last on this device; storage may be blocked. */
function storedLight(): LightMood {
  try {
    const v = localStorage.getItem(LIGHT_KEY);
    return isLightMood(v) ? v : 'noon';
  } catch {
    return 'noon';
  }
}

/** The weather chosen last on this device; storage may be blocked. */
function storedWeather(): Weather {
  try {
    const v = localStorage.getItem(WEATHER_KEY);
    return isWeather(v) ? v : 'clear';
  } catch {
    return 'clear';
  }
}

/** The route chosen last on this device; storage may be blocked. */
function storedRoute(): RouteId {
  try {
    const v = localStorage.getItem(ROUTE_KEY);
    return isRouteId(v) ? v : DEFAULT_ROUTE;
  } catch {
    return DEFAULT_ROUTE;
  }
}

/** The Bluetooth protocol chosen last on this device; storage may be blocked. */
function storedProtocol(): ProtocolChoice {
  try {
    const v = localStorage.getItem(PROTOCOL_KEY);
    return isProtocolChoice(v) ? v : 'auto';
  } catch {
    return 'auto';
  }
}

/** Remembers the route and loads the page again with it; the whole 3D world depends on the route. */
function openRoute(id: RouteId): void {
  try {
    localStorage.setItem(ROUTE_KEY, id);
  } catch {
    // Not remembered; the address below still names it.
  }
  const url = new URL(location.href);
  url.searchParams.set('route', id);
  stopWork();
  // In place of this page, so that the way back does not lead through the routes seen before.
  location.replace(url);
}

/** Wires rower source, session, smoothing, 3D world and HUD together. */
export async function startApp(canvas: HTMLCanvasElement, hudRoot: HTMLElement, params: AppParams): Promise<void> {
  const hud = new Hud(hudRoot);
  const routeId = params.route ?? storedRoute();
  hud.setRoute(ROUTES.find((r) => r.id === routeId)!.name, '', []);
  let light = params.light ?? storedLight();
  let weather = params.weather ?? storedWeather();
  let protocol = storedProtocol();
  /** Brings the chosen light and weather into the world, once there is one. */
  let applyMood = () => {};
  /** The ride left unfinished on this route, and whether the next one goes on from there. */
  let saved = loadRide(routeId);
  let resume = true;
  const from = () => (resume ? saved : undefined);
  /** Shows the boat where the next ride begins, once there is a world. */
  let placeBoat = () => {};
  const setLight = (next: LightMood) => {
    light = next;
    applyMood();
    try {
      localStorage.setItem(LIGHT_KEY, next);
    } catch {
      // Not remembered; the choice still applies now.
    }
  };
  const setWeather = (next: Weather) => {
    weather = next;
    applyMood();
    try {
      localStorage.setItem(WEATHER_KEY, next);
    } catch {
      // Not remembered; the choice still applies now.
    }
  };

  // The check can take a while; the start screen shows before and comes again with the result.
  let bluetooth: BluetoothSupport | undefined;
  let startMessage: string | undefined;
  const bluetoothCheck = checkBluetoothSupport();
  void bluetoothCheck.then((support) => {
    bluetooth = support;
    if (startShown) showStart(startMessage);
  });
  /** The way back of the browser: from a ride or the sources to the start screen. */
  const backButton = new BackButton(() => {
    if (closeSources) closeSources();
    else backToStart();
  });
  let startShown = false;
  /** Leads from the page with the sources back to the start screen, while that page is open. */
  let closeSources: (() => void) | undefined;
  /** Offered once the usual picker did not lead to a rower. */
  let offerAllDevices = false;
  const showStart = (message?: string) => {
    startShown = true;
    startMessage = message;
    backButton.atStart();
    closeSources = undefined;
    hud.showLive(false);
    hud.showStart({
      bluetooth,
      message,
      route: {
        options: ROUTES,
        selected: routeId,
        onSelect: (id) => {
          if (isRouteId(id) && id !== routeId) openRoute(id);
        },
      },
      saved: saved && {
        distance: saved.distance,
        elapsed: saved.elapsed,
        resume,
        onSelect: (next) => {
          resume = next;
          placeBoat();
        },
      },
      light: {
        options: (['morning', 'noon', 'evening'] as const).map((id) => ({ id, label: LIGHT_LABELS[id] })),
        selected: light,
        onSelect: (id) => {
          if (isLightMood(id)) setLight(id);
        },
      },
      weather: {
        options: WEATHERS.map((id) => ({ id, label: WEATHER_LABELS[id] })),
        selected: weather,
        onSelect: (id) => {
          if (isWeather(id)) setWeather(id);
        },
      },
      protocol: {
        options: [{ id: 'auto', label: 'Automatisch', hint: AUTO_HINT }, ...PROTOCOLS.map((p) => ({ id: p.id, label: protocolLabel(p), hint: p.machines }))],
        selected: protocol,
        onSelect: (id) => {
          if (!isProtocolChoice(id)) return;
          protocol = id;
          try {
            localStorage.setItem(PROTOCOL_KEY, id);
          } catch {
            // Not remembered; the choice still applies now.
          }
        },
      },
      onBluetooth: () => connectRower(false),
      onAllDevices: offerAllDevices || params.debug ? () => connectRower(true) : undefined,
      onSimulation: () => startSimulation(true),
      onSources: () => {
        // No longer the start screen, so L and W leave the page alone.
        startShown = false;
        closeSources = () => showStart(message);
        backButton.leaveStart();
        hud.showSources(closeSources);
      },
    });
  };

  // The sources can be open before the other keys work, while the route loads.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSources?.();
  });

  // The start screen comes first, the route loads behind it; the parameters for development skip it.
  if (params.at === undefined && !params.sim) {
    hud.setLoading('loading');
    showStart();
  }

  const startQuality = params.quality ?? defaultQuality();
  let route: LoadedRoute;
  let world: World;
  try {
    primeWorld();
    route = await loadRoute(routeId, (meta) => primeAsset(routeDir(routeId) + meta.ortho.base.file));
    const [startLight, startWeather] = [light, weather];
    world = await createWorld(canvas, route, { dir: routeDir(routeId), quality: startQuality, mood: light, weather, view: params.view });
    applyMood = () => world.setMood(light, weather);
    // Chosen while the world was being built.
    if (light !== startLight || weather !== startWeather) applyMood();
  } catch (err) {
    hud.setLoading('failed');
    throw err;
  }
  // Automatic quality (design R9): drops a level after 5 s below 30 fps; ?quality= forces a level.
  // Before that, the resolution goes down in steps, and up again when there is room.
  const forced = params.quality !== undefined;
  const quality = new QualityController(startQuality, forced, performance.now(), (level) => {
    world.setQuality(level);
    resolution.reset(performance.now());
  });
  const resolution = new ResolutionController(performance.now(), (scale) => world.setResolution(scale));
  const adaptToFrameRate = (now: number) => {
    if (forced) return;
    resolution.frame(now);
    if (resolution.exhausted) quality.frame(now);
    else quality.reset(now);
  };
  document.addEventListener('visibilitychange', () => {
    quality.reset(performance.now());
    resolution.reset(performance.now());
  });
  const endLabel = route.meta.end.label;
  hud.setRoute(route.meta.name, endLabel, route.meta.attribution);

  const debugRoot = document.createElement('div');
  hudRoot.append(debugRoot);
  const showDebug = params.debug ? createDebugMetrics(debugRoot) : undefined;

  const store = new MetricsStore();
  const smoother = new DistanceSmoother();
  const tablet = new TabletMode();
  let source: RowerSource | undefined;
  const ble = new BleRowerSource({ diagnose: params.debug });
  if (params.debug) new ConnectionPanel(debugRoot, ble.log);
  let sim: SimRowerSource | undefined;
  // Session time runs at the simulation speed and stays continuous when the arrow keys change it.
  let clock = new ScaledClock(1, performance.now());
  let session = new Session({ routeLength: route.path.length });
  let unsubscribe: Array<() => void> = [];

  const newSession = () => {
    const sessionClock = clock;
    session = new Session({ routeLength: route.path.length, from: from(), now: () => sessionClock.now(performance.now()) });
    session.setConnected(source?.state === 'connected');
    store.reset();
    placeBoat();
    session.onFinish((summary) => {
      if (source) clearRide(routeId, source.kind);
      hud.showLive(false);
      hud.showFinish(summary, endLabel, () => backToStart());
      void tablet.exit();
    });
  };

  placeBoat = () => smoother.reset(from()?.distance ?? 0, performance.now());
  // The route has become shorter since: there is nothing left to row.
  if (saved && saved.distance >= route.path.length) {
    saved = undefined;
    if (startShown) showStart(startMessage);
  }
  placeBoat();

  /** Remembers how far the ride under way has got. */
  const keepRide = () => {
    if (startShown || !source || session.state !== 'rowing' || session.distance <= (from()?.distance ?? 0)) return;
    saveRide(routeId, { ...session.progress(), kind: source.kind });
  };
  // A tablet may end a page in the background without another word.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') keepRide();
  });
  window.addEventListener('pagehide', keepRide);

  const useSource = (next: RowerSource, scale: number) => {
    for (const off of unsubscribe) off();
    source = next;
    clock = new ScaledClock(scale, performance.now());
    startShown = false;
    closeSources = undefined;
    backButton.leaveStart();
    newSession();
    unsubscribe = [
      next.onMetrics((partial) => {
        session.update(store.merge(partial));
        // Only readings with a distance drive the boat; stroke-only packets must not restart the glide.
        if (partial.totalDistance !== undefined) smoother.push(session.distance, performance.now());
      }),
      next.onStateChange((state) => {
        // The counts of before are old; the session goes on from the first ones that are reported now.
        if (state === 'connected') {
          store.forget('totalDistance');
          store.forget('strokeCount');
        }
        session.setConnected(state === 'connected');
        if (next.kind === 'sim' && state === 'connected') hud.setConnection('simulated', speedLabel(clock.scale));
        else hud.setConnection(state, next === ble && state === 'connected' ? protocolDetail() : undefined);
        if (state === 'connected') hud.hideOverlay();
        if (state === 'disconnected' && next === ble && ble.lostConnection && session.state !== 'finished') showLost();
      }),
    ];
    hud.hideOverlay();
    hud.showLive(true);
  };

  const protocolDetail = () => ble.protocolName && `· ${ble.protocolName}`;
  /** The way back for a tablet without an Esc key, to choose another device or protocol. */
  const leave = {
    label: 'Zum Startbildschirm',
    onClick: () => {
      offerAllDevices = true;
      backToStart();
    },
  };
  /** Connected, but no rowing data: say so, and take the notice away when they come. */
  let silentShown = false;
  ble.onStatus(() => {
    if (source !== ble || ble.state !== 'connected') return;
    hud.setConnection('connected', protocolDetail());
    const silent = ble.silent || ble.problem !== undefined;
    if (silent) hud.showNotice('no-data', ble.problem ?? 'Verbunden, aber es kommen noch keine Ruderdaten. Zieh ein paar kräftige Schläge.', leave);
    else if (silentShown) hud.hideOverlay();
    silentShown = silent;
  });

  const showLost = () => {
    hud.showNotice('disconnected', 'Verbindung zum Rudergerät verloren. Die Fahrt ist pausiert.', { label: 'Neu verbinden', onClick: reconnect }, leave);
  };

  const reconnect = () => {
    hud.showNotice('reconnecting', 'Verbinde mit dem Rudergerät…', leave);
    ble.connect().catch((err: unknown) => {
      if (err instanceof ConnectAbortedError || source !== ble) return;
      hud.showNotice('disconnected', `Neu verbinden fehlgeschlagen: ${errorText(err)}`, { label: 'Erneut versuchen', onClick: reconnect }, leave);
    });
  };

  const startSimulation = (enterTabletMode: boolean) => {
    if (enterTabletMode) void tablet.enter();
    sim = new SimRowerSource({ speed: params.speed });
    useSource(sim, sim.speed);
    void sim.connect();
  };

  /** Arrow Up/Down: next simulation speed step (add-keyboard-controls K1, K2). */
  const changeSimSpeed = (dir: 1 | -1) => {
    if (!sim || sim.state !== 'connected') return;
    const next = stepSimSpeed(sim.speed, dir);
    if (next === sim.speed) return;
    sim.setSpeed(next);
    clock.setScale(next, performance.now());
    hud.setConnection('simulated', speedLabel(next));
  };

  /** Esc: stop the source and go back to the start screen (K3). */
  const backToStart = () => {
    if (startShown) return;
    keepRide();
    for (const off of unsubscribe) off();
    unsubscribe = [];
    // Unsubscribed first, so a deliberate Bluetooth stop shows no "connection lost" notice.
    source?.disconnect();
    source = undefined;
    sim = undefined;
    clock = new ScaledClock(1, performance.now());
    saved = loadRide(routeId);
    resume = true;
    newSession();
    hud.setConnection('disconnected');
    void tablet.exit();
    showStart();
  };

  document.addEventListener('keydown', (e) => {
    // A menu with the focus needs its own keys.
    if (e.target instanceof HTMLSelectElement && e.key !== 'Escape') return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      // Without a simulation the keys scroll the card that is open.
      if (!sim || source !== sim) return;
      e.preventDefault();
      changeSimSpeed(e.key === 'ArrowUp' ? 1 : -1);
    } else if (e.key === 'Escape') {
      backToStart();
    } else if ((e.key === 'l' || e.key === 'L') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      setLight(LIGHT_MOODS[(LIGHT_MOODS.indexOf(light) + 1) % LIGHT_MOODS.length]);
      if (startShown) showStart();
    } else if ((e.key === 'w' || e.key === 'W') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      setWeather(WEATHERS[(WEATHERS.indexOf(weather) + 1) % WEATHERS.length]);
      if (startShown) showStart();
    }
  });

  const connectRower = (allDevices: boolean) => {
    silentShown = false;
    // requestDevice must run first, synchronously inside the tap, to get the user gesture.
    const connecting = ble.connect({ choice: protocol, pick: true, allDevices });
    void tablet.enter();
    useSource(ble, 1);
    connecting.catch((err: unknown) => {
      // The user has gone back to the start screen, or on to the simulation, in the meantime.
      if (err instanceof ConnectAbortedError || source !== ble) return;
      void tablet.exit();
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      offerAllDevices = true;
      showStart(err instanceof PickerCancelledError ? undefined : `Verbindung fehlgeschlagen. ${errorText(err)}${params.debug ? '' : ' Einzelheiten zeigt die App mit ?debug=1 in der Adresse.'}`);
    });
  };

  void bluetoothCheck.then((support) => {
    if (support.ok) ble.log.add('browser', 'ok', 'Web Bluetooth ist verfügbar');
    else ble.log.add('browser', 'error', `Web Bluetooth ist nicht nutzbar: ${support.reason}`);
    ble.log.setStage('browser', support.ok ? 'ok' : 'failed');
  });
  if (params.at !== undefined) {
    smoother.reset(params.at, performance.now());
    hud.showLive(true);
  } else if (params.sim) {
    // Without the start screen there is no question; this way always begins at the start.
    resume = false;
    startSimulation(false);
  }

  // Frame loop. HUD text is refreshed a few times per second, the 3D world every frame.
  let last = performance.now();
  let lastHud = 0;
  let lastSave = last;
  let frames = 0;
  let fps = 0;
  let fpsSince = last;
  let drawn = false;
  world.renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const strokeRate = session.state === 'rowing' ? store.metrics.strokeRate : 0;
    // Before drawing, because a new resolution clears the canvas.
    adaptToFrameRate(now);
    world.frame(dt * clock.scale, smoother.valueAt(now), strokeRate);
    // The first picture takes longest; only after it the page answers a tap at once.
    if (!drawn) {
      drawn = true;
      hud.setLoading('done');
    }

    frames++;
    if (now - fpsSince >= 1000) {
      fps = (frames * 1000) / (now - fpsSince);
      frames = 0;
      fpsSince = now;
    }
    if (now - lastSave >= SAVE_INTERVAL_MS) {
      lastSave = now;
      keepRide();
    }
    if (now - lastHud >= HUD_INTERVAL_MS) {
      lastHud = now;
      hud.update({
        distance: session.distance,
        remaining: session.remaining,
        elapsed: session.elapsed,
        pace: store.metrics.pace,
        strokeRate: store.metrics.strokeRate,
      });
      showDebug?.(store.metrics, `fps            ${fps.toFixed(0)}\n${world.stats()}\nsession        ${session.state}\n--- rower`);
    }
  });
}

/** Connection label suffix for the simulation factor; none at 1x. */
function speedLabel(speed: number): string | undefined {
  return speed === 1 ? undefined : `×${speed}`;
}

function errorText(err: unknown): string {
  if (err instanceof ConnectError) return err.userText;
  return err instanceof Error ? err.message : String(err);
}
