import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RoutePath } from '../src/route/route';
import { ROUTES, isRouteId } from '../src/route/routes';
import { decodeParts, encodeParts, type BuildingPart, type Crossing, type RouteMeta } from '../src/route/routeFormat';
import { appendCityBridge, pierPlaces } from '../src/world/cityBridges';
import { boxAlong } from '../src/world/crossings';
import { Mesher } from '../src/world/mesher';
import { appendPart } from '../src/world/parts';
import { chunkGeometry } from '../src/world/terrain';
import { SHIP_TYPES, routeShips } from '../src/world/traffic';
import { appendWheel } from '../src/world/wheel';
import { floating, makePart, parseDirection } from '../tools/build-route/lib/parts';

const square = new Float32Array([0, 0, 10, 0, 10, 10, 0, 10]);
const part = (p: Partial<BuildingPart>): BuildingPart => ({
  bottom: 0, top: 10, roof: 'flat', roofHeight: 0, direction: -1, surface: 'plain', wallColor: 0xffffff, roofColor: 0xff0000, rings: [square], ...p,
});
const heights = (m: Mesher) => m.positions.filter((_, i) => i % 3 === 1);

describe('building parts (add-london-test-route)', () => {
  it('survive encoding', () => {
    const parts = [part({ roof: 'dome', roofHeight: 4, surface: 'gothic', direction: 90 }), part({ rings: [square, new Float32Array([2, 2, 4, 2, 4, 4])] })];
    expect(decodeParts(encodeParts(parts), 2)).toEqual(parts);
  });

  it.each(['flat', 'skillion', 'gabled', 'hipped', 'round', 'pyramidal', 'dome', 'mansard'] as const)('%s roofs stay between the eaves and the top', (roof) => {
    const [walls, plain] = [new Mesher(), new Mesher()];
    appendPart(part({ roof, roofHeight: roof === 'flat' ? 0 : 4 }), walls, plain);
    expect(Math.max(...heights(plain))).toBeCloseTo(10, 1);
    expect(Math.min(...heights(plain))).toBeCloseTo(roof === 'flat' ? 10 : 6, 1);
    expect(Math.min(...heights(walls))).toBe(0);
    expect([...walls.positions, ...plain.positions].every(Number.isFinite)).toBe(true);
  });

  it('take heights from the tags, floating parts included', () => {
    const ring = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }, { x: 0, z: 10 }];
    const context = { parent: {}, ground: 5, look: 'auto' as const };
    expect(makePart({ height: '30', min_height: '20' }, [ring], context)).toMatchObject({ bottom: 25, top: 35, surface: 'windows' });
    expect(makePart({ height: '30', window: 'no' }, [ring], context)?.surface).toBe('plain');
    expect(makePart({ height: '20', min_height: '20' }, [ring], context)).toBeUndefined();
    expect(parseDirection('SW')).toBe(225);
  });

  it('draw moored ships and pontoons low on the water', () => {
    const deck = [{ x: 0, z: 0 }, { x: 60, z: 0 }, { x: 60, z: 10 }, { x: 0, z: 10 }];
    expect(Math.max(...floating({ building: 'yes' }, [deck], 2).map((p) => p.top))).toBeLessThan(7);
    expect(Math.max(...floating({ building: 'ship' }, [deck], 2).map((p) => p.top))).toBeLessThan(15);
  });
});

describe('world parts of a city route', () => {
  it('keeps sloping decks level across, also westwards', () => {
    for (const x of [10, -10]) {
      const g = boxAlong(0, 0, 0, x, 1, 0.1, 20, 0.5)!;
      g.computeBoundingBox();
      expect(g.boundingBox!.max.y - g.boundingBox!.min.y).toBeLessThan(1.7);
    }
  });

  it('uses mapped piers, else even spans', () => {
    expect(pierPlaces(0, 100, { p1: 20, p2: 70 }, 3)).toEqual([20, 70]);
    expect(pierPlaces(0, 90, {}, 3)).toEqual([30, 60]);
  });

  it('leaves the terrain open between quay and river bed', () => {
    const terrain = { file: '', width: 4, height: 2, minX: 0, minZ: 0, cellSize: 10, heightScale: 1, heightOffset: 0, minHeight: 0, maxHeight: 5 } as RouteMeta['terrain'];
    const ortho = { minX: 0, minZ: 0, sizeX: 30, sizeZ: 10 } as RouteMeta['ortho'];
    const h = new Float32Array([-1, -1, 5, 5, -1, -1, 5, 5]);
    const cells = { r0: 0, c0: 0, rows: 1, cols: 3 };
    expect(chunkGeometry(terrain, ortho, h, cells, 30, 1).index!.count).toBe(18);
    expect(chunkGeometry(terrain, ortho, h, cells, 30, 1, 2).index!.count).toBe(12);
  });

  it('replaces and removes ship lanes', () => {
    expect(routeShips(undefined)).toEqual(SHIP_TYPES);
    const ships = routeShips({ barge: null, cruiser: { lane: 20, bridgeLane: 10 } });
    expect(ships.barge).toBeUndefined();
    expect(ships.cruiser).toMatchObject({ lane: 20, bridgeLane: 10 });
  });
});

describe('London asset', () => {
  const dir = 'public/routes/london-thames';
  const meta: RouteMeta = JSON.parse(readFileSync(`${dir}/route.json`, 'utf8'));
  const crossings: Crossing[] = JSON.parse(readFileSync(`${dir}/crossings.json`, 'utf8'));
  const floats = (file: string) => {
    const b = readFileSync(`${dir}/${file}`);
    return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  };
  const path = new RoutePath(floats(meta.path.file), meta.path.spacing);
  /** Distance along the bridge and along the path where they cross. */
  const crossAt = (c: Crossing) => {
    const [ax, az] = c.points[0];
    const [bx, bz] = c.points[c.points.length - 1];
    const len = Math.hypot(bx - ax, bz - az);
    let best = { across: Infinity, along: 0, at: 0 };
    for (let d = 0; d <= path.length; d += 1) {
      const p = path.poseAt(d);
      const across = Math.abs(((p.x - ax) * (bz - az) - (p.z - az) * (bx - ax)) / len);
      const along = ((p.x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / len;
      if (across < best.across && along > 0 && along < len) best = { across, along, at: d };
    }
    return best;
  };

  it('is a route of the app', () => {
    expect(isRouteId('london-thames')).toBe(true);
    for (const r of ROUTES) expect(statSync(`public/routes/${r.id}/route.json`).isFile()).toBe(true);
  });

  it('runs from 100 m before Westminster Bridge to 100 m after Tower Bridge', () => {
    expect(crossings[0].name).toBe('Westminster Bridge');
    expect(crossings.at(-1)!.name).toBe('Tower Bridge');
    expect(Math.abs(crossAt(crossings[0]).at - 100)).toBeLessThan(5);
    expect(Math.abs(path.length - crossAt(crossings.at(-1)!).at - 100)).toBeLessThan(5);
  });

  it('keeps boat and ships clear of every bridge pier', () => {
    const ships = Object.values(routeShips(meta.ships));
    const widest = Math.max(3.5, ...ships.map((s) => Math.abs(s.bridgeLane) + s.beam / 2)) + 1;
    expect(ships.length).toBeGreaterThan(0);
    for (const c of crossings) {
      const p = c.params ?? {};
      const { along } = crossAt(c);
      const piers = c.style === 'bascule' ? [p.t1, p.t2] : pierPlaces(p.w0, p.w1, p, p.spans ?? 5, p.grow ?? (c.style === 'deckArch' || c.style === 'columns' ? 0.12 : 0));
      const nearest = Math.min(...piers.map((t) => Math.abs(t - along)));
      expect(nearest - (c.style === 'bascule' ? 10 : (p.pier ?? 5) / 2), c.name).toBeGreaterThan(widest);
    }
  });

  it('has drawable bridges, wheel and parts', () => {
    const m = new Mesher();
    for (const c of crossings) appendCityBridge(m, c);
    expect(meta.wheels).toHaveLength(1);
    appendWheel(m, meta.wheels![0]);
    expect(m.positions.every(Number.isFinite)).toBe(true);
    const parts = decodeParts(floats(meta.parts!.file), meta.parts!.count);
    expect(parts).toHaveLength(meta.parts!.count);
    expect(Math.max(...parts.map((p) => p.top))).toBeGreaterThan(300); // The Shard
    expect(parts.every((p) => p.top > p.bottom)).toBe(true);
  });
});
