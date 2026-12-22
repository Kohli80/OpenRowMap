import { describe, expect, it } from 'vitest';
import type { Building } from '../src/route/routeFormat';
import { placeBank, shoreSegments } from '../src/world/bank';
import { facadeOf, spansCliff } from '../src/world/buildings';

// A 100 x 100 m pond at level 250.
const positions = [0, 250, 0, 100, 250, 0, 100, 250, 100, 0, 250, 100];
const indices = [0, 2, 1, 0, 3, 2];

describe('bank', () => {
  it('finds the shore with normals pointing to the land', () => {
    const s = shoreSegments(positions, indices);
    expect(s.length).toBe(4 * 7);
    for (let o = 0; o < s.length; o += 7) {
      const x = (s[o] + s[o + 2]) / 2 + s[o + 4];
      const z = (s[o + 1] + s[o + 3]) / 2 + s[o + 5];
      expect(x < 0 || x > 100 || z < 0 || z > 100).toBe(true);
    }
  });

  it('puts stones along the waterline, repeatably and never under water', () => {
    const s = shoreSegments(positions, indices);
    const a = placeBank(s, 50, 50, 200, () => 248);
    expect(a.stones.length).toBeGreaterThan(400);
    expect(a.stones.every((p) => p.y >= 249.9)).toBe(true);
    expect(a.stones.every((p) => p.x > -4 && p.x < 104 && p.z > -4 && p.z < 104)).toBe(true);
    expect(placeBank(s, 50, 50, 200, () => 248)).toEqual(a);
    expect(placeBank(s, 5000, 50, 200, () => 248).stones.length).toBe(0);
  });
});

describe('building plausibility', () => {
  const b: Building = { base: 249, top: 273, kind: 'other', levels: 2, roof: 'flat', roofHeight: 0, color: 0xffffff, rings: [new Float32Array([0, 0, 20, 0, 20, 20, 0, 20])] };

  it('replaces tagged storeys that do not fit the measured height', () => {
    expect(facadeOf(b).storey).toBeCloseTo(23 / 7, 5);
    expect(facadeOf({ ...b, levels: 7 }).storey).toBeCloseTo(23 / 7, 5);
  });

  it('leaves out buildings across a cliff', () => {
    expect(spansCliff(b, (x) => 250 + x * 0.1)).toBe(false);
    expect(spansCliff(b, (x) => 250 + x * 3)).toBe(true);
  });
});