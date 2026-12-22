import { describe, expect, it } from 'vitest';
import { footprintSamples, measureHeight } from '../tools/build-route/lib/buildingHeights';

const square = (x0: number, z0: number, s: number) => [
  { x: x0, z: z0 },
  { x: x0 + s, z: z0 },
  { x: x0 + s, z: z0 + s },
  { x: x0, z: z0 + s },
];

describe('building heights from the laser scan', () => {
  it('samples only points at least 1 m inside the outline and outside holes', () => {
    const pts = footprintSamples([square(0, 0, 10)]);
    // x and z from 1 to 9: 9 x 9 points.
    expect(pts.length).toBe(81);
    expect(pts.every((p) => p.x >= 1 && p.x <= 9 && p.z >= 1 && p.z <= 9)).toBe(true);
    const courtyard = footprintSamples([square(0, 0, 10), square(3, 3, 4)]);
    expect(courtyard.some((p) => p.x > 2 && p.x < 8 && p.z > 2 && p.z < 8)).toBe(false);
    expect(footprintSamples([square(0, 0, 2.5)]).length).toBeLessThan(4);
  });

  it('measures a box building with a pitched roof at its ridge, ignoring a chimney', () => {
    // 12 x 12 m house: eaves 7 m, ridge 11 m along x = 6, one chimney at 14 m; ground beside it at 0.
    const rings = [square(0, 0, 12)];
    const surface = (x: number, z: number) => (x === 6 && z === 6 ? 14 : 11 - (4 * Math.abs(x - 6)) / 6);
    const m = measureHeight(footprintSamples(rings).map((p) => surface(p.x, p.z)));
    expect(m.kind).toBe('measured');
    if (m.kind === 'measured') {
      expect(m.height).toBeGreaterThan(9.5);
      expect(m.height).toBeLessThanOrEqual(11);
    }
  });

  it('gives no height for too few samples or no data, and rejects implausible ones', () => {
    expect(measureHeight([5, 5, 5]).kind).toBe('none');
    expect(measureHeight([NaN, NaN, NaN, NaN, 5]).kind).toBe('none');
    expect(measureHeight([0.2, 0.3, 0.1, 0.4]).kind).toBe('rejected');
    expect(measureHeight([250, 250, 250, 250]).kind).toBe('rejected');
    expect(measureHeight([8, 8, 8, 8])).toEqual({ kind: 'measured', height: 8 });
  });
});
