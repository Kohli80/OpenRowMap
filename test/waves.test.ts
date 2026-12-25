import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { foamPattern } from '../src/world/foamTexture';
import { HULLS, RING_RADIUS, RING_TABLE, RING_TIME, SCULL_SPEEDS, SCULL_SLOWEST, SHIP_TABLES, SPEED_STEP, TABLE_COUNT, TABLE_HEIGHT, TABLE_WIDTH, WAKE_SPREAD, buildWaveTables, decodeWaves, encodeWaves, ringTable, wakeTable, waveFrequency, type Hull } from '../src/world/waveTables';

const at = (t: Float32Array, i: number, m: number, ch: number) => t[(m * TABLE_WIDTH + i) * 2 + ch];

/** Sideways angle from the bow, degrees, at which the waves are strongest near the back of the table. */
function strongestAngle(hull: Hull): number {
  const t = wakeTable(hull);
  let best = 0;
  let angle = 0;
  for (let m = 0; m < TABLE_HEIGHT; m++) {
    let sum = 0;
    let u = 0;
    for (let i = 190; i < 230; i++) {
      sum += at(t, i, m, 0) ** 2 + at(t, i, m, 1) ** 2;
      u += ((i + 0.5) / TABLE_WIDTH) * hull.reach / 40;
    }
    if (sum > best) {
      best = sum;
      angle = (Math.atan(((m + 0.5) / TABLE_HEIGHT) * (hull.start + WAKE_SPREAD * u) / u) * 180) / Math.PI;
    }
  }
  return angle;
}
const small: Hull = { length: 4, beam: 0.3, draft: 0.2, fullness: 2, speed: 3, reach: 60, start: 1, shortest: 1 };

describe('waves behind a hull', () => {
  it('stay inside the Kelvin wedge of 19.5 degrees', () => {
    const t = wakeTable({ ...small, speed: 2.5 });
    let inside = 0;
    let outside = 0;
    for (let m = 0; m < TABLE_HEIGHT; m++) {
      const u = (220.5 / TABLE_WIDTH) * small.reach;
      const v = ((m + 0.5) / TABLE_HEIGHT) * (small.start + WAKE_SPREAD * u);
      const e = at(t, 220, m, 0) ** 2 + at(t, 220, m, 1) ** 2;
      if (v < u * Math.tan((21.5 * Math.PI) / 180)) inside = Math.max(inside, e);
      else outside = Math.max(outside, e);
    }
    expect(outside).toBeLessThan(inside * 0.15);
  });

  it('have crests across the course one wavelength of 2 pi U^2 / g apart', () => {
    const speed = 2.2; // slow enough for strong transverse waves: 3.1 m
    const t = wakeTable({ ...small, speed });
    let crossings = 0;
    let first = 0;
    let last = 0;
    for (let i = 60; i < 250; i++) {
      const a = at(t, i, 0, 0);
      const b = at(t, i + 1, 0, 0);
      if (a < 0 && b >= 0) {
        last = i + a / (a - b);
        if (!crossings++) first = last;
      }
    }
    const length = ((last - first) / (crossings - 1)) * (small.reach / TABLE_WIDTH);
    expect(length).toBeCloseTo((2 * Math.PI * speed * speed) / 9.81, 1);
  });

  it('look narrower behind a fast boat (Rabaud and Moisy 2013, Darmon et al. 2014)', () => {
    const slow = strongestAngle({ ...small, speed: 0.5 * Math.sqrt(9.81 * 4) });
    const fast = strongestAngle({ ...small, speed: 2 * Math.sqrt(9.81 * 4), reach: 100 });
    expect(slow).toBeGreaterThan(14);
    expect(fast).toBeLessThan(slow * 0.65);
  });
});

describe('rings of a splash', () => {
  it('run outwards at half the speed of their crests, long waves first', () => {
    const t = ringTable();
    const strongest = (m: number) => {
      let best = 0;
      for (let i = 0; i < TABLE_WIDTH; i++) if (Math.abs(at(t, i, m, 0)) > Math.abs(at(t, best, m, 0))) best = i;
      return ((best + 0.5) / TABLE_WIDTH) * RING_RADIUS;
    };
    const time = (m: number) => ((m + 0.5) / TABLE_HEIGHT) * RING_TIME;
    const speed = (strongest(80) - strongest(32)) / (time(80) - time(32));
    // Waves of 0.3 to 0.9 m carry the energy of a dent of 13 cm radius.
    const group = (len: number) => (0.5 * waveFrequency((2 * Math.PI) / len)) / ((2 * Math.PI) / len);
    expect(speed).toBeGreaterThan(group(0.2));
    expect(speed).toBeLessThan(group(0.9));
  });

  it('become lower with time', () => {
    const t = ringTable();
    const top = (m: number) => Math.max(...Array.from({ length: TABLE_WIDTH }, (_, i) => Math.abs(at(t, i, m, 0))));
    expect(top(20)).toBeGreaterThan(2 * top(60));
  });
});

describe('waves.bin', () => {
  const file = readFileSync('public/models/waves.bin');
  const stored = decodeWaves(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);

  it('is what the present code works out (otherwise run npm run build:waves)', () => {
    const { scales, data } = buildWaveTables();
    scales.forEach((s, i) => expect(stored.scales[i]).toBeCloseTo(s, 4));
    let off = 0;
    for (let i = 0; i < data.length; i++) off = Math.max(off, Math.abs(data[i] - stored.data[i]));
    expect(off).toBeLessThanOrEqual(1);
  }, 60_000);

  it('survives writing and reading, and refuses another size', () => {
    const again = decodeWaves(encodeWaves(stored).buffer as ArrayBuffer);
    expect(again.data).toEqual(stored.data);
    expect(() => decodeWaves(new ArrayBuffer(10))).toThrow();
  });

  it('has a table for each speed of the boat, each ship and the rings', () => {
    expect(HULLS[SCULL_SPEEDS - 1].speed).toBeCloseTo(SCULL_SLOWEST * SPEED_STEP ** (SCULL_SPEEDS - 1));
    expect(HULLS[SHIP_TABLES.barge].length).toBe(80);
    expect(HULLS[SHIP_TABLES.cruiser].length).toBe(46);
    expect(HULLS[SHIP_TABLES.motorboat].length).toBe(7);
    expect(TABLE_COUNT).toBe(RING_TABLE + 1);
  });
});

describe('foam pattern', () => {
  it('covers a share of the water equal to the amount', () => {
    const f = foamPattern(64);
    for (const amount of [0.2, 0.5, 0.8]) {
      const covered = f.filter((v) => 1 - v / 255 < amount).length / f.length;
      expect(covered).toBeCloseTo(amount, 1);
    }
  });
});
