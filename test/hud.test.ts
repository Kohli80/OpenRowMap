// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatKm, formatMetres, formatPace, formatStrokeRate, formatTime } from '../src/hud/format';
import { Hud } from '../src/hud/hud';
import { checkBluetoothSupport } from '../src/rower/bleRower';
import { PROTOCOLS, protocolLabel } from '../src/rower/protocols';
import { ROUTES } from '../src/route/routes';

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

function makeHud(): { hud: Hud; root: HTMLElement } {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const hud = new Hud(root);
  hud.setRoute('Donau: Linz – Ottensheim', 'Kraftwerk Ottensheim-Wilhering', ['© OpenStreetMap contributors (ODbL)', 'DGM Österreich']);
  hud.showLive(true);
  return { hud, root };
}

describe('start screen: Bluetooth', () => {
  const start = (hud: Hud, more: Partial<Parameters<Hud['showStart']>[0]> = {}) =>
    hud.showStart({ bluetooth: { ok: true }, onBluetooth: () => undefined, onSimulation: () => undefined, ...more });

  it('offers the protocols with the note about untested ones', () => {
    const { hud, root } = makeHud();
    const onSelect = vi.fn();
    start(hud, {
      protocol: {
        options: [{ id: 'auto', label: 'Automatisch', hint: 'Erkennt es' }, ...PROTOCOLS.map((p) => ({ id: p.id, label: protocolLabel(p), hint: p.machines }))],
        selected: 'auto',
        onSelect,
      },
    });
    const select = root.querySelector('select')!;
    expect(select.value).toBe('auto');
    expect([...select.options].map((o) => o.textContent)).toContain('Concept2 PM5 (ungetestet)');
    expect(root.querySelector('.hint')!.textContent).toBe('Erkennt es');
    select.value = 'smartrow';
    select.dispatchEvent(new Event('change'));
    expect(onSelect).toHaveBeenCalledWith('smartrow');
    expect(root.querySelector('.hint')!.textContent).toMatch(/WaterRower/);
  });

  it('offers all devices only when asked to', () => {
    const { hud, root } = makeHud();
    const all = () => [...root.querySelectorAll('button')].find((b) => b.textContent!.includes('Alle Bluetooth-Geräte'));
    start(hud);
    expect(all()).toBeUndefined();
    const onAllDevices = vi.fn();
    start(hud, { onAllDevices });
    all()!.click();
    expect(onAllDevices).toHaveBeenCalledOnce();
  });
});

describe('start screen while the route loads', () => {
  const show = (hud: Hud, ok = true) => {
    const onSelect = vi.fn();
    const onSimulation = vi.fn();
    hud.showStart({
      bluetooth: ok ? { ok: true } : { ok: false, reason: 'no-web-bluetooth' },
      onBluetooth: vi.fn(),
      onAllDevices: vi.fn(),
      onSimulation,
      route: { options: ROUTES, selected: ROUTES[0].id, onSelect },
    });
    return { onSelect, onSimulation };
  };
  const rides = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('button:not([data-route])')].map((b) => b.disabled);

  it('offers the routes at once, a ride only when the route is there', () => {
    const { hud, root } = makeHud();
    hud.setLoading('loading');
    const { onSelect, onSimulation } = show(hud);
    expect(root.querySelector('[role=status]')!.textContent).toContain('wird geladen');
    expect(rides(root)).toEqual([true, true, true]);
    root.querySelector<HTMLButtonElement>(`[data-route="${ROUTES[1].id}"]`)!.click();
    expect(onSelect).toHaveBeenCalledWith(ROUTES[1].id);

    hud.setLoading('done');
    expect(rides(root)).toEqual([false, false, false]);
    expect(root.querySelector('[role=status]')!.textContent).not.toContain('geladen');
    root.querySelectorAll<HTMLButtonElement>('.hud-actions button')[1].click();
    expect(onSimulation).toHaveBeenCalledOnce();
  });

  it('keeps the Bluetooth button off without Bluetooth, also after loading', () => {
    const { hud, root } = makeHud();
    hud.setLoading('loading');
    show(hud, false);
    hud.setLoading('done');
    expect(rides(root)).toEqual([true, false]);
  });

  it('says when the route could not be loaded and leaves the choice', () => {
    const { hud, root } = makeHud();
    hud.setLoading('loading');
    show(hud);
    hud.setLoading('failed');
    expect(root.querySelector('.warn[role=status]')!.textContent).toContain('konnte nicht geladen werden');
    expect(rides(root)).toEqual([true, true, true]);
    expect(root.querySelector<HTMLButtonElement>(`[data-route="${ROUTES[2].id}"]`)!.disabled).toBe(false);
  });

  it('leaves another page alone when the route is there', () => {
    const { hud, root } = makeHud();
    hud.setLoading('loading');
    show(hud);
    hud.showSources(() => undefined);
    hud.setLoading('done');
    expect(root.querySelector('[data-screen=sources]')).not.toBeNull();
  });

  it('knows the names of the routes before they are loaded', () => {
    for (const { id, name } of ROUTES) expect(name).toBe((JSON.parse(readFileSync(`public/routes/${id}/route.json`, 'utf8')) as { name: string }).name);
  });
});

describe('start screen: unfinished ride (save-ride-progress)', () => {
  const start = { bluetooth: { ok: true } as const, onBluetooth: () => undefined, onSimulation: () => undefined };

  it('asks whether to go on, with going on chosen', () => {
    const { hud, root } = makeHud();
    const onSelect = vi.fn();
    hud.showStart({ ...start, saved: { distance: 4210, elapsed: 1160, resume: true, onSelect } });
    const [box] = root.querySelectorAll('.hud-saved');
    expect(box.textContent).toContain('4,2 km');
    expect(box.textContent).toContain('19:20');
    const pressed = () => root.querySelector<HTMLElement>('[data-ride][aria-pressed=true]')!.dataset.ride;
    expect(pressed()).toBe('resume');
    root.querySelector<HTMLButtonElement>('[data-ride=restart]')!.click();
    expect(onSelect).toHaveBeenLastCalledWith(false);
    expect(pressed()).toBe('restart');
    root.querySelector<HTMLButtonElement>('[data-ride=resume]')!.click();
    expect(onSelect).toHaveBeenLastCalledWith(true);
  });

  it('asks nothing without one', () => {
    const { hud, root } = makeHud();
    hud.showStart(start);
    expect(root.querySelector('.hud-saved')).toBeNull();
  });
});

describe('start screen: sources and licences', () => {
  it('offers them only where the app can open them', () => {
    const { hud, root } = makeHud();
    const start = { bluetooth: { ok: true } as const, onBluetooth: () => undefined, onSimulation: () => undefined };
    hud.showStart(start);
    expect(root.querySelector('[data-action=sources]')).toBeNull();
    const onSources = vi.fn();
    hud.showStart({ ...start, onSources });
    root.querySelector<HTMLButtonElement>('[data-action=sources]')!.click();
    expect(onSources).toHaveBeenCalledOnce();
  });

  it('replaces the start screen and leads back', () => {
    const { hud, root } = makeHud();
    const onBack = vi.fn();
    hud.showSources(onBack);
    const card = root.querySelector('[data-screen=sources]')!;
    expect(root.querySelector('[data-screen=start]')).toBeNull();
    expect(document.activeElement).toBe(card.querySelector('.body'));
    card.querySelector('button')!.click();
    expect(onBack).toHaveBeenCalledOnce();
  });
});

describe('notices', () => {
  it('offers every way out as a button', () => {
    const { hud, root } = makeHud();
    const back = vi.fn();
    hud.showNotice('lost', 'Verloren', { label: 'Neu verbinden', onClick: () => undefined }, { label: 'Zum Startbildschirm', onClick: back });
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-notice="lost"] button')];
    expect(buttons.map((b) => b.textContent)).toEqual(['Neu verbinden', 'Zum Startbildschirm']);
    buttons[1].click();
    expect(back).toHaveBeenCalledOnce();
  });
});

const tile = (root: HTMLElement, key: string) => root.querySelector(`[data-metric="${key}"] .value`)!.textContent;

describe('HUD (7.1)', () => {
  it('shows pace, stroke rate, distance, time, remaining distance and the route name', () => {
    const { hud, root } = makeHud();
    hud.update({ distance: 4000, remaining: 9000, elapsed: 1080, pace: 130, strokeRate: 22 });
    expect(tile(root, 'pace')).toBe('2:10');
    expect(tile(root, 'strokeRate')).toBe('22');
    expect(tile(root, 'distance')).toMatch(/^4\s000$/); // unit is in the tile label
    expect(tile(root, 'time')).toBe('18:00');
    expect(root.querySelector('.hud-remaining .value')!.textContent).toBe('9,0 km');
    expect(root.querySelector('.hud-name')!.textContent).toBe('Donau: Linz – Ottensheim');
  });

  it('shows placeholders for metrics the rower never sent', () => {
    const { hud, root } = makeHud();
    hud.update({ distance: 10, remaining: 100, elapsed: 5, pace: undefined, strokeRate: undefined });
    expect(tile(root, 'pace')).toBe('–:––');
    expect(tile(root, 'strokeRate')).toBe('–');
  });
});

describe('HUD notices and attribution (7.2)', () => {
  it('shows the data attribution', () => {
    const { root } = makeHud();
    expect(root.querySelector('.hud-attribution')!.textContent).toContain('OpenStreetMap');
    expect(root.querySelector('.hud-attribution')!.textContent).toContain('DGM Österreich');
  });

  it('shows the connection state', () => {
    const { hud, root } = makeHud();
    hud.setConnection('connected');
    expect(root.querySelector('.hud-conn')!.textContent).toBe('Verbunden');
    hud.setConnection('disconnected');
    expect(root.querySelector<HTMLElement>('.hud-conn')!.dataset.state).toBe('disconnected');
  });

  it('shows a disconnect notice with a working reconnect action', () => {
    const { hud, root } = makeHud();
    const reconnect = vi.fn();
    hud.showNotice('disconnected', 'Verbindung zum Rudergerät verloren.', { label: 'Neu verbinden', onClick: reconnect });
    const card = root.querySelector('[data-notice="disconnected"]')!;
    expect(card.textContent).toContain('Verbindung zum Rudergerät verloren.');
    card.querySelector('button')!.click();
    expect(reconnect).toHaveBeenCalledOnce();
    hud.hideOverlay();
    expect(root.querySelector('[data-notice]')).toBeNull();
  });

  it('explains an unsupported browser and still offers the simulation (3.5)', () => {
    const { hud, root } = makeHud();
    const onSimulation = vi.fn();
    hud.showStart({ bluetooth: { ok: false, reason: 'no-web-bluetooth' }, onBluetooth: vi.fn(), onSimulation });
    expect(root.querySelector('[data-notice="unsupported"]')!.textContent).toContain('Chrome auf Android');
    const [bt, sim] = [...root.querySelectorAll<HTMLButtonElement>('[data-screen="start"] button')];
    expect(bt.disabled).toBe(true);
    sim.click();
    expect(onSimulation).toHaveBeenCalledOnce();
  });

  it('offers the routes and marks the chosen one (add-london-test-route)', () => {
    const { hud, root } = makeHud();
    const onSelect = vi.fn();
    const options = [{ id: 'a', label: 'Donau' }, { id: 'b', label: 'Themse' }];
    hud.showStart({ bluetooth: { ok: true }, onBluetooth: vi.fn(), onSimulation: vi.fn(), route: { options, selected: 'a', onSelect } });
    expect(root.querySelector('[data-route="a"]')!.getAttribute('aria-pressed')).toBe('true');
    root.querySelector<HTMLButtonElement>('[data-route="b"]')!.click();
    expect(onSelect).toHaveBeenCalledWith('b');
    expect(root.querySelector('[data-route="a"]')!.getAttribute('aria-pressed')).toBe('false');
  });

  it('enables the connect button when Bluetooth is available', () => {
    const { hud, root } = makeHud();
    const onBluetooth = vi.fn();
    hud.showStart({ bluetooth: { ok: true }, onBluetooth, onSimulation: vi.fn() });
    const bt = root.querySelector<HTMLButtonElement>('[data-screen="start"] button')!;
    expect(bt.disabled).toBe(false);
    bt.click();
    expect(onBluetooth).toHaveBeenCalledOnce();
    expect(root.querySelector('[data-notice="unsupported"]')).toBeNull();
  });
});

describe('finish screen (7.3)', () => {
  it('summarises the session and leads to the start screen', () => {
    const { hud, root } = makeHud();
    const onStart = vi.fn();
    hud.showFinish({ distance: 11579, elapsed: 3010, avgPace: 130, avgStrokeRate: 23.6 }, 'Kraftwerk Ottensheim-Wilhering', onStart);
    const value = (key: string) => root.querySelector(`[data-summary="${key}"] .value`)!.textContent;
    expect(root.querySelector('[data-screen="finish"] h2')!.textContent).toContain('Ottensheim');
    expect(value('distance')).toMatch(/^11\s579 m$/);
    expect(value('time')).toBe('50:10');
    expect(value('avgPace')).toBe('2:10');
    expect(value('avgStrokeRate')).toBe('24');
    const button = root.querySelector<HTMLButtonElement>('[data-screen="finish"] button')!;
    expect(button.textContent).toBe('Zum Startbildschirm');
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
