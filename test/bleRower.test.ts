// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectionPanel } from '../src/hud/connectionPanel';
import { BleRowerSource, ConnectAbortedError, ConnectError, PickerCancelledError } from '../src/rower/bleRower';
import type { RowerMetrics } from '../src/rower/types';
import { FakeCharacteristic, FakeDevice, installBluetooth } from './fakeBluetooth';

const SERIAL = '49535343-fe7d-4ae5-8fa9-9fafd205e455';
/** 24 strokes/min, 10 strokes, 100 m, pace 130 s. */
const ROWER_DATA = [0x0c, 0x00, 48, 10, 0, 100, 0, 0, 130, 0];

const ftmsDevice = () => {
  const data = new FakeCharacteristic(0x2ad1, { notify: true });
  const control = new FakeCharacteristic(0x2ad9, { write: true, indicate: true });
  return { data, control, device: new FakeDevice('Rower', [{ uuid: 0x1826, characteristics: [data, control] }]) };
};

function listen(source: BleRowerSource): { metrics: RowerMetrics[]; states: string[] } {
  const metrics: RowerMetrics[] = [];
  const states: string[] = [];
  source.onMetrics((m) => metrics.push(m));
  source.onStateChange((s) => states.push(s));
  return { metrics, states };
}

/** Runs a promise to its end while the fake clock goes on; returns its error, if any. */
async function settle(promise: Promise<unknown>, ms = 60000): Promise<unknown> {
  let error: unknown;
  let done = false;
  promise.then(
    () => (done = true),
    (err: unknown) => {
      error = err;
      done = true;
    },
  );
  for (let t = 0; t < ms && !done; t += 100) await vi.advanceTimersByTimeAsync(100);
  expect(done).toBe(true);
  return error;
}

const logText = (source: BleRowerSource) => source.log.toText();

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('BleRowerSource: connecting', () => {
  it('connects to an FTMS rower and passes its data on', async () => {
    const { device, data, control } = ftmsDevice();
    installBluetooth(device);
    const source = new BleRowerSource();
    const { metrics, states } = listen(source);
    expect(await settle(source.connect({ pick: true }))).toBeUndefined();
    expect(source.state).toBe('connected');
    data.send(ROWER_DATA);
    expect(metrics).toEqual([{ strokeRate: 24, strokeCount: 10, totalDistance: 100, pace: 130 }]);
    expect(states).toEqual(['connecting', 'connected']);
    expect(source.protocolName).toBe('FTMS Rudergerät');
    await vi.advanceTimersByTimeAsync(5000);
    expect(control.written).toEqual([]); // it streams by itself
    expect(source.log.stage('data')).toBe('ok');
  });

  it('starts a silent FTMS machine over the control point and logs the answers', async () => {
    const { device, data, control } = ftmsDevice();
    control.onWrite = ([op]) => {
      control.send([0x80, op, op === 0 ? 1 : 2]);
      if (op === 7) data.send(ROWER_DATA);
    };
    installBluetooth(device);
    const source = new BleRowerSource();
    const { metrics } = listen(source);
    await settle(source.connect({ pick: true }));
    await vi.advanceTimersByTimeAsync(4000);
    expect(control.written).toEqual([[0], [7]]);
    expect(metrics).toHaveLength(1);
    expect(logText(source)).toMatch(/Befehl 0x00 angenommen/);
    expect(logText(source)).toMatch(/Befehl 0x07 nicht unterstützt/);
  });

  it('greets an iConsole monitor and polls it', async () => {
    const notify = new FakeCharacteristic('49535343-1e4d-4bd9-ba61-23c647249616', { notify: true });
    const write = new FakeCharacteristic('49535343-8841-43f4-a8d4-ecbe34729bb3', { write: true });
    write.onWrite = (bytes) => {
      if (bytes[1] === 0xa2) notify.send(Buffer.from('f0b201e7010b0106011a011201020101014f071302023e', 'hex'));
    };
    installBluetooth(new FakeDevice('i-Console+0132', [{ uuid: SERIAL, characteristics: [notify, write] }]));
    const source = new BleRowerSource();
    const { metrics } = listen(source);
    await settle(source.connect({ pick: true }));
    await vi.advanceTimersByTimeAsync(1100);
    expect(write.written[0]).toEqual([0xf0, 0xa0, 0x01, 0x00, 0x91]);
    expect(write.written.at(-1)).toEqual([0xf0, 0xa2, 0x01, 0xe7, 0x7a]);
    expect(metrics.at(-1)).toMatchObject({ totalDistance: 17, strokeRate: 25 });
    // The polls end with the connection.
    source.disconnect();
    const polls = write.written.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(write.written).toHaveLength(polls);
  });

  it('puts SmartRow messages together that arrive in pieces, and tells of a locked firmware', async () => {
    const notify = new FakeCharacteristic(0x1236, { notify: true });
    const write = new FakeCharacteristic(0x1235, { writeWithoutResponse: true });
    installBluetooth(new FakeDevice('SmartRow', [{ uuid: 0x1234, characteristics: [notify, write] }]));
    const source = new BleRowerSource();
    const { metrics } = listen(source);
    await settle(source.connect({ pick: true }));
    expect(write.written.flat().slice(0, 5)).toEqual([0x24, 0x0d, 0x56, 0x40, 0x0d]);
    const text = 'd00042245  17 ';
    const sum = ([...text].reduce((a, c) => a + c.charCodeAt(0), 0) & 0xff).toString(16).padStart(2, '0');
    notify.send(text.slice(0, 9));
    expect(metrics).toEqual([]);
    notify.send(`${text.slice(9)}${sum}\r`);
    expect(metrics).toMatchObject([{ totalDistance: 42, strokeRate: 24.5, strokeCount: 17 }]);
    expect(source.problem).toBeUndefined();
    notify.send('V3.00\r');
    expect(source.problem).toMatch(/V3/);
  });

  it('tells of the locked SmartRow as soon as it is connected', async () => {
    const notify = new FakeCharacteristic(0x1236, { notify: true });
    const write = new FakeCharacteristic(0x1235, { writeWithoutResponse: true });
    write.onWrite = () => {
      if (write.written.length === 5) notify.send('V3.00\r');
    };
    installBluetooth(new FakeDevice('SmartRow', [{ uuid: 0x1234, characteristics: [notify, write] }]));
    const source = new BleRowerSource();
    let told: string | undefined;
    source.onStatus(() => {
      if (source.state === 'connected') told ??= source.problem;
    });
    await settle(source.connect({ pick: true }));
    expect(told).toMatch(/V3/);
    expect(source.log.stage('data')).toBe('failed');
  });

  it('keeps SmartRow at rest until the handle moves again', async () => {
    const notify = new FakeCharacteristic(0x1236, { notify: true });
    installBluetooth(new FakeDevice('SmartRow', [{ uuid: 0x1234, characteristics: [notify, new FakeCharacteristic(0x1235, { write: true })] }]));
    const source = new BleRowerSource();
    const { metrics } = listen(source);
    await settle(source.connect({ pick: true }));
    const send = (text: string) => notify.send(`${text}${([...text].reduce((a, c) => a + c.charCodeAt(0), 0) & 0xff).toString(16).padStart(2, '0')}\r`);
    send('d00042245  17 ');
    expect(metrics.at(-1)!.strokeRate).toBe(24.5);
    send('f00042     !  ');
    send('d00042245  17 ');
    expect(metrics.at(-1)).toMatchObject({ strokeRate: 0, strokeCount: 17 });
    send('f00042        ');
    send('d00043245  18 ');
    expect(metrics.at(-1)).toMatchObject({ strokeRate: 24.5, strokeCount: 18 });
  });

  it('starts the next protocol when the first stays silent, and keeps the one that brings data', async () => {
    const notify = new FakeCharacteristic(0xfff1, { notify: true });
    const write = new FakeCharacteristic(0xfff2, { write: true });
    write.onWrite = (bytes) => {
      if (bytes[0] === 0xf0 && bytes[1] === 0xa2) notify.send(Buffer.from('f0b201e7010b0106011a011201020101014f071302023e', 'hex'));
    };
    installBluetooth(new FakeDevice('Unknown', [{ uuid: 0xfff0, characteristics: [notify, write] }]));
    const source = new BleRowerSource();
    await settle(source.connect({ pick: true }));
    expect(source.protocolName).toMatch(/^FitShow/);
    await vi.advanceTimersByTimeAsync(12500);
    expect(source.silent).toBe(true);
    await vi.advanceTimersByTimeAsync(4000);
    expect(source.silent).toBe(false);
    expect(source.protocolName).toBe('iConsole+ (ungetestet)');
    await vi.advanceTimersByTimeAsync(6000);
    write.written.length = 0;
    await vi.advanceTimersByTimeAsync(3000);
    expect(write.written.every((bytes) => bytes[0] === 0xf0)).toBe(true); // FitShow no longer asks
  });

  it('uses the chosen protocol even if the device does not show its service', async () => {
    installBluetooth(ftmsDevice().device);
    const err = await settle(new BleRowerSource().connect({ pick: true, choice: 'smartrow' }));
    expect(err).toBeInstanceOf(ConnectError);
    expect((err as ConnectError).userText).toMatch(/Protokoll starten.*0x1234 SmartRow fehlt/);
  });
});

/** A FitShow machine that answers its polls; `answer` may refuse a command or hang up. */
const fitShowDevice = (name = 'FS-1', answer: (bytes: number[], notify: FakeCharacteristic) => void = () => undefined) => {
  const notify = new FakeCharacteristic(0xfff1, { notify: true });
  const write = new FakeCharacteristic(0xfff2, { write: true });
  let metres = 0;
  write.onWrite = (bytes) => {
    answer(bytes, notify);
    if (bytes[1] !== 0x43) return;
    metres += 4;
    const body = [0x43, 1, 60, 0, metres, 0, 100, 0, 25, 0];
    notify.send([2, ...body, body.reduce((a, b) => a ^ b, 0), 3]);
  };
  return { notify, write, services: [{ uuid: 0xfff0, characteristics: [notify, write] }], device: new FakeDevice(name, [{ uuid: 0xfff0, characteristics: [notify, write] }]) };
};

describe('BleRowerSource: greeting', () => {
  it('does not claim a connection when the device hangs up during the greeting', async () => {
    const { device, write } = fitShowDevice('FS-1', ([, command]) => {
      if (command === 0x44) device.drop();
    });
    installBluetooth(device);
    const source = new BleRowerSource();
    const err = (await settle(source.connect({ pick: true }))) as ConnectError;
    expect(write.written.length).toBeGreaterThan(1);
    expect(err.message).toMatch(/disconnected/);
    expect(err.hint).toMatch(/andere App/);
    expect(source.state).toBe('disconnected');
  });

  it('goes on polling when the machine refuses a single command', async () => {
    const { device, write } = fitShowDevice('FS-1', ([, command]) => {
      if (command === 0x44) throw new DOMException('GATT operation failed for unknown reason.', 'NotSupportedError');
    });
    installBluetooth(device);
    const source = new BleRowerSource();
    const { metrics } = listen(source);
    expect(await settle(source.connect({ pick: true }))).toBeUndefined();
    const polls = write.written.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(write.written.length).toBeGreaterThan(polls + 5);
    expect(metrics.at(-1)!.totalDistance).toBeGreaterThan(8);
  });

  it('shows no values of the last stroke while a PM5 rests', async () => {
    const id = (n: string) => `ce0600${n}-43e5-11e4-916c-0800200c9a66`;
    const [general, additional, stroke] = ['31', '32', '36'].map((n) => new FakeCharacteristic(id(n), { notify: true }));
    installBluetooth(new FakeDevice('PM5 1', [{ uuid: id('30'), characteristics: [general, additional, stroke] }]));
    const source = new BleRowerSource();
    const { metrics } = listen(source);
    await settle(source.connect({ pick: true }));
    const status = (rowing: number) => [0x70, 0x17, 0, 0xe2, 0x04, 0, 0, 0xff, 1, rowing, 2];
    const values = [0x70, 0x17, 0, 0xa0, 0x0f, 24, 0xff, 0xd4, 0x30, 0xc8, 0x32];
    general.send(status(1));
    additional.send(values);
    expect(metrics.at(-1)).toMatchObject({ strokeRate: 24, pace: 125 });
    general.send(status(0));
    additional.send(values);
    expect(metrics.at(-1)).toMatchObject({ strokeRate: 0, pace: 0, power: 0 });
  });
});

describe('BleRowerSource: several protocols on one device', () => {
  it('does not give up FTMS because a fallback sends zeros first', async () => {
    const { data } = ftmsDevice();
    const power = new FakeCharacteristic(0x2a63, { notify: true });
    const device = new FakeDevice('Both', [
      { uuid: 0x1826, characteristics: [data] },
      { uuid: 0x1818, characteristics: [power] },
    ]);
    installBluetooth(device);
    const source = new BleRowerSource();
    const { metrics } = listen(source);
    await settle(source.connect({ pick: true }));
    await vi.advanceTimersByTimeAsync(13000);
    power.send([0, 0, 0, 0]);
    expect(source.silent).toBe(false);
    // The first stroke shows as watts, a moment later in FTMS as well.
    power.send([0, 0, 180, 0]);
    data.send(ROWER_DATA);
    expect(source.protocolName).toMatch(/^FTMS Rudergerät/);
    await vi.advanceTimersByTimeAsync(6000);
    const count = metrics.length;
    power.send([0, 0, 180, 0]);
    expect(metrics).toHaveLength(count);
    data.send(ROWER_DATA);
    expect(metrics.at(-1)).toMatchObject({ strokeRate: 24, pace: 130 });
  });

  it('stays with the fallback when the better protocol never shows a stroke', async () => {
    const { data } = ftmsDevice();
    const power = new FakeCharacteristic(0x2a63, { notify: true });
    installBluetooth(new FakeDevice('Both', [{ uuid: 0x1826, characteristics: [data] }, { uuid: 0x1818, characteristics: [power] }]));
    const source = new BleRowerSource();
    const { metrics } = listen(source);
    await settle(source.connect({ pick: true }));
    await vi.advanceTimersByTimeAsync(13000);
    for (let i = 0; i < 20; i++) {
      power.send([0, 0, 180, 0]);
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(source.protocolName).toBe('Leistungsmesser (ungetestet)');
    expect(metrics.at(-1)!.totalDistance).toBeGreaterThan(60);
    expect(logText(source)).toMatch(/es bleibt bei Leistungsmesser \(ungetestet\)/);
  });
});

describe('BleRowerSource: where it fails', () => {
  it('tells a closed picker from a missing adapter', async () => {
    installBluetooth(new DOMException('User cancelled the requestDevice() chooser.', 'NotFoundError'));
    const source = new BleRowerSource();
    expect(await settle(source.connect({ pick: true }))).toBeInstanceOf(PickerCancelledError);
    expect(source.log.stage('picker')).toBe('failed');
    installBluetooth(new DOMException('Bluetooth adapter not available.', 'NotFoundError'));
    const err = (await settle(source.connect({ pick: true }))) as ConnectError;
    expect(err.stage).toBe('picker');
    expect(err.hint).toMatch(/Bluetooth/);
  });

  it('asks in simpler words when the browser refuses at once with a bare number, as Bluefy does', async () => {
    const { device } = ftmsDevice();
    const requests = installBluetooth(device, (o) => ('filters' in o ? 2 : undefined));
    const source = new BleRowerSource();
    await settle(source.connect({ pick: true }));
    expect(source.state).toBe('connected');
    expect(requests).toHaveLength(3);
    for (const r of requests) for (const s of r.optionalServices!) expect(s).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    expect(requests[2]).toMatchObject({ acceptAllDevices: true });
    source.disconnect();
  });

  it('takes a bare number for a closed picker once the picker has been open', async () => {
    const { device } = ftmsDevice();
    const requests = installBluetooth(device, () => 2);
    const now = vi.spyOn(performance, 'now');
    let t = 0;
    now.mockImplementation(() => (t += 6000));
    const err = await settle(new BleRowerSource().connect({ pick: true }));
    now.mockRestore();
    expect(err).toBeInstanceOf(PickerCancelledError);
    expect(requests).toHaveLength(1);
  });

  it('gives up with a hint when every request is refused, and does not repeat after a proper error', async () => {
    const { device } = ftmsDevice();
    const requests = installBluetooth(device, () => 2);
    const err = (await settle(new BleRowerSource().connect({ pick: true }))) as ConnectError;
    expect(requests).toHaveLength(4);
    expect(err.message).toMatch(/Fehler 2/);
    expect(err.hint).toMatch(/Datenschutz/);
    const once = installBluetooth(new DOMException('Bluetooth adapter not available.', 'NotFoundError'));
    await settle(new BleRowerSource().connect({ pick: true }));
    expect(once).toHaveLength(1);
  });

  it('tries the radio link again before it gives up', async () => {
    const { device } = ftmsDevice();
    const failed = () => new DOMException('Connection attempt failed.', 'NetworkError');
    device.connectErrors.push(failed());
    installBluetooth(device);
    const source = new BleRowerSource();
    expect(await settle(source.connect({ pick: true }))).toBeUndefined();
    expect(device.connects).toBe(2);
    source.disconnect();

    device.connectErrors.push(failed(), failed(), failed());
    const err = (await settle(source.connect())) as ConnectError;
    expect(err.stage).toBe('gatt');
    expect(device.connects).toBe(5);
    expect(source.state).toBe('disconnected');
    expect(source.lostConnection).toBe(false);
    expect(source.log.stage('gatt')).toBe('failed');
    expect(source.log.stage('services')).toBe('open');
    expect(logText(source)).toMatch(/Versuch 3 von 3[\s\S]*NetworkError: Connection attempt failed/);
  });

  it('gives up on a device that never answers', async () => {
    const { device } = ftmsDevice();
    device.hangs = true;
    installBluetooth(device);
    const err = (await settle(new BleRowerSource().connect({ pick: true }))) as ConnectError;
    expect(err.stage).toBe('gatt');
    expect(err.message).toMatch(/keine Antwort nach 12 s/);
  });

  it('names the services of a device that speaks no known protocol, and listens to it in the diagnosis', async () => {
    const other = new FakeCharacteristic(0xffe1, { notify: true });
    installBluetooth(new FakeDevice('Lamp', [{ uuid: 0xffe0, characteristics: [other] }]));
    const source = new BleRowerSource({ diagnose: true });
    const connecting = settle(source.connect({ pick: true }));
    await vi.advanceTimersByTimeAsync(3000);
    other.send([1, 2, 3]);
    const err = (await connecting) as ConnectError;
    expect(err.stage).toBe('services');
    expect(err.message).toMatch(/0xFFE0/);
    expect(logText(source)).toMatch(/0xFFE1 Paket 1: 01 02 03/);
  });

  it('keeps that result when the unknown device hangs up while it is listened to', async () => {
    const device = new FakeDevice('Lamp', [{ uuid: 0xffe0, characteristics: [new FakeCharacteristic(0xffe1, { notify: true })] }]);
    installBluetooth(device);
    const connecting = settle(new BleRowerSource({ diagnose: true }).connect({ pick: true }));
    await vi.advanceTimersByTimeAsync(5000);
    device.drop();
    expect(((await connecting) as ConnectError).message).toMatch(/Kein bekannter Rudergeräte-Dienst.*0xFFE0/);
  });

  it('reports refused notifications at the protocol step', async () => {
    const { device, data } = ftmsDevice();
    data.startError = new DOMException('GATT operation not permitted.', 'NotAllowedError');
    installBluetooth(device);
    const source = new BleRowerSource();
    const err = (await settle(source.connect({ pick: true }))) as ConnectError;
    expect(err.stage).toBe('protocol');
    // The refusal is the cause, not that the device is no bike either.
    expect(err.message).toMatch(/NotAllowedError: GATT operation not permitted/);
    expect(err.hint).toMatch(/Kopplung/);
    expect(logText(source)).toMatch(/0x2AD1 abonnieren gescheitert – NotAllowedError/);
    expect(device.gatt.connected).toBe(false);
  });

  it('survives damaged packets and logs them', async () => {
    const { device, data } = ftmsDevice();
    installBluetooth(device);
    const source = new BleRowerSource();
    const { metrics } = listen(source);
    await settle(source.connect({ pick: true }));
    data.send([0x0c]);
    expect(metrics).toEqual([]);
    expect(logText(source)).toMatch(/nicht lesbar/);
  });
});

describe('BleRowerSource: ending', () => {
  it('knows a lost connection from a wanted end, and reconnects without the picker', async () => {
    const { device, data } = ftmsDevice();
    const requests = installBluetooth(device);
    const source = new BleRowerSource();
    const { metrics } = listen(source);
    await settle(source.connect({ pick: true }));
    data.send(ROWER_DATA);
    device.drop();
    expect(source.state).toBe('disconnected');
    expect(source.lostConnection).toBe(true);
    expect(source.log.stage('data')).toBe('failed');
    expect(logText(source)).toMatch(/Hinweis: Das Gerät hat die Verbindung selbst getrennt/);
    expect(await settle(source.connect())).toBeUndefined();
    expect(requests).toHaveLength(1);
    expect(logText(source)).toMatch(/--- Voriger Versuch ---[\s\S]*Das Gerät hat die Verbindung getrennt/);
    data.send(ROWER_DATA);
    expect(metrics).toHaveLength(2);
    source.disconnect();
    expect(source.lostConnection).toBe(false);
    expect(device.gatt.connected).toBe(false);
  });

  it('stops an attempt when the app goes back to the start screen', async () => {
    const { device } = ftmsDevice();
    device.hangs = true;
    installBluetooth(device);
    const source = new BleRowerSource();
    const connecting = settle(source.connect({ pick: true }));
    await vi.advanceTimersByTimeAsync(500);
    source.disconnect();
    expect(await connecting).toBeInstanceOf(ConnectAbortedError);
    expect(source.state).toBe('disconnected');
    // A new attempt right away is not disturbed by the old one.
    device.hangs = false;
    expect(await settle(source.connect({ pick: true }))).toBeUndefined();
    expect(source.state).toBe('connected');
  });
});

describe('ConnectionPanel', () => {
  it('shows the stages and every step, also after a failure', async () => {
    const { device } = ftmsDevice();
    device.connectErrors.push(new DOMException('Unsupported device.', 'NotSupportedError'));
    installBluetooth(device);
    const source = new BleRowerSource({ diagnose: true });
    const root = document.createElement('div');
    new ConnectionPanel(root, source.log);
    await settle(source.connect({ pick: true }));
    expect(root.querySelector('[data-stage="picker"]')!.textContent).toBe('Gerät wählen: ok');
    expect(root.querySelector<HTMLElement>('[data-stage="gatt"]')!.dataset.state).toBe('failed');
    expect(root.querySelector('.lines [data-level="error"]')!.textContent).toMatch(/NotSupportedError: Unsupported device/);
    const lines = root.querySelectorAll('.lines > div').length;
    expect(lines).toBe(source.log.entries.length);
    await settle(source.connect({ pick: true }));
    expect(root.querySelector<HTMLElement>('[data-stage="protocol"]')!.dataset.state).toBe('ok');
    expect(root.querySelectorAll('.lines > div')).toHaveLength(source.log.entries.length);
  });
});
