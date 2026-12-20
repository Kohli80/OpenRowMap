import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FtmsParseError, RowerFlags as F, hexToDataView, parseRowerData } from '../src/rower/ftmsParser';

/** Builds a little-endian Rower Data packet: flags followed by fields in spec order. */
function packet(flags: number, ...fields: Array<[number, 'u8' | 'u16' | 's16' | 'u24']>): DataView {
  const bytes: number[] = [flags & 0xff, (flags >> 8) & 0xff];
  for (const [value, type] of fields) {
    const v = type === 's16' ? value & 0xffff : value;
    bytes.push(v & 0xff);
    if (type !== 'u8') bytes.push((v >> 8) & 0xff);
    if (type === 'u24') bytes.push((v >> 16) & 0xff);
  }
  return new DataView(new Uint8Array(bytes).buffer);
}

/** Flags with MORE_DATA set, so no stroke fields precede the field under test. */
const only = (bit: number): number => F.MORE_DATA | bit;

describe('parseRowerData: stroke fields (inverted bit 0)', () => {
  it('reads stroke rate and count when bit 0 is cleared', () => {
    expect(parseRowerData(packet(0, [49, 'u8'], [312, 'u16']))).toEqual({ strokeRate: 24.5, strokeCount: 312 });
  });

  it('omits stroke rate and count when bit 0 is set', () => {
    expect(parseRowerData(packet(F.MORE_DATA))).toEqual({});
  });
});

describe('parseRowerData: one field per flag', () => {
  it.each([
    ['average stroke rate', F.AVG_STROKE_RATE, [[44, 'u8']], { avgStrokeRate: 22 }],
    ['total distance (uint24)', F.TOTAL_DISTANCE, [[0x0186a0, 'u24']], { totalDistance: 100_000 }],
    ['instantaneous pace', F.INSTANT_PACE, [[130, 'u16']], { pace: 130 }],
    ['average pace', F.AVG_PACE, [[135, 'u16']], { avgPace: 135 }],
    ['instantaneous power', F.INSTANT_POWER, [[180, 's16']], { power: 180 }],
    ['average power', F.AVG_POWER, [[150, 's16']], { avgPower: 150 }],
    ['resistance level', F.RESISTANCE_LEVEL, [[4, 's16']], { resistanceLevel: 4 }],
    ['expended energy', F.EXPENDED_ENERGY, [[120, 'u16'], [600, 'u16'], [10, 'u8']], { totalEnergy: 120, energyPerHour: 600, energyPerMinute: 10 }],
    ['heart rate', F.HEART_RATE, [[142, 'u8']], { heartRate: 142 }],
    ['metabolic equivalent', F.METABOLIC_EQUIVALENT, [[85, 'u8']], { met: 8.5 }],
    ['elapsed time', F.ELAPSED_TIME, [[1830, 'u16']], { elapsedTime: 1830 }],
    ['remaining time', F.REMAINING_TIME, [[600, 'u16']], { remainingTime: 600 }],
  ] as const)('%s', (_name, bit, fields, expected) => {
    const view = packet(only(bit), ...(fields as unknown as Array<[number, 'u8' | 'u16' | 's16' | 'u24']>));
    expect(parseRowerData(view)).toEqual(expected);
  });
});

describe('parseRowerData: encoding details', () => {
  it('decodes negative power as signed', () => {
    expect(parseRowerData(packet(only(F.INSTANT_POWER), [-5, 's16']))).toEqual({ power: -5 });
  });

  it('treats all-ones energy values as not available', () => {
    const view = packet(only(F.EXPENDED_ENERGY), [42, 'u16'], [0xffff, 'u16'], [0xff, 'u8']);
    expect(parseRowerData(view)).toEqual({ totalEnergy: 42 });
  });

  it('reads all fields in spec order when every flag is set', () => {
    const all = 0x1ffe; // bits 1-12 set, bit 0 cleared -> stroke fields present too
    const view = packet(
      all,
      [48, 'u8'], [100, 'u16'], // stroke rate, count
      [46, 'u8'], // avg stroke rate
      [5000, 'u24'], // distance
      [125, 'u16'], [128, 'u16'], // pace, avg pace
      [200, 's16'], [190, 's16'], // power, avg power
      [3, 's16'], // resistance
      [80, 'u16'], [700, 'u16'], [11, 'u8'], // energy
      [150, 'u8'], // heart rate
      [90, 'u8'], // MET
      [1200, 'u16'], [300, 'u16'], // elapsed, remaining
    );
    expect(parseRowerData(view)).toEqual({
      strokeRate: 24, strokeCount: 100, avgStrokeRate: 23, totalDistance: 5000,
      pace: 125, avgPace: 128, power: 200, avgPower: 190, resistanceLevel: 3,
      totalEnergy: 80, energyPerHour: 700, energyPerMinute: 11, heartRate: 150,
      met: 9, elapsedTime: 1200, remainingTime: 300,
    });
  });

  it('models a reading split across two notifications', () => {
    const first = parseRowerData(packet(0, [44, 'u8'], [10, 'u16']));
    const second = parseRowerData(packet(F.MORE_DATA | F.TOTAL_DISTANCE | F.INSTANT_PACE, [250, 'u24'], [131, 'u16']));
    expect({ ...first, ...second }).toEqual({ strokeRate: 22, strokeCount: 10, totalDistance: 250, pace: 131 });
  });

  it('ignores reserved flag bits', () => {
    expect(parseRowerData(packet(F.MORE_DATA | 0x8000))).toEqual({});
  });

  it('throws FtmsParseError on a packet shorter than its flags announce', () => {
    expect(() => parseRowerData(packet(only(F.TOTAL_DISTANCE), [7, 'u16']))).toThrow(FtmsParseError);
    expect(() => parseRowerData(new DataView(new Uint8Array([0x00]).buffer))).toThrow(/flags/);
  });
});

describe('hexToDataView', () => {
  it('accepts nRF Connect style dumps', () => {
    const view = hexToDataView('0x2C-00-31-38-01');
    expect([...new Uint8Array(view.buffer)]).toEqual([0x2c, 0x00, 0x31, 0x38, 0x01]);
  });

  it('accepts space-separated hex', () => {
    expect(hexToDataView('2c 00').byteLength).toBe(2);
  });
});

// Real captures from the MR380 (task 1.2). One hex dump per line; '#' starts a comment.
const FIXTURE = 'test/fixtures/mr380-rower-data.txt';

describe.skipIf(!existsSync(FIXTURE))('MR380 captures', () => {
  const packets = existsSync(FIXTURE)
    ? readFileSync(FIXTURE, 'utf8')
        .split(/\r?\n/)
        .map((line) => line.replace(/#.*/, '').trim())
        .filter(Boolean)
    : [];

  it('contains at least 20 notifications', () => {
    expect(packets.length).toBeGreaterThanOrEqual(20);
  });

  it('parses every capture without error', () => {
    for (const hex of packets) expect(() => parseRowerData(hexToDataView(hex))).not.toThrow();
  });

  it('reports total distance that never decreases', () => {
    const distances = packets
      .map((hex) => parseRowerData(hexToDataView(hex)).totalDistance)
      .filter((d): d is number => d !== undefined);
    expect(distances.length).toBeGreaterThan(0);
    for (let i = 1; i < distances.length; i++) expect(distances[i]).toBeGreaterThanOrEqual(distances[i - 1]);
  });
});
