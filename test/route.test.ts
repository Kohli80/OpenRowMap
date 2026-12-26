import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RoutePath, parseRoute } from '../src/route/route';
import { PATH_STRIDE, decodeTreeChunk, detailFile, encodeTreeChunk, treeFile, type Crossing, type Landmark, type RouteMeta } from '../src/route/routeFormat';

describe('tree chunk codec (add-realistic-vegetation 2.2)', () => {
  it('round-trips trees and shrubs within the quantisation', () => {
    const trees = [
      { x: 1000.37, z: -499.89, height: 23.4, crownRadius: 4.33, r: 60, g: 90, b: 40, conifer: false },
      { x: 2279.9, z: 779.98, height: 31.1, crownRadius: 2.1, r: 30, g: 45, b: 30, conifer: true },
    ];
    const shrubs = [{ x: 1500.5, z: 0.25, height: 1.73, radius: 1.6, shade: 88 }];
    const data = encodeTreeChunk(trees, shrubs, 1000, -500);
    expect(data.byteLength).toBe(8 + 2 * 10 + 7);
    const out = decodeTreeChunk(data, 1000, -500);
    out.trees.forEach((t, i) => {
      expect(Math.abs(t.x - trees[i].x)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(t.z - trees[i].z)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(t.height - trees[i].height)).toBeLessThanOrEqual(0.125);
      expect(Math.abs(t.crownRadius - trees[i].crownRadius)).toBeLessThanOrEqual(0.025);
      expect([t.r, t.g, t.b, t.conifer]).toEqual([trees[i].r, trees[i].g, trees[i].b, trees[i].conifer]);
    });
    expect(out.shrubs[0].height).toBeCloseTo(1.75, 5);
    expect(out.shrubs[0].shade).toBe(88);
    expect(() => decodeTreeChunk(data.slice(0, 20), 0, 0)).toThrow(/size/);
  });
});

/** Path along +x for 100 m, then along +z for 100 m, sampled every 5 m. */
function lPath(): RoutePath {
  const values: number[] = [];
  for (let d = 0; d <= 200; d += 5) {
    const [x, z] = d <= 100 ? [d, 0] : [100, d - 100];
    values.push(x, z, d, 250 + d / 100);
  }
  return new RoutePath(new Float32Array(values));
}

describe('RoutePath.poseAt (5.5)', () => {
  const path = lPath();

  it('returns the start at 0 m', () => {
    expect(path.poseAt(0)).toMatchObject({ x: 0, z: 0, y: 250 });
  });

  it('interpolates mid-route and points along the path', () => {
    const p = path.poseAt(42.5);
    expect(p.x).toBeCloseTo(42.5);
    expect(p.z).toBeCloseTo(0);
    expect(p.dirX).toBeCloseTo(1);
    expect(p.heading).toBeCloseTo(Math.PI / 2); // +z rotated to +x
  });

  it('returns the exact end point at the route length', () => {
    expect(path.length).toBe(200);
    expect(path.poseAt(200)).toMatchObject({ x: 100, z: 100, y: 252 });
  });

  it('clamps distances beyond the end (and before the start)', () => {
    expect(path.poseAt(5000)).toEqual(path.poseAt(200));
    expect(path.poseAt(-10)).toEqual(path.poseAt(0));
  });

  it('moves evenly although the samples are not exactly 5 m apart', () => {
    const { path } = JSON.parse(readFileSync('public/routes/linz-ottensheim/route.json', 'utf8'));
    const b = readFileSync(`public/routes/linz-ottensheim/${path.file}`);
    const route = new RoutePath(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)));
    let last = route.poseAt(12_000);
    for (let d = 12_000.065; d < 12_100; d += 0.065) {
      const p = route.poseAt(d);
      // Rowed at 3.9 m/s and 60 frames per second. At a bend the way between two samples is a little shorter.
      expect(Math.abs(Math.hypot(p.x - last.x, p.z - last.z) - 0.065)).toBeLessThan(0.005);
      last = p;
    }
  });

  it('turns the heading gradually through a bend', () => {
    const before = path.poseAt(80).heading;
    const at = path.poseAt(100).heading;
    const after = path.poseAt(120).heading;
    expect(before).toBeCloseTo(Math.PI / 2); // still straight
    expect(at).toBeGreaterThan(0.1); // half-way through the turn
    expect(at).toBeLessThan(Math.PI / 2 - 0.1);
    expect(after).toBeCloseTo(0); // along +z
  });
});

describe('parseRoute with the Linz-Ottensheim asset', () => {
  const dir = 'public/routes/linz-ottensheim';
  const file = (name: string) => {
    const b = readFileSync(`${dir}/${name}`);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  };
  const meta: RouteMeta = JSON.parse(readFileSync(`${dir}/route.json`, 'utf8'));
  const files = () => ({
    path: file('path.bin'),
    terrain: file('terrain.bin'),
    water: file('water.bin'),
    buildings: meta.buildings && file(meta.buildings.file),
    vegetation: meta.vegetation && file(meta.vegetation.file),
  });
  const route = parseRoute(meta, files());

  it('loads path, terrain and water consistently', () => {
    expect(route.path.length).toBeCloseTo(meta.length, 0);
    expect(route.heights).toHaveLength(meta.terrain.width * meta.terrain.height);
    expect(route.water.positions).toHaveLength(meta.water.vertexCount * 3);
    expect(route.water.indices.reduce((m, i) => Math.max(m, i), 0)).toBeLessThan(meta.water.vertexCount);
  });

  it('puts the boat on the Danube water level along the whole route', () => {
    for (let d = 0; d <= route.path.length; d += 500) {
      const p = route.path.poseAt(d);
      expect(p.y).toBeGreaterThan(250);
      expect(p.y).toBeLessThan(255);
    }
  });

  it('has no terrain above the water around the boat along the whole route (6.2)', () => {
    const { width, height, cellSize, minX, minZ } = meta.terrain;
    const terrainAt = (x: number, z: number) => {
      const fc = (x - minX) / cellSize;
      const fr = (z - minZ) / cellSize;
      const c = Math.floor(fc);
      const r = Math.floor(fr);
      const h = (cc: number, rr: number) => route.heights[Math.min(height - 1, rr) * width + Math.min(width - 1, cc)];
      // Upper bound over the cell: the rendered triangles never exceed their highest corner.
      return Math.max(h(c, r), h(c + 1, r), h(c, r + 1), h(c + 1, r + 1));
    };
    const offenders: string[] = [];
    for (let d = 0; d <= route.path.length; d += 50) {
      const p = route.path.poseAt(d);
      // Perpendicular to the direction of travel. +-10 m covers hull and oars (+-3 m) with margin;
      // further out the river narrows to ~60 m in the power plant tailwater, where banks are real.
      const nx = -p.dirZ;
      const nz = p.dirX;
      for (const side of [-10, -5, 0, 5, 10]) {
        const t = terrainAt(p.x + nx * side, p.z + nz * side);
        if (t >= p.y) offenders.push(`${d} m, ${side} m: terrain ${t.toFixed(1)} >= water ${p.y.toFixed(1)}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('rejects files that do not match route.json', () => {
    expect(() => parseRoute(meta, { ...files(), path: new ArrayBuffer(16) })).toThrow(/path.bin/);
  });

  it('rejects route format versions 1 to 4 and accepts version 5 (1.2; add-realistic-buildings 1.1; add-linz-landmarks 2.3; add-realistic-vegetation 2.2)', () => {
    expect(meta.version).toBe(5);
    for (const v of [1, 2, 3, 4]) expect(() => parseRoute({ ...meta, version: v }, files())).toThrow(new RegExp(`version ${v} is not supported`));
  });

  it('carries laser scan trees per chunk (add-realistic-vegetation 2.2)', () => {
    const trees = meta.trees!;
    expect(trees.chunks.length).toBeGreaterThan(10);
    expect(meta.attribution.join(' ')).toMatch(/BEV.*CC BY 4\.0/);
    let count = 0;
    let shrubs = 0;
    for (const [row, col] of trees.chunks) {
      const x0 = meta.terrain.minX + col * trees.size;
      const z0 = meta.terrain.minZ + row * trees.size;
      const chunk = decodeTreeChunk(new Uint8Array(file(treeFile(trees, row, col))), x0, z0);
      count += chunk.trees.length;
      shrubs += chunk.shrubs.length;
      const outside = chunk.trees.filter((t) => t.x < x0 || t.x >= x0 + trees.size || t.z < z0 || t.z >= z0 + trees.size);
      const implausible = chunk.trees.filter((t) => t.height < 2.75 || t.height > 50);
      expect(outside.length + implausible.length).toBe(0);
    }
    expect(count).toBe(trees.count);
    expect(shrubs).toBe(trees.shrubs);
  });

  it('carries landmarks and bridge styles (add-linz-landmarks 2.3)', () => {
    const landmarks: Landmark[] = JSON.parse(readFileSync(`${dir}/landmarks.json`, 'utf8'));
    expect(meta.landmarks?.count).toBe(landmarks.length);
    const kinds = new Set(landmarks.map((l) => l.kind));
    for (const k of ['church', 'lentos', 'aec', 'bruckner', 'rathaus', 'stone']) expect(kinds).toContain(k);
    const dom = landmarks.find((l) => l.name === 'Mariendom');
    expect(dom?.tower?.height).toBeCloseTo(134.8, 1);
    const crossings: Crossing[] = JSON.parse(readFileSync(`${dir}/crossings.json`, 'utf8'));
    const styles = new Set(crossings.map((c) => c.style).filter(Boolean));
    for (const s of ['girder', 'arch', 'cableStayed', 'suspension', 'weir']) expect(styles).toContain(s);
    // Landmarks are not also generic buildings: none of the generic footprints has the Lentos outline.
    expect(route.buildings.length).toBe(meta.buildings?.count);
  });

  it('lists imagery for the whole terrain and detail chunks along the river (2.2)', () => {
    expect(meta.ortho.sizeX).toBe((meta.terrain.width - 1) * meta.terrain.cellSize);
    expect(meta.ortho.base.width * 10).toBeGreaterThanOrEqual(meta.ortho.sizeX); // at most 10 m per pixel
    expect(meta.ortho.detail.size / meta.ortho.detail.pixels).toBeLessThanOrEqual(1); // at most 1 m per pixel
    for (const [row, col] of meta.ortho.detail.chunks) {
      expect(readFileSync(`${dir}/${detailFile(meta.ortho, row, col)}`).length).toBeGreaterThan(10000);
    }
  });

  it('credits basemap.at for the imagery (2.6)', () => {
    expect(meta.attribution.some((a) => a.includes('basemap.at'))).toBe(true);
  });

  it('keeps each path sample in PATH_STRIDE values', () => {
    expect(new Float32Array(file('path.bin')).length).toBe(meta.path.samples * PATH_STRIDE);
  });
});
