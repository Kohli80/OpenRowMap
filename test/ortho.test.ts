import { describe, expect, it } from 'vitest';
import { checkBudget, STARTUP_BUDGET, TOTAL_BUDGET } from '../tools/build-route/lib/budget';
import { makeProjection } from '../tools/build-route/lib/geo';
import { chunksNear, lonLatToPixel, tileCount, tileRange } from '../tools/build-route/lib/ortho';

const MB = 1024 * 1024;

describe('route size budget (1.3)', () => {
  it('passes when start-up and total sizes are within budget', () => {
    const r = checkBudget([
      { name: 'route.json', bytes: 2 * MB, startup: true },
      { name: 'ortho/detail/0_0.jpg', bytes: 40 * MB, startup: false },
    ]);
    expect(r).toMatchObject({ startup: 2 * MB, total: 42 * MB, startupOk: true, totalOk: true });
  });

  it('fails the start-up budget when start-up files are too large', () => {
    const r = checkBudget([{ name: 'terrain.bin', bytes: STARTUP_BUDGET + 1, startup: true }]);
    expect(r.startupOk).toBe(false);
    expect(r.totalOk).toBe(true);
  });

  it('fails the total budget even if detail images alone exceed it', () => {
    const r = checkBudget([
      { name: 'route.json', bytes: 1, startup: true },
      { name: 'ortho/detail/0_0.jpg', bytes: TOTAL_BUDGET, startup: false },
    ]);
    expect(r.startupOk).toBe(true);
    expect(r.totalOk).toBe(false);
  });
});

describe('orthophoto tile maths (2.1)', () => {
  it('converts lon/lat to Web Mercator pixels', () => {
    expect(lonLatToPixel({ lon: 0, lat: 0 }, 0)).toEqual({ px: 128, py: 128 });
    // Nibelungenbruecke, Linz, at zoom 17: tile x 70737, y 45394 (as served by basemap.at).
    const { px, py } = lonLatToPixel({ lon: 14.28525, lat: 48.30775 }, 17);
    expect(Math.floor(px / 256)).toBe(70737);
    expect(Math.floor(py / 256)).toBe(45394);
  });

  it('covers a 1280 m chunk with about 7 x 7 tiles at zoom 17', () => {
    const proj = makeProjection({ lon: 14.28525, lat: 48.30775 });
    const range = tileRange(proj, { minX: 0, minZ: 0, maxX: 1280, maxZ: 1280 }, 17);
    // 1280 m / (256 px * 0.795 m) = 6.3 tiles, plus partial tiles at the edges.
    expect(range.x1 - range.x0 + 1).toBeGreaterThanOrEqual(7);
    expect(range.x1 - range.x0 + 1).toBeLessThanOrEqual(8);
    expect(tileCount(range)).toBeLessThanOrEqual(64);
    // The chunk starts at the origin, so the origin's tile is its top-left tile.
    const o = lonLatToPixel(proj.origin, 17);
    expect(range.x0).toBe(Math.floor((o.px - 1) / 256));
    expect(range.y0).toBe(Math.floor((o.py - 1) / 256));
  });

  it('selects only chunks within the radius of the path', () => {
    const grid = { minX: 0, minZ: 0, rows: 3, cols: 3, size: 1000 };
    // Point in the middle of chunk (1, 1); 600 m reaches the edge chunks but not the corners.
    expect(chunksNear([{ x: 1500, z: 1500 }], grid, 600)).toEqual([
      [0, 1],
      [1, 0],
      [1, 1],
      [1, 2],
      [2, 1],
    ]);
  });
});
