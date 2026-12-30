// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { BackButton } from '../src/backButton';
import { ConnectionPanel } from '../src/hud/connectionPanel';
import { findHost, pageEnd, type Host } from '../src/host';
import { BleRowerSource } from '../src/rower/bleRower';
import { ConnectAbortedError, ConnectError, PickerCancelledError, connectErrorText, connectOutcome } from '../src/rower/connectError';
import type { Session } from '../src/session/session';
import { Session as RowSession } from '../src/session/session';
import { TabletMode } from '../src/tabletMode';
import { FakeCharacteristic, FakeDevice, installBluetooth } from './fakeBluetooth';

/** An event target that knows how many listeners it has. */
class Counted extends EventTarget {
  count = 0;
  override addEventListener(type: string, f: EventListener, o?: AddEventListenerOptions): void {
    this.count++;
    o?.signal?.addEventListener('abort', () => this.count--);
    super.addEventListener(type, f, o);
  }
}
const leave = (persisted = false) => window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted }));
const listeners = (ble: BleRowerSource) =>
  (['metricsEmitter', 'stateEmitter', 'statusEmitter'] as const).reduce((n, k) => n + (ble as unknown as Record<string, { listeners: Set<unknown> }>)[k].listeners.size, 0);

const rower = (name = 'MR380') => {
  const data = new FakeCharacteristic(0x2ad1, { notify: true });
  const control = new FakeCharacteristic(0x2ad9, { write: true, indicate: true });
  return { data, device: new FakeDevice(name, [{ uuid: 0x1826, characteristics: [data, control] }]) };
};
/** 24 strokes/min, with a stroke count and a distance. */
const packet = (strokes: number, metres: number) => [0x0c, 0x00, 48, strokes & 255, strokes >> 8, metres & 255, metres >> 8, 0, 130, 0];

describe('what outlasts the choice of a route (keep-rower-connected)', () => {
  it('takes the host of the page around it, or is its own', () => {
    const own = () => new BleRowerSource();
    const around = { openRowMap: { open: vi.fn() } as unknown as Host };
    expect(findHost(own, { parent: around } as unknown as Window)).toBe(around.openRowMap);

    const replace = vi.fn();
    const alone = { location: { pathname: '/ride.html', replace } } as unknown as Window & { parent: Window };
    Object.assign(alone, { parent: alone });
    const host = findHost(own, alone);
    expect(host.win).toBe(alone);
    host.open('?route=london-thames');
    expect(replace).toHaveBeenCalledWith('/ride.html?route=london-thames');

    const foreign = { get parent(): Window { throw new DOMException('Blocked', 'SecurityError'); }, location: alone.location } as unknown as Window;
    expect(findHost(own, foreign).win).toBe(foreign);
  });

  it('leaves nothing behind at the host when the page goes', () => {
    const gone = pageEnd();
    const win = new Counted();
    const doc = Object.assign(new Counted(), { fullscreenElement: null });
    Object.assign(win, { document: doc, history: { state: null } });
    new BackButton(vi.fn(), win as unknown as Window, gone);
    new TabletMode(win as unknown as Window, gone);
    const ble = new BleRowerSource();
    const panel = new ConnectionPanel(document.body, ble.log);
    gone.addEventListener('abort', panel.close);
    gone.addEventListener('abort', ble.onStateChange(vi.fn()));
    const changed = (ble.log as unknown as { changed: { listeners: Set<unknown> } }).changed.listeners;
    expect([win.count, doc.count, listeners(ble), changed.size]).toEqual([1, 1, 1, 1]);
    // Only put aside by the browser: it goes on when the user comes back.
    leave(true);
    expect(win.count).toBe(1);
    leave();
    expect([win.count, doc.count, listeners(ble), changed.size]).toEqual([0, 0, 0, 0]);
  });

  it('knows an error whose class comes from the other page', () => {
    const foreign = (e: object) => ({ ...e, message: (e as Error).message, userText: (e as ConnectError).userText });
    expect(connectOutcome(foreign(new PickerCancelledError()))).toBe('cancelled');
    expect(connectOutcome(foreign(new ConnectAbortedError()))).toBe('aborted');
    const failed = foreign(new ConnectError('gatt', 'keine Antwort', 'Monitor wecken.'));
    expect(connectOutcome(failed)).toBe('failed');
    expect(connectErrorText(failed)).toBe('Schritt „Verbinden“: keine Antwort Monitor wecken.');
    expect(connectErrorText({ message: 'nur so' })).toBe('nur so');
    expect(connectOutcome(undefined)).toBe('failed');
  });
});

describe('a connection between two rides (keep-rower-connected)', () => {
  it('stays when a ride is left, and goes when the user disconnects', async () => {
    const { device } = rower();
    installBluetooth(device);
    const ble = new BleRowerSource();
    await ble.connect({ pick: true });
    ble.leave();
    expect(ble.state).toBe('connected');
    expect(device.gatt.connected).toBe(true);
    expect(ble.deviceName).toBe('MR380');
    ble.disconnect();
    expect(device.gatt.connected).toBe(false);
    expect(ble.lostConnection).toBe(false);
  });

  it('is not made any more when the user leaves while connecting', async () => {
    const { device } = rower();
    device.hangs = true;
    installBluetooth(device);
    const ble = new BleRowerSource();
    const connecting = ble.connect({ pick: true }).catch((err: unknown) => err);
    await vi.waitFor(() => expect(device.connects).toBe(1));
    ble.leave();
    expect(connectOutcome(await connecting)).toBe('aborted');
    expect(ble.state).toBe('disconnected');
  });

  it('counts for the next ride only what is rowed in it', async () => {
    const { device, data } = rower();
    installBluetooth(device);
    const ble = new BleRowerSource();
    await ble.connect({ pick: true });
    const ride = (session: Session) => ble.onMetrics((m) => session.update(m));
    const first = new RowSession({ routeLength: 13500 });
    const off = ride(first);
    data.send(packet(1, 0));
    data.send(packet(200, 2000));
    expect(first.distance).toBe(2000);
    off();
    ble.leave();
    // Rowed on in the menu.
    data.send(packet(215, 2150));
    const progress = { distance: 5000, elapsed: 1500, strokes: 500, strokeRateSum: 0, strokeRateSamples: 0 };
    const [fresh, saved] = [new RowSession({ routeLength: 13500 }), new RowSession({ routeLength: 13500, from: progress })];
    ride(fresh);
    ride(saved);
    data.send(packet(215, 2150));
    expect([fresh.distance, saved.distance]).toEqual([0, 5000]);
    data.send(packet(217, 2170));
    expect([fresh.distance, saved.distance]).toEqual([20, 5020]);
    expect([fresh.progress().strokes, saved.progress().strokes]).toEqual([2, 502]);
  });
});
