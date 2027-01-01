import { LANGUAGE_KEY, setLanguage, t } from './i18n';
import type { AppParams } from './appParams';
import { primeAsset } from './assets/assets';
import { BackButton } from './backButton';
import { stopWork } from './breathe';
import { createDebugMetrics } from './hud/debugMetrics';
import { formatKm } from './hud/format';
import { Hud } from './hud/hud';
import { findHost, pageEnd, type Host } from './host';
import { showBluetoothDialog } from './hud/bluetoothDialog';
import { bridgesAlong, nextBridge } from './route/bridgesAhead';
import { backwards, loadRoute, routeDir, type LoadedRoute } from './route/route';
import { DEFAULT_ROUTE, ROUTES, isRouteId, tripKey, viewTurn, type RouteId, type Trip } from './route/routes';
import { ConnectionPanel } from './hud/connectionPanel';
import { BleRowerSource, checkBluetoothSupport, type BluetoothSupport } from './rower/bleRower';
import { connectErrorText, connectOutcome } from './rower/connectError';
import { platformOf } from './rower/platform';
import { PROTOCOLS, isProtocolChoice, protocolLabel, type ProtocolChoice } from './rower/protocols';
import { Effort } from './rower/effort';
import { MetricsStore, type RowerSource } from './rower/rowerSource';
import { Mixer, isSoundKind, type SoundKind } from './sound/mixer';
import { SoundPlayer } from './sound/player';
import { StrokeClock } from './rower/strokeClock';
import { SimRowerSource, stepSimSpeed } from './rower/simRower';
import { SHORTEST_RIDE, clearRide, loadRide, saveRide } from './session/savedRide';
import { ScaledClock } from './session/scaledClock';
import { Session } from './session/session';
import { TabletMode } from './tabletMode';
import { DistanceSmoother } from './world/distanceSmoother';
import { QualityController, defaultQuality } from './world/qualityController';
import { ResolutionController } from './world/resolutionController';
import { WEATHERS, isLightMood, isWeather, moodOn, moodsOf, type LightMood, type Weather } from './world/atmosphere';
import { SightGuide, sightsOf, type Sight } from './world/sights';
import { createWorld, primeWorld, type World } from './world/world';

type Screen = 'start' | 'connect' | 'sources' | 'ride';

const HUD_INTERVAL_MS = 250;
/** How often a ride under way is saved, in case the browser is closed without notice. */
const SAVE_INTERVAL_MS = 5000;
const LIGHT_KEY = 'openrowmap.light';
const WEATHER_KEY = 'openrowmap.weather';
const ROUTE_KEY = 'openrowmap.route';
/** One entry per route: rowed from its end to its start. */
const BACK_KEY = 'openrowmap.back.';
const PROTOCOL_KEY = 'openrowmap.protocol';
const NAMES_KEY = 'openrowmap.names';
/** The kind of sound chosen last, and whether it was switched off since. */
const SOUND_KEY = 'openrowmap.sound';
const SOUND_ON_KEY = 'openrowmap.soundOn';
/** For this visit: the window about missing Bluetooth was shown; choosing a route loads the page again. */
const TOLD_KEY = 'openrowmap.bluetoothTold';
const autoHint = () => t('Erkennt am Gerät, welches Protokoll es spricht', 'Finds out from the device which protocol it speaks');
const lightLabels = (): Record<LightMood, string> => ({ morning: t('Morgen', 'Morning'), noon: t('Mittag', 'Noon'), evening: t('Abend', 'Evening'), night: t('Nacht', 'Night') });
const soundChoices = (): ReadonlyArray<{ id: SoundKind; label: string }> => [{ id: 'all', label: t('Alles', 'All') }, { id: 'surroundings', label: t('Nur Umgebung', 'Surroundings') }, { id: 'off', label: t('Aus', 'Off') }];
const weatherLabels = (): Record<Weather, string> => ({ clear: t('Klar', 'Clear'), mist: t('Nebel', 'Mist'), rain: t('Regen', 'Rain') });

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

/** The kind of sound chosen last on this device; storage may be blocked. */
function storedSound(): SoundKind {
  try {
    const v = localStorage.getItem(SOUND_KEY);
    return isSoundKind(v) && v !== 'off' ? v : 'all';
  } catch {
    return 'all';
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

/** Whether a switch was set to `v` on this device; storage may be blocked. */
function stored(key: string, v: string): boolean {
  try {
    return localStorage.getItem(key) === v;
  } catch {
    return false;
  }
}

function store(key: string, v: string): void {
  try {
    localStorage.setItem(key, v);
  } catch {
    // Not remembered; the choice still applies now.
  }
}

/** Whether the window about missing Bluetooth was shown in this visit already; from now on it was. */
function told(): boolean {
  try {
    const before = sessionStorage.getItem(TOLD_KEY) !== null;
    sessionStorage.setItem(TOLD_KEY, '1');
    return before;
  } catch {
    return false;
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

/** Remembers route and direction and loads the page again with them; the whole 3D world depends on the route. */
function openTrip(host: Host, { route, back }: Trip): void {
  store(ROUTE_KEY, route);
  store(BACK_KEY + route, back ? '1' : '0');
  const url = new URL(location.href);
  url.searchParams.set('route', route);
  // Named in the address too, for when nothing can be remembered.
  if (back) url.searchParams.set('reverse', '1');
  else url.searchParams.delete('reverse');
  stopWork();
  host.open(url.search);
}

/** Wires rower source, session, smoothing, 3D world and HUD together. */
export async function startApp(canvas: HTMLCanvasElement, hudRoot: HTMLElement, params: AppParams): Promise<void> {
  const host = findHost(() => new BleRowerSource({ diagnose: params.debug }));
  host.passInsets?.();
  const hud = new Hud(hudRoot);
  const { ble } = host;
  const gone = pageEnd();
  const routeId = params.route ?? storedRoute();
  // The ways into a ride for development always begin at the usual start.
  const back = params.reverse ?? (params.sim || params.at !== undefined ? false : stored(BACK_KEY + routeId, '1'));
  const trip: Trip = { route: routeId, back };
  hud.setRoute(trip);
  /** As chosen; `shownLight` is what this route shows of it. */
  let light = params.light ?? storedLight();
  const shownLight = () => moodOn(routeId, light);
  let weather = params.weather ?? storedWeather();
  let protocol = storedProtocol();
  /** Whether sights are named in the picture. */
  let names = !stored(NAMES_KEY, '0');
  /** What is heard while the sound is on, and whether it is. */
  let soundKind = storedSound();
  let soundOn = !stored(SOUND_ON_KEY, '0');
  const sound = (): SoundKind => (soundOn ? soundKind : 'off');
  /** Tells the player at once whether sound is wanted: only within a tap the browser lets it begin. */
  let syncSound = () => {};
  const setSound = (kind: SoundKind) => {
    soundOn = kind !== 'off';
    if (kind !== 'off') soundKind = kind;
    store(SOUND_KEY, soundKind);
    store(SOUND_ON_KEY, soundOn ? '1' : '0');
    hud.setSound(soundOn);
    syncSound();
  };
  hud.setSound(soundOn);
  hud.onSound = () => setSound(soundOn ? 'off' : soundKind);
  /** Brings the chosen light and weather into the world, once there is one. */
  let applyMood = () => {};
  /** The ride left unfinished on this route, and whether the next one goes on from there. */
  let saved = loadRide(tripKey(trip));
  let resume = true;
  const from = () => (resume ? saved : undefined);
  /** Shows the boat where the next ride begins, once there is a world. */
  let placeBoat = () => {};
  const setLight = (next: LightMood) => {
    light = next;
    applyMood();
    store(LIGHT_KEY, next);
  };
  const setWeather = (next: Weather) => {
    weather = next;
    applyMood();
    store(WEATHER_KEY, next);
  };

  const tablet = new TabletMode(host.win, gone);

  // The check can take a while; the menu shows before and comes again with the result.
  let bluetooth: BluetoothSupport | undefined;
  let connectMessage: string | undefined;
  const bluetoothCheck = checkBluetoothSupport(host.win);
  void bluetoothCheck.then((support) => {
    bluetooth = support;
    if (screen === 'connect') showConnect(connectMessage);
    if (support.ok || !inMenu() || told()) return;
    showRequirements();
  });
  const showRequirements = () => {
    if (!bluetooth || bluetooth.ok) return;
    showBluetoothDialog(hudRoot, {
      problem: bluetooth,
      platform: platformOf(navigator),
      onCheck: async () => {
        bluetooth = await checkBluetoothSupport(host.win);
        if (screen === 'connect') showConnect(connectMessage);
        return bluetooth;
      },
    });
  };
  /** The way back of the browser: from a ride, the second menu or the sources to the start screen. */
  const backButton = new BackButton(() => backToStart(), host.win, gone);
  /** The two menus before a ride, the sources, or the ride itself. */
  let screen: Screen = 'ride';
  const isOn = (s: Screen) => screen === s;
  const inMenu = () => screen !== 'ride';
  /** Offered once the usual picker did not lead to a rower. */
  let offerAllDevices = false;
  /** The start screen: choice of the route. */
  const showStart = () => {
    screen = 'start';
    backButton.atStart();
    hud.showLive(false);
    const tripOf = (route: RouteId): Trip => (route === routeId ? trip : { route, back: stored(BACK_KEY + route, '1') });
    hud.showRoutes({
      selected: routeId,
      trips: Object.fromEntries(
        ROUTES.map(({ id }) => [id, { back: tripOf(id).back, saved: id === routeId ? saved?.distance : loadRide(tripKey(tripOf(id)))?.distance }]),
      ) as Record<RouteId, { back: boolean; saved?: number }>,
      onSelect: (id) => openTrip(host, tripOf(id)),
      onReverse: () => openTrip(host, { route: routeId, back: !back }),
      onRide: (next) => {
        resume = next;
        placeBoat();
        showConnect();
      },
      onSources: () => {
        screen = 'sources';
        backButton.leaveStart();
        hud.showSources(showStart);
      },
      onLanguage: (id) => {
        store(LANGUAGE_KEY, id);
        host.setLanguage?.(id);
        void setLanguage(id).then(() => {
          hud.relabel();
          // The texts may have taken a moment to load.
          if (screen === 'connect') showConnect(connectMessage);
          if (screen !== 'start') return;
          showStart();
          // The menu was built anew; the keyboard stays where it was.
          hudRoot.querySelector<HTMLElement>('[data-action=language]')?.focus();
        });
      },
    });
  };

  /** The second menu: rowing machine or simulation, light and weather. */
  const showConnect = (message?: string) => {
    screen = 'connect';
    connectMessage = message;
    backButton.leaveStart();
    hud.showLive(false);
    hud.showConnect({
      trip,
      from: from()?.distance,
      bluetooth,
      message,
      light: {
        options: (['morning', 'noon', 'evening', 'night'] as const).filter((id) => moodsOf(routeId).includes(id)).map((id) => ({ id, label: lightLabels()[id] })),
        selected: shownLight(),
        onSelect: (id) => {
          if (isLightMood(id)) setLight(id);
        },
      },
      weather: {
        options: WEATHERS.map((id) => ({ id, label: weatherLabels()[id] })),
        selected: weather,
        onSelect: (id) => {
          if (isWeather(id)) setWeather(id);
        },
      },
      sound: {
        options: soundChoices(),
        selected: sound(),
        onSelect: (id) => {
          if (isSoundKind(id)) setSound(id);
        },
      },
      names: {
        on: names,
        onChange: (on) => {
          names = on;
          store(NAMES_KEY, on ? '1' : '0');
        },
      },
      protocol: {
        options: [{ id: 'auto', label: t('Automatisch', 'Automatic'), hint: autoHint() }, ...PROTOCOLS.map((p) => ({ id: p.id, label: protocolLabel(p), hint: p.machines }))],
        selected: protocol,
        onSelect: (id) => {
          if (!isProtocolChoice(id)) return;
          protocol = id;
          store(PROTOCOL_KEY, id);
        },
      },
      onBack: () => backToStart(),
      connected: ble.state === 'connected' ? { name: ble.deviceName, onRide: () => rideConnected(), onDisconnect: () => ble.disconnect() } : undefined,
      onBluetooth: () => connectRower(false),
      onRequirements: showRequirements,
      onAllDevices: offerAllDevices || params.debug ? () => connectRower(true) : undefined,
      onSimulation: () => startSimulation(true),
    });
  };
  /** Back to the start screen from wherever the app is; replaced by a longer way once there can be a ride. */
  let backToStart = () => {
    resume = true;
    showStart();
  };

  // Connected or not makes another menu; the machine may fall asleep while it is open.
  gone.addEventListener('abort', ble.onStateChange(() => {
    if (screen === 'connect') showConnect(connectMessage);
  }));

  // The menus can be open before the other keys work, while the route loads.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && screen !== 'start') backToStart();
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
    const [startLight, startWeather] = [shownLight(), weather];
    world = await createWorld(canvas, route, { dir: routeDir(routeId), quality: startQuality, mood: startLight, weather, reversed: back, viewTurn: viewTurn(trip), view: params.view, onDoubleTap: () => void tablet.toggleFullscreen() });
    world.setInset(hud.boardWidth, true);
    hud.onBoard = (width) => world.setInset(width);
    applyMood = () => world.setMood(shownLight(), weather);
    // Chosen while the world was being built.
    if (shownLight() !== startLight || weather !== startWeather) applyMood();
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
  hud.setRoute(trip, route.meta.attribution);
  const way = back ? backwards(route.path) : route.path;
  const bridges = bridgesAlong(way, route.crossings);
  const guide = new SightGuide(sightsOf(trip));

  const debugRoot = document.createElement('div');
  hudRoot.append(debugRoot);
  const showDebug = params.debug ? createDebugMetrics(debugRoot) : undefined;

  const metrics = new MetricsStore();
  const effort = new Effort();
  const smoother = new DistanceSmoother();
  /** When the rower pulls, in session time. */
  let strokeClock = new StrokeClock();
  let source: RowerSource | undefined;
  if (params.debug) gone.addEventListener('abort', new ConnectionPanel(debugRoot, ble.log).close);
  let sim: SimRowerSource | undefined;
  // Session time runs at the simulation speed and stays continuous when the arrow keys change it.
  let clock = new ScaledClock(1, performance.now());
  let session = new Session({ routeLength: route.path.length });
  let unsubscribe: Array<() => void> = [];
  gone.addEventListener('abort', () => {
    for (const off of unsubscribe) off();
  });

  const player = new SoundPlayer({ signal: gone });
  const mixer = new Mixer();
  /**
   * The ride has had its machine. Not before: sound that begins in the same tap keeps the browser from opening the
   * picker for the rowing machine.
   */
  let joined = false;
  const riding = () => !inMenu() && session.state !== 'finished' && (joined || params.at !== undefined);
  syncSound = () => player.setWanted(soundOn && riding());

  const newSession = () => {
    const sessionClock = clock;
    session = new Session({ routeLength: route.path.length, from: from(), now: () => sessionClock.now(performance.now()) });
    session.setConnected(source?.state === 'connected');
    session.onResume(() => hud.hideOverlay());
    metrics.reset();
    effort.reset();
    strokeClock = new StrokeClock();
    guide.reset();
    placeBoat();
    session.onFinish((summary) => {
      if (source) clearRide(tripKey(trip), source.kind);
      hud.showLive(false);
      hud.showFinish(summary, trip, () => backToStart());
      tablet.exit();
    });
  };

  placeBoat = () => smoother.reset(from()?.distance ?? 0);
  // The route has become shorter since: there is nothing left to row.
  if (saved && saved.distance >= route.path.length) {
    saved = undefined;
    if (isOn('start')) showStart();
    else if (isOn('connect')) showConnect(connectMessage);
  }
  placeBoat();

  /** Remembers how far the ride under way has got. */
  const keepRide = () => {
    if (inMenu() || !source || session.state !== 'rowing' || session.distance <= (from()?.distance ?? 0)) return;
    saveRide(tripKey(trip), { ...session.progress(), kind: source.kind });
  };
  // A tablet may end a page in the background without another word.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') keepRide();
  });
  window.addEventListener('pagehide', keepRide);

  const useSource = (next: RowerSource, scale: number) => {
    for (const off of unsubscribe) off();
    source = next;
    joined = next.state === 'connected';
    clock = new ScaledClock(scale, performance.now());
    screen = 'ride';
    backButton.leaveStart();
    newSession();
    unsubscribe = [
      next.onMetrics((partial) => {
        const now = performance.now();
        effort.update(partial, now);
        strokeClock.shift = params.stroke ?? (next === ble ? ble.strokeShift : 0);
        strokeClock.push(partial, clock.now(now));
        session.update({ ...metrics.merge(partial), heartRate: effort.heartRate(now) });
        // Only readings with a distance drive the boat; stroke-only packets must not restart the glide.
        if (partial.totalDistance !== undefined) smoother.push(session.distance, now, metrics.metrics.strokeRate, clock.scale);
      }),
      next.onStateChange((state) => {
        // The counts of before are old; the session goes on from the first ones that are reported now.
        if (state === 'connected') {
          metrics.forget('totalDistance');
          metrics.forget('strokeCount');
          strokeClock.forget();
        }
        session.setConnected(state === 'connected');
        if (state === 'connected') {
          joined = true;
          syncSound();
        }
        if (next.kind === 'sim' && state === 'connected') hud.setConnection('simulated', speedLabel(clock.scale));
        else hud.setConnection(state, next === ble && state === 'connected' ? protocolDetail() : undefined);
        if (state === 'connected') {
          session.resume();
          hud.hideOverlay();
        }
        if (state === 'disconnected' && next === ble && ble.lostConnection && session.state !== 'finished') showLost();
      }),
    ];
    hud.hideOverlay();
    hud.showLive(true);
    syncSound();
    // Connected since an earlier ride: no change of state will tell.
    if (next === ble && ble.state === 'connected') showSilence();
  };

  const protocolDetail = () => ble.protocolName && `· ${ble.protocolName}`;
  /** Where the ride under way stands, for the boards that interrupt it. */
  const standing = () => ({ trip, distance: session.distance, remaining: session.remaining, elapsed: session.elapsed });
  const savedNote = () => (session.distance >= SHORTEST_RIDE ? t('Dein Stand bei {0} bleibt gespeichert.', 'Your place at {0} stays saved.', formatKm(session.distance)) : undefined);
  /** The way back for a tablet without an Esc key. */
  const leave = { label: t('Fahrt beenden', 'End the ride'), onClick: () => backToStart() };
  /** To choose another device or protocol. */
  const chooseAnother = {
    label: t('Anderes Gerät wählen', 'Choose another device'),
    onClick: () => {
      offerAllDevices = true;
      endRide();
      ble.disconnect();
      showConnect();
    },
  };
  /** Connected, but no rowing data: say so, and take the notice away when they come. */
  let silentShown = false;
  const showSilence = () => {
    if (source !== ble || ble.state !== 'connected') return;
    hud.setConnection('connected', protocolDetail());
    const silent = ble.silent || ble.problem !== undefined;
    if (silent) {
      hud.showHalt({ id: 'no-data', title: t('Noch keine Ruderdaten', 'No rowing data yet'), text: ble.problem ?? t('Dein Rudergerät ist verbunden, sendet aber noch nichts. Zieh ein paar kräftige Schläge.', 'Your rowing machine is connected but sends nothing yet. Row a few strong strokes.'), buttons: [chooseAnother, leave] });
    } else if (silentShown) hud.hideOverlay();
    silentShown = silent;
  };
  gone.addEventListener('abort', ble.onStatus(showSilence));

  const showLost = (text = t('Dein Rudergerät sendet nicht mehr. Zieh einmal am Griff und verbinde es neu. Du ruderst genau hier weiter.', 'Your rowing machine has stopped sending. Pull the handle once and connect it again. You will row on from exactly here.')) => {
    hud.showHalt({ id: 'disconnected', title: t('Verbindung verloren', 'Connection lost'), text, ride: standing(), buttons: [{ label: t('Neu verbinden', 'Connect again'), onClick: reconnect }, chooseAnother, leave], note: savedNote() });
  };

  const reconnect = () => {
    hud.showHalt({ id: 'reconnecting', title: t('Verbinde …', 'Connecting …'), text: t('Zieh einmal am Griff, wenn dein Rudergerät schläft.', 'Pull the handle once if your rowing machine is asleep.'), ride: standing(), buttons: [leave], note: savedNote() });
    ble.connect().catch((err: unknown) => {
      if (connectOutcome(err) === 'aborted' || source !== ble) return;
      showLost(`${t('Das Verbinden hat nicht geklappt.', 'Connecting did not work.')} ${connectErrorText(err)}`);
    });
  };

  hud.onPause = () => {
    if (!source || session.paused || session.state === 'finished') return;
    // The simulation rows on by itself, so only the button ends its pause.
    const strokes = source.kind === 'ble' && metrics.metrics.strokeCount !== undefined;
    session.pause(strokes);
    keepRide();
    hud.showHalt({
      id: 'pause',
      title: t('Pause', 'Pause'),
      text: strokes ? t('Die Zeit steht. Mit dem nächsten Schlag geht es weiter.', 'The clock has stopped. It goes on with your next stroke.') : t('Die Zeit steht.', 'The clock has stopped.'),
      ride: standing(),
      buttons: [{ label: t('Weiterrudern', 'Row on'), onClick: () => session.resume() }, leave],
      note: savedNote(),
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

  /** Stops the source and remembers how far the ride has got. */
  const endRide = () => {
    keepRide();
    for (const off of unsubscribe) off();
    unsubscribe = [];
    // Unsubscribed first, so a deliberate Bluetooth stop shows no "connection lost" notice.
    if (source === ble) ble.leave();
    else source?.disconnect();
    source = undefined;
    joined = false;
    sim = undefined;
    clock = new ScaledClock(1, performance.now());
    saved = loadRide(tripKey(trip));
    resume = true;
    newSession();
    hud.setConnection('disconnected');
    tablet.exit();
  };

  /** Esc, the way back of the browser and the buttons: to the start screen (K3). */
  backToStart = () => {
    if (screen === 'start') return;
    endRide();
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
    } else if ((e.key === 'l' || e.key === 'L') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const moods = moodsOf(routeId);
      setLight(moods[(moods.indexOf(shownLight()) + 1) % moods.length]);
      if (screen === 'connect') showConnect(connectMessage);
    } else if ((e.key === 'g' || e.key === 'G') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      setSound(soundOn ? 'off' : soundKind);
      if (screen === 'connect') showConnect(connectMessage);
    } else if ((e.key === 'w' || e.key === 'W') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      setWeather(WEATHERS[(WEATHERS.indexOf(weather) + 1) % WEATHERS.length]);
      if (screen === 'connect') showConnect(connectMessage);
    }
  });

  /** A ride on the machine that is still connected. */
  const rideConnected = () => {
    silentShown = false;
    void tablet.enter();
    useSource(ble, 1);
  };

  const connectRower = (allDevices: boolean) => {
    silentShown = false;
    const filled = tablet.full;
    // requestDevice must run first, synchronously inside the tap, to get the user gesture.
    const connecting = ble.connect({ choice: protocol, pick: true, allDevices });
    void tablet.enter();
    useSource(ble, 1);
    connecting.catch((err: unknown) => {
      // The user has gone back to the start screen, or on to the simulation, in the meantime.
      if (connectOutcome(err) === 'aborted' || source !== ble) return;
      tablet.exit();
      // Fullscreen that came with this attempt goes with it.
      if (tablet.full && !filled) void tablet.toggleFullscreen();
      offerAllDevices = true;
      const message = connectOutcome(err) === 'cancelled' ? undefined : `${t('Verbindung fehlgeschlagen.', 'The connection failed.')} ${connectErrorText(err)}${params.debug ? '' : ` ${t('Einzelheiten zeigt die App mit ?debug=1 in der Adresse.', 'The app shows details with ?debug=1 in its address.')}`}`;
      // On with the same choices, from the second menu.
      const goOn = resume;
      endRide();
      resume = goOn;
      placeBoat();
      showConnect(message);
    });
  };

  void bluetoothCheck.then((support) => {
    if (support.ok) ble.log.add('browser', 'ok', 'Web Bluetooth ist verfügbar');
    else ble.log.add('browser', 'error', `Web Bluetooth ist nicht nutzbar: ${support.reason}`);
    ble.log.setStage('browser', support.ok ? 'ok' : 'failed');
  });
  if (params.at !== undefined) {
    smoother.reset(params.at);
    hud.showLive(true);
  } else if (params.sim) {
    // Without the menus there is no question; this way always begins at the start.
    resume = false;
    startSimulation(false);
  }

  const placeOf = ({ x, y, z }: Sight) => world.project(x, y, z);
  /** Names the sights the boat comes past, one after the other. */
  const nameSights = (now: number) => {
    if (!names || !hud.liveShown) guide.hide(now);
    const sight = names && hud.liveShown ? guide.update(smoother.valueAt(now), now, (s) => {
      const at = placeOf(s);
      return at !== undefined && hud.sightFits(s.name, at);
    }) : undefined;
    hud.showSight(sight?.name, sight && placeOf(sight));
  };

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
    const rowing = session.state === 'rowing' && !session.paused && source?.state === 'connected';
    const beat = rowing ? strokeClock.at(clock.now(now)) : undefined;
    // Without a count of the strokes only their rate is known.
    const strokeRate = rowing ? (beat ? beat.rate : metrics.metrics.strokeRate) : 0;
    // Before drawing, because a new resolution clears the canvas.
    adaptToFrameRate(now);
    world.frame(dt * clock.scale, smoother.valueAt(now), strokeRate, beat?.cycles);
    syncSound();
    // What is seen is heard; while the ride stands still, only the surroundings.
    if (soundOn) player.play(mixer.mix(world.heard, { kind: sound(), riding: riding(), still: !rowing, rain: weather === 'rain', night: shownLight() === 'night' }, now));
    else player.play({ loops: {}, shots: [] });
    nameSights(now);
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
      const distance = params.at ?? session.distance;
      hud.update({
        distance,
        remaining: way.length - distance,
        elapsed: session.elapsed,
        pace: metrics.metrics.pace,
        strokeRate: metrics.metrics.strokeRate,
        power: effort.power,
        heartRate: effort.heartRate(now),
        // Where the boat is in the picture, a few metres behind the distance rowed.
        bridge: nextBridge(bridges, smoother.valueAt(now)),
      });
      showDebug?.(metrics.metrics, `fps            ${fps.toFixed(0)}\n${world.stats()}\nsession        ${session.state}\n--- rower`);
    }
  });
}

/** Connection label suffix for the simulation factor; none at 1x. */
function speedLabel(speed: number): string | undefined {
  return speed === 1 ? undefined : `×${speed}`;
}
