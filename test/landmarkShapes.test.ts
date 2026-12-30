import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeTreeChunk, type BuildingPart, type Landmark, type RouteMeta, type Tower } from '../src/route/routeFormat';
import { appendLandmark, appendTower } from '../src/world/landmarks';
import { CIRCLE } from '../src/world/brucknerhaus';
import { Mesher } from '../src/world/mesher';
import { appendPart } from '../src/world/parts';
import { appendSign } from '../src/world/signs';
import { makeProjection, pointInRing, type Vec2 } from '../tools/build-route/lib/geo';
import { placeListedTowers, validateLandmarkList, type LandmarkList } from '../tools/build-route/lib/landmarks';
import { makePart } from '../tools/build-route/lib/parts';

const WHITE = new THREE.Color(1, 1, 1);
const distanceToEdge = (p: Vec2, a: Vec2, b: Vec2) => {
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / ((b.x - a.x) ** 2 + (b.z - a.z) ** 2)));
  return Math.hypot(p.x - a.x - t * (b.x - a.x), p.z - a.z - t * (b.z - a.z));
};
const points = (m: Mesher) => Array.from({ length: m.positions.length / 3 }, (_, i) => [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]]);
/** Width in x of everything between two heights. */
const width = (m: Mesher, y0: number, y1: number) => {
  const xs = points(m).filter(([, y]) => y >= y0 && y <= y1).map(([x]) => x);
  return Math.max(...xs) - Math.min(...xs);
};
const tower = (t: Partial<Tower>): Tower => ({ x: 0, z: 0, ux: 1, uz: 0, size: 8, height: 50, spire: 'onion', ...t });
const drawn = (t: Partial<Tower>) => {
  const m = new Mesher();
  appendTower(m, tower(t), 0, WHITE);
  for (let i = 0; i < m.normals.length; i += 3) expect(Math.hypot(m.normals[i], m.normals[i + 1], m.normals[i + 2])).toBeCloseTo(1, 4);
  return m;
};
const landmarks: Landmark[] = JSON.parse(readFileSync('public/routes/linz-ottensheim/landmarks.json', 'utf8'));
const byName = (name: string) => landmarks.find((l) => l.name === name)!;
const draw = (l: Landmark) => {
  const m = { opaque: new Mesher(), glass: new Mesher(), glow: new Mesher(), windows: new Mesher(), arches: new Mesher(), detail: new Mesher() };
  appendLandmark(l, m.opaque, m.glass, m.glow, m.windows, m.arches, m.detail);
  return m;
};

describe('towers (correct-landmarks)', () => {
  it('have slim onion domes with a lantern', () => {
    // The spire is 2.3 x 8 = 18.4 m high, over a shaft of 31.6 m.
    const m = drawn({});
    expect(width(m, 33, 38)).toBeLessThan(9.4);
    expect(width(m, 39.5, 41)).toBeLessThan(5);
    expect(width(m, 47, 51)).toBeLessThan(1);
  });

  it('end in battlements or a flat top at their height', () => {
    expect(Math.max(...points(drawn({ spire: 'flat' })).map(([, y]) => y))).toBeLessThan(50.1);
    expect(Math.max(...points(drawn({ spire: 'battlement' })).map(([, y]) => y))).toBeCloseTo(51.2, 5);
  });

  it('can be round, with a roof of a given height', () => {
    const m = drawn({ sides: 16, spire: 'needle', roofHeight: 12, plain: true });
    for (const [x, y, z] of points(m)) if (y < 37) expect(Math.hypot(x, z)).toBeLessThan(4.2);
    expect(Math.max(...points(m).filter(([x]) => Math.abs(x) > 3).map(([, y]) => y))).toBeCloseTo(38.6, 1);
  });

  it('stand where the list says, with heights from the ground beside them', () => {
    const [t] = placeListedTowers([{ at: [2, 10], size: 5, height: 30, spire: 'onion', color: '#102030' }], [0, 0, 40, 0, 40, 10, 0, 10], 260, ({ lat, lon }) => ({ x: lat, z: lon }), () => 263);
    expect(t).toMatchObject({ x: 2, z: 10, ux: 1, height: 33, color: 0x102030 });
  });

  it('with an unknown spire or colour fail the build', () => {
    const list = (t: object) => ({ buildings: [], bridges: [], churches: { w1: { towers: [{ at: [0, 0], size: 4, height: 20, spire: 'onion', ...t }] } } }) as unknown as LandmarkList;
    expect(() => validateLandmarkList(list({}))).not.toThrow();
    expect(() => validateLandmarkList(list({ spire: 'onoin' }))).toThrow(/spire/);
    expect(() => validateLandmarkList(list({ roofColor: 'green' }))).toThrow(/colour/);
  });
});

describe('sights of Linz (correct-landmarks)', () => {
  it('Ars Electronica Center is a leaning cube of lit panes beside a low hall', () => {
    const l = byName('Ars Electronica Center');
    const { glow } = draw(l);
    const all = points(glow).map((p, i) => ({ p, column: glow.grid[i * 2], row: glow.grid[i * 2 + 1] }));
    const cube = all.filter((v) => v.column <= 40);
    const hall = all.filter((v) => v.column >= 50);
    expect(cube.length + hall.length).toBe(all.length);
    expect(Math.max(...cube.map((v) => v.p[1]))).toBeCloseTo(l.top, 1);
    // Every side has 10 by 26 panes.
    expect(new Set(cube.map((v) => v.column))).toEqual(new Set(Array.from({ length: 21 }, (_, i) => i * 2)));
    expect(new Set(cube.map((v) => v.row))).toEqual(new Set([0, 26]));
    // The upper edge has moved towards the bridge in the west.
    const mean = (row: number) => cube.filter((v) => v.row === row).reduce((s, v, _, a) => s + v.p[0] / a.length, 0);
    expect(mean(0) - mean(26)).toBeGreaterThan(1.5);
    expect(mean(0) - mean(26)).toBeLessThan(5);
    // The hall stays far lower.
    for (const v of hall) expect(v.p[1]).toBeLessThan(l.base + 12);
  });

  it('Linzer Schloss is a high block under one hipped roof without towers, at the heights of the laser scan (model-linz-landmarks)', () => {
    const l = byName('Linzer Schloss');
    const { opaque, detail, glass } = draw(l);
    const roof = points(opaque).filter(([, y]) => y > 304);
    // Ridges of the wings, read off the laser scan: river and town 313.1 m, west 309.8 m, between the courtyards 308.5 m.
    const near = (x: number, z: number, r: number) => Math.max(...roof.filter((p) => Math.hypot(p[0] - x, p[2] - z) < r).map(([, y]) => y));
    expect(Math.abs(near(-1590, 1762, 6) - 313.1)).toBeLessThan(2);
    expect(Math.abs(near(-1522, 1695, 6) - 313.1)).toBeLessThan(2);
    expect(Math.abs(near(-1542, 1814, 6) - 309.8)).toBeLessThan(2);
    // Only the two chimneys rise above the ridge.
    expect(Math.max(...points(opaque).map(([, y]) => y))).toBeLessThan(315);
    // Windows in the front to the river.
    const front = points(detail).filter(([, y]) => y > 279 && y < 304).filter(([x, , z]) => x + z < 158);
    expect(front.length).toBeGreaterThan(500);
    // The south wing: glass under a box, top at 302.8 m.
    expect(Math.min(...points(glass).map(([, y]) => y))).toBeCloseTo(293.1, 1);
    expect(points(opaque).some(([, y]) => Math.abs(y - 302.8) < 0.01)).toBe(true);
    // The wall of the terrace stands at 289 m.
    expect(points(opaque).some(([x, y, z]) => Math.hypot(x + 1575, z - 1697) < 2 && Math.abs(y - 289.3) < 0.01)).toBe(true);
  });

  it('Lentos is a level block of panes over an open passage, at the heights of the laser scan (model-linz-landmarks)', () => {
    const l = byName('Lentos Kunstmuseum Linz');
    const { opaque, glow, detail } = draw(l);
    const all = [...points(opaque), ...points(glow), ...points(detail)];
    // The scan shows the roof at 274.7 m and the floor of the passage at 257.6 m.
    expect(Math.abs(Math.max(...all.map(([, y]) => y)) - 274.7)).toBeLessThan(2);
    expect(Math.abs(l.top - 274.7)).toBeLessThan(2);
    // Nothing stands in the passage between its floor and its ceiling.
    const [a, b] = [l.rings[0][5], l.rings[0][8]];
    const along = ([x, , z]: number[]) => ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    expect(all.filter((p) => along(p) > 20 && along(p) < 54 && p[1] > 258 && p[1] < 264)).toEqual([]);
    // The shell: about 1,800 panes, in its own part of the grid of the material.
    expect(glow.grid.filter((_, i) => i % 2 === 0).every((v) => v > 900)).toBe(true);
    const front = glow.grid.filter((_, i) => i % 2 === 0).filter((v) => v < 1100);
    expect(Math.max(...front) - 1000).toBeGreaterThan(90);
  });

  it('Brucknerhaus has a smooth front of glass on one circle, and the hall rises behind it (model-linz-landmarks)', () => {
    const l = byName('Brucknerhaus');
    const { opaque, glow, detail } = draw(l);
    const [cx, cz] = [CIRCLE.x, CIRCLE.z];
    // The glass lies on the front of the mapped outline, and its normals turn evenly.
    for (const [x, , z] of points(glow)) expect(Math.hypot(x - cx, z - cz)).toBeCloseTo(CIRCLE.radius, 2);
    for (const [x, z] of [...l.rings[0].slice(8), l.rings[0][0]]) expect(Math.abs(Math.hypot(x - cx, z - cz) - CIRCLE.radius)).toBeLessThan(0.3);
    glow.normals.forEach((n, i) => i % 3 === 0 && expect(n).toBeCloseTo((glow.positions[i] - cx) / CIRCLE.radius, 3));
    // Laser scan: roof of the foyer 271.8 m at its edge, hall 276.9 m and at least 9 m behind the glass.
    const all = [...points(opaque), ...points(detail)];
    expect(Math.abs(Math.max(...all.map(([, y]) => y)) - 276.9)).toBeLessThan(0.2);
    for (const [x, y, z] of all) if (y > 272) expect(Math.hypot(x - cx, z - cz)).toBeLessThan(CIRCLE.radius - 9);
  });

  it('Neues Rathaus steps back in terraces at the heights of the laser scan, with plants on their edges (model-linz-landmarks)', () => {
    const l = byName('Neues Rathaus');
    const { opaque, detail } = draw(l);
    const highest = (x: number, z: number, r: number) => Math.max(...points(opaque).filter((p) => Math.hypot(p[0] - x, p[2] - z) < r).map(([, y]) => y));
    // Pavilion at the square, lower wing, upright front of the main block, roof.
    expect(Math.abs(highest(-1470.9, 1310.7, 3) - 264.5)).toBeLessThan(1);
    expect(Math.abs(highest(-1514.1, 1349, 3) - 272.5)).toBeLessThan(1);
    expect(Math.abs(highest(-1464.4, 1270.6, 2) - 280.3)).toBeLessThan(1);
    expect(Math.abs(Math.max(...points(opaque).map(([, y]) => y)) - 287.8)).toBeLessThan(1);
    const green = points(detail).filter((_, i) => detail.colors[i * 3 + 1] > detail.colors[i * 3] * 1.2);
    for (const y of [264.8, 272.4, 280]) expect(green.filter((p) => Math.abs(p[1] - y) < 1.5).length).toBeGreaterThan(50);
  });

  it('Schloss Ottensheim has a round and a square tower over its wings, at the heights of the laser scan (model-linz-landmarks)', () => {
    const { opaque, detail } = draw(byName('Schloss Ottensheim'));
    const all = [...points(opaque), ...points(detail)];
    const highest = (x: number, z: number, r: number) => Math.max(...all.filter((p) => Math.hypot(p[0] - x, p[2] - z) < r).map(([, y]) => y));
    // Scan: ridge of the long wing 308.7 m, of the western one 311 m, wall of the square tower 313.3 to 314.2 m, garden house 294.9 m.
    expect(Math.abs(highest(-9598, -977, 4) - 308.7)).toBeLessThan(2);
    expect(Math.abs(highest(-9639, -984.5, 3) - 311)).toBeLessThan(2);
    expect(Math.abs(highest(-9627.4, -986.7, 6) - 314.2)).toBeLessThan(1);
    expect(Math.abs(highest(-9628, -956, 6) - 294.9)).toBeLessThan(1.5);
    // The scan reaches the lantern of the round tower at 318.2 m; its tip is higher.
    expect(highest(-9586, -951, 3)).toBeGreaterThan(320);
    expect(highest(-9586, -951, 3)).toBeLessThan(328);
  });

  it('Quadrill stands on its mapped outline, 109 m high, with a cut around the corner to the river (model-linz-landmarks)', () => {
    const l = byName('Quadrill Tower');
    const { opaque, glow, detail } = draw(l);
    const all = [...points(opaque), ...points(glow), ...points(detail)];
    // Published: 109 m from the street (254 m) to the parapet.
    expect(Math.abs(Math.max(...all.map(([, y]) => y)) - 254 - 109)).toBeLessThan(2);
    // All panes hang on the mapped outline.
    const ring = l.rings[0].map(([x, z]) => ({ x, z }));
    const onEdge = (x: number, z: number) => Math.min(...ring.map((a, i) => distanceToEdge({ x, z }, a, ring[(i + 1) % ring.length])));
    for (const [x, , z] of points(glow)) expect(onEdge(x, z)).toBeLessThan(0.02);
    // The cut: panes end above and below it, at the corner nearest to the river.
    const corner = points(glow).filter(([x, , z]) => Math.hypot(x + 460.16, z - 1031.33) < 0.1).map(([, y]) => Math.round(y));
    expect(new Set(corner)).toEqual(new Set([263, 295, 297, 363]));
    // Its rows have their own part of the grid of the material.
    expect(glow.grid.filter((_, i) => i % 2 === 1).every((v) => v >= 300 && v <= 326)).toBe(true);
  });

  it('nothing of the Linzer Schloss is drawn a second time as a house', () => {
    const list: LandmarkList = JSON.parse(readFileSync('tools/build-route/routes/linz-ottensheim.landmarks.json', 'utf8'));
    expect(list.drop).toEqual(expect.arrayContaining(['w35900994', 'w558571528']));
  });

  it('no tree grows out of the sights with walls the laser scan shows as trees', () => {
    const list: LandmarkList = JSON.parse(readFileSync('tools/build-route/routes/linz-ottensheim.landmarks.json', 'utf8'));
    const meta: RouteMeta = JSON.parse(readFileSync('public/routes/linz-ottensheim/route.json', 'utf8'));
    const proj = makeProjection(meta.origin);
    const { size } = meta.trees!;
    for (const corners of list.bare!) {
      const ring = corners.map(([lat, lon]) => proj.toLocal({ lat, lon }));
      const [col, row] = [Math.floor((ring[0].x - meta.terrain.minX) / size), Math.floor((ring[0].z - meta.terrain.minZ) / size)];
      const chunk = decodeTreeChunk(readFileSync(`public/routes/linz-ottensheim/trees/${row}_${col}.bin`), meta.terrain.minX + col * size, meta.terrain.minZ + row * size);
      expect(chunk.trees.length).toBeGreaterThan(100);
      // Half a metre of tolerance for the rounding of the corners.
      for (const p of [...chunk.trees, ...chunk.shrubs]) expect(pointInRing(p, ring) && ring.every((a, i) => distanceToEdge(p, a, ring[(i + 1) % ring.length]) > 0.5)).toBe(false);
    }
  });

  it('church towers have their measured heights', () => {
    const top = (name: string) => Math.max(...points(draw(byName(name)).opaque).map(([, y]) => y)) - byName(name).base;
    expect(top('Pfarrkirche Urfahr')).toBeGreaterThan(33);
    expect(top('Pfarrkirche Urfahr')).toBeLessThan(40);
    expect(byName('Pfarrkirche Urfahr').towers).toHaveLength(1);
    // The modern church of Puchenau is low; it had been given a tower of 60 m.
    expect(top('St. Andreas')).toBeLessThan(14);
  });

  it('Neues Rathaus keeps its courtyard open', () => {
    const l = byName('Neues Rathaus');
    const court = l.rings.slice(1).reduce((a, b) => (b.length > a.length ? b : a));
    const [cx, cz] = [0, 1].map((k) => court.reduce((s, p) => s + p[k] / court.length, 0));
    for (const [x, , z] of points(draw(l).opaque)) expect(Math.hypot(x - cx, z - cz)).toBeGreaterThan(5);
  });

  it('Tabakfabrik has bands of turquoise windows on every storey', () => {
    const l = landmarks.find((k) => k.kind === 'bands')!;
    const heights = new Set(points(draw({ ...l, towers: undefined }).glass).map(([, y]) => y.toFixed(1)));
    expect(heights.size).toBe(2 * l.params!.storeys);
  });
});

describe('sights of London (correct-landmarks)', () => {
  const ring = [{ x: 0, z: 0 }, { x: 60, z: 0 }, { x: 60, z: 12 }, { x: 12, z: 12 }, { x: 12, z: 50 }, { x: 0, z: 50 }];
  const make = (tags: Record<string, string>, look: 'palace' | 'strata' | 'auto') => makePart(tags, [ring], { parent: {}, ground: 5, look })!;

  it('give stone fronts, terraces and high windowless blocks their own walls', () => {
    expect(make({ height: '20' }, 'palace').surface).toBe('palace');
    expect(make({ height: '20' }, 'strata').surface).toBe('strata');
    expect(make({ height: '34' }, 'strata').surface).toBe('plain');
  });

  it('put hipped roofs over the wings, not over the yard between them', () => {
    const [walls, plain] = [new Mesher(), new Mesher()];
    appendPart(make({ height: '20', 'roof:shape': 'hipped', 'roof:height': '4' }, 'auto') as BuildingPart, walls, plain);
    for (const [x, , z] of points(plain)) expect(x > 12.01 && z > 12.01).toBe(false);
    expect(Math.max(...points(plain).map(([, y]) => y))).toBeCloseTo(25, 5);
  });

  it('show the clock of Shell Mex House and the letters of the OXO Tower just in front of the wall', () => {
    const meta: RouteMeta = JSON.parse(readFileSync('public/routes/london-thames/route.json', 'utf8'));
    expect(meta.signs!.map((s) => s.kind).sort()).toEqual(['clock', 'oxo', 'oxo', 'oxo', 'oxo']);
    for (const s of meta.signs!) {
      const m = new Mesher();
      appendSign(m, s);
      for (const [x, y, z] of points(m)) {
        const out = (x - s.x) * s.nx + (z - s.z) * s.nz;
        // The back of the hands may sink into the clock face.
        expect(out).toBeGreaterThan(-0.05);
        expect(out).toBeLessThan(0.6);
        expect(Math.abs(y - s.y)).toBeLessThan(s.radius * 3.5);
      }
    }
  });
});
