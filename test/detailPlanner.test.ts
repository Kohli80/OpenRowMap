import { describe, expect, it } from 'vitest';
import { distanceToChunk, planDetail, type DetailChunk } from '../src/world/detailPlanner';

/** A row of 10 chunks of 1000 m along +x. */
const row: DetailChunk[] = Array.from({ length: 10 }, (_, i) => ({ key: `0_${i}`, minX: i * 1000, minZ: 0, size: 1000 }));

describe('detail imagery planning (2.4)', () => {
  it('measures distance to a chunk square, zero inside', () => {
    expect(distanceToChunk(row[2], 2500, 500)).toBe(0);
    expect(distanceToChunk(row[2], 1500, 500)).toBe(500);
    expect(distanceToChunk(row[2], 3300, 1400)).toBe(500); // 300 east, 400 south
  });

  it('wants the nearest chunks first, up to the limit', () => {
    const plan = planDetail(row, new Set(), 4200, 500, 3, 3000);
    expect(plan.want).toEqual(['0_4', '0_3', '0_5']);
    expect(plan.evict).toEqual([]);
  });

  it('releases chunks that fell out of the nearest set as the boat moves', () => {
    const loaded = new Set(['0_0', '0_1', '0_2']);
    const plan = planDetail(row, loaded, 2600, 500, 3, 3000);
    expect(plan.want).toEqual(['0_2', '0_3', '0_1']);
    expect(plan.evict).toEqual(['0_0']);
  });

  it('never wants chunks beyond the maximum distance', () => {
    const plan = planDetail(row, new Set(['0_9']), 500, 500, 12, 1600);
    expect(plan.want).toEqual(['0_0', '0_1', '0_2']);
    expect(plan.evict).toEqual(['0_9']);
  });

  it('keeps the number held bounded over a whole ride', () => {
    const loaded = new Set<string>();
    for (let x = 0; x <= 10000; x += 50) {
      const plan = planDetail(row, loaded, x, 500, 4, 3000);
      for (const k of plan.evict) loaded.delete(k);
      for (const k of plan.want) loaded.add(k);
      expect(loaded.size).toBeLessThanOrEqual(4);
      // The chunk under the boat always has detail.
      const under = row.find((c) => distanceToChunk(c, x, 500) === 0)!;
      expect(loaded.has(under.key)).toBe(true);
    }
  });
});
