// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatKm, formatMetres, formatPace, formatStrokeRate, formatTime } from '../src/hud/format';
import { Hud, type ConnectOptions, type RouteOptions } from '../src/hud/hud';
import { checkBluetoothSupport } from '../src/rower/bleRower';
import { PROTOCOLS, protocolLabel } from '../src/rower/protocols';
import { ROUTES, type Trip } from '../src/route/routes';

describe('formatting', () => {
  it('formats pace as m:ss per 500 m', () => {
    expect(formatPace(130)).toBe('2:10');
    expect(formatPace(119.6)).toBe('2:00');
  });

  it('shows a placeholder for a missing or zero pace (boat stopped)', () => {
    expect(formatPace(undefined)).toBe('–:––');
    expect(formatPace(0)).toBe('–:––');
  });

  it('formats stroke rate, time and distances', () => {
    expect(formatStrokeRate(22)).toBe('22');
    expect(formatStrokeRate(undefined)).toBe('–');
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(754)).toBe('12:34');
    expect(formatTime(3725)).toBe('1:02:05');
    // de-AT groups thousands with a (narrow) no-break space.
    expect(formatMetres(2345.9)).toMatch(/^2\s345 m$/);
    // Spec scenario "mid-route": 4000 m rowed of 13000 m -> 9.0 km remaining (de-AT decimal comma).
    expect(formatKm(13000 - 4000)).toBe('9,0 km');
  });
});

const DANUBE: Trip = { route: 'linz-ottensheim', back: false };

function makeHud(trip = DANUBE): { hud: Hud; root: HTMLElement } {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const hud = new Hud(root);
  hud.setRoute(trip, ['© OpenStreetMap contributors (ODbL)', 'DGM Österreich']);
  hud.showLive(true);
  return { hud, root };
}

const q = <T extends HTMLElement = HTMLButtonElement>(root: HTMLElement, selector: string) => root.querySelector<T>(selector)!;
const status = (root: HTMLElement) => q<HTMLElement>(root, '[role=status]');

describe('start screen: routes (new-hud-and-menus)', () => {
  const show = (hud: Hud, more: Partial<RouteOptions> = {}) => {
    const calls = { onSelect: vi.fn(), onReverse: vi.fn(), onRide: vi.fn() };
    hud.showRoutes({
      selected: 'linz-ottensheim',
      trips: { 'linz-ottensheim': { back: false }, 'london-thames': { back: false }, geirangerfjord: { back: false }, 'sydney-harbour': { back: false } },
      ...calls,
      ...more,
    });
    return calls;
  };

  it('shows every route with length and time, and marks the chosen one', () => {
    const { hud, root } = makeHud();
    const { onSelect, onRide } = show(hud);
    expect(root.querySelectorAll('[data-route] .river')).toHaveLength(ROUTES.length);
    const chosen = q(root, '[data-route=linz-ottensheim]');
    expect(chosen.getAttribute('aria-current')).toBe('true');
    expect(chosen.textContent!.replaceAll('\u00a0', ' ')).toBe('LinzLinz bis Ottensheim13,5 km · etwa 1 Stunde');
    expect([...root.querySelectorAll('[data-route] .place')].map((e) => e.textContent)).toEqual(['Linz', 'London', 'Norwegen', 'Sydney']);
    q(root, '[data-route=london-thames]').click();
    expect(onSelect).toHaveBeenCalledWith('london-thames');
    q(root, '[data-ride=start]').click();
    expect(onRide).toHaveBeenCalledWith(false);
  });

  it('asks for an unfinished ride whether to go on (save-ride-progress)', () => {
    const { hud, root } = makeHud();
    const { onRide } = show(hud, { trips: { 'linz-ottensheim': { back: false, saved: 4210 }, 'london-thames': { back: false }, geirangerfjord: { back: false }, 'sydney-harbour': { back: false } } });
    expect(q(root, '[data-ride=resume]').textContent).toBe('Weiterrudern ab 4,2 km');
    expect(root.querySelector('[data-ride=start]')).toBeNull();
    q(root, '[data-ride=resume]').click();
    expect(onRide).toHaveBeenLastCalledWith(true);
    q(root, '[data-ride=restart]').click();
    expect(onRide).toHaveBeenLastCalledWith(false);
  });

  it('offers the other direction and names routes in the direction they are rowed in', () => {
    const { hud, root } = makeHud();
    const { onReverse } = show(hud, { trips: { 'linz-ottensheim': { back: false }, 'london-thames': { back: true }, geirangerfjord: { back: false }, 'sydney-harbour': { back: false } } });
    expect(q(root, '[data-action=reverse]').textContent).toBe('Umgekehrt fahren: Ottensheim bis Linz');
    expect(q(root, '[data-route=london-thames] .title').textContent).toBe('Tower Bridge bis Westminster');
    q(root, '[data-action=reverse]').click();
    expect(onReverse).toHaveBeenCalledOnce();
  });

  it('draws no course much higher than a wide one, or it would cover the picture (add-sydney-route)', () => {
    for (const { id } of ROUTES) {
      const { hud, root } = makeHud();
      hud.setRoute({ route: id, back: false });
      const [, , , height] = root.querySelector('.river')!.getAttribute('viewBox')!.split(' ').map(Number);
      expect(height, id).toBeLessThan(120);
    }
  });

  it('offers the sources only where the app can open them', () => {
    const { hud, root } = makeHud();
    show(hud);
    expect(root.querySelector('[data-action=sources]')).toBeNull();
    const onSources = vi.fn();
    show(hud, { onSources });
    q(root, '[data-action=sources]').click();
    expect(onSources).toHaveBeenCalledOnce();
  });

  it('leaves the choice when the route could not be loaded', () => {
    const { hud, root } = makeHud();
    const failed = () => q<HTMLElement>(root, '[role=alert]');
    hud.setLoading('loading');
    show(hud);
    expect(failed().hidden).toBe(true);
    hud.setLoading('failed');
    expect(failed().hidden).toBe(false);
    expect(failed().textContent).toContain('konnte nicht geladen werden');
    expect(root.querySelector('.loading')).toBeNull();
    expect(q(root, '[data-route=geirangerfjord]').disabled).toBe(false);
  });

  it('shows at the chosen route that it loads, and lets the user go on meanwhile', () => {
    const { hud, root } = makeHud();
    hud.setLoading('loading');
    const { onRide } = show(hud);
    expect(q<HTMLElement>(root, '[data-route=linz-ottensheim] .loading').textContent).toBe('Wird geladen …');
    expect(root.querySelectorAll('.loading')).toHaveLength(1);
    q(root, '[data-ride=start]').click();
    expect(onRide).toHaveBeenCalledOnce();
    hud.setLoading('done');
    expect(root.querySelector('.loading')).toBeNull();
  });

  it('knows the names of the routes before they are loaded', () => {
    for (const { id, name } of ROUTES) expect(name).toBe((JSON.parse(readFileSync(`public/routes/${id}/route.json`, 'utf8')) as { name: string }).name);
  });
});

describe('second menu: rowing machine, light and weather (new-hud-and-menus)', () => {
  const show = (hud: Hud, more: Partial<ConnectOptions> = {}) => {
    const calls = { onBack: vi.fn(), onBluetooth: vi.fn(), onSimulation: vi.fn() };
    hud.showConnect({ trip: DANUBE, bluetooth: { ok: true }, ...calls, ...more });
    return calls;
  };
  const bt = (root: HTMLElement) => q(root, '[data-action=bluetooth]');
  const sim = (root: HTMLElement) => q(root, '[data-action=simulation]');
  const all = (root: HTMLElement) => [...root.querySelectorAll('button')].find((b) => b.textContent!.includes('Alle Bluetooth-Geräte'));

  it('says what is about to be rowed and leads back', () => {
    const { hud, root } = makeHud();
    const { onBack } = show(hud, { from: 4210 });
    const header = q<HTMLElement>(root, '[data-screen=connect] header');
    expect(header.textContent).toContain('Linz bis Ottensheim');
    expect(header.textContent).toContain('weiter ab 4,2 km');
    expect(header.textContent).toContain('noch 9,3 km');
    q(root, '.back').click();
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('offers a ride only when the route is there', () => {
    const { hud, root } = makeHud();
    hud.setLoading('loading');
    const { onBluetooth, onSimulation } = show(hud, { onAllDevices: vi.fn() });
    const off = () => [bt(root), sim(root), all(root)!].map((b) => b.disabled);
    expect(q<HTMLElement>(bt(root), '.loading').textContent).toContain('wird geladen');
    expect(root.querySelectorAll('.loading')).toHaveLength(1);
    expect(off()).toEqual([true, true, true]);
    hud.setLoading('done');
    expect(root.querySelector('.loading')).toBeNull();
    expect(off()).toEqual([false, false, false]);
    bt(root).click();
    sim(root).click();
    expect(onBluetooth).toHaveBeenCalledOnce();
    expect(onSimulation).toHaveBeenCalledOnce();
    hud.setLoading('failed');
    expect(off()).toEqual([true, true, true]);
  });

  it('explains an unsupported browser and still offers the simulation (3.5)', () => {
    const { hud, root } = makeHud();
    show(hud, { bluetooth: { ok: false, reason: 'no-web-bluetooth' }, onAllDevices: vi.fn() });
    expect(q(root, '[data-notice=unsupported]').textContent).toContain('Chrome auf Android');
    expect(bt(root).disabled).toBe(true);
    expect(sim(root).disabled).toBe(false);
    expect(all(root)).toBeUndefined();
  });

  it('keeps the Bluetooth button off while the check is running', () => {
    const { hud, root } = makeHud();
    show(hud, { bluetooth: undefined });
    expect(bt(root).disabled).toBe(true);
    expect(root.querySelector('[data-notice=unsupported]')).toBeNull();
  });

  it('offers to row at once with a machine that is connected, and to disconnect it (keep-rower-connected)', () => {
    const { hud, root } = makeHud();
    const connected = { name: 'MR380', onRide: vi.fn(), onDisconnect: vi.fn() };
    const protocol = { options: [{ id: 'auto', label: 'Automatisch' }], selected: 'auto', onSelect: vi.fn() };
    hud.setLoading('loading');
    show(hud, { connected, protocol, onAllDevices: vi.fn() });
    const row = q(root, '[data-action=row]');
    expect(row.textContent).toContain('Losrudern mit MR380');
    expect(row.disabled).toBe(true);
    // Disconnecting does not have to wait for the route.
    q(root, '[data-action=disconnect]').click();
    expect(connected.onDisconnect).toHaveBeenCalledOnce();
    hud.setLoading('done');
    row.click();
    expect(connected.onRide).toHaveBeenCalledOnce();
    expect(sim(root).disabled).toBe(false);
    expect(bt(root)).toBeNull();
    expect(all(root)).toBeUndefined();
    expect(root.textContent).not.toContain('Protokoll');

    show(hud, { connected: { ...connected, name: undefined } });
    expect(q(root, '[data-action=row]').textContent).toBe('Losrudern');
    show(hud, { protocol });
    expect(bt(root).textContent).toBe('Rudergerät verbinden');
    expect(root.querySelector('[data-action=disconnect]')).toBeNull();
    expect(root.textContent).toContain('Protokoll');
  });

  it('offers all devices only when asked to', () => {
    const { hud, root } = makeHud();
    show(hud);
    expect(all(root)).toBeUndefined();
    const onAllDevices = vi.fn();
    show(hud, { onAllDevices });
    all(root)!.click();
    expect(onAllDevices).toHaveBeenCalledOnce();
  });

  it('shows what went wrong in place of how to begin', () => {
    const { hud, root } = makeHud();
    show(hud, { message: 'Verbindung fehlgeschlagen.' });
    expect(q(root, '[role=alert]').textContent).toBe('Verbindung fehlgeschlagen.');
    expect(status(root).hidden).toBe(true);
  });

  it('offers the protocols on demand, with the note about untested ones', () => {
    const { hud, root } = makeHud();
    const onSelect = vi.fn();
    show(hud, {
      protocol: {
        options: [{ id: 'auto', label: 'Automatisch', hint: 'Erkennt es' }, ...PROTOCOLS.map((p) => ({ id: p.id, label: protocolLabel(p), hint: p.machines }))],
        selected: 'auto',
        onSelect,
      },
    });
    const rare = q<HTMLElement>(root, '.rare');
    expect(rare.textContent).toContain('Protokoll: Automatisch');
    expect(q<HTMLElement>(rare, '.menu').hidden).toBe(true);
    q(rare, 'button').click();
    expect(q<HTMLElement>(rare, '.menu').hidden).toBe(false);
    const select = q<HTMLSelectElement>(rare, 'select');
    expect([...select.options].map((o) => o.textContent)).toContain('Concept2 PM5 (ungetestet)');
    select.value = 'smartrow';
    select.dispatchEvent(new Event('change'));
    expect(onSelect).toHaveBeenCalledWith('smartrow');
    expect(q(rare, '.hint').textContent).toMatch(/WaterRower/);
  });

  it('offers the sounds and marks the chosen one', () => {
    const { hud, root } = makeHud();
    const onSelect = vi.fn();
    show(hud, { sound: { options: [{ id: 'all', label: 'Alles' }, { id: 'surroundings', label: 'Nur Umgebung' }, { id: 'off', label: 'Aus' }], selected: 'all', onSelect } });
    expect(q(root, '[data-sound=all]').getAttribute('aria-pressed')).toBe('true');
    q(root, '[data-sound=surroundings]').click();
    expect(onSelect).toHaveBeenCalledWith('surroundings');
    expect(q(root, '[data-sound=all]').getAttribute('aria-pressed')).toBe('false');
  });

  it('has a sound button in the ride that shows its state', () => {
    const { hud, root } = makeHud();
    hud.onSound = vi.fn();
    const b = q(root, '.hud-sound');
    b.click();
    expect(hud.onSound).toHaveBeenCalledOnce();
    expect(b.getAttribute('aria-pressed')).toBe('true');
    hud.setSound(false);
    expect(b.getAttribute('aria-pressed')).toBe('false');
    expect(b.getAttribute('aria-label')).toBe('Geräusche');
  });

  it('switches light and the names in the picture', () => {
    const { hud, root } = makeHud();
    const onSelect = vi.fn();
    const onChange = vi.fn();
    show(hud, { light: { options: [{ id: 'noon', label: 'Mittag' }, { id: 'evening', label: 'Abend' }], selected: 'noon', onSelect }, names: { on: true, onChange } });
    q(root, '[data-light=evening]').click();
    expect(onSelect).toHaveBeenCalledWith('evening');
    expect(['noon', 'evening'].map((id) => q(root, `[data-light=${id}]`).getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    const names = q(root, '[data-action=names]');
    names.click();
    expect(names.getAttribute('aria-checked')).toBe('false');
    expect(onChange).toHaveBeenLastCalledWith(false);
  });
});

describe('sources and licences', () => {
  it('replaces the start screen and leads back', () => {
    const { hud, root } = makeHud();
    const onBack = vi.fn();
    hud.showSources(onBack);
    const page = q<HTMLElement>(root, '[data-screen=sources]');
    expect(document.activeElement).toBe(page.querySelector('.body'));
    page.querySelector('button')!.click();
    expect(onBack).toHaveBeenCalledOnce();
    hud.setLoading('done');
    expect(root.querySelector('[data-screen=sources]')).not.toBeNull();
  });
});

describe('ride that stands still', () => {
  it('says where the ride stands and offers every way on as a button', () => {
    const { hud, root } = makeHud();
    const [again, leave] = [vi.fn(), vi.fn()];
    hud.showHalt({
      id: 'disconnected',
      title: 'Verbindung verloren',
      text: 'Verbinde es neu.',
      ride: { trip: DANUBE, distance: 1400, remaining: 12088, elapsed: 372 },
      buttons: [{ label: 'Neu verbinden', onClick: again }, { label: 'Fahrt beenden', onClick: leave }],
      note: 'Dein Stand bleibt gespeichert.',
    });
    const board = q<HTMLElement>(root, '[data-notice=disconnected]');
    expect(q(board, '[data-summary=distance] .value').textContent).toMatch(/^1\s400 m$/);
    expect(q(board, '[data-summary=remaining]').textContent).toContain('Noch bis Ottensheim');
    expect(q(board, '[data-summary=time] .value').textContent).toBe('6:12');
    expect(board.textContent).toContain('bleibt gespeichert');
    const buttons = [...board.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent)).toEqual(['Neu verbinden', 'Fahrt beenden']);
    buttons.forEach((b) => b.click());
    expect(again).toHaveBeenCalledOnce();
    expect(leave).toHaveBeenCalledOnce();
  });

  it('hides the values of the ride behind a board, and tells when it opens and closes', () => {
    const { hud, root } = makeHud();
    const onBoard = vi.fn();
    hud.onBoard = onBoard;
    expect(hud.liveShown).toBe(true);
    hud.showHalt({ id: 'pause', title: 'Pause', text: 'Die Zeit steht.', buttons: [] });
    expect(hud.liveShown).toBe(false);
    hud.hideOverlay();
    expect(hud.liveShown).toBe(true);
    expect(onBoard).toHaveBeenCalledTimes(2);
    expect(onBoard).toHaveBeenLastCalledWith(0);
    expect(root.querySelector('[data-notice]')).toBeNull();
  });

  it('has a button for the pause', () => {
    const { hud, root } = makeHud();
    const onPause = vi.fn();
    hud.onPause = onPause;
    q(root, '.hud-pause').click();
    expect(onPause).toHaveBeenCalledOnce();
  });
});

const value = (root: HTMLElement, key: string) => q<HTMLElement>(root, `[data-metric="${key}"] .value`).textContent;

describe('values while rowing (7.1)', () => {
  it('shows pace, stroke rate, distance, time and the way still to go', () => {
    const { hud, root } = makeHud();
    hud.update({ distance: 4000, remaining: 9000, elapsed: 1080, pace: 130, strokeRate: 22 });
    expect(value(root, 'pace')).toBe('2:10');
    expect(value(root, 'strokeRate')).toBe('22');
    expect(value(root, 'distance')).toMatch(/^4\s000$/); // unit is in the label
    expect(value(root, 'time')).toBe('18:00');
    expect(q(root, '.hud-remaining').textContent).toBe('noch 9,0 km bis Ottensheim');
    expect(q(root, '.hud-bridge').textContent).toBe('');
  });

  it('names the other goal when the route is rowed back', () => {
    const { hud, root } = makeHud({ route: 'linz-ottensheim', back: true });
    hud.update({ distance: 0, remaining: 13488, elapsed: 0, pace: 130, strokeRate: 22 });
    expect(q(root, '.hud-remaining').textContent).toBe('noch 13,5 km bis Linz');
  });

  it('announces the next bridge in steps of 10 m', () => {
    const { hud, root } = makeHud();
    hud.update({ distance: 4000, remaining: 9000, elapsed: 1080, pace: 130, strokeRate: 22, bridge: { name: 'Nibelungenbrücke', distance: 341 } });
    expect(q(root, '.hud-bridge').textContent).toBe('Nibelungenbrücke in 350 m');
  });

  it('shows placeholders for metrics the rower never sent', () => {
    const { hud, root } = makeHud();
    hud.update({ distance: 10, remaining: 100, elapsed: 5, pace: undefined, strokeRate: undefined });
    expect(value(root, 'pace')).toBe('–:––');
    expect(value(root, 'strokeRate')).toBe('–');
  });

  it('shows the data attribution and the state of the connection (7.2)', () => {
    const { hud, root } = makeHud();
    expect(q(root, '.hud-attribution').textContent).toBe('© OpenStreetMap contributors (ODbL) · DGM Österreich');
    hud.setConnection('simulated', '×8');
    expect(q(root, '.hud-conn').textContent).toBe('Simulation ×8');
    hud.setConnection('disconnected');
    expect(q(root, '.hud-conn').dataset.state).toBe('disconnected');
  });
});

describe('power and pulse (show-power-and-pulse)', () => {
  const values = { distance: 100, remaining: 900, elapsed: 60, pace: 130, strokeRate: 24 };
  const box = (root: HTMLElement, key: string) => q<HTMLElement>(root, `[data-metric=${key}]`);

  it('shows each only when it is there', () => {
    const { hud, root } = makeHud();
    hud.update(values);
    expect([box(root, 'power').hidden, box(root, 'heartRate').hidden]).toEqual([true, true]);
    hud.update({ ...values, heartRate: 142 });
    expect([box(root, 'power').hidden, box(root, 'heartRate').hidden]).toEqual([true, false]);
    expect(box(root, 'heartRate').textContent).toBe('142Puls');
    hud.update({ ...values, power: 0, heartRate: 0 });
    expect(box(root, 'power').textContent).toBe('0Watt');
    expect(box(root, 'heartRate').textContent).toBe('–Puls');
  });

  it('gives the averages at the finish', () => {
    const { hud, root } = makeHud();
    hud.showFinish({ distance: 13488, elapsed: 3010, avgPace: 130, avgStrokeRate: 24, avgPower: 161.6 }, DANUBE, vi.fn());
    expect(q(root, '[data-summary=avgPower] .value').textContent).toBe('162 Watt');
    expect(q(root, '[data-summary=avgHeartRate]')).toBeNull();
  });
});

describe('finish screen (7.3)', () => {
  it('summarises the session and leads to the start screen', () => {
    const { hud, root } = makeHud();
    const onStart = vi.fn();
    hud.showFinish({ distance: 13488, elapsed: 3010, avgPace: 130, avgStrokeRate: 23.6 }, DANUBE, onStart);
    const board = q<HTMLElement>(root, '[data-screen=finish]');
    const fact = (key: string) => q(board, `[data-summary="${key}"] .value`).textContent;
    expect(q(board, 'h1').textContent).toBe('Ottensheim erreicht');
    expect(fact('distance')).toMatch(/^13\s488 m$/);
    expect(q(board, '[data-summary=time]').textContent).toBe('50:10Minuten');
    expect(fact('avgPace')).toBe('2:10 /500 m');
    expect(fact('avgStrokeRate')).toBe('24 pro Minute');
    const button = q(board, 'button');
    expect(button.textContent).toBe('Zur Streckenwahl');
    button.click();
    expect(onStart).toHaveBeenCalledOnce();
  });
});

describe('checkBluetoothSupport (3.5)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports an insecure context', async () => {
    vi.stubGlobal('isSecureContext', false);
    expect(await checkBluetoothSupport()).toEqual({ ok: false, reason: 'insecure-context' });
  });

  it('reports a browser without Web Bluetooth', async () => {
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', {});
    expect(await checkBluetoothSupport()).toEqual({ ok: false, reason: 'no-web-bluetooth' });
  });

  it('reports a missing adapter', async () => {
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', { bluetooth: { getAvailability: async () => false } });
    expect(await checkBluetoothSupport()).toEqual({ ok: false, reason: 'no-adapter' });
  });

  it('accepts Chrome with Bluetooth', async () => {
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', { bluetooth: { getAvailability: async () => true } });
    expect(await checkBluetoothSupport()).toEqual({ ok: true });
  });
});
