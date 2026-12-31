import { describe, expect, it } from 'vitest';
import { PacketError } from '../src/rower/packetReader';
import { hexToDataView, parseIndoorBikeData } from '../src/rower/ftmsParser';
import { MetricsCompleter } from '../src/rower/metricsCompleter';
import { PROTOCOLS, candidates, pickerOptions, protocolLabel } from '../src/rower/protocols';
import { parsePm5Additional, parsePm5General, parsePm5Stroke, pm5Rowing } from '../src/rower/protocols/concept2';
import { CrankStrokes, parseCyclingPower } from '../src/rower/protocols/cyclingPower';
import { parseFitShow } from '../src/rower/protocols/fitShow';
import { parseIConsole } from '../src/rower/protocols/iConsole';
import { parseSmartRowMessage } from '../src/rower/protocols/smartRow';
import { fullUuid } from '../src/rower/gattLink';
import { hintFor, isPickerCancelled } from '../src/rower/connectError';
import { MetricsStore } from '../src/rower/rowerSource';
import type { RowerMetrics } from '../src/rower/types';
import { DistanceSmoother } from '../src/world/distanceSmoother';
import { Session } from '../src/session/session';

const hex = hexToDataView;

/** Adds the two hex digits of SmartRow's checksum. */
const smartRow = (text: string): string => {
  expect(text).toHaveLength(14);
  const sum = [...text].reduce((a, c) => a + c.charCodeAt(0), 0) & 0xff;
  return text + sum.toString(16).padStart(2, '0').toUpperCase();
};

describe('iConsole+', () => {
  // Packets of an Odin R700, published with the tests of qdomyos-zwift.
  it.each([
    ['f0b201e70101010101010101010101010101010102029e', 0, 0, 0, 0, 0, 0],
    ['f0b201e7010b0106011a011201020101014f071302023e', 10, 5, 25, 17, 78, 378],
    ['f0b201e7020c01130124013801040101020d0627020251', 71, 18, 35, 55, 111, 338],
    ['f0b201e7061a013c01180335010e01010147052f0202c9', 325, 59, 23, 250, 70, 286],
    ['f0b201e70626013c01010335010e010101010101020246', 337, 59, 0, 250, 0, 0],
  ])('reads a recorded packet %s', (packet, elapsedTime, strokeCount, strokeRate, totalDistance, power, pace) => {
    expect(parseIConsole(hex(packet))).toMatchObject({ elapsedTime, strokeCount, strokeRate, totalDistance, power, pace });
  });

  it('shows no pace at a standstill, although the monitor keeps the last one', () => {
    expect(parseIConsole(hex('f0b201e70101010101010102010101010101042d0202ce'))).toMatchObject({ totalDistance: 1, strokeRate: 0, pace: 0 });
  });

  it('refuses a damaged packet and ignores other answers', () => {
    expect(() => parseIConsole(hex('f0b201e7010b0106011a011201020101014f071302023f'))).toThrow(PacketError);
    expect(() => parseIConsole(hex('f0b201e70101'))).toThrow(PacketError);
    expect(parseIConsole(hex('f0b701e70493'))).toBeUndefined();
  });
});

describe('Concept2 PM5', () => {
  it('reads time and distance', () => {
    expect(parsePm5General(hex('70 17 00 e2 04 00 00 ff 01 01 02'))).toEqual({ elapsedTime: 60, totalDistance: 125 });
    expect(pm5Rowing(hex('70 17 00 e2 04 00 00 ff 01 01 02'))).toBe(true);
    expect(pm5Rowing(hex('70 17 00 e2 04 00 00 ff 01 00 02'))).toBe(false);
  });

  it('reads stroke rate, heart rate and pace', () => {
    // 60 s, 4.000 m/s, 24 spm, no heart rate, 2:05.00, average 2:10.00
    expect(parsePm5Additional(hex('70 17 00 a0 0f 18 ff d4 30 c8 32'))).toEqual({ strokeRate: 24, pace: 125, avgPace: 130 });
    expect(parsePm5Additional(hex('70 17 00 a0 0f 18 8c d4 30 c8 32')).heartRate).toBe(140);
  });

  it('reads power and stroke count', () => {
    expect(parsePm5Stroke(hex('70 17 00 b4 00 10 00 18 00'))).toEqual({ power: 180, strokeCount: 24 });
    expect(() => parsePm5Stroke(hex('70 17 00 b4'))).toThrow(PacketError);
  });
});

describe('SmartRow', () => {
  it('reads each kind of message', () => {
    expect(parseSmartRowMessage(smartRow('d   42245  17 '))).toMatchObject({ totalDistance: 42, strokeRate: 24.5, strokeCount: 17 });
    expect(parseSmartRowMessage(smartRow('c00042180 1650'))).toMatchObject({ power: 180, avgPower: 165 });
    expect(parseSmartRowMessage(smartRow('e00042205210  '))).toMatchObject({ pace: 125, avgPace: 130 });
    expect(parseSmartRowMessage(smartRow('f00042     !  '))).toMatchObject({ pace: 0, strokeRate: 0 });
  });

  it('refuses a damaged message and ignores other text', () => {
    expect(() => parseSmartRowMessage(smartRow('d00042245  17 ').replace('d00042', 'd00043'))).toThrow(PacketError);
    expect(() => parseSmartRowMessage('d00042')).toThrow(PacketError);
    expect(parseSmartRowMessage('V2.00')).toBeUndefined();
  });
});

describe('FitShow', () => {
  const frame = (...bytes: number[]) => new DataView(Uint8Array.from([2, ...bytes, bytes.reduce((a, b) => a ^ b, 0), 3]).buffer);

  it('reads the running values', () => {
    const packet = frame(0x42, 2, 0, 0, 5, 24, 0, 131, 0x08, 0x07, 0, 0);
    expect(packet.byteLength).toBe(15);
    expect(parseFitShow(packet)).toEqual({ strokeRate: 24, power: 180, heartRate: 131 });
  });

  it('shows zero while the machine is paused, unless it never reports a state', () => {
    const paused = frame(0x42, 3, 0, 0, 5, 24, 0, 0, 0x08, 0x07, 0, 0);
    expect(parseFitShow(paused)).toEqual({ strokeRate: 0, power: 0 });
    expect(parseFitShow(paused, false)).toEqual({ strokeRate: 24, power: 180 });
  });

  it('reads the totals, long distances in tens of metres', () => {
    expect(parseFitShow(frame(0x43, 1, 60, 0, 250, 0, 100, 0, 25, 0))).toEqual({ elapsedTime: 60, totalDistance: 250, totalEnergy: 10, strokeCount: 25 });
    expect(parseFitShow(frame(0x43, 1, 60, 0, 0xe8, 0x83, 100, 0, 25, 0))).toMatchObject({ totalDistance: 10000 });
  });

  it('refuses a damaged frame', () => {
    expect(() => parseFitShow(hex('02 43 01 43 03'))).toThrow(PacketError);
    expect(parseFitShow(hex('f0 b2 01 e7'))).toBeUndefined();
  });
});

describe('FTMS as a bike', () => {
  it('takes cadence as stroke rate and speed as pace', () => {
    // speed 14.40 km/h, cadence 24, distance 1000 m, 180 W
    expect(parseIndoorBikeData(hex('54 00 a0 05 30 00 e8 03 00 b4 00'))).toEqual({ pace: 125, strokeRate: 24, totalDistance: 1000, power: 180 });
  });
});

describe('power meter', () => {
  it('reads watts and counts crank turns as strokes', () => {
    const strokes = new CrankStrokes();
    const first = parseCyclingPower(hex('20 00 b4 00 ff ff 00 fc'));
    expect(first.power).toBe(180);
    strokes.update(first.crank!, 0);
    // One turn later the first interval is still unknown; both counters have started again at 0.
    expect(strokes.update(parseCyclingPower(hex('20 00 b4 00 00 00 00 06')).crank!, 2500)).toEqual({ strokeCount: 1 });
    expect(strokes.update({ turns: 1, ticks: 0x1000 }, 5000)).toEqual({ strokeRate: 24, strokeCount: 2 });
    expect(strokes.update({ turns: 1, ticks: 0x1000 }, 12000)).toEqual({ strokeRate: 0, strokeCount: 2 });
    // After 64.2 s the clock of the crank has gone round: no wild rate.
    expect(strokes.update({ turns: 2, ticks: 0x10cd }, 69200)).toEqual({ strokeCount: 3 });
  });

  it('reports no stroke rate for a crank that never turns', () => {
    const strokes = new CrankStrokes();
    for (let t = 0; t < 20; t++) expect(strokes.update({ turns: 0, ticks: 0 }, t * 1000)).toEqual({});
  });
});

describe('MetricsCompleter', () => {
  it('leaves complete data as it is', () => {
    const c = new MetricsCompleter();
    for (let t = 0; t < 20; t++) expect(c.complete({ totalDistance: t * 4, pace: 125 }, t * 1000)).toEqual({ totalDistance: t * 4, pace: 125 });
  });

  /** What the app shows after a series of packets, `every` ms apart. */
  const run = (packets: RowerMetrics[], every = 1000, c = new MetricsCompleter(), start = 0) => {
    const session = new Session({ routeLength: 1e6, now: () => 0 });
    const store = new MetricsStore();
    packets.forEach((p, i) => session.update(store.merge(c.complete(p, start + i * every))));
    return { distance: session.distance, state: session.state, ...store.metrics };
  };
  const times = (n: number, ...packets: RowerMetrics[]) => Array.from({ length: n }, () => packets).flat();

  it('works out pace and distance from watts, without losing the first metres', () => {
    const { distance, pace } = run(times(105, { power: 2.8 * 4 ** 3 }));
    expect(pace).toBeCloseTo(125);
    expect(distance).toBeCloseTo(4 * 104);
  });

  it('does not trust a distance or a pace that stays 0 while somebody rows', () => {
    expect(run(times(61, { strokeRate: 24, totalDistance: 0, pace: 125, power: 180 })).distance).toBeCloseTo(240);
    const noPace = run(times(61, { strokeRate: 24, pace: 0, power: 2.8 * 4 ** 3 }));
    expect(noPace.distance).toBeCloseTo(240);
    expect(noPace.pace).toBeCloseTo(125);
  });

  it('goes on without a jump when the machine sends its own distance after all', () => {
    const c = new MetricsCompleter();
    let before = 0;
    for (let t = 0; t <= 20; t++) before = c.complete({ pace: 125 }, t * 1000).totalDistance ?? before;
    expect(before).toBeCloseTo(80);
    const first = c.complete({ totalDistance: 5000 }, 21000).totalDistance!;
    expect(first).toBeCloseTo(84);
    const second = c.complete({ totalDistance: 5004 }, 22000).totalDistance!;
    expect(second).toBeCloseTo(88);
    expect(c.complete({ totalDistance: 5008 }, 23000).totalDistance).toBeCloseTo(second + 4);
  });

  it('does not start with the old count of a machine that shows it late', () => {
    expect(run([...times(6, { strokeRate: 0 }), { totalDistance: 1234, strokeRate: 0 }])).toMatchObject({ distance: 0, state: 'waiting' });
  });

  it('stands still at rest, even if the last pace stays and comes in a packet of its own', () => {
    const rowed = times(20, { pace: 125 }, { strokeRate: 24 });
    const rested = [...rowed, ...times(60, { pace: 125 }, { strokeRate: 0 })];
    expect(run(rested, 500).distance).toBeCloseTo(run(rowed, 500).distance, -1);
  });

  it('does not row by itself when a resting machine keeps showing its last pace', () => {
    expect(run(times(60, { strokeRate: 0, pace: 125, power: 0, totalDistance: 1234 }))).toMatchObject({ distance: 0, state: 'waiting' });
    // A machine whose stroke rate never works still counts strokes.
    let n = 0;
    expect(run(times(61, { strokeRate: 0, pace: 125 }).map((p) => ({ ...p, strokeCount: n++ }))).distance).toBeGreaterThan(200);
  });

  it('follows a monitor that goes back to 0 at the start, and counts no metre twice', () => {
    const packets = [1234, ...Array.from({ length: 31 }, (_, i) => i * 4)].map((totalDistance) => ({ totalDistance, pace: 125, strokeRate: 24 }));
    expect(run(packets).distance).toBeCloseTo(120);
  });

  /** Fastest and slowest speed of the boat on the screen, in m/s per quarter of a second. */
  const speeds = (packets: Array<{ at: number; m: RowerMetrics }>, from: number, to: number) => {
    const c = new MetricsCompleter();
    const smoother = new DistanceSmoother();
    const seen: number[] = [];
    let next = 0;
    let last = 0;
    for (let t = 0; t < to; t += 250) {
      for (; next < packets.length && packets[next].at <= t; next++) {
        const d = c.complete(packets[next].m, packets[next].at).totalDistance;
        if (d !== undefined) smoother.push(d, packets[next].at);
      }
      const x = smoother.valueAt(t);
      if (t >= from) seen.push((x - last) * 4);
      last = x;
    }
    return { min: Math.min(...seen), max: Math.max(...seen) };
  };

  it('moves the boat evenly when the distance is worked out from split packets', () => {
    const packets = Array.from({ length: 40 }, (_, i) => [
      { at: i * 1000, m: { strokeRate: 24, strokeCount: i } },
      { at: i * 1000 + 30, m: { pace: 125, power: 179, totalDistance: 0 } },
    ]).flat();
    const { min, max } = speeds(packets, 25000, 39000);
    expect(min).toBeGreaterThan(3);
    expect(max).toBeLessThan(5);
  });

  it('starts a watts-only machine without a leap', () => {
    const { max } = speeds(Array.from({ length: 30 }, (_, i) => ({ at: i * 1000, m: { power: 179 } })), 0, 29000);
    expect(max).toBeLessThan(8);
  });

  it('works out the pace from the distance and shows a standstill', () => {
    const c = new MetricsCompleter();
    let pace: number | undefined;
    for (let t = 0; t <= 20; t++) pace = c.complete({ totalDistance: t * 4 }, t * 1000).pace;
    expect(pace).toBeCloseTo(125, 0);
    for (let t = 21; t <= 30; t++) pace = c.complete({ totalDistance: 80 }, t * 1000).pace;
    expect(pace).toBe(0);
  });

  it('takes absurd paces of a resting machine as standstill', () => {
    expect(new MetricsCompleter().complete({ pace: 65535, totalDistance: 0 }, 0).pace).toBe(0);
  });
});

describe('protocol registry', () => {
  it('marks every protocol that was never tried on a real machine', () => {
    for (const p of PROTOCOLS) expect(protocolLabel(p).includes('(ungetestet)')).toBe(!p.tested);
    expect(protocolLabel({ label: 'X', tested: true })).toBe('X');
  });

  it('names all services in the picker, or the browser would hide them', () => {
    for (const all of [true, false]) {
      const { optionalServices } = pickerOptions('auto', all);
      for (const p of PROTOCOLS) for (const s of p.services) expect(optionalServices).toContain(fullUuid(s));
    }
    expect(pickerOptions('auto', true)).toMatchObject({ acceptAllDevices: true });
    expect(pickerOptions('auto', true)).not.toHaveProperty('filters');
    expect(pickerOptions('ftms', false)).toMatchObject({ filters: [{ services: [fullUuid(0x1826)] }] });
  });

  it('puts the best protocol for a device first', () => {
    const order = (services: Array<number | string>, name = '') => candidates('auto', new Set(services.map(fullUuid)), name).map((p) => p.id);
    expect(order([0x1826])).toEqual(['ftms', 'ftms-bike']);
    expect(order([0x1826, 'ce060030-43e5-11e4-916c-0800200c9a66'], 'PM5 430000000')).toEqual(['concept2', 'ftms', 'ftms-bike']);
    expect(order([0xfff0], 'FS-123456')).toEqual(['fitshow', 'iconsole']);
    expect(order([0xfff0], 'I-CONSOLE+1234')).toEqual(['iconsole', 'fitshow']);
    expect(order([0x1234])).toEqual(['smartrow']);
    expect(order([0x180f])).toEqual([]);
    expect(candidates('smartrow', new Set(), '').map((p) => p.id)).toEqual(['smartrow']);
  });
});

describe('errors of the picker', () => {
  // The texts Chrome uses; all of them are NotFoundError.
  it.each([
    ['User cancelled the requestDevice() chooser.', true, undefined],
    ['User denied the browser permission to scan for Bluetooth devices.', false, /Geräte in der Nähe/],
    ['User or their enterprise policy has disabled Web Bluetooth.', false, /gesperrt/],
    ['Web Bluetooth API globally disabled.', false, /gesperrt/],
    ['Bluetooth adapter not available.', false, /Schalte Bluetooth/],
  ])('%s', (text, cancelled, hint) => {
    const err = new DOMException(text, 'NotFoundError');
    expect(isPickerCancelled(err)).toBe(cancelled);
    if (hint) expect(hintFor('picker', err)).toMatch(hint);
    else expect(hintFor('picker', err)).toBeUndefined();
  });
});
