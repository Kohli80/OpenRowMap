import { describe, expect, it } from 'vitest';
import { chunkGeometry, lattice, thinnedIndex } from '../src/world/terrain';
import { DTM_END, DTM_FULL, dtmWeight, sampleDtm, type Raster } from '../tools/build-route/lib/alsTerrain';

const terrain = { width: 11, height: 11, cellSize: 10, minX: 0, minZ: 0, minHeight: 0, maxHeight: 0, heightScale: 1, heightOffset: 0, file: 'terrain.bin' };
const ortho = {
  minX: 0,
  minZ: 0,
  sizeX: 100,
  sizeZ: 100,
  base: { file: 'b.jpg', width: 1, height: 1 },
  detail: { pattern: '{row}_{col}', size: 50, pixels: 1, chunks: [] as Array<[number, number]> },
};
// Rough heights, so a fine edge that kept its own heights would not match a coarse one.
const heights = new Float32Array(121).map((_, i) => ((i * 37) % 11) * 1.7 + (i % 3));

/** Height of the mesh edge at a point along the edge z = zEdge (piecewise linear between its vertices). */
function edgeHeight(geometry: ReturnType<typeof chunkGeometry>, zEdge: number, x: number): number {
  const p = geometry.getAttribute('position');
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getZ(i) - zEdge) < 1e-6) pts.push([p.getX(i), p.getY(i)]);
  pts.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i][0] + 1e-9) {
      const t = (x - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]);
      return pts[i - 1][1] + t * (pts[i][1] - pts[i - 1][1]);
    }
  }
  return NaN;
}

describe('terrain level of detail', () => {
  it('lists every step-th vertex and the last one', () => {
    expect(lattice(4, 2)).toEqual([0, 2, 4]);
    expect(lattice(5, 2)).toEqual([0, 2, 4, 5]);
    expect(lattice(3, 1)).toEqual([0, 1, 2, 3]);
  });

  it('a full-resolution chunk meets a coarse neighbour without a crack', () => {
    // Two chunks of 5 cells (odd, as at the grid's edge) sharing the row z = 50.
    const top = chunkGeometry(terrain, ortho, heights, { r0: 0, c0: 0, rows: 5, cols: 5 }, 50, 1);
    const bottom = chunkGeometry(terrain, ortho, heights, { r0: 5, c0: 0, rows: 5, cols: 5 }, 50, 2);
    for (let x = 0; x <= 50; x += 2.5) expect(edgeHeight(top, 50, x)).toBeCloseTo(edgeHeight(bottom, 50, x), 5);
    // And the other way round, on the left edge of a fine chunk next to a coarse one.
    const left = chunkGeometry(terrain, ortho, heights, { r0: 0, c0: 0, rows: 4, cols: 4 }, 50, 2);
    const right = chunkGeometry(terrain, ortho, heights, { r0: 0, c0: 4, rows: 4, cols: 4 }, 50, 1);
    const col = (g: ReturnType<typeof chunkGeometry>, x: number) => {
      const p = g.getAttribute('position');
      const out: Array<[number, number]> = [];
      for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i) - x) < 1e-6) out.push([p.getZ(i), p.getY(i)]);
      return out.sort((a, b) => a[0] - b[0]);
    };
    const coarse = col(left, 40);
    for (const [z, y] of col(right, 40)) {
      const k = coarse.findIndex(([cz]) => cz >= z - 1e-9);
      const [z1, y1] = coarse[k];
      const [z0, y0] = coarse[Math.max(0, k - 1)];
      expect(y).toBeCloseTo(z1 === z0 ? y1 : y0 + ((z - z0) / (z1 - z0)) * (y1 - y0), 5);
    }
  });

  it('keeps the inner vertices at full resolution', () => {
    const g = chunkGeometry(terrain, ortho, heights, { r0: 0, c0: 0, rows: 4, cols: 4 }, 50, 1);
    const p = g.getAttribute('position');
    expect(p.count).toBe(25);
    // Vertex (row 1, col 1) is inside: its own height.
    expect(p.getY(6)).toBeCloseTo(heights[12], 5);
    // Vertex (row 0, col 1) is on the edge between two even vertices: their mean.
    expect(p.getY(1)).toBeCloseTo((heights[0] + heights[2]) / 2, 5);
  });
});

describe('fewer triangles where far ground is flat', () => {
  /** A grid of 20 m cells, the last column and row narrower, as at the edge of the terrain. */
  const grid = (rows: number, cols: number, y: (r: number, c: number) => number) => {
    const p: number[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) p.push(c === cols - 1 ? c * 20 - 10 : c * 20, y(r, c), r === rows - 1 ? r * 20 - 10 : r * 20);
    return p;
  };
  /** Twice the area seen from above, by triangle; negative where a face points down. */
  const areas = (p: number[], index: number[]) =>
    Array.from({ length: index.length / 3 }, (_, t) => {
      const [a, b, c] = [index[t * 3] * 3, index[t * 3 + 1] * 3, index[t * 3 + 2] * 3];
      return (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]);
    });
  /** Edges used by one triangle only. */
  const openEdges = (index: number[]) => {
    const count = new Map<string, number>();
    for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
      const [a, b] = [index[t + k], index[t + ((k + 1) % 3)]];
      const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
      count.set(key, (count.get(key) ?? 0) + 1);
    }
    expect(Math.max(...count.values())).toBeLessThanOrEqual(2);
    return [...count].filter(([, n]) => n === 1).map(([key]) => key).sort();
  };
  const border = (rows: number, cols: number) => {
    const out: string[] = [];
    for (let c = 0; c + 1 < cols; c++) out.push(`${c}-${c + 1}`, `${(rows - 1) * cols + c}-${(rows - 1) * cols + c + 1}`);
    for (let r = 0; r + 1 < rows; r++) out.push(`${r * cols}-${(r + 1) * cols}`, `${r * cols + cols - 1}-${(r + 1) * cols + cols - 1}`);
    return out.sort();
  };

  it.each([[9, 9], [8, 11], [12, 7], [2, 2], [3, 3]])('covers a grid of %i x %i without cracks, overlaps or lost border vertices', (rows, cols) => {
    // Rough in places, so merged and plain cells lie side by side.
    const p = grid(rows, cols, (r, c) => (r > 3 && c > 4 ? ((r * 37 + c * 11) % 7) * 3 : 0.3 * r));
    const index = thinnedIndex(p, rows, cols, 2.5);
    const area = areas(p, index);
    expect(Math.min(...area)).toBeGreaterThan(0);
    expect(area.reduce((a, b) => a + b, 0) / 2).toBeCloseTo(((cols - 1) * 20 - 10) * ((rows - 1) * 20 - 10), 6);
    expect(openEdges(index)).toEqual(border(rows, cols));
  });

  it('saves most triangles on flat ground and none on rough ground', () => {
    const full = 64 * 64 * 6;
    expect(thinnedIndex(grid(65, 65, () => 5), 65, 65, 2.5).length).toBeLessThan(full * 0.35);
    expect(thinnedIndex(grid(65, 65, (r, c) => ((r + c) % 2) * 20), 65, 65, 2.5).length).toBe(full);
  });
});

describe('terrain from the laser scan', () => {
  it('blends from the DTM to the elevation tiles between 1.3 and 1.5 km', () => {
    expect(dtmWeight(0)).toBe(1);
    expect(dtmWeight(DTM_FULL)).toBe(1);
    expect(dtmWeight((DTM_FULL + DTM_END) / 2)).toBeCloseTo(0.5, 6);
    expect(dtmWeight(DTM_END)).toBe(0);
  });

  it('averages the samples that have data', async () => {
    // A raster that is a plane rising 1 m per metre east, with no data west of e = 4321000.
    const plane: Raster = {
      preload: async () => {},
      snapshot: async () => new Map(),
      sampler: () => (e: number) => (e < 4321000 ? NaN : e - 4321000),
      release: () => {},
    };
    // Points near Linz lie far east of e = 4321000: the 3 x 3 mean of a plane is its value at the centre.
    const toLonLat = (p: { x: number; z: number }) => ({ lon: 14.28 + p.x / 72000, lat: 48.3 - p.z / 111000 });
    const v = await sampleDtm(plane, toLonLat, { minX: 0, minZ: 0, cols: 2, rows: 1, step: 10 });
    expect(v[1] - v[0]).toBeCloseTo(10 * (111000 / 72000) * Math.cos((48.3 * Math.PI) / 180), 0);
    const empty: Raster = { ...plane, sampler: () => () => NaN };
    expect(Number.isNaN((await sampleDtm(empty, toLonLat, { minX: 0, minZ: 0, cols: 1, rows: 1, step: 10 }))[0])).toBe(true);
  });
});
