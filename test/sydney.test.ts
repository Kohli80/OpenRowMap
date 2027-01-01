import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bridgesAlong } from '../src/route/bridgesAhead';
import { ROUTES, isRouteId } from '../src/route/routes';
import type { BuildingPart } from '../src/route/routeFormat';
import { buildBridgeTraffic, lanesOf } from '../src/world/bridgeTraffic';
import { INTERNATIONAL_TOWERS, appendCrownSydney, appendInternationalTower } from '../src/world/barangaroo';
import { Mesher } from '../src/world/mesher';
import { MUSEUM_SHIPS, buildMuseumShips } from '../src/world/museumShips';
import { appendOperaHouse } from '../src/world/operaHouse';
import { appendAuroraPlace, appendChifleyTower, appendSydneyTower } from '../src/world/skyline';
import { sunDirection } from '../src/world/sun';
import { placeDucks, placePerches } from '../src/world/animals';
import { HARBOUR_TYPES, Traffic, bridgeDistances, buildShips, laneAt, ownSpans, routeShips, type ShipKind } from '../src/world/traffic';
import { routeFromDisk } from '../tools/check-models/catalogue';

const route = routeFromDisk('sydney-harbour');
const { meta, path, crossings } = route;

const inRing = (x: number, z: number, r: ArrayLike<number>) => {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
  }
  return inside;
};
/** Ground of the map: below the water level in the harbour. */
const ground = (x: number, z: number) => {
  const t = meta.terrain;
  return route.heights[Math.round((z - t.minZ) / t.cellSize) * t.width + Math.round((x - t.minX) / t.cellSize)];
};
/** How far a place is from the middle of a museum ship: along it and across. */
const aboard = (s: (typeof MUSEUM_SHIPS)[number], x: number, z: number) => [(x - s.x) * s.bowX + (z - s.z) * s.bowZ, (x - s.x) * -s.bowZ + (z - s.z) * s.bowX];
/** Everything that stands in the water: piers, wharves, moored ships of the map and the museum ships. */
const low: BuildingPart[] = route.parts.filter((p) => p.bottom < 1);
const blocked = (x: number, z: number) => ground(x, z) > 0 || MUSEUM_SHIPS.some((s) => {
  const [u, v] = aboard(s, x, z);
  return Math.abs(u) < s.length / 2 + 9 && Math.abs(v) < s.beam / 2 + 1;
}) || low.some((p) => Math.abs(p.rings[0][0] - x) < 400 && Math.abs(p.rings[0][1] - z) < 400 && inRing(x, z, p.rings[0]));

describe('the route Sydney Harbour (add-sydney-route)', () => {
  it('is a route of the app and runs from Farm Cove to Darling Harbour', () => {
    expect(isRouteId('sydney-harbour')).toBe(true);
    expect(ROUTES.find((r) => r.id === 'sydney-harbour')!.name).toBe(meta.name);
    expect(path.length).toBeGreaterThan(4300);
    expect(path.length).toBeLessThan(4600);
    // From east of the Opera House round its point, under the bridge and into the bay behind Pyrmont Bridge.
    expect(path.poseAt(0).x).toBeGreaterThan(800);
    expect(path.poseAt(path.length).z).toBeGreaterThan(1100);
    expect(bridgesAlong(path, crossings).map((b) => b.name)).toEqual(['Sydney Harbour Bridge', 'Pyrmont Bridge']);
  });

  it('keeps the oars clear of land, piers and moored ships', () => {
    for (let d = 0; d <= path.length; d += 5) {
      const p = path.poseAt(d);
      for (const o of [-12, -6, 0, 6, 12]) expect(blocked(p.x - p.dirZ * o, p.z + p.dirX * o), `${d} m, ${o} m aside`).toBe(false);
    }
  });

  it('leads its ships through open water, also under the bridges', () => {
    const types = routeShips(meta.ships);
    expect(Object.keys(types).sort()).toEqual(['catamaran', 'harbourFerry', 'motorboat']);
    const bridges = bridgeDistances(route);
    const spans = ownSpans(route, bridges);
    const end = path.length - meta.shipMargin!;
    const hits: string[] = [];
    for (const kind of Object.keys(types) as ShipKind[]) for (let d = 0; d <= end; d += 10) {
      const p = path.poseAt(d);
      const lane = laneAt(kind, d, bridges, types, spans);
      const half = types[kind]!.beam / 2 + 2;
      for (const o of [lane - half, lane, lane + half]) if (blocked(p.x - p.dirZ * o, p.z + p.dirX * o)) hits.push(`${kind} at ${d} m`);
    }
    expect(hits).toEqual([]);
  });

  describe.each([[1, 4], [1, 1.5], [-1, 4], [-1, 2], [-1, 0.5]] as const)('ferries, boat on its way %i at %f m/s', (way, speed) => {
    it('leave for the open harbour and never vanish in front of the boat', () => {
      const bridges = bridgeDistances(route);
      const traffic = new Traffic(route, bridges, () => 0, routeShips(meta.ships), ownSpans(route, bridges), meta.shipMargin, meta.shipsLeave);
      const buoys = [...placeDucks(route), ...placePerches(route)];
      const faults = new Set<string>();
      let out = 0;
      let last: ReturnType<Traffic['update']> = [];
      // Rows to the end and then lies there for a while.
      const start = way > 0 ? 0 : 2200;
      for (let t = 0; t < 2400; t++) {
        const boat = Math.min(path.length, Math.max(0, start + way * speed * t));
        const ships = traffic.update(1, boat, way);
        const b = path.poseAt(boat);
        for (const s of ships) {
          const near = last.find((l) => l.kind === s.kind);
          // A new one of the same kind starts somewhere else.
          if (near && Math.hypot(near.x - s.x, near.z - s.z) < 60) {
            const moved = Math.hypot(near.x - s.x, near.z - s.z);
            if (moved > s.speed * 1.6 + 0.5) faults.add(`${s.kind} jumps ${moved.toFixed(0)} m at ${s.x.toFixed(0)}, ${s.z.toFixed(0)}`);
            if (near.dirX * s.dirX + near.dirZ * s.dirZ < 0.97) faults.add(`${s.kind} turns sharply at ${s.x.toFixed(0)}, ${s.z.toFixed(0)}`);
          }
          if (Math.hypot(s.x - b.x, s.z - b.z) < 15) faults.add(`${s.kind} meets the boat`);
          for (const o of ships) if (o !== s && Math.hypot(s.x - o.x, s.z - o.z) < (s.beam + o.beam) / 2 + 3) faults.add(`${s.kind} meets ${o.kind}`);
          if (s.kind !== 'harbourFerry') continue;
          if (s.x > 750 && s.z < -840) out++;
          for (const u of [-0.5, 0, 0.5]) for (const v of [-0.7, 0, 0.7]) {
            const [x, z] = [s.x + s.dirX * u * s.length - s.dirZ * v * s.beam, s.z + s.dirZ * u * s.length + s.dirX * v * s.beam];
            if (blocked(x, z)) faults.add(`on land at ${x.toFixed(0)}, ${z.toFixed(0)}`);
            if (buoys.some((p) => Math.hypot(p.x - x, p.z - z) < 4)) faults.add(`over a buoy at ${x.toFixed(0)}, ${z.toFixed(0)}`);
          }
        }
        const [was, is] = [last, ships].map((l) => l.find((s) => s.kind === 'harbourFerry'));
        if (was && !(is && Math.hypot(is.x - was.x, is.z - was.z) < 60)) {
          const ahead = ((was.x - b.x) * b.dirX + (was.z - b.z) * b.dirZ) * way;
          const far = Math.hypot(was.x - b.x, was.z - b.z);
          if (ahead > 0 && far < 1900) faults.add(`vanishes ${far.toFixed(0)} m away at ${was.x.toFixed(0)}, ${was.z.toFixed(0)}, boat at ${boat.toFixed(0)}`);
        }
        last = ships;
      }
      expect([...faults]).toEqual([]);
      // A fast boat on its way out meets the ferry only beyond the Opera House.
      if (way < 0 || speed < 2) expect(out).toBeGreaterThan(20);
    });
  });

  it('moors its ships in the water beside the quays', () => {
    const moored = meta.moored!;
    expect(moored.map((s) => s.kind).sort()).toEqual(['explorer', 'harbourFerry', 'harbourFerry']);
    for (const s of moored) {
      const { length, beam } = s.kind === 'explorer' ? { length: 262, beam: 32 } : HARBOUR_TYPES.harbourFerry;
      const a = (s.bearing * Math.PI) / 180;
      const [dx, dz] = [Math.sin(a), -Math.cos(a)];
      for (let t = -0.5; t <= 0.5; t += 0.05) for (const v of [-0.5, 0, 0.5]) {
        const w = v * beam * Math.min(1, (0.5 - Math.abs(t)) / 0.15);
        const [x, z] = [s.x + dx * length * t - dz * w, s.z + dz * length * t + dx * w];
        expect(blocked(x, z), `${s.kind} at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBe(false);
      }
    }
    expect(buildShips(route, () => 0).group.children.filter((o) => o.visible)).toHaveLength(moored.length);
  });
});

describe('the world of Sydney (add-sydney-route)', () => {
  it('has the sun at noon in the north, elsewhere in the south', () => {
    expect(sunDirection(meta.sunAzimuth).z).toBeLessThan(-0.3);
    expect(sunDirection().z).toBeGreaterThan(0.3);
  });

  it('drives on the left without the buses of London', () => {
    expect(meta.vehicles).toBe('left');
    const traffic = buildBridgeTraffic(crossings, 'left', [], 0, route.streets ?? []);
    const drawn = traffic.group.children.filter((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh);
    traffic.update(path.poseAt(1300).x, path.poseAt(1300).z, 50);
    expect(drawn.filter((o) => o.name === 'doubleDecker').reduce((n, o) => n + o.count, 0)).toBe(0);
    expect(drawn.filter((o) => o.name === 'car').reduce((n, o) => n + o.count, 0)).toBeGreaterThan(5);
    // Right of the middle line towards the end, or left of it.
    const sides = (city: 'left' | false) => new Set(lanesOf('road', 12, 200, 1, city).filter((l) => Math.abs(l.speed) > 5).map((l) => Math.sign(l.offset * l.speed)));
    expect([...sides('left')]).toEqual([-1]);
    expect([...sides(false)]).toEqual([1]);
  });

  it('has the Opera House on its point, 67 m high, and not a second time from the map', () => {
    const [plain, glass] = [new Mesher(), new Mesher()];
    appendOperaHouse(plain, glass);
    const box = new THREE.Box3().setFromArray([...plain.positions, ...glass.positions]);
    expect(box.max.y).toBeGreaterThan(62);
    expect(box.max.y).toBeLessThan(70);
    expect(box.max.z - box.min.z).toBeGreaterThan(150);
    const middle = box.getCenter(new THREE.Vector3());
    expect(route.parts.filter((p) => p.top > 20 && Math.hypot(p.rings[0][0] - middle.x, p.rings[0][1] - middle.z) < 60)).toEqual([]);
    expect(meta.models).toContain('operaHouse');
  });

  it('has the three museum ships at their berths, in the water, and not a second time from the map', () => {
    expect(meta.models).toContain('museumShips');
    const meshes = buildMuseumShips();
    expect(meshes.map((o) => o.name)).toEqual(['HMB Endeavour', 'HMAS Onslow', 'HMAS Vampire']);
    MUSEUM_SHIPS.forEach((s, i) => {
      expect(Math.hypot(s.bowX, s.bowZ), s.name).toBeCloseTo(1, 2);
      const g = meshes[i].geometry;
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      expect(max.x - min.x, s.name).toBeGreaterThan(s.beam * 0.95);
      expect(max.z - min.z, s.name).toBeGreaterThan(s.length * 0.98);
      expect(max.z - min.z, s.name).toBeLessThan(s.length + 14);
      // The bow is at +z of the model and has to point where the outline of the map has it.
      const bow = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), meshes[i].rotation.y);
      expect(bow.x * s.bowX + bow.z * s.bowZ, s.name).toBeGreaterThan(0.999);
      for (let u = -0.45; u <= 0.45; u += 0.05) expect(ground(s.x + s.bowX * s.length * u, s.z + s.bowZ * s.length * u), s.name).toBeLessThan(0);
      const inside = low.filter((p) => {
        const [u, v] = aboard(s, p.rings[0].filter((_, k) => k % 2 === 0).reduce((a, x) => a + x, 0) / (p.rings[0].length / 2), p.rings[0].filter((_, k) => k % 2 === 1).reduce((a, z) => a + z, 0) / (p.rings[0].length / 2));
        return Math.abs(u) < s.length / 2 && Math.abs(v) < s.beam / 2;
      });
      expect(inside, s.name).toEqual([]);
    });
  });

  it('has its best known towers as models of their own, in their real height, and not a second time from the map', () => {
    expect(meta.models).toEqual(expect.arrayContaining(['barangaroo', 'skyline']));
    type Build = (glass: Mesher, plain: Mesher, windows: Mesher) => void;
    const international = INTERNATIONAL_TOWERS.map((t, i): [string, number, number, number, Build] => [t.name, -635, [209, 285, 358][i], t.height, (glass, plain) => appendInternationalTower(t, glass, plain)]);
    const towers: Array<[name: string, x: number, z: number, height: number, build: Build]> = [
      ...international,
      ['Crown Sydney', -737, 6, 271, appendCrownSydney],
      ['Sydney Tower', -5, 945, 309, (_, plain) => appendSydneyTower(plain)],
      ['Chifley Tower', 255, 405, 244, (glass, plain, windows) => appendChifleyTower(glass, windows, plain)],
      ['Aurora Place', 271, 312, 218, appendAuroraPlace],
    ];
    for (const [name, x, z, height, build] of towers) {
      const meshes = [new Mesher(), new Mesher(), new Mesher()] as const;
      build(...meshes);
      const box = new THREE.Box3().setFromArray(meshes.flatMap((m) => m.positions));
      expect(Math.abs(box.max.y - height), name).toBeLessThan(2);
      expect(box.containsPoint(new THREE.Vector3(x, 50, z)), name).toBe(true);
      expect(meshes.reduce((n, m) => n + m.indices.length / 3, 0), name).toBeLessThan(12000);
      expect(route.parts.filter((p) => p.top > 100 && Math.hypot(p.rings[0][0] - x, p.rings[0][1] - z) < 22), name).toEqual([]);
    }
  });
});
