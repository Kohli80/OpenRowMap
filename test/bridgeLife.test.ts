import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bridgeUse } from '../src/route/bridgeUse';
import { decodeParts, type Crossing, type RouteMeta } from '../src/route/routeFormat';
import { BELFAST, belfastModel, isBelfast } from '../src/world/belfast';
import { VEHICLES, VEHICLE_LENGTH, buildBridgeTraffic, joinPieces, lanesOf, sampleTrack, vehicleModel } from '../src/world/bridgeTraffic';
import { toLine } from '../src/world/cyclists';
import { detailedModels } from '../src/world/vehicleModels';
import { promenades } from '../src/world/quay';

const crossings = (route: string): Crossing[] => {
  const j = JSON.parse(readFileSync(`public/routes/${route}/crossings.json`, 'utf8'));
  return Array.isArray(j) ? j : j.crossings;
};

describe('bridge traffic (add-bridge-life)', () => {
  it('knows what runs over each bridge', () => {
    const use = Object.fromEntries(crossings('london-thames').map((c) => [c.name, bridgeUse(c)]));
    expect(use).toMatchObject({ 'Tower Bridge': 'road', 'Hungerford Bridge': 'rail', 'Millennium Bridge': 'foot', 'Old Blackfriars Railway Bridge': 'none' });
    expect(crossings('linz-ottensheim').filter((c) => c.kind === 'dam').every((c) => bridgeUse(c) === 'none')).toBe(true);
  });

  it('joins the pieces of a bridge', () => {
    const piece = (x0: number, x1: number): Crossing => ({ kind: 'bridge', name: 'A', width: 20, points: [[x0, 0], [x1, 0]], heights: [x0, x1], waterLevel: 0 });
    const [c, ...rest] = joinPieces([piece(100, 50), piece(0, 50), piece(100, 180)]);
    expect(rest).toEqual([]);
    expect(c.points.map((p) => p[0]).sort((a, b) => a - b)).toEqual([0, 50, 100, 180]);
    expect(c.heights).toEqual(c.points.map((p) => p[0]));
  });

  it('keeps vehicles in a lane apart, also where the lane repeats, and on the bridge', () => {
    for (const [use, width] of [['road', 28], ['road', 18], ['road', 8], ['rail', 30], ['tram', 9]] as const) {
      for (const lane of lanesOf(use, width, 300, 42, width !== 28)) {
        expect(Math.abs(lane.offset)).toBeLessThan(width / 2);
        if (lane.items[0]?.kind === 'walker') continue;
        lane.items.forEach((a, i) => {
          const b = lane.items[(i + 1) % lane.items.length];
          if (a === b) return;
          const gap = (b.at - a.at + lane.loop) % lane.loop;
          expect(gap).toBeGreaterThanOrEqual((VEHICLE_LENGTH[a.kind] + VEHICLE_LENGTH[b.kind]) / 2);
        });
      }
    }
  });

  it('samples a line with its slope, up to its end', () => {
    const t = sampleTrack(toLine([[0, 0], [10, 0]]), [5, 6]);
    expect(t.length / 5).toBe(4);
    expect(Array.from(t.slice(10, 15))).toEqual([8, 0, expect.closeTo(5.8), 1, 0]);
    expect(t[15]).toBe(12);
  });

  it('builds vehicles of the stated length standing on the road', () => {
    for (const kind of VEHICLES) {
      const g = vehicleModel(kind).geometry();
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      expect(min.y).toBeGreaterThan(-0.05);
      expect(max.z - min.z).toBeLessThan(VEHICLE_LENGTH[kind] + 0.75);
      expect(g.index!.count / 3).toBeLessThan(700);
    }
  });

  it('draws the detailed vehicles as large as the simple ones', () => {
    const size = (g: THREE.BufferGeometry) => new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute);
    const wrong: string[] = [];
    for (const city of [false, true]) for (const kind of ['car', 'van', 'bus', 'doubleDecker', 'lorry'] as const) {
      detailedModels(kind, city).forEach((m, i) => {
        const g = m.geometry();
        const [near, far] = [size(g), size(vehicleModel(kind).geometry())];
        const triangles = g.index!.count / 3;
        const [d, e] = [near.getSize(new THREE.Vector3()), far.getSize(new THREE.Vector3())];
        if (Math.abs(near.min.y) > 0.02 || Math.abs(d.z - e.z) > 0.5 || Math.abs(d.y - e.y) > 0.42 || d.x < e.x - 0.05 || d.x > e.x + 0.6 || triangles > 2600) wrong.push(`${kind} ${i} ${city}: ${d.toArray().map((v) => v.toFixed(2))} against ${e.toArray().map((v) => v.toFixed(2))}, ${near.min.y}, ${triangles}`);
      });
    }
    expect(wrong).toEqual([]);
  });

  it('shows traffic near a bridge and none far away', () => {
    const list = crossings('london-thames');
    const t = buildBridgeTraffic(list, true);
    const [x, z] = list.find((c) => c.name === 'London Bridge')!.points[8];
    const count = () => t.group.children.reduce((n, m) => n + (m.visible ? (m as THREE.InstancedMesh).count : 0), 0);
    t.update(x, z, 100);
    expect(count()).toBeGreaterThan(30);
    t.update(x + 1e5, z, 100);
    expect(count()).toBe(0);
  });
});

describe('embankment', () => {
  it('follows the shore in one line', () => {
    // A square lake of two triangles: its shore is closed.
    const lines = promenades({ positions: new Float32Array([0, 0, 0, 10, 0, 0, 10, 0, 10, 0, 0, 10]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) }, 0);
    expect(lines).toHaveLength(1);
    expect(lines[0].length).toBeGreaterThanOrEqual(4);
  });
});

describe('HMS Belfast', () => {
  const meta: RouteMeta = JSON.parse(readFileSync('public/routes/london-thames/route.json', 'utf8'));
  const file = readFileSync('public/routes/london-thames/parts.bin');
  const parts = decodeParts(new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)), meta.parts!.count);

  it('replaces the 33 boxes of the map and nothing else', () => {
    expect(parts.filter(isBelfast)).toHaveLength(33);
  });

  it('covers the outline of the map', () => {
    const g = belfastModel().geometry();
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    expect(max.y).toBeGreaterThan(30);
    for (const p of parts.filter(isBelfast)) {
      for (let i = 0; i < p.rings[0].length; i += 2) {
        const [dx, dz] = [p.rings[0][i] - BELFAST.x, p.rings[0][i + 1] - BELFAST.z];
        const along = dx * BELFAST.bowX + dz * BELFAST.bowZ;
        expect(along).toBeGreaterThan(min.z - 1);
        expect(along).toBeLessThan(max.z + 1);
      }
    }
  });
});
