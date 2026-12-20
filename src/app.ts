import type { AppParams } from './appParams';
import { createDebugMetrics } from './hud/debugMetrics';
import { Hud } from './hud/hud';
import { loadRoute, routeDir } from './route/route';
import { BleRowerSource, PickerCancelledError, checkBluetoothSupport } from './rower/bleRower';
import { MetricsStore, type RowerSource } from './rower/rowerSource';
import { SimRowerSource } from './rower/simRower';
import { Session } from './session/session';
import { TabletMode } from './tabletMode';
import { DistanceSmoother } from './world/distanceSmoother';
import { QualityController, defaultQuality } from './world/qualityController';
import { createWorld } from './world/world';

const ROUTE_ID = 'linz-ottensheim';
const HUD_INTERVAL_MS = 250;

/** Wires rower source, session, smoothing, 3D world and HUD together. */
export async function startApp(canvas: HTMLCanvasElement, hudRoot: HTMLElement, params: AppParams): Promise<void> {
  const hud = new Hud(hudRoot);
  const route = await loadRoute(ROUTE_ID);
  const startQuality = params.quality ?? defaultQuality();
  const world = await createWorld(canvas, route, { dir: routeDir(ROUTE_ID), quality: startQuality, view: params.view });
  // Automatic quality (design R9): drops a level after 5 s below 30 fps; ?quality= forces a level.
  const quality = new QualityController(startQuality, params.quality !== undefined, performance.now(), (level) => world.setQuality(level));
  document.addEventListener('visibilitychange', () => quality.reset(performance.now()));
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
  let clockScale = 1;
  let session = new Session({ routeLength: route.path.length });
  let unsubscribe: Array<() => void> = [];

  const newSession = () => {
    session = new Session({ routeLength: route.path.length, now: () => performance.now() * clockScale });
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
    clockScale = scale;
    newSession();
    unsubscribe = [
      next.onMetrics((partial) => {
        session.update(store.merge(partial));
        // Only readings with a distance drive the boat; stroke-only packets must not restart the glide.
        if (partial.totalDistance !== undefined) smoother.push(session.distance, performance.now());
      }),
      next.onStateChange((state) => {
        session.setConnected(state === 'connected');
        hud.setConnection(next.kind === 'sim' && state === 'connected' ? 'simulated' : state);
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
    const sim = new SimRowerSource({ speed: params.speed });
    useSource(sim, params.speed);
    void sim.connect();
  };

  // Runs in the background; only the start screen waits for it.
  const bluetoothCheck = checkBluetoothSupport();
  const showStart = async (message?: string) => {
    const bluetooth = await bluetoothCheck;
    hud.showLive(false);
    hud.showStart({
      bluetooth,
      message,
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
    world.frame(dt * clockScale, smoother.valueAt(now), strokeRate);
    quality.frame(now);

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

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
