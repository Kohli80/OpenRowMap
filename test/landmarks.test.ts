import { describe, expect, it } from 'vitest';
import type { Crossing } from '../src/route/routeFormat';
import {
  connectedChains,
  defaultSpire,
  placeTower,
  styleCrossings,
  towerHeight,
  validateLandmarkList,
  type LandmarkList,
} from '../tools/build-route/lib/landmarks.ts';

/** A 40 m x 16 m church along the x axis, from x = 0 to 40. */
const church = [0, 0, 40, 0, 40, 16, 0, 16];

describe('church towers (add-linz-landmarks 2.2)', () => {
  it('puts the tower at the west end, centred across the width, inside the footprint', () => {
    const t = placeTower(church, 'church', 1)!;
    expect(t.x).toBeCloseTo(t.size / 2, 5); // west end is x = 0
    expect(t.z).toBeCloseTo(8, 5);
    expect([t.ux, t.uz]).toEqual([1, 0]); // pointing into the nave
    expect(t.size).toBeCloseTo(7.2, 5); // 0.45 x width
  });

  it('finds the west end whichever way the ring is drawn', () => {
    const reversed = [40, 16, 0, 16, 0, 0, 40, 0];
    expect(placeTower(reversed, 'church', 1)!.x).toBeCloseTo(placeTower(church, 'church', 1)!.x, 5);
  });

  it('grows the tower with the building and keeps chapels small', () => {
    expect(towerHeight('church', 40)).toBe(56);
    expect(towerHeight('church', 10)).toBe(25);
    expect(towerHeight('church', 100)).toBe(60);
    expect(towerHeight('cathedral', 40)).toBeCloseTo(89.6, 5);
    expect(towerHeight('chapel', 8)).toBeLessThanOrEqual(18);
  });

  it('applies overrides: height, spire, twin towers and no tower', () => {
    const t = placeTower(church, 'church', 1, { tower: 42, spire: 'onion', twin: true })!;
    expect(t.height).toBe(42);
    expect(t.spire).toBe('onion');
    expect(t.twin).toBe(true);
    expect(t.spacing! + t.size).toBeLessThanOrEqual(16 + 1e-6); // both towers inside the width
    expect(placeTower(church, 'church', 1, { tower: 0 })).toBeUndefined();
  });

  it('mixes spires by OSM id', () => {
    const counts: Record<string, number> = { needle: 0, onion: 0, pyramid: 0 };
    for (let id = 1; id <= 1000; id++) counts[defaultSpire(id)]++;
    expect(counts.needle).toBeGreaterThan(350);
    expect(counts.onion).toBeGreaterThan(200);
    expect(counts.pyramid).toBeGreaterThan(100);
  });
});

describe('bridge styles from the landmark list (add-linz-landmarks 2.2)', () => {
  const crossing = (name: string | undefined, points: Array<[number, number]>): Crossing => ({
    kind: 'bridge',
    ...(name ? { name } : {}),
    points,
    width: 8,
    heights: points.map(() => 260),
    waterLevel: 251,
  });

  it('styles crossings by name and by a near point, one group per entry', () => {
    const cs = [
      crossing('A', [[0, 0], [0, 100]]),
      crossing('A', [[10, 0], [10, 100]]),
      crossing(undefined, [[500, 0], [500, 100]]),
      crossing('B', [[900, 0], [900, 100]]),
    ];
    const list: LandmarkList = {
      buildings: [],
      churches: {},
      bridges: [
        { name: 'A', style: 'girder' },
        { near: [0, 0], radius: 120, style: 'arch', params: { arches: 3 } },
      ],
    };
    // near [0, 0] in lat/lon maps to x = 500 with this projection.
    const n = styleCrossings(cs, list, () => ({ x: 500, z: 50 }));
    expect(n).toBe(3);
    expect(cs.map((c) => c.style)).toEqual(['girder', 'girder', 'arch', undefined]);
    expect(cs[0].group).toBe(cs[1].group);
    expect(cs[2].params).toEqual({ arches: 3 });
  });

  it('splits same-named crossings into chains of connected ways', () => {
    const cs = [
      crossing('Bypass', [[0, 0], [0, 50]]),
      crossing('Bypass', [[0, 50], [0, 100]]),
      crossing('Bypass', [[40, 0], [40, 100]]),
    ];
    const chains = connectedChains(cs);
    expect(chains.map((c) => c.length).sort()).toEqual([1, 2]);
    styleCrossings(cs, { buildings: [], churches: {}, bridges: [{ name: 'Bypass', style: 'cableStayed', split: true }] }, () => ({ x: 0, z: 0 }));
    expect(cs[0].group).toBe(cs[1].group);
    expect(cs[2].group).not.toBe(cs[0].group);
  });

  it('rejects typos in the hand-written list', () => {
    const ok: LandmarkList = { buildings: [{ osm: 'w1', kind: 'lentos' }], churches: { r2: { spire: 'onion' } }, bridges: [{ name: 'X', style: 'arch' }] };
    expect(() => validateLandmarkList(ok)).not.toThrow();
    expect(() => validateLandmarkList({ ...ok, buildings: [{ osm: '13959723', kind: 'lentos' }] })).toThrow(/OSM element/);
    expect(() => validateLandmarkList({ ...ok, bridges: [{ name: 'X', style: 'truss' as never }] })).toThrow(/bridge style/);
    expect(() => validateLandmarkList({ ...ok, churches: { w3: { spire: 'dome' as never } } })).toThrow(/spire/);
  });
});
