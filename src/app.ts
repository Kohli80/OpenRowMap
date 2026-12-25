import type { AppParams } from './appParams';
import { primeAsset } from './assets/assets';
import { createDebugMetrics } from './hud/debugMetrics';
import { Hud } from './hud/hud';
import { loadRoute, routeDir } from './route/route';
import { DEFAULT_ROUTE, ROUTES, isRouteId, type RouteId } from './route/routes';
import { BleRowerSource, PickerCancelledError, checkBluetoothSupport } from './rower/bleRower';
import { MetricsStore, type RowerSource } from './rower/rowerSource';
import { SimRowerSource, stepSimSpeed } from './rower/simRower';
import { ScaledClock } from './session/scaledClock';
import { Session } from './session/session';
import { TabletMode } from './tabletMode';
import { DistanceSmoother } from './world/distanceSmoother';
import { QualityController, defaultQuality } from './world/qualityController';
import { ResolutionController } from './world/resolutionController';
import { LIGHT_MOODS, WEATHERS, isLightMood, isWeather, type LightMood, type Weather } from './world/atmosphere';
import { createWorld, primeWorld } from './world/world';

const HUD_INTERVAL_MS = 250;
const LIGHT_KEY = 'openrowmap.light';
const WEATHER_KEY = 'openrowmap.weather';
const ROUTE_KEY = 'openrowmap.route';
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

/** Remembers the route and loads the page again with it; the whole 3D world depends on the route. */
function openRoute(id: RouteId): void {
  try {
    localStorage.setItem(ROUTE_KEY, id);
  } catch {
    // Not remembered; the address below still names it.
  }
  const url = new URL(location.href);
  url.searchParams.set('route', id);
  location.assign(url);
}

/** Wires rower source, session, smoothing, 3D world and HUD together. */
export async function startApp(canvas: HTMLCanvasElement, hudRoot: HTMLElement, params: AppParams): Promise<void> {
  const hud = new Hud(hudRoot);
  const routeId = params.route ?? storedRoute();
  primeWorld();
  const route = await loadRoute(routeId, (meta) => primeAsset(routeDir(routeId) + meta.ortho.base.file));
  const startQuality = params.quality ?? defaultQuality();
  let light = params.light ?? storedLight();
  let weather = params.weather ?? storedWeather();
  const world = await createWorld(canvas, route, { dir: routeDir(routeId), quality: startQuality, mood: light, weather, view: params.view });
  const setLight = (next: LightMood) => {
    light = next;
    world.setMood(light, weather);
    try {
      localStorage.setItem(LIGHT_KEY, next);
    } catch {
      // Not remembered; the choice still applies now.
    }
  };
  const setWeather = (next: Weather) => {
    weather = next;
    world.setMood(light, weather);
    try {
      localStorage.setItem(WEATHER_KEY, next);
    } catch {
      // Not remembered; the choice still applies now.
    }
  };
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
  let ble: BleRowerSource | undefined;
  let sim: SimRowerSource | undefined;
  // Session time runs at the simulation speed and stays continuous when the arrow keys change it.
  let clock = new ScaledClock(1, performance.now());
  let session = new Session({ routeLength: route.path.length });
  let unsubscribe: Array<() => void> = [];
  let startShown = false;

  const newSession = () => {
    const sessionClock = clock;
    session = new Session({ routeLength: route.path.length, now: () => sessionClock.now(performance.now()) });
    session.setConnected(source?.state === 'connected');
    store.reset();
    smoother.reset(0, performance.now());
    session.onFinish((summary) => {
      hud.showLive(false);
      hud.showFinish(summary, endLabel, () => {
        hud.hideOverlay();
        hud.showLive(true);
        newSession();
        void tablet.enter();
      });
      void tablet.exit();
    });
  };

  const useSource = (next: RowerSource, scale: number) => {
    for (const off of unsubscribe) off();
    source = next;
    clock = new ScaledClock(scale, performance.now());
    startShown = false;
    newSession();
    unsubscribe = [
      next.onMetrics((partial) => {
        session.update(store.merge(partial));
        // Only readings with a distance drive the boat; stroke-only packets must not restart the glide.
        if (partial.totalDistance !== undefined) smoother.push(session.distance, performance.now());
      }),
      next.onStateChange((state) => {
        session.setConnected(state === 'connected');
        if (next.kind === 'sim' && state === 'connected') hud.setConnection('simulated', speedLabel(clock.scale));
        else hud.setConnection(state);
        if (state === 'connected') hud.hideOverlay();
        if (state === 'disconnected' && next === ble && ble.lostConnection && session.state !== 'finished') {
          hud.showNotice('disconnected', 'Verbindung zum Rudergerät verloren. Die Fahrt ist pausiert.', {
            label: 'Neu verbinden',
            onClick: reconnect,
          });
        }
      }),
    ];
    hud.hideOverlay();
    hud.showLive(true);
  };

  const reconnect = () => {
    hud.showNotice('reconnecting', 'Verbinde mit dem Rudergerät…');
    ble?.connect().catch((err: unknown) => {
      hud.showNotice('disconnected', `Neu verbinden fehlgeschlagen: ${errorText(err)}`, { label: 'Erneut versuchen', onClick: reconnect });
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
    if (!sim || source !== sim || sim.state !== 'connected') return;
    const next = stepSimSpeed(sim.speed, dir);
    if (next === sim.speed) return;
    sim.setSpeed(next);
    clock.setScale(next, performance.now());
    hud.setConnection('simulated', speedLabel(next));
  };

  /** Esc: stop the source and go back to the start screen (K3). */
  const backToStart = () => {
    if (startShown) return;
    for (const off of unsubscribe) off();
    unsubscribe = [];
    // Unsubscribed first, so a deliberate Bluetooth stop shows no "connection lost" notice.
    source?.disconnect();
    source = undefined;
    sim = undefined;
    clock = new ScaledClock(1, performance.now());
    newSession();
    hud.setConnection('disconnected');
    void tablet.exit();
    void showStart();
  };

  document.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      changeSimSpeed(e.key === 'ArrowUp' ? 1 : -1);
    } else if (e.key === 'Escape') {
      backToStart();
    } else if ((e.key === 'l' || e.key === 'L') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      setLight(LIGHT_MOODS[(LIGHT_MOODS.indexOf(light) + 1) % LIGHT_MOODS.length]);
      if (startShown) void showStart();
    } else if ((e.key === 'w' || e.key === 'W') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      setWeather(WEATHERS[(WEATHERS.indexOf(weather) + 1) % WEATHERS.length]);
      if (startShown) void showStart();
    }
  });

  // Runs in the background; only the start screen waits for it.
  const bluetoothCheck = checkBluetoothSupport();
  const showStart = async (message?: string) => {
    const bluetooth = await bluetoothCheck;
    startShown = true;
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
      onBluetooth: () => {
        ble ??= new BleRowerSource();
        // requestDevice must run first, synchronously inside the tap, to get the user gesture.
        const connecting = ble.connect();
        void tablet.enter();
        useSource(ble, 1);
        connecting.catch((err: unknown) => {
          void tablet.exit();
          if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
          void showStart(err instanceof PickerCancelledError ? undefined : `Verbindung fehlgeschlagen: ${errorText(err)}`);
        });
      },
      onSimulation: () => startSimulation(true),
    });
  };

  if (params.at !== undefined) {
    smoother.reset(params.at, performance.now());
    hud.showLive(true);
  } else if (params.sim) {
    startSimulation(false);
  } else {
    void showStart();
  }

  // Frame loop. HUD text is refreshed a few times per second, the 3D world every frame.
  let last = performance.now();
  let lastHud = 0;
  let frames = 0;
  let fps = 0;
  let fpsSince = last;
  world.renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const strokeRate = session.state === 'rowing' ? store.metrics.strokeRate : 0;
    // Before drawing, because a new resolution clears the canvas.
    adaptToFrameRate(now);
    world.frame(dt * clock.scale, smoother.valueAt(now), strokeRate);

    frames++;
    if (now - fpsSince >= 1000) {
      fps = (frames * 1000) / (now - fpsSince);
      frames = 0;
      fpsSince = now;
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
  return err instanceof Error ? err.message : String(err);
}
