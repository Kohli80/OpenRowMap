import { readFileSync, statSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RoutePath, type LoadedRoute } from '../src/route/route';
import { ROUTES, isRouteId } from '../src/route/routes';
import { decodeParts, type Fall, type RouteMeta, type Street } from '../src/route/routeFormat';
import { placeBank, shoreSegments } from '../src/world/bank';
import { placeDucks, placeGuests, placePerches, shipFree } from '../src/world/animals';
import { waterWidth } from '../src/world/birds';
import { fallLine } from '../src/world/falls';
import { sunFloor } from '../src/world/shade';
import { SUN_DIRECTION } from '../src/world/atmosphere';
import { FJORD_KINDS, FJORD_TYPES, SHIP_TYPES, Traffic, routeShips, shipModel } from '../src/world/traffic';
import { findFalls } from '../tools/build-route/lib/falls.ts';
import { fjordParts } from '../tools/build-route/lib/norwegianHouses.ts';
import { toUtm } from '../tools/build-route/lib/utm.ts';
import { refine } from '../tools/build-route/lib/water.ts';

const DIR = 'public/routes/geirangerfjord/';
const json = <T>(file: string): T => JSON.parse(readFileSync(DIR + file, 'utf8')) as T;
const buffer = (file: string) => {
  const b = readFileSync(DIR + file);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const meta = json<RouteMeta>('route.json');
const path = new RoutePath(new Float32Array(buffer('path.bin')), meta.path.spacing);
const waterFile = buffer('water.bin');
const water = { positions: new Float32Array(waterFile, 0, meta.water.vertexCount * 3), indices: new Uint32Array(waterFile, meta.water.vertexCount * 12, meta.water.indexCount) };
const segments = shoreSegments(water.positions, water.indices);
const falls = json<Fall[]>('falls.json');
const raw = new Uint16Array(buffer('terrain.bin'));
const t = meta.terrain;
const heightAt = (x: number, z: number) => raw[Math.round((z - t.minZ) / t.cellSize) * t.width + Math.round((x - t.minX) / t.cellSize)] * t.heightScale + t.heightOffset;

describe('the route Geirangerfjord (add-geirangerfjord-route)', () => {
  it('can be chosen and runs about 20 km to Geiranger on open water', () => {
    expect(isRouteId('geirangerfjord')).toBe(true);
    expect(ROUTES.map((r) => r.id)).toContain(meta.id);
    expect(meta.length).toBeGreaterThan(18500);
    expect(meta.length).toBeLessThan(20500);
    for (let d = 0; d < meta.length; d += 500) {
      const p = path.poseAt(d);
      expect(waterWidth(segments, p.x, p.z, -p.dirZ, p.dirX)).toBeGreaterThan(150);
      expect(waterWidth(segments, p.x, p.z, p.dirZ, -p.dirX)).toBeGreaterThan(150);
    }
  });

  it('lies between mountains of more than 1,200 m, with the water at sea level', () => {
    expect(meta.terrain.maxHeight).toBeGreaterThan(1200);
    expect(path.poseAt(9000).y).toBe(0);
  });

  it('names its sources and stays within the download budget', () => {
    const all = meta.attribution.join(' ');
    for (const source of ['OpenStreetMap', 'Kartverket', 'Copernicus']) expect(all).toContain(source);
    const start = [meta.path.file, meta.terrain.file, meta.water.file, meta.buildings!.file, meta.parts!.file, meta.falls!.file, meta.ortho.base.file];
    expect(start.reduce((sum, f) => sum + statSync(DIR + f).size, 0)).toBeLessThan(10e6);
  });

  it('has the famous falls, each running down to the fjord', () => {
    expect(falls).toHaveLength(meta.falls!.count);
    for (const name of ['De syv søstrene', 'Friaren', 'Brudesløret']) {
      const own = falls.filter((f) => f.name === name);
      expect(own.length, name).toBeGreaterThan(0);
      expect(Math.min(...own.map((f) => fallLine(f, heightAt).at(-1)!.y)), name).toBeLessThan(25);
    }
    const sisters = falls.filter((f) => f.name === 'De syv søstrene').map((f) => fallLine(f, heightAt));
    expect(sisters.length).toBeGreaterThanOrEqual(7);
    expect(Math.max(...sisters.map((l) => l[0].y))).toBeGreaterThan(300);
  });

  it('has the church, hotels, farms, floating pier and roads', () => {
    expect(meta.parts!.count).toBeGreaterThan(300);
    const parts = decodeParts(new Float32Array(buffer('parts.bin')), meta.parts!.count);
    // The deck of the pier floats about two metres above the water, its pontoons are blue.
    const blue = parts.filter((p) => p.wallColor === 0x1746b0);
    expect(blue).toHaveLength(10);
    for (const p of blue) expect(p.top).toBeLessThan(2);
    expect(json<Street[]>('streets.json').length).toBeGreaterThan(5);
  });
});

describe('ships of the fjord', () => {
  const types = routeShips(meta.ships);

  it('sail only where the route asks for them', () => {
    expect(Object.keys(routeShips(undefined)).sort()).toEqual(Object.keys(SHIP_TYPES).sort());
    expect(Object.keys(types).sort()).toEqual([...FJORD_KINDS].sort());
  });

  it('keep clear of the boat, of each other and of the shore', () => {
    const spans = FJORD_KINDS.map((k) => [types[k]!.lane - types[k]!.beam / 2, types[k]!.lane + types[k]!.beam / 2]).sort((a, b) => a[0] - b[0]);
    for (const [a, b] of spans) expect(a > 12 || b < -12).toBe(true);
    for (let i = 1; i < spans.length; i++) expect(spans[i][0] - spans[i - 1][1]).toBeGreaterThan(8);
    for (let d = 300; d < meta.length - 600; d += 100) {
      const p = path.poseAt(d);
      expect(waterWidth(segments, p.x, p.z, -p.dirZ, p.dirX), `right at ${d}`).toBeGreaterThan(spans.at(-1)![1] + 10);
      expect(waterWidth(segments, p.x, p.z, p.dirZ, -p.dirX), `left at ${d}`).toBeGreaterThan(-spans[0][0] + 10);
    }
  });

  it('do not sail through the ships at anchor and at the pier', () => {
    const route = { path } as Pick<LoadedRoute, 'path'>;
    const traffic = new Traffic(route, [], () => 0, types);
    const hulls = meta.moored!.filter((s) => s.kind === 'liner' || s.kind === 'explorer').map((s) => {
      const a = (s.bearing * Math.PI) / 180;
      return [-140, -70, 0, 70, 140].map((k) => [s.x + Math.sin(a) * k, s.z - Math.cos(a) * k]);
    });
    let nearest = Infinity;
    for (let boat = 15000; boat < meta.length; boat += 2.5) {
      for (const s of traffic.update(1, boat)) for (const k of [-0.5, 0, 0.5]) {
        const [x, z] = [s.x + s.dirX * k * s.length, s.z + s.dirZ * k * s.length];
        for (const [hx, hz] of hulls.flat()) nearest = Math.min(nearest, Math.hypot(hx - x, hz - z) - s.beam / 2 - 17);
      }
    }
    expect(nearest).toBeGreaterThan(15);
    for (const s of meta.moored!) for (let d = meta.length - 3000; d <= meta.length; d += 20) expect(Math.hypot(path.poseAt(d).x - s.x, path.poseAt(d).z - s.z)).toBeGreaterThan(60);
  });

  it.each([...FJORD_KINDS])('%s has its real size and floats at the waterline', (kind) => {
    const g = shipModel(kind).geometry();
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(b.max.z - b.min.z).toBeGreaterThan(FJORD_TYPES[kind].length * 0.93);
    expect(b.max.z - b.min.z).toBeLessThan(FJORD_TYPES[kind].length * 1.05);
    expect(b.max.x - b.min.x).toBeGreaterThan(FJORD_TYPES[kind].beam * 0.93);
    // The bridge of a cruise ship reaches out over its sides.
    expect(b.max.x - b.min.x).toBeLessThan(FJORD_TYPES[kind].beam * 1.2);
    expect(b.min.y).toBeLessThan(0);
    expect(g.getAttribute('position').array.every(Number.isFinite)).toBe(true);
    expect(g.index!.count / 3).toBeLessThan(15000);
  });
});

describe('animals of the fjord', () => {
  const route = { path, water, crossings: [], meta } as unknown as LoadedRoute;

  it('are ducks and seals outside the lanes of the ships, without buoys', () => {
    const free = shipFree(route);
    const [ducks, seals] = [placeDucks(route), placeGuests(route)];
    expect(ducks.length).toBeGreaterThan(20);
    expect(seals).toHaveLength(5);
    for (const a of [...ducks, ...seals]) expect(free(a.d, a.offset, 3)).toBe(true);
    expect(placePerches(route)).toHaveLength(0);
  });
});

describe('falling water', () => {
  it('follows the ground, never climbs, gets faster and wider', () => {
    // A wall of 200 m with a hump on the way.
    const ground = (x: number) => (x < 0 ? 200 : x > 100 ? 0 : 200 - 2 * x + (x > 45 && x < 55 ? 30 : 0));
    const line = fallLine({ width: 6, points: [[-10, 0], [110, 0]] }, ground);
    for (let i = 1; i < line.length; i++) {
      expect(line[i].y).toBeLessThanOrEqual(line[i - 1].y);
      expect(line[i].time).toBeGreaterThan(line[i - 1].time);
    }
    expect(line.at(-1)!.half).toBeGreaterThan(line[1].half * 1.4);
    expect(line.at(-1)!.time).toBeGreaterThan(5);
    expect(line.at(-1)!.time).toBeLessThan(40);
  });

  it('is found where a stream drops steeply, running down whichever way it was mapped', () => {
    const ground = (p: { x: number }) => Math.max(0, Math.min(300, 300 - 1.5 * p.x));
    const points = [{ x: 260, z: 0 }, { x: -300, z: 0 }];
    const [fall, ...more] = findFalls([{ id: 1, river: false, points }], ground, () => 100, { w1: { name: 'Test', width: 4 } });
    expect(more).toHaveLength(0);
    expect(fall).toMatchObject({ name: 'Test', width: 4 });
    expect(fall.points[0][0]).toBeLessThan(fall.points.at(-1)![0]);
    expect(findFalls([{ id: 1, river: false, points }], ground, () => 100, { w1: { width: 0 } })).toHaveLength(0);
    expect(findFalls([{ id: 2, river: false, points }], () => 5, () => 100, {})).toHaveLength(0);
  });
});

describe('mountain shadows', () => {
  it('reach as far from a wall as the height of the sun says', () => {
    const n = 200;
    const heights = new Float32Array(n * n);
    // A wall of 500 m along a row; the sun stands in the south-south-east.
    for (let c = 0; c < n; c++) heights[150 * n + c] = 500;
    const floor = sunFloor(heights, n, n, 10);
    const rise = SUN_DIRECTION.y / Math.abs(SUN_DIRECTION.z);
    for (const rows of [5, 20, 30]) expect(floor[(150 - rows) * n + 60]).toBeCloseTo(500 - rows * 10 * rise, 0);
    expect(floor[160 * n + 60]).toBeLessThan(0);
  });
});

describe('build tools for the fjord', () => {
  it('turn degrees into UTM like the Norwegian mapping authority', () => {
    // On the central meridian the easting is 500 km; the scale there is 0.9996.
    expect(toUtm({ lat: 0, lon: 15 }, 33)).toMatchObject({ e: expect.closeTo(500000, 3), n: expect.closeTo(0, 3) });
    expect(toUtm({ lat: 62, lon: 9 }, 32).e).toBeCloseTo(500000, 3);
    expect(toUtm({ lat: 62, lon: 9 }, 32).n).toBeGreaterThan(6.87e6);
  });

  it('refine the water without cracks and as finely as asked', () => {
    const square = { vertices: [{ x: 0, z: 0 }, { x: 400, z: 0 }, { x: 400, z: 400 }, { x: 0, z: 400 }], indices: [0, 1, 2, 0, 2, 3] };
    const out = refine(square, (p) => (p.x < 100 ? 20 : 120));
    const edges = new Map<string, number>();
    let area = 0;
    for (let i = 0; i < out.indices.length; i += 3) {
      const tri = [0, 1, 2].map((k) => out.indices[i + k]);
      const [a, b, c] = tri.map((v) => out.vertices[v]);
      area += Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)) / 2;
      for (let k = 0; k < 3; k++) {
        const key = [tri[k], tri[(k + 1) % 3]].sort((p, q) => p - q).join();
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    expect(area).toBeCloseTo(160000, 3);
    // An edge used once lies on the rim: no vertex sits in the middle of a neighbour's edge.
    for (const [key, uses] of edges) if (uses === 1) {
      const [a, b] = key.split(',').map((v) => out.vertices[+v]);
      expect((a.x === b.x && (a.x === 0 || a.x === 400)) || (a.z === b.z && (a.z === 0 || a.z === 400))).toBe(true);
    }
  });

  it('place hand-made pieces along the axis of a mapped house', () => {
    const ring = [{ x: 0, z: 0 }, { x: 0, z: 20 }, { x: 8, z: 20 }, { x: 8, z: 0 }];
    const [body] = fjordParts({ sights: [{ on: 7, parts: [{ at: [0, 0], size: [20, 8], from: 0, to: 9, color: '#ffffff', roof: 'gabled', roofHeight: 3 }] }] }, new Map([[7, { rings: [ring] }]]), () => 12, () => ({ x: 0, z: 0 }));
    const box = new THREE.Box2();
    for (let i = 0; i < body.rings[0].length; i += 2) box.expandByPoint(new THREE.Vector2(body.rings[0][i], body.rings[0][i + 1]));
    expect(box.min.x).toBeCloseTo(0, 1);
    expect(box.max.x).toBeCloseTo(8, 1);
    expect(box.max.y).toBeCloseTo(20, 1);
    expect(body.top).toBeCloseTo(21, 1);
  });

  it('put stones, not reeds, on rocky shores and none on a wall', () => {
    const edge = new Float32Array([0, 0, 100, 0, 0, -1, 0]);
    const flat = placeBank(edge, 50, 0, 200, () => 0.5, true);
    expect(flat.reeds).toHaveLength(0);
    expect(flat.stones.length).toBeGreaterThan(20);
    expect(placeBank(edge, 50, 0, 200, () => 40, true).stones).toHaveLength(0);
  });
});
