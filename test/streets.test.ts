import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { streetWidth } from '../src/route/bridgeUse';
import type { Crossing, Street } from '../src/route/routeFormat';
import { VEHICLE_LENGTH, bridgeRoads, buildBridgeTraffic, joinPieces, streetLanes, wayOf } from '../src/world/bridgeTraffic';
import { toLine } from '../src/world/cyclists';
import { buildStreets } from '../src/world/streets';
import { alongOf, densify, fitDeck, leadOn, rampHeights, toRoadWays, type RoadWay } from '../tools/build-route/lib/bridgeDecks';
import { cutStreet, joinStreets, simplify, type StreetWay } from '../tools/build-route/lib/streets';

const json = <T>(id: string, file: string): T => JSON.parse(readFileSync(`public/routes/${id}/${file}.json`, 'utf8'));
const way = (id: number, nodes: number[], xs: Array<[number, number]>, more: Partial<StreetWay> = {}): StreetWay => ({ id, nodes, points: xs.map(([x, z]) => ({ x, z })), oneway: false, raised: false, tunnel: false, rank: 2, ...more });

describe('measured decks (raise-bridges)', () => {
  const line = densify([{ x: 0, z: 0 }, { x: 300, z: 0 }]);
  const at = alongOf(line);
  const deck = at.map((t) => 10 + 4 * 4 * (t / 300) * (1 - t / 300));

  it('finds the deck under arches and vehicles and over holes in the scan', () => {
    const scanned = deck.map((h, i) => (i % 5 === 2 ? h + 6 : i === 8 ? h - 12 : h + (i % 2 ? 0.05 : -0.05)));
    fitDeck(at, scanned).forEach((h, i) => expect(Math.abs(h - deck[i])).toBeLessThan(0.3));
  });

  it('lets a road fall no steeper than allowed', () => {
    const h = rampHeights([0, 15, 30, 45, 60], 10, [8, 8, 8, 8, 8], 0.05);
    expect(h).toEqual([10, 9.25, 8.5, 8, 8].map((v) => expect.closeTo(v)));
  });

  it('follows the road straight on and stops inside a tunnel', () => {
    const ways: RoadWay[] = [way(1, [1, 2], [[0, 0], [100, 0]]), way(2, [2, 3], [[100, 0], [100, 80]]), way(3, [2, 4], [[100, 0], [200, 10]]), way(4, [4, 5], [[200, 10], [900, 10]], { tunnel: true })];
    const lead = leadOn({ x: 0, z: 0 }, { x: 1, z: 0 }, ways, 700, 2);
    expect(lead.map((p) => p.z)).toEqual([0, 10, 10]);
    expect(lead.at(-1)!.x).toBeCloseTo(245, 0);
    expect(leadOn({ x: 0, z: 0 }, { x: -1, z: 0 }, ways, 700, 2)).toEqual([]);
  });

  it('reads one-way roads from the map', () => {
    const geometry = [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }];
    const [a, b] = toRoadWays([{ type: 'way', id: 1, nodes: [1, 2], geometry, tags: { highway: 'motorway' } }, { type: 'way', id: 2, nodes: [2, 3], geometry, tags: { highway: 'primary', bridge: 'yes' } }], (p) => ({ x: p.lon, z: p.lat }));
    expect([a.oneway, a.raised, b.oneway, b.raised]).toEqual([true, false, false, true]);
  });
});

describe('streets on the banks (add-riverside-streets)', () => {
  it('joins pieces that go straight on, one-way ones only in their direction', () => {
    const lines = joinStreets([way(1, [1, 2], [[0, 0], [50, 0]]), way(2, [3, 2], [[100, 0], [50, 0]]), way(3, [2, 9], [[50, 0], [50, 50]])]);
    expect(lines.map((l) => l.points.length).sort()).toEqual([2, 3]);
    const oneway = { oneway: true };
    expect(joinStreets([way(1, [1, 2], [[0, 0], [50, 0]], oneway), way(2, [3, 2], [[100, 0], [50, 0]], oneway)])).toHaveLength(2);
    expect(joinStreets([way(1, [1, 2], [[0, 0], [50, 0]], oneway), way(2, [2, 3], [[50, 0], [100, 0]], oneway)])[0].points.at(-1)!.x).toBe(100);
  });

  it('cuts away what is not wanted and drops needless points', () => {
    const points = densify([{ x: 0, z: 0 }, { x: 200, z: 0 }], 10);
    const parts = cutStreet({ points, rank: 1, oneway: false }, (p) => p.x < 95 || p.x > 185, 50);
    expect(parts).toHaveLength(1);
    expect(simplify(parts[0].points, 0.4)).toEqual([{ x: 0, z: 0 }, { x: 90, z: 0 }]);
  });

  it('keeps vehicles in a lane apart and on their side of the road', () => {
    for (const city of [false, true]) for (const rank of [0, 1, 2] as const) for (const lanes of [undefined, 3, 4]) {
      const s = { rank, lanes };
      for (const lane of streetLanes(s, 1500, 17 + rank, city)) {
        expect(Math.abs(lane.offset) + 1).toBeLessThan(streetWidth(s) / 2 + 0.3);
        expect(Math.sign(lane.speed * lane.offset)).toBe(city ? -1 : 1);
        lane.items.forEach((a, i) => {
          const b = lane.items[(i + 1) % lane.items.length];
          if (a !== b) expect((b.at - a.at + lane.loop) % lane.loop).toBeGreaterThan((VEHICLE_LENGTH[a.kind] + VEHICLE_LENGTH[b.kind]) / 2);
        });
      }
    }
    expect(streetLanes({ rank: 2, oneway: true }, 500, 3, false).every((l) => l.speed > 0)).toBe(true);
  });

  it('closes the gap to lower ground with a wall that faces outwards', () => {
    const street: Street = { points: [[0, 0], [200, 0]], heights: Array.from({ length: 34 }, () => 10), rank: 2 };
    const faces = (ground: (x: number, z: number) => number) => {
      let [walls, lowest] = [0, Infinity];
      const meshes: THREE.Mesh[] = [];
      buildStreets([street], ground).traverse((o) => o instanceof THREE.Mesh && meshes.push(o));
      for (const mesh of meshes) {
        const [p, index] = [mesh.geometry.getAttribute('position'), mesh.geometry.getIndex()!];
        const [a, b, c, n] = [0, 1, 2, 3].map(() => new THREE.Vector3());
        for (let i = 0; i < index.count; i += 3) {
          [a, b, c].forEach((v, k) => v.fromBufferAttribute(p, index.getX(i + k)));
          n.crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
          lowest = Math.min(lowest, a.y, b.y, c.y);
          if (Math.abs(n.y) > 0.5) continue;
          walls++;
          expect(Math.sign(n.z)).toBe(Math.sign(a.z));
        }
      }
      return { walls, lowest };
    };
    expect(faces(() => 9.9).walls).toBe(0);
    const bank = faces((_, z) => (z > 0 ? 7 : 9.9));
    expect(bank.walls).toBe(66);
    expect(bank.lowest).toBeLessThan(7);
  });

  it.each(['linz-ottensheim', 'london-thames'])('%s has main roads on both banks', (id) => {
    const streets = json<Street[]>(id, 'streets');
    expect(json<{ streets: { count: number } }>(id, 'route').streets.count).toBe(streets.length);
    const f = readFileSync(`public/routes/${id}/path.bin`);
    const path = new Float32Array(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength));
    const metres = [0, 0];
    for (const s of streets) if (s.rank === 2) for (let i = 1; i < s.points.length; i++) {
      const [[ax, az], [bx, bz]] = [s.points[i - 1], s.points[i]];
      const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
      let near = 4;
      const off = (k: number) => Math.hypot(path[k] - x, path[k + 1] - z);
      for (let k = 4; k < path.length; k += 4) if (off(k) < off(near)) near = k;
      const [dx, dz] = [path[near] - path[near - 4], path[near + 1] - path[near - 3]];
      metres[dx * (z - path[near + 1]) - dz * (x - path[near]) > 0 ? 0 : 1] += Math.hypot(bx - ax, bz - az);
    }
    expect(Math.min(...metres)).toBeGreaterThan(3000);
  });
});

describe('traffic beyond the bridges (raise-bridges)', () => {
  it.each(['linz-ottensheim', 'london-thames'])('%s: ways are smooth from the bridge to the road', (id) => {
    const list = joinPieces(json<Crossing[]>(id, 'crossings'));
    let led = 0;
    for (const c of list) {
      const w = wayOf(c);
      const { at } = toLine(w.points);
      if (w.from > 100) led++;
      for (let i = 1; i < at.length; i++) {
        const run = at[i] - at[i - 1];
        if (run > 0.5) expect(Math.abs(w.heights[i] - w.heights[i - 1])).toBeLessThan(0.16 * run + 0.3);
      }
    }
    expect(led).toBeGreaterThan(5);
  });

  it('fades vehicles in and out instead of letting them pop up', () => {
    const t = buildBridgeTraffic(json<Crossing[]>('london-thames', 'crossings'), true, [], 0, json<Street[]>('london-thames', 'streets'));
    // The simple cars and the detailed ones nearby: going from one to the other must not lose any.
    const makes = t.group.children.filter((c) => c.name === 'car') as THREE.InstancedMesh[];
    expect(makes.length).toBe(5);
    const state = (time: number) => {
      t.update(0, 0, time);
      return makes.flatMap((cars) => Array.from({ length: cars.count }, (_, i) => ({ x: cars.instanceMatrix.array[i * 16 + 12], z: cars.instanceMatrix.array[i * 16 + 14], fade: cars.geometry.getAttribute('fade').getX(i) })));
    };
    let last = state(100);
    expect(last.length).toBeGreaterThan(50);
    expect(last.length).toBeLessThan(700);
    const jumps: unknown[] = [];
    for (let k = 1; k < 200; k++) {
      const now = state(100 + k / 30);
      for (const [a, b] of [[last, now], [now, last]]) for (const p of a) if (p.fade > 0.1 && !b.some((q) => Math.abs(q.x - p.x) < 1 && Math.hypot(q.x - p.x, q.z - p.z) < 1)) jumps.push(p);
      last = now;
    }
    expect(jumps).toEqual([]);
  });

  it('paves the road bridges', () => {
    const roads = bridgeRoads(json<Crossing[]>('linz-ottensheim', 'crossings'));
    expect(roads.length).toBeGreaterThan(4);
    for (const r of roads) expect(r.points.length).toBe(r.heights.length);
  });
});
