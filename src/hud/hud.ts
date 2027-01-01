import { LANGUAGES, isLanguage, language, t, type Language } from '../i18n';
import '@fontsource/barlow-semi-condensed/latin-500.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import './hud.css';
import { COURSES, coursePoints, usualTime } from '../route/courses';
import { ROUTES, tripText, type RouteId, type Trip } from '../route/routes';
import type { BluetoothSupport } from '../rower/bleRower';
import type { ConnectionState } from '../rower/rowerSource';
import type { SessionSummary } from '../session/session';
import { button, el, svg } from './dom';
import { formatKm, formatMetreNumber, formatMetres, formatPace, formatPulse, formatStrokeRate, formatTime } from './format';
import { RiverCourse } from './riverCourse';
import { SightName, type Rect } from './sightName';
import { createSourcesPage } from './sourcesPage';

export interface HudValues {
  distance: number;
  remaining: number;
  elapsed: number;
  pace: number | undefined;
  strokeRate: number | undefined;
  /** Watts and beats per minute; shown only when the machine sends them. A pulse of 0 has been lost. */
  power?: number;
  heartRate?: number;
  /** The bridge ahead and the metres up to it, when it is near. */
  bridge?: { name: string; distance: number };
}

export type HudConnection = ConnectionState | 'simulated';

type ValueKey = 'power' | 'heartRate' | 'pace' | 'strokeRate' | 'distance' | 'time';

export interface Choice {
  /** `hint` is shown below a menu while the option is chosen. */
  options: ReadonlyArray<{ id: string; label: string; hint?: string }>;
  selected: string;
  onSelect(id: string): void;
}

/** First menu: which route in which direction, and whether to go on with an unfinished ride. */
export interface RouteOptions {
  selected: RouteId;
  /** For each route whether it is to be rowed back, and the metres at which such a ride was left. */
  trips: Record<RouteId, { back: boolean; saved?: number }>;
  onSelect(id: RouteId): void;
  /** Turns the chosen route round. */
  onReverse(): void;
  /** The chosen route is to be rowed; `resume`: from where the last ride was left. */
  onRide(resume: boolean): void;
  onSources?(): void;
  onLanguage?(id: Language): void;
}

/** Second menu: light, weather, and the rowing machine or the simulation. */
export interface ConnectOptions {
  trip: Trip;
  /** Metres from which the ride goes on; undefined from the start. */
  from?: number;
  /** Undefined while the check is still running. */
  bluetooth: BluetoothSupport | undefined;
  onBack(): void;
  onBluetooth(): void;
  /** Tells what a connection takes; offered where there can be none. */
  onRequirements?(): void;
  onSimulation(): void;
  /** A rowing machine is connected already: a ride starts at once, and there is nothing to connect. */
  connected?: { name?: string; onRide(): void; onDisconnect(): void };
  /** Connect with a picker that shows every Bluetooth device; the button appears only when given. */
  onAllDevices?(): void;
  protocol?: Choice;
  /** Shown above the buttons, e.g. after a failed connection attempt. */
  message?: string;
  light?: Choice;
  weather?: Choice;
  /** What is heard during a ride. */
  sound?: Choice;
  /** Whether sights are named in the picture. */
  names?: { on: boolean; onChange(on: boolean): void };
}

/** A ride that stands still: paused, or without a connection. */
export interface HaltOptions {
  id: string;
  title: string;
  text: string;
  /** Where the ride stands; left out when there is nothing to tell yet. */
  ride?: { trip: Trip; distance: number; remaining: number; elapsed: number };
  /** The first one is highlighted. */
  buttons: Array<{ label: string; onClick: () => void }>;
  note?: string;
}

const connectionText = (): Record<HudConnection, string> => ({
  connected: t('Verbunden', 'Connected'),
  connecting: t('Verbinde …', 'Connecting …'),
  disconnected: t('Getrennt', 'Disconnected'),
  simulated: 'Simulation',
});

const bluetoothProblem = (): Record<Exclude<BluetoothSupport, { ok: true }>['reason'], string> => ({
  'insecure-context': t('Bluetooth braucht eine sichere Verbindung. Öffne die App über https:// oder localhost.', 'Bluetooth needs a secure connection. Open the app over https:// or localhost.'),
  'no-web-bluetooth': t('Dieser Browser unterstützt kein Web Bluetooth. Verwende Chrome auf Android oder am Desktop.', 'This browser does not support Web Bluetooth. Use Chrome on Android or on a computer.'),
  'no-adapter': t('Kein Bluetooth verfügbar. Schalte Bluetooth ein und lade die Seite neu.', 'Bluetooth is not available. Switch it on and reload the page.'),
});

/** Width of the rivers' drawings on the boards, in pixels at the usual size. All routes in the list share one scale. */
const LIST_RIVER = 240;
const BOARD_RIVER = 434;
const LIVE_RIVER = 200;
const WIDEST = Math.max(...Object.values(COURSES).map((c) => c.width));
/** Greatest height of a drawing, as a share of its width: a course that turns back would else cover the picture. */
const RIVER_HEIGHT = 0.48;
function river({ route, back }: Trip, width: number, distance?: number): RiverCourse {
  const height = Math.max(...coursePoints(COURSES[route], 1).map(([, y]) => y));
  return new RiverCourse(COURSES[route], width * Math.min(1, RIVER_HEIGHT / height), distance, back);
}
const listRiver = (trip: Trip, distance?: number) => river(trip, (LIST_RIVER * COURSES[trip.route].width) / WIDEST, distance).element;

/** A row of buttons of which one is chosen; each carries its id as `data-<key>`. */
function choiceRow(label: string, key: string, { options, selected, onSelect }: Choice): HTMLElement {
  const group = el('fieldset', 'choice');
  const row = el('div', 'options');
  const buttons = options.map((option) => {
    const b = button(option.label, () => {
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === b));
      onSelect(option.id);
    });
    b.dataset[key] = option.id;
    b.setAttribute('aria-pressed', String(option.id === selected));
    return b;
  });
  row.append(...buttons);
  group.append(el('legend', undefined, label), row);
  return group;
}

/** A menu for a choice that hardly ever changes: one line says what is chosen, the menu opens on demand. */
function choiceMenu(label: string, key: string, { options, selected, onSelect }: Choice): HTMLElement {
  const box = el('div', 'rare');
  const chosen = el('span');
  const select = el('select');
  select.dataset[key] = '';
  select.setAttribute('aria-label', label);
  for (const { id, label: text } of options) {
    const option = el('option', undefined, text);
    option.value = id;
    option.selected = id === selected;
    select.append(option);
  }
  const hint = el('p', 'hint');
  const show = () => {
    const option = options.find((o) => o.id === select.value);
    chosen.textContent = `${label}: ${option?.label ?? ''}`;
    hint.textContent = option?.hint ?? '';
  };
  select.addEventListener('change', () => {
    show();
    onSelect(select.value);
  });
  show();
  const menu = el('div', 'menu');
  menu.append(select, hint);
  menu.hidden = true;
  const change = button(t('Ändern', 'Change'), () => {
    menu.hidden = !menu.hidden;
    change.setAttribute('aria-expanded', String(!menu.hidden));
    if (!menu.hidden) {
      menu.scrollIntoView?.({ block: 'nearest' });
      select.focus();
    }
  }, 'link');
  change.setAttribute('aria-expanded', 'false');
  const line = el('div', 'line');
  line.append(chosen, change);
  box.append(line, menu);
  return box;
}

/** Every language has its own name, so that it is found by those who cannot read the one shown. */
function languageMenu(onSelect: (id: Language) => void): HTMLElement {
  const box = el('span', 'language');
  const select = el('select');
  select.dataset.action = 'language';
  select.setAttribute('aria-label', language() === 'de' ? 'Sprache (language)' : 'Language');
  for (const { id, label } of LANGUAGES) {
    const option = el('option', undefined, label);
    option.value = id;
    option.lang = id;
    option.selected = id === language();
    select.append(option);
  }
  select.addEventListener('change', () => {
    if (isLanguage(select.value)) onSelect(select.value);
  });
  box.append(select, svg('svg', { viewBox: '0 0 12 8', 'aria-hidden': 'true' }, svg('path', { d: 'M1 1L6 6L11 1' })));
  return box;
}

function switchRow(label: string, on: boolean, onChange: (on: boolean) => void): HTMLButtonElement {
  const b = button(label, () => {
    const next = b.getAttribute('aria-checked') !== 'true';
    b.setAttribute('aria-checked', String(next));
    onChange(next);
  }, 'switch');
  b.setAttribute('role', 'switch');
  b.setAttribute('aria-checked', String(on));
  b.append(el('span', 'knob'));
  return b;
}

/** Name and value side by side, a line for each. */
function facts(items: Array<{ label: string; value: string; key: string }>): HTMLElement {
  const list = el('dl', 'facts');
  for (const { label, value, key } of items) {
    const row = el('div');
    row.dataset.summary = key;
    row.append(el('dt', undefined, label), el('dd', 'value', value));
    list.append(row);
  }
  return list;
}

const SPEAKER = 'M3 9V15H7L13 20V4L7 9Z';
const WAVES = 'M16.5 8.5C18.5 10.5 18.5 13.5 16.5 15.5M19 5.5C22.7 9.2 22.7 14.8 19 18.5';
const CROSS = 'M16.5 9L22 15M22 9L16.5 15';

/** State of the route behind the menus. */
export type Loading = 'loading' | 'failed' | 'done';

const loadingFailed = () => t('Die Strecke konnte nicht geladen werden. Lade die Seite neu oder wähle eine andere.', 'The route could not be loaded. Reload the page or choose another one.');
const wakeRower = () => t('Zieh einmal am Griff, damit dein Rudergerät aufwacht. Die Fahrt beginnt mit dem ersten Schlag.', 'Pull the handle once to wake your rowing machine. The ride begins with the first stroke.');

/** Prepares an element to show a turning ring in place of what it says; the returned function switches that on and off. */
function loadingIn(box: HTMLElement, text: string): (on: boolean) => void {
  const usual = el('span', 'usual');
  usual.append(...box.childNodes);
  box.classList.add('may-load');
  box.append(usual);
  const hint = el('span', 'loading');
  hint.setAttribute('role', 'status');
  const ring = el('span', 'ring');
  ring.setAttribute('aria-hidden', 'true');
  hint.append(ring, text);
  return (on) => {
    if (!on) hint.remove();
    else if (!hint.parentNode) box.append(hint);
  };
}

/** Heads-up display: values while rowing, names of sights, and the board at the left edge that holds all menus. */
export class Hud {
  /** The pause button of the ride was pressed. */
  onPause: () => void = () => undefined;
  /** The sound button of the ride was pressed. */
  onSound: () => void = () => undefined;
  /** The board has opened, closed or changed its width: it covers so many pixels at the left edge. */
  onBoard: (width: number) => void = () => undefined;

  private readonly connection = el('span', 'hud-conn');
  private readonly remaining = el('span', 'hud-remaining');
  private readonly bridge = el('span', 'hud-bridge');
  private readonly values: Record<ValueKey, HTMLElement> = {
    power: el('span', 'value'),
    heartRate: el('span', 'value'),
    pace: el('span', 'value'),
    strokeRate: el('span', 'value'),
    distance: el('span', 'value'),
    time: el('span', 'value'),
  };
  private readonly power: HTMLElement;
  private readonly heartRate: HTMLElement;
  private readonly attribution = el('div', 'hud-attribution');
  private readonly overlay = el('div', 'hud-overlay');
  private readonly live = el('div', 'hud-live');
  private readonly riverBox = el('div', 'hud-river');
  private readonly where = el('div', 'hud-where');
  private readonly pauseButton = button('', () => this.onPause(), 'hud-pause');
  private readonly soundButton = button('', () => this.onSound(), 'hud-sound');
  private readonly sight = new SightName();
  private river: RiverCourse | undefined;
  private trip: Trip | undefined;
  /** Write the words that stay on the page in the language chosen now. */
  private readonly labels: Array<() => void> = [];
  private liveWanted = false;
  /** Corners in which no name may stand, and the scale of the display; read from the layout when needed. */
  private layout: { taken: Rect[]; scale: number } | undefined;
  private loading: Loading = 'done';
  /** Brings an open menu in line with `loading`. */
  private refresh: (() => void) | undefined;

  constructor(root: HTMLElement) {
    root.replaceChildren();

    const lines = el('div', 'lines');
    lines.append(this.remaining, this.bridge, this.connection);
    this.where.append(this.riverBox, lines);

    this.pauseButton.setAttribute('aria-label', 'Pause');
    this.pauseButton.append(svg('svg', { viewBox: '0 0 22 24', 'aria-hidden': 'true' }, svg('path', { d: 'M5 2V22M17 2V22' })));

    this.labels.push(() => this.soundButton.setAttribute('aria-label', t('Geräusche', 'Sounds')));
    this.setSound(true);

    const value = (key: ValueKey, unit: () => string, icon?: SVGElement) => {
      const box = el('div', 'hud-value');
      box.dataset.metric = key;
      const number = el('span', 'number');
      if (icon) number.append(icon);
      number.append(this.values[key]);
      const words = el('span', 'unit');
      this.labels.push(() => (words.textContent = unit()));
      box.append(number, words);
      return box;
    };
    const icon = (viewBox: string, d: string) => svg('svg', { viewBox, 'aria-hidden': 'true' }, svg('path', { d }));
    this.heartRate = value('heartRate', () => t('Puls', 'Heart rate'), icon('0 0 24 22', 'M12 21C5 15 1 11.5 1 6.9C1 3.5 3.6 1 6.8 1C9 1 11 2.2 12 4C13 2.2 15 1 17.2 1C20.4 1 23 3.5 23 6.9C23 11.5 19 15 12 21Z'));
    this.power = value('power', () => t('Watt', 'Watts'), icon('0 0 16 24', 'M10 0L0 14H7L5 24L16 9H9Z'));
    this.power.hidden = this.heartRate.hidden = true;
    const left = el('div', 'hud-values left');
    left.append(this.heartRate, value('pace', () => '/500 m'), value('strokeRate', () => t('Schläge/min', 'Strokes/min')));
    const right = el('div', 'hud-values right');
    right.append(this.power, value('distance', () => t('Meter', 'Metres')), value('time', () => t('Zeit', 'Time')));

    this.live.append(this.sight.element, this.where, this.soundButton, this.pauseButton, left, right);
    this.live.hidden = true;
    this.overlay.hidden = true;
    root.append(this.live, this.attribution, this.overlay);
    this.relabel();
    window.addEventListener('resize', () => {
      this.forgetLayout();
      this.onBoard(this.boardWidth);
    });
    // The names were measured in another typeface until this one is there.
    void document.fonts?.ready.then(() => this.forgetLayout());
  }

  /** After a change of the language; an open menu has to be shown again. */
  relabel(): void {
    for (const write of this.labels) write();
    this.setConnection('disconnected');
    this.forgetLayout();
  }

  /** Shows on the button of the ride whether sound is on. */
  setSound(on: boolean): void {
    this.soundButton.setAttribute('aria-pressed', String(on));
    this.soundButton.replaceChildren(svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: SPEAKER, class: 'body' }), svg('path', { d: on ? WAVES : CROSS })));
  }

  setRoute(trip: Trip, attribution: string[] = []): void {
    this.trip = trip;
    this.river = river(trip, LIVE_RIVER, 0);
    this.riverBox.replaceChildren(this.river.element);
    this.attribution.textContent = attribution.join(' · ');
  }

  /** Shows or hides the values of a ride; an open menu hides them too. */
  showLive(visible: boolean): void {
    this.liveWanted = visible;
    this.syncLive();
  }

  get liveShown(): boolean {
    return !this.live.hidden;
  }

  /** Pixels that a menu covers at the left edge. */
  get boardWidth(): number {
    return this.overlay.hidden ? 0 : ((this.overlay.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0);
  }

  update(v: HudValues): void {
    this.values.pace.textContent = formatPace(v.pace);
    this.values.pace.classList.toggle('none', !v.pace);
    this.power.hidden = v.power === undefined;
    this.values.power.textContent = String(Math.round(v.power ?? 0));
    this.heartRate.hidden = v.heartRate === undefined;
    this.values.heartRate.textContent = formatPulse(v.heartRate ?? 0);
    this.values.strokeRate.textContent = formatStrokeRate(v.strokeRate);
    this.values.distance.textContent = formatMetreNumber(v.distance);
    this.values.time.textContent = formatTime(v.elapsed);
    const goal = this.trip ? tripText(this.trip).goal : '';
    this.remaining.textContent = t(`noch ${formatKm(v.remaining)} bis ${goal}`, `${formatKm(v.remaining)} to ${goal}`);
    // In steps of 10 m, so that the line stays calm.
    this.bridge.textContent = v.bridge ? `${v.bridge.name} in ${formatMetres(Math.ceil(v.bridge.distance / 10) * 10)}` : '';
    this.river?.show(v.distance);
  }

  /** `detail` is appended to the label, e.g. the simulation factor "×10". A plain connection is not worth a line. */
  setConnection(state: HudConnection, detail?: string): void {
    this.connection.dataset.state = state;
    const text = connectionText()[state];
    this.connection.textContent = detail ? `${text} ${detail}` : text;
  }

  /** Whether the name of a sight that is at `at` on the screen has a place now. */
  sightFits(name: string, at: { x: number; y: number }): boolean {
    return this.liveShown && this.placeOf(name, at) !== undefined;
  }

  /** Names a sight in the picture; call every frame while it shows, as the picture moves. */
  showSight(name?: string, at?: { x: number; y: number }): void {
    if (!name || !at) this.sight.show();
    else this.sight.show(name, at, this.placeOf(name, at), this.layout?.scale);
  }

  private placeOf(name: string, at: { x: number; y: number }) {
    if (!this.layout) {
      const corners = [this.where, this.pauseButton, this.soundButton].map((e) => e.getBoundingClientRect());
      const scale = parseFloat(getComputedStyle(this.pauseButton).width) / 60 || 1;
      this.layout = {
        // Room for the longest lines, whatever they say at the moment.
        taken: corners.map((c, i) => ({ x: c.x - 12, y: c.y - 12, width: Math.max(c.width, i === 0 ? 530 * scale : 0) + 24, height: c.height + 24 })),
        scale: Math.min(1, scale) === scale ? Math.max(scale, 0.6) : scale,
      };
    }
    return this.sight.place(at, name, { width: window.innerWidth, height: window.innerHeight }, this.layout.taken, this.layout.scale);
  }

  private forgetLayout(): void {
    this.layout = undefined;
    this.sight.forgetSizes();
  }

  /** A ride can start only when the route is there; the choices in the menus work before. */
  setLoading(state: Loading): void {
    this.loading = state;
    this.refresh?.();
  }

  /** The start screen: all routes with their rivers, the chosen one with the ways to begin. */
  showRoutes(o: RouteOptions): void {
    const board = el('main', 'hud-board');
    board.dataset.screen = 'start';
    const list = el('div', 'routes');
    const failed = el('p', 'warn', loadingFailed());
    failed.setAttribute('role', 'alert');
    let loading: (on: boolean) => void = () => undefined;
    for (const { id, place } of ROUTES) {
      const { length } = COURSES[id];
      const { back, saved } = o.trips[id];
      const { title } = tripText({ route: id, back });
      const text = el('span', 'text');
      const fact = el('span', 'fact', `${formatKm(length)} · ${usualTime(length).replaceAll(' ', '\u00a0')}`);
      text.append(el('span', 'place', place), el('span', 'title', title), fact);
      const chosen = id === o.selected;
      const head = chosen ? el('div', 'head') : button('', () => o.onSelect(id), 'head');
      head.dataset.route = id;
      head.append(text, listRiver({ route: id, back }, saved));
      if (!chosen) {
        list.append(head);
        continue;
      }
      head.setAttribute('aria-current', 'true');
      loading = loadingIn(fact, t('Wird geladen …', 'Loading …'));
      const section = el('section', 'chosen');
      const actions = el('div', 'actions');
      actions.append(failed);
      const ride = (label: string, key: string, resume: boolean, className: string) => {
        const b = button(label, () => o.onRide(resume), className);
        b.dataset.ride = key;
        actions.append(b);
      };
      if (saved === undefined) ride(t('Diese Strecke rudern', 'Row this route'), 'start', false, 'primary');
      else {
        ride(t(`Weiterrudern ab ${formatKm(saved)}`, `Row on from ${formatKm(saved)}`), 'resume', true, 'primary');
        ride(t('Von vorne beginnen', 'Start from the beginning'), 'restart', false, 'secondary');
      }
      const turned = button(`${t('Umgekehrt fahren', 'Row it the other way')}: ${tripText({ route: id, back: !back }).title}`, o.onReverse, 'link turn');
      turned.dataset.action = 'reverse';
      turned.prepend(svg('svg', { viewBox: '0 0 24 20', 'aria-hidden': 'true' }, svg('path', { d: 'M2 6H21L16 1M22 14H3L8 19' })));
      actions.append(turned);
      section.append(head, actions);
      list.append(section);
    }
    const foot = el('footer');
    foot.append(el('span', undefined, t('Alle Flussläufe im selben Maßstab', 'All rivers drawn to the same scale')));
    const links = el('div', 'links');
    if (o.onLanguage) links.append(languageMenu(o.onLanguage));
    if (o.onSources) {
      const sources = button(t('Über die App', 'About the app'), o.onSources, 'link');
      sources.dataset.action = 'sources';
      links.append(sources);
    }
    foot.append(links);
    board.append(el('h1', undefined, t('Wohin heute?', 'Where to today?')), list, foot);
    this.showBoard(board);
    this.refresh = () => {
      loading(this.loading === 'loading');
      failed.hidden = this.loading !== 'failed';
    };
    this.refresh();
  }

  showConnect(o: ConnectOptions): void {
    const board = el('main', 'hud-board');
    board.dataset.screen = 'connect';
    const { length } = COURSES[o.trip.route];

    const header = el('header');
    const back = button(t('Andere Strecke', 'Other route'), o.onBack, 'back');
    back.prepend(svg('svg', { viewBox: '0 0 12 20', 'aria-hidden': 'true' }, svg('path', { d: 'M10 2L2 10L10 18' })));
    const line = el('div', 'head');
    const text = el('span', 'text');
    if (o.from === undefined) text.append(el('span', 'fact', formatKm(length)), el('span', 'fact', usualTime(length)));
    else text.append(el('span', 'fact', t(`weiter ab ${formatKm(o.from)}`, `on from ${formatKm(o.from)}`)), el('span', 'fact', t(`noch ${formatKm(length - o.from)}`, `${formatKm(length - o.from)} to go`)));
    text.prepend(el('span', 'place', ROUTES.find((r) => r.id === o.trip.route)!.place));
    line.append(text, listRiver(o.trip, o.from));
    header.append(back, el('h1', undefined, tripText(o.trip).title), line);

    const body = el('div', 'body');
    if (o.light) body.append(choiceRow(t('Licht', 'Light'), 'light', o.light));
    if (o.weather) body.append(choiceRow(t('Wetter', 'Weather'), 'weather', o.weather));
    if (o.sound) body.append(choiceRow(t('Geräusche', 'Sounds'), 'sound', o.sound));
    if (o.names) {
      const names = switchRow(t('Namen im Bild zeigen', 'Show names in the picture'), o.names.on, o.names.onChange);
      names.dataset.action = 'names';
      body.append(names);
    }

    const actions = el('div', 'actions');
    const status = el('p');
    status.setAttribute('role', 'status');
    actions.append(status);
    if (o.message) {
      const message = el('p', 'warn', o.message);
      message.setAttribute('role', 'alert');
      actions.append(message);
    }
    if (o.bluetooth && !o.bluetooth.ok) {
      const p = el('p', 'warn', bluetoothProblem()[o.bluetooth.reason]);
      p.dataset.notice = 'unsupported';
      actions.append(p);
      if (o.onRequirements) {
        const more = button(t('Systemvoraussetzungen', 'System requirements'), o.onRequirements, 'link');
        more.dataset.action = 'requirements';
        actions.append(more);
      }
    }
    const { connected } = o;
    const bt = connected ? button(connected.name ? t(`Losrudern mit ${connected.name}`, `Start rowing with ${connected.name}`) : t('Losrudern', 'Start rowing'), connected.onRide, 'primary') : button(t('Rudergerät verbinden', 'Connect rowing machine'), o.onBluetooth, 'primary');
    bt.dataset.action = connected ? 'row' : 'bluetooth';
    const sim = button(t('Simulation starten', 'Start simulation'), o.onSimulation, 'secondary');
    sim.dataset.action = 'simulation';
    const rides = connected || o.bluetooth?.ok ? [bt, sim] : [sim];
    bt.disabled = true;
    actions.append(bt, sim);
    if (connected) {
      const off = button(t('Trennen', 'Disconnect'), connected.onDisconnect, 'link');
      off.dataset.action = 'disconnect';
      actions.append(off);
    } else if (o.onAllDevices && o.bluetooth?.ok) {
      const all = button(t('Nicht in der Liste? Alle Bluetooth-Geräte zeigen', 'Not in the list? Show all Bluetooth devices'), o.onAllDevices, 'link');
      rides.push(all);
      actions.append(all);
    }
    body.append(actions);
    board.append(header, body);
    if (o.protocol && !connected) board.append(choiceMenu(t('Protokoll', 'Protocol'), 'protocol', o.protocol));
    this.showBoard(board);
    const loading = loadingIn(rides[0], t('Strecke wird geladen …', 'Loading the route …'));
    this.refresh = () => {
      loading(this.loading === 'loading');
      status.textContent = this.loading === 'failed' ? loadingFailed() : wakeRower();
      status.classList.toggle('warn', this.loading === 'failed');
      // What went wrong is more urgent than how to begin.
      status.hidden = this.loading !== 'failed' && (o.message !== undefined || o.bluetooth?.ok === false);
      for (const b of rides) b.disabled = this.loading !== 'done';
    };
    this.refresh();
  }

  /** The list of all sources and licences. */
  showSources(onBack: () => void): void {
    const page = createSourcesPage(onBack);
    this.showBoard(page);
    page.querySelector<HTMLElement>('.body')!.focus({ preventScroll: true });
  }

  /** The ride stands still, e.g. in a pause or after a lost connection: where it stands and the ways on. */
  showHalt({ id, title, text, ride, buttons, note }: HaltOptions): void {
    const board = el('main', 'hud-board');
    board.dataset.notice = id;
    const message = el('p', 'lead', text);
    message.setAttribute('role', 'alert');
    board.append(el('h1', undefined, title), message);
    if (ride) {
      const picture = el('div', 'wide');
      picture.append(river(ride.trip, BOARD_RIVER, ride.distance).element);
      board.append(
        picture,
        facts([
          { label: t('Gerudert', 'Rowed'), value: formatMetres(ride.distance), key: 'distance' },
          { label: t(`Noch bis ${tripText(ride.trip).goal}`, `Still to ${tripText(ride.trip).goal}`), value: formatMetres(ride.remaining), key: 'remaining' },
          { label: t('Zeit', 'Time'), value: formatTime(ride.elapsed), key: 'time' },
        ]),
      );
    }
    const actions = el('div', 'actions');
    actions.append(...buttons.map((b, i) => button(b.label, b.onClick, i > 0 ? 'secondary' : 'primary')));
    if (note) actions.append(el('p', 'note', note));
    board.append(actions);
    this.showBoard(board);
  }

  showFinish(summary: SessionSummary, trip: Trip, onStart: () => void): void {
    const { goal } = tripText(trip);
    const board = el('main', 'hud-board');
    board.dataset.screen = 'finish';
    const header = el('header');
    const picture = el('div', 'wide');
    picture.append(river(trip, BOARD_RIVER, COURSES[trip.route].length).element);
    header.append(el('h1', undefined, t(`${goal} erreicht`, `You have reached ${goal}`)), picture);
    const time = el('div', 'time');
    time.dataset.summary = 'time';
    time.append(el('span', 'value', formatTime(summary.elapsed)), el('span', 'unit', summary.elapsed < 3600 ? t('Minuten', 'minutes') : t('Stunden', 'hours')));
    const actions = el('div', 'actions');
    actions.append(button(t('Zur Streckenwahl', 'Choose a route'), onStart, 'primary'));
    board.append(
      header,
      time,
      facts([
        { label: t('Strecke', 'Distance'), value: formatMetres(summary.distance), key: 'distance' },
        { label: t('Pace im Schnitt', 'Average pace'), value: `${formatPace(summary.avgPace)} /500 m`, key: 'avgPace' },
        { label: t('Schläge im Schnitt', 'Average stroke rate'), value: `${formatStrokeRate(summary.avgStrokeRate)} ${t('pro Minute', 'per minute')}`, key: 'avgStrokeRate' },
        ...(summary.avgPower === undefined ? [] : [{ label: t('Leistung im Schnitt', 'Average power'), value: `${Math.round(summary.avgPower)} ${t('Watt', 'watts')}`, key: 'avgPower' }]),
        ...(summary.avgHeartRate === undefined ? [] : [{ label: t('Puls im Schnitt', 'Average heart rate'), value: `${Math.round(summary.avgHeartRate)} ${t('pro Minute', 'per minute')}`, key: 'avgHeartRate' }]),
      ]),
      actions,
    );
    this.showBoard(board);
  }

  hideOverlay(): void {
    if (this.overlay.hidden) return;
    this.refresh = undefined;
    this.overlay.hidden = true;
    this.overlay.replaceChildren();
    this.syncLive();
    this.onBoard(0);
  }

  private showBoard(board: HTMLElement): void {
    this.refresh = undefined;
    this.overlay.replaceChildren(board);
    this.overlay.hidden = false;
    this.syncLive();
    this.onBoard(this.boardWidth);
  }

  private syncLive(): void {
    const hidden = !this.liveWanted || !this.overlay.hidden;
    if (this.live.hidden !== hidden) this.layout = undefined;
    this.live.hidden = hidden;
    if (hidden) this.sight.show();
  }
}
