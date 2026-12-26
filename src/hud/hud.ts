import './hud.css';
import type { BluetoothSupport } from '../rower/bleRower';
import type { ConnectionState } from '../rower/rowerSource';
import type { SessionSummary } from '../session/session';
import { formatKm, formatMetreNumber, formatMetres, formatPace, formatStrokeRate, formatTime } from './format';
import { createSourcesPage } from './sourcesPage';

export interface HudValues {
  distance: number;
  remaining: number;
  elapsed: number;
  pace: number | undefined;
  strokeRate: number | undefined;
}

export type HudConnection = ConnectionState | 'simulated';

type TileKey = 'pace' | 'strokeRate' | 'distance' | 'time';

export interface Choice {
  /** `hint` is shown below a menu while the option is chosen. */
  options: ReadonlyArray<{ id: string; label: string; hint?: string }>;
  selected: string;
  onSelect(id: string): void;
}

export interface StartOptions {
  /** Undefined while the check is still running. */
  bluetooth: BluetoothSupport | undefined;
  onBluetooth(): void;
  onSimulation(): void;
  /** Connect with a picker that shows every Bluetooth device; the button appears only when given. */
  onAllDevices?(): void;
  /** Choice of the Bluetooth protocol. */
  protocol?: Choice;
  /** Shown under the buttons, e.g. after a failed connection attempt. */
  message?: string;
  /** Choice of the light mood. */
  light?: Choice;
  /** Choice of the weather. */
  weather?: Choice;
  /** Choice of the route. */
  route?: Choice;
  /** An unfinished ride on this route: asks whether to go on with it. */
  saved?: { distance: number; elapsed: number; resume: boolean; onSelect(resume: boolean): void };
  /** Opens the list of sources and licences; the button appears only when given. */
  onSources?(): void;
}

const CONNECTION_TEXT: Record<HudConnection, string> = {
  connected: 'Verbunden',
  connecting: 'Verbinde…',
  disconnected: 'Getrennt',
  simulated: 'Simulation',
};

const BLUETOOTH_PROBLEM: Record<Exclude<BluetoothSupport, { ok: true }>['reason'], string> = {
  'insecure-context': 'Bluetooth braucht eine sichere Verbindung. Öffne die App über https:// oder localhost.',
  'no-web-bluetooth': 'Dieser Browser unterstützt kein Web Bluetooth. Verwende Chrome auf Android oder am Desktop.',
  'no-adapter': 'Kein Bluetooth verfügbar. Schalte Bluetooth ein und lade die Seite neu.',
};

/** Small DOM helper: element with class and optional text. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(label: string, onClick: () => void, secondary = false): HTMLButtonElement {
  const b = el('button', secondary ? 'secondary' : undefined, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** A row of buttons of which one is chosen; each carries its id as `data-<key>`. */
function choiceRow(label: string, key: string, { options, selected, onSelect }: Choice): HTMLElement {
  const row = el('div', 'hud-choice');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', label);
  row.append(el('span', undefined, label));
  const buttons = options.map((option) => {
    const b = button(option.label, () => {
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === b));
      onSelect(option.id);
    }, true);
    b.dataset[key] = option.id;
    b.setAttribute('aria-pressed', String(option.id === selected));
    return b;
  });
  row.append(...buttons);
  return row;
}

/** A menu for choices with too many or too long names for buttons. */
function choiceMenu(label: string, key: string, { options, selected, onSelect }: Choice): HTMLElement {
  const box = el('div', 'hud-menu');
  const row = el('label', 'hud-choice');
  const select = el('select');
  select.dataset[key] = '';
  for (const { id, label: text } of options) {
    const option = el('option', undefined, text);
    option.value = id;
    option.selected = id === selected;
    select.append(option);
  }
  const hint = el('p', 'hint');
  const showHint = () => {
    hint.textContent = options.find((o) => o.id === select.value)?.hint ?? '';
  };
  select.addEventListener('change', () => {
    showHint();
    onSelect(select.value);
  });
  showHint();
  row.append(el('span', undefined, label), select);
  box.append(row, hint);
  return box;
}

/** State of the route behind the start screen. */
export type Loading = 'loading' | 'failed' | 'done';

const START_TEXT: Record<Loading, string> = {
  loading: 'Strecke wird geladen …',
  failed: 'Die Strecke konnte nicht geladen werden. Lade die Seite neu oder wähle eine andere.',
  done: 'Verbinde dein Rudergerät oder starte eine Simulation.',
};

/** Heads-up display: live metrics, route progress, connection state, notices and the finish screen. */
export class Hud {
  private readonly routeName = el('span', 'hud-name');
  private readonly connection = el('span', 'hud-conn');
  private readonly remainingValue = el('div', 'value');
  private readonly remainingLabel = el('div', 'label');
  private readonly tiles: Record<TileKey, HTMLElement> = {
    pace: el('div', 'value'),
    strokeRate: el('div', 'value'),
    distance: el('div', 'value'),
    time: el('div', 'value'),
  };
  private readonly attribution = el('div', 'hud-attribution');
  private readonly overlay = el('div', 'hud-overlay');
  private readonly live = el('div', 'hud-live');
  private loading: Loading = 'done';
  /** Brings the start screen in line with `loading`, while it is open. */
  private refreshStart: (() => void) | undefined;

  constructor(root: HTMLElement) {
    root.replaceChildren();

    const top = el('div', 'hud-top');
    const route = el('div', 'hud-route');
    route.append(this.routeName, this.connection);
    const remaining = el('div', 'hud-remaining');
    remaining.append(this.remainingValue, this.remainingLabel);
    top.append(route, remaining);

    const tiles = el('div', 'hud-tiles');
    const tile = (key: TileKey, label: string, primary = false) => {
      const t = el('div', primary ? 'hud-tile primary' : 'hud-tile');
      t.dataset.metric = key;
      t.append(el('div', 'label', label), this.tiles[key]);
      tiles.append(t);
    };
    tile('pace', 'Pace /500m', true);
    tile('strokeRate', 'Schlagzahl spm');
    tile('distance', 'Distanz m');
    tile('time', 'Zeit');

    this.live.append(top, tiles);
    this.live.hidden = true;
    this.overlay.hidden = true;
    root.append(this.live, this.attribution, this.overlay);
    this.setConnection('disconnected');
  }

  setRoute(name: string, endLabel: string, attribution: string[]): void {
    this.routeName.textContent = name;
    this.remainingLabel.textContent = `bis ${endLabel}`;
    this.attribution.textContent = attribution.join(' · ');
  }

  /** Shows or hides the live metrics (hidden on start and finish screens). */
  showLive(visible: boolean): void {
    this.live.hidden = !visible;
  }

  update(v: HudValues): void {
    this.tiles.pace.textContent = formatPace(v.pace);
    this.tiles.strokeRate.textContent = formatStrokeRate(v.strokeRate);
    this.tiles.distance.textContent = formatMetreNumber(v.distance);
    this.tiles.time.textContent = formatTime(v.elapsed);
    this.remainingValue.textContent = formatKm(v.remaining);
  }

  /** `detail` is appended to the label, e.g. the simulation factor "×10". */
  setConnection(state: HudConnection, detail?: string): void {
    this.connection.dataset.state = state;
    this.connection.textContent = detail ? `${CONNECTION_TEXT[state]} ${detail}` : CONNECTION_TEXT[state];
  }

  /** A ride can start only when the route is there; the choices on the start screen work before. */
  setLoading(state: Loading): void {
    this.loading = state;
    this.refreshStart?.();
  }

  showStart(o: StartOptions): void {
    const card = el('div', 'hud-card');
    card.dataset.screen = 'start';
    const status = el('p');
    status.setAttribute('role', 'status');
    card.append(el('h1', undefined, this.routeName.textContent ?? ''), status);
    if (o.route) card.append(choiceRow('Strecke', 'route', o.route));
    if (o.saved) {
      const { distance, elapsed, resume, onSelect } = o.saved;
      const box = el('div', 'hud-saved');
      box.append(
        el('p', undefined, `Hier hast du nach ${formatKm(distance)} und ${formatTime(elapsed)} aufgehört. Fortsetzen oder neu starten?`),
        choiceRow('Fahrt', 'ride', {
          options: [
            { id: 'resume', label: 'Fortsetzen' },
            { id: 'restart', label: 'Neu starten' },
          ],
          selected: resume ? 'resume' : 'restart',
          onSelect: (id) => onSelect(id === 'resume'),
        }),
      );
      card.append(box);
    }
    const actions = el('div', 'hud-actions');
    const bt = button('Rudergerät verbinden', o.onBluetooth);
    const sim = button('Simulation starten', o.onSimulation, true);
    const rides = o.bluetooth?.ok ? [bt, sim] : [sim];
    bt.disabled = true;
    actions.append(bt, sim);
    card.append(actions);
    if (o.message) card.append(el('p', 'warn', o.message));
    if (o.onAllDevices && o.bluetooth?.ok) {
      const all = button('Nicht in der Liste? Alle Bluetooth-Geräte zeigen', o.onAllDevices, true);
      all.classList.add('small');
      rides.push(all);
      card.append(all);
    }
    if (o.protocol) card.append(choiceMenu('Protokoll', 'protocol', o.protocol));
    if (o.light) card.append(choiceRow('Licht', 'light', o.light));
    if (o.weather) card.append(choiceRow('Wetter', 'weather', o.weather));
    if (o.bluetooth && !o.bluetooth.ok) {
      const p = el('p', 'warn', BLUETOOTH_PROBLEM[o.bluetooth.reason]);
      p.dataset.notice = 'unsupported';
      card.append(p);
    }
    if (o.onSources) {
      const sources = button('Quellen & Lizenzen', o.onSources, true);
      sources.classList.add('small');
      sources.dataset.action = 'sources';
      card.append(sources);
    }
    this.showOverlay(card, true);
    this.refreshStart = () => {
      status.textContent = START_TEXT[this.loading];
      status.classList.toggle('warn', this.loading === 'failed');
      for (const b of rides) b.disabled = this.loading !== 'done';
    };
    this.refreshStart();
  }

  /** The list of all sources and licences. */
  showSources(onBack: () => void): void {
    const page = createSourcesPage(onBack);
    this.showOverlay(page, true);
    page.querySelector<HTMLElement>('.body')!.focus({ preventScroll: true });
  }

  /** A notice in the middle of the screen, e.g. a lost connection, with optional actions, the first one highlighted. */
  showNotice(id: string, text: string, ...buttons: Array<{ label: string; onClick: () => void }>): void {
    const card = el('div', 'hud-card');
    card.dataset.notice = id;
    card.append(el('p', 'warn', text));
    if (buttons.length > 0) {
      const actions = el('div', 'hud-actions');
      actions.append(...buttons.map((b, i) => button(b.label, b.onClick, i > 0)));
      card.append(actions);
    }
    this.showOverlay(card, false);
  }

  showFinish(summary: SessionSummary, endLabel: string, onStart: () => void): void {
    const card = el('div', 'hud-card');
    card.dataset.screen = 'finish';
    card.append(el('h2', undefined, `Geschafft: ${endLabel} erreicht!`));
    const grid = el('div', 'hud-summary');
    const item = (label: string, value: string, key: string) => {
      const box = el('div');
      box.dataset.summary = key;
      box.append(el('div', 'label', label), el('div', 'value', value));
      grid.append(box);
    };
    item('Distanz', formatMetres(summary.distance), 'distance');
    item('Zeit', formatTime(summary.elapsed), 'time');
    item('Ø Pace /500m', formatPace(summary.avgPace), 'avgPace');
    item('Ø Schlagzahl spm', formatStrokeRate(summary.avgStrokeRate), 'avgStrokeRate');
    const actions = el('div', 'hud-actions');
    actions.append(button('Zum Startbildschirm', onStart));
    card.append(grid, actions);
    this.showOverlay(card, true);
  }

  hideOverlay(): void {
    this.overlay.hidden = true;
    this.overlay.replaceChildren();
  }

  private showOverlay(card: HTMLElement, dim: boolean): void {
    this.refreshStart = undefined;
    this.overlay.className = dim ? 'hud-overlay dim' : 'hud-overlay';
    this.overlay.replaceChildren(card);
    this.overlay.hidden = false;
  }
}
