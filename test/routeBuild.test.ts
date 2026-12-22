import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PATH_STRIDE, type RouteMeta } from '../src/route/routeFormat';
import { makeProjection, pointInRing, type Vec2 } from '../tools/build-route/lib/geo.ts';
import { pathDistanceAt } from '../tools/build-route/lib/crossings.ts';
import { assembleRings } from '../tools/build-route/lib/osm.ts';
import { chaikin, resample, shortestPath, smoothWaterLevel, trimEnd } from '../tools/build-route/lib/path.ts';
import { clipRing, rasterise, subdivide, triangulate } from '../tools/build-route/lib/water.ts';

const ROUTE_DIR = 'public/routes/linz-ottensheim';

describe('path building (5.2)', () => {
  it('resamples at equal ~5 m steps and ends exactly on the last point', () => {
    const line: Vec2[] = [{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 100, z: 63 }];
    const { samples, spacing } = resample(line, 5);
    expect(spacing).toBeCloseTo(163 / 33, 6);
    expect(samples.at(-1)).toMatchObject({ x: 100, z: 63, d: 163 });
    for (let i = 1; i < samples.length; i++) expect(samples[i].d - samples[i - 1].d).toBeCloseTo(spacing, 6);
  });

  it('keeps the end points when smoothing', () => {
    const pts = chaikin([{ x: 0, z: 0 }, { x: 10, z: 10 }, { x: 20, z: 0 }], 3);
    expect(pts[0]).toEqual({ x: 0, z: 0 });
    expect(pts.at(-1)).toEqual({ x: 20, z: 0 });
  });

  it('trims the given length off the end', () => {
    const out = trimEnd([{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 100, z: 100 }], 30);
    expect(out.at(-1)).toEqual({ x: 100, z: 70 });
  });

  it('finds the shortest path through a graph with a detour', () => {
    const nodes = new Map<number, Vec2>([
      [1, { x: 0, z: 0 }], [2, { x: 10, z: 0 }], [3, { x: 20, z: 0 }], [4, { x: 10, z: 50 }],
    ]);
    expect(shortestPath(nodes, [[1, 2], [2, 3], [1, 4], [4, 3]], 1, 3)).toEqual([1, 2, 3]);
  });

  it('smooths the water level and makes it rise monotonically', () => {
    const level = smoothWaterLevel([250, 251, 249, 260, 251, 252, 251.5, 253], 3);
    for (let i = 1; i < level.length; i++) expect(level[i]).toBeGreaterThanOrEqual(level[i - 1]);
    expect(Math.max(...level)).toBeLessThan(260); // the spike is removed
  });

  it('round-trips the local projection', () => {
    const proj = makeProjection({ lat: 48.3, lon: 14.28 });
    const p = proj.toLonLat(proj.toLocal({ lat: 48.32, lon: 14.15 }));
    expect(p.lat).toBeCloseTo(48.32, 9);
    expect(p.lon).toBeCloseTo(14.15, 9);
  });
});

describe('water areas (5.4)', () => {
  const square = (x: number, z: number, s: number): Vec2[] => [{ x, z }, { x: x + s, z }, { x: x + s, z: z + s }, { x, z: z + s }];

  it('assembles split OSM ways into a closed ring', () => {
    const a = { lon: 0, lat: 0 };
    const b = { lon: 1, lat: 0 };
    const c = { lon: 1, lat: 1 };
    const rings = assembleRings([[a, b], [c, b], [c, { lon: 0, lat: 1 }, a]]);
    expect(rings).toHaveLength(1);
    expect(rings[0]).toHaveLength(5);
  });

  it('clips a ring to the grid rectangle', () => {
    const clipped = clipRing(square(-10, -10, 30), { minX: 0, minZ: 0, maxX: 100, maxZ: 100 });
    for (const p of clipped) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.z).toBeGreaterThanOrEqual(0);
    }
  });

  it('triangulates a polygon with a hole', () => {
    const { indices } = triangulate([{ outer: square(0, 0, 100), holes: [square(40, 40, 20)] }]);
    expect(indices.length / 3).toBe(8);
  });

  it('subdivides long triangles, faces them all up and keeps the area', () => {
    const tri = { vertices: [{ x: 0, z: 0 }, { x: 0, z: 400 }, { x: 300, z: 0 }], indices: [0, 2, 1] };
    const { vertices, indices } = subdivide(tri, 50);
    let area = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [vertices[indices[i]], vertices[indices[i + 1]], vertices[indices[i + 2]]];
      for (const [p, q] of [[a, b], [b, c], [c, a]]) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThanOrEqual(50);
      const ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
      expect(ny).toBeGreaterThan(0);
      area += ny / 2;
    }
    expect(area).toBeCloseTo((300 * 400) / 2, 6);
  });

  it('rasterises the inside of rings and leaves holes dry', () => {
    const grid = { width: 11, height: 11, minX: 0, minZ: 0, cellSize: 10 };
    const mask = rasterise([square(0, 0, 100), square(40, 40, 20)], grid);
    expect(mask[2 * 11 + 2]).toBe(1); // (20, 20) water
    expect(mask[5 * 11 + 5]).toBe(0); // (50, 50) in the hole
    expect(pointInRing({ x: 50, z: 50 }, square(40, 40, 20))).toBe(true);
  });
});

describe('built Linz-Ottensheim asset', () => {
  const meta: RouteMeta = JSON.parse(readFileSync(`${ROUTE_DIR}/route.json`, 'utf8'));
  const buf = readFileSync(`${ROUTE_DIR}/path.bin`);
  const path = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);

  it('has consecutive samples 5 m +- 0.5 m apart (5.2)', () => {
    expect(path.length).toBe(meta.path.samples * PATH_STRIDE);
    for (let i = 1; i < meta.path.samples; i++) {
      const a = (i - 1) * PATH_STRIDE;
      const b = i * PATH_STRIDE;
      const gap = Math.hypot(path[b] - path[a], path[b + 1] - path[a + 1]);
      expect(gap).toBeGreaterThan(4.5);
      expect(gap).toBeLessThan(5.5);
    }
  });

  it('runs upstream from Linz to Ottensheim (west)', () => {
    const endX = path[(meta.path.samples - 1) * PATH_STRIDE];
    expect(Math.hypot(path[0], path[1])).toBeLessThan(150); // starts at the origin, below the VOEST-Brücke in Linz
    expect(endX).toBeLessThan(-9000); // Ottensheim lies ~10 km west
    expect(meta.length).toBeGreaterThan(13000);
    expect(meta.length).toBeLessThan(16000);
  });

  it('has plausible terrain heights and attribution (5.3)', () => {
    expect(meta.terrain.minHeight).toBeGreaterThan(200);
    expect(meta.terrain.maxHeight).toBeGreaterThan(450);
    expect(meta.attribution.join(' ')).toMatch(/OpenStreetMap/);
    expect(meta.attribution.join(' ')).toMatch(/Geländemodell/);
  });
});

describe('bridge order check (add-linz-landmarks 1.2)', () => {
  const samples = [0, 1, 2, 3, 4].map((i) => ({ x: i * 100, z: 0, d: i * 100 }));

  it('finds the distance along the path where a bridge crosses it', () => {
    expect(pathDistanceAt(samples, [{ x: 250, z: -50 }, { x: 250, z: 50 }])).toBeCloseTo(250, 6);
    expect(pathDistanceAt(samples, [{ x: 120, z: -50 }, { x: 140, z: 0.5 }, { x: 160, z: 50 }])).toBeGreaterThan(120);
  });

  it('returns the first crossing, and undefined for a bridge beside the path', () => {
    expect(pathDistanceAt(samples, [{ x: 350, z: -50 }, { x: 350, z: 50 }, { x: 50, z: 50 }, { x: 50, z: -50 }])).toBeCloseTo(50, 6);
    expect(pathDistanceAt(samples, [{ x: 100, z: 20 }, { x: 300, z: 30 }])).toBeUndefined();
  });
});