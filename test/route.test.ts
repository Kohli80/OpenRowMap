import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RoutePath, parseRoute } from '../src/route/route';
import { PATH_STRIDE, type RouteMeta } from '../src/route/routeFormat';

/** Path along +x for 100 m, then along +z for 100 m, sampled every 5 m. */
function lPath(): RoutePath {
  const values: number[] = [];
  for (let d = 0; d <= 200; d += 5) {
    const [x, z] = d <= 100 ? [d, 0] : [100, d - 100];
    values.push(x, z, d, 250 + d / 100);
  }
  return new RoutePath(new Float32Array(values), 5);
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
  const route = parseRoute(meta, file('path.bin'), file('terrain.bin'), file('water.bin'));

  it('loads path, terrain and water consistently', () => {
    expect(route.path.length).toBeCloseTo(meta.length, 0);
    expect(route.heights).toHaveLength(meta.terrain.width * meta.terrain.height);
    expect(route.water.positions).toHaveLength(meta.water.vertexCount * 3);
    expect(Math.max(...route.water.indices)).toBeLessThan(meta.water.vertexCount);
  });

  it('puts the boat on the Danube water level along the whole route', () => {
    for (let d = 0; d <= route.path.length; d += 500) {
      const p = route.path.poseAt(d);
      expect(p.y).toBeGreaterThan(250);
      expect(p.y).toBeLessThan(255);
    }
  });

  it('rejects files that do not match route.json', () => {
    expect(() => parseRoute(meta, new ArrayBuffer(16), file('terrain.bin'), file('water.bin'))).toThrow(/path.bin/);
  });

  it('keeps each path sample in PATH_STRIDE values', () => {
    expect(new Float32Array(file('path.bin')).length).toBe(meta.path.samples * PATH_STRIDE);
  });
});
