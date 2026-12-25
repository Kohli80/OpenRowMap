import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { BuildingPart, Landmark, Tower } from '../src/route/routeFormat';
import { appendLandmark } from '../src/world/landmarks';
import { wingRoof } from '../src/world/wingRoof';
import { appendBullet, findBullets } from '../src/world/bullet';
import { align, findLofts, loftQuads, orient } from '../src/world/loft';
import { Mesher, type Ring } from '../src/world/mesher';
import { appendLoft, appendPart } from '../src/world/parts';
import { placeTower } from '../tools/build-route/lib/landmarks';
import { makePart } from '../tools/build-route/lib/parts';

const circle = (r: number, n = 24, start = 0): Float32Array =>
  new Float32Array(Array.from({ length: n }, (_, i) => ((i + start) / n) * 2 * Math.PI).flatMap((a) => [Math.cos(a) * r, Math.sin(a) * r]));
const part = (p: Partial<BuildingPart>): BuildingPart => ({
  bottom: 0, top: 10, roof: 'flat', roofHeight: 0, direction: -1, surface: 'glass', wallColor: 0x86a0b0, roofColor: 0x888888, rings: [circle(10)], ...p,
});
/** A vase of slices 6 m high; every slice starts its outline at another point. */
const vase = [10, 12, 14, 15, 15, 13, 10].map((r, i) => part({ bottom: i * 6, top: (i + 1) * 6, rings: [circle(r, 24, i * 5)] }));
const ys = (m: Mesher) => m.positions.filter((_, i) => i % 3 === 1);
const unitNormals = (m: Mesher) => {
  for (let i = 0; i < m.normals.length; i += 3) expect(Math.hypot(m.normals[i], m.normals[i + 1], m.normals[i + 2])).toBeCloseTo(1, 4);
};
/** Share of triangles whose winding agrees with their normals: others would be culled or lit from behind. */
const windingAgrees = (m: Mesher): number => {
  const v = (k: number, a: number[]) => new THREE.Vector3(a[k * 3], a[k * 3 + 1], a[k * 3 + 2]);
  let ok = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
    const n = v(b, m.positions).sub(v(a, m.positions)).cross(v(c, m.positions).sub(v(a, m.positions)));
    if (n.dot(v(a, m.normals)) >= -1e-6) ok++;
  }
  return ok / (m.indices.length / 3);
};

describe('the Gherkin', () => {
  const slices = [25, 26, 27, 28].map((r, i) => part({ bottom: 10 + i * 15, top: 25 + i * 15, rings: [circle(r)] }));
  const dome = part({ bottom: 70, top: 180, roof: 'dome', roofHeight: 110, rings: [circle(28)] });

  it('is found by its high glass dome, other domes are not', () => {
    expect(findBullets([dome, part({}), ...slices])).toMatchObject([{ parts: [...slices, dome] }]);
    expect(findBullets([...slices, { ...dome, roofHeight: 30 }])).toEqual([]);
    expect(findBullets([...slices, { ...dome, surface: 'plain' }])).toEqual([]);
  });

  it('becomes a closed lattice of clear and dark panes within the mapped size', () => {
    const [glass, plain] = [new Mesher(), new Mesher()];
    appendBullet(findBullets([...slices, dome])[0], glass, plain);
    expect(Math.min(...ys(glass))).toBeCloseTo(10, 5);
    expect(Math.max(...ys(glass))).toBeCloseTo(180, 5);
    for (let i = 0; i < glass.positions.length; i += 3) expect(Math.hypot(glass.positions[i], glass.positions[i + 2])).toBeLessThan(28.1);
    unitNormals(glass);
    expect(windingAgrees(glass)).toBe(1);
    expect(new Set(glass.colors.filter((_, i) => i % 3 === 0)).size).toBe(2);
    expect(glass.indices.length / 3).toBeLessThan(1000);
  });
});

describe('towers mapped as slices', () => {
  it('are found in any order and joined to one skin', () => {
    const lofts = findLofts([...vase].reverse());
    expect(lofts).toHaveLength(1);
    expect(lofts[0].parts).toEqual(vase);
  });

  it('have no steps: points of neighbouring slices match', () => {
    const { rings } = findLofts(vase)[0];
    for (let k = 1; k < rings.length; k++) expect(align(rings[k], rings[k - 1]).gap).toBeLessThan(3.1);
    const walls = new Mesher();
    const plain = new Mesher();
    appendLoft(findLofts(vase)[0], walls, plain);
    // Only sloping or upright faces, none level like the top of a step.
    for (let i = 1; i < walls.normals.length; i += 3) expect(Math.abs(walls.normals[i])).toBeLessThan(0.6);
    expect(Math.min(...ys(walls))).toBe(0);
    expect(Math.max(...ys(walls))).toBe(42);
    unitNormals(walls);
    expect(windingAgrees(walls)).toBe(1);
  });

  it('have outward normals, equal on both sides of a gentle turn', () => {
    const quads = loftQuads(findLofts(vase)[0]);
    for (const q of quads) q.points.forEach((p, i) => expect(p[0] * q.normals[i][0] + p[2] * q.normals[i][2]).toBeGreaterThan(0));
    expect(quads[0].normals[1]).toEqual(quads[1].normals[0]);
  });

  it('are joined although every floor has another number of points, and swallow the pieces between them', () => {
    const egg = [20, 21, 22, 21, 18, 14].map((r, i) => part({ bottom: i * 4, top: (i + 1) * 4, rings: [circle(r, 24 + ((i * 5) % 13))] }));
    const filler = part({ bottom: 16, top: 20, roof: 'skillion', roofHeight: 4, rings: [new Float32Array([18, 0, 21, 0, 19, 3])] });
    const lofts = findLofts([...egg, filler]);
    expect(lofts).toHaveLength(1);
    expect(lofts[0].parts).toHaveLength(6);
    expect(lofts[0].fillers).toEqual([filler]);
  });

  it('leave terraces, single blocks and straight piles alone', () => {
    const terraces = [30, 24, 18, 12, 8].map((r, i) => part({ bottom: i * 4, top: (i + 1) * 4, rings: [circle(r)] }));
    const straight = [0, 1, 2, 3, 4].map((i) => part({ bottom: i * 4, top: (i + 1) * 4 }));
    expect(findLofts(terraces)).toEqual([]);
    expect(findLofts(straight)).toEqual([]);
    expect(findLofts([part({})])).toEqual([]);
  });

  it('orient outlines clockwise seen from above', () => {
    const square: Ring = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const turned = orient([...square].reverse());
    expect(align(turned, orient(square)).gap).toBe(0);
  });
});

describe('surfaces of parts', () => {
  const wedge = (surface: BuildingPart['surface']) => {
    const [walls, plain] = [new Mesher(), new Mesher()];
    appendPart(part({ surface, top: 200, roof: 'skillion', roofHeight: 198, direction: 90, rings: [new Float32Array([0, 0, 20, 0, 20, 20, 0, 20])] }), walls, plain);
    return { walls, plain };
  };
  it('make steep glass roofs part of the facade, as on the Shard', () => {
    expect(wedge('glass').plain.indices).toHaveLength(0);
    expect(wedge('windows').plain.indices.length).toBeGreaterThan(0);
  });

  it('round domes and walls, facing out', () => {
    const [walls, plain] = [new Mesher(), new Mesher()];
    appendPart(part({ surface: 'plain', roof: 'dome', roofHeight: 8, top: 18 }), walls, plain);
    for (const m of [walls, plain]) {
      unitNormals(m);
      expect(windingAgrees(m)).toBe(1);
    }
    expect(Math.max(...ys(plain))).toBeCloseTo(18, 0);
    expect(walls.grid).toHaveLength((walls.positions.length / 3) * 2);
  });

  it('give classical fronts only to large walls', () => {
    const ring = [{ x: 0, z: 0 }, { x: 20, z: 0 }, { x: 20, z: 10 }, { x: 0, z: 10 }];
    const context = { parent: {}, ground: 5, look: 'classic' as const };
    expect(makePart({ height: '30' }, [ring], context)?.surface).toBe('classic');
    expect(makePart({ height: '6' }, [ring], context)?.surface).toBe('plain');
  });
});

describe('key buildings of Linz', () => {
  const rect = (w: number, d: number): Ring => [[0, 0], [w, 0], [w, d], [0, d]];
  const build = (model: Landmark['model'], rings: Ring[], tower: Tower) => {
    const [m, arches] = [new Mesher(), new Mesher()];
    appendLandmark({ kind: 'church', rings, base: 260, top: 275, roofHeight: 16, color: 0xa99b84, tower, model }, m, new Mesher(), new Mesher(), m, arches);
    return { m, arches };
  };

  it('draw the Mariendom to its measured height with a spire of about half of it', () => {
    const cross: Ring = [[0, 22], [70, 22], [70, 0], [86, 0], [86, 22], [130, 22], [130, 38], [86, 38], [86, 60], [70, 60], [70, 38], [0, 38]];
    const { m, arches } = build('mariendom', [cross], { x: 8, z: 30, ux: 1, uz: 0, size: 16, height: 134.7, spire: 'needle' });
    expect(Math.max(...ys(m))).toBeCloseTo(260 + 134.7, 0);
    unitNormals(m);
    expect(arches.indices.length).toBeGreaterThan(0);
    // 0.505 of the height up, the tower is still wide; at 0.8 it is a slim spire.
    const wide = (from: number, to: number) => {
      const xs = m.positions.filter((_, i) => i % 3 === 0 && m.positions[i + 1] > 260 + from && m.positions[i + 1] < 260 + to);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(wide(105, 125)).toBeLessThan(6);
  });

  it('draw the Pöstlingberg basilica with two towers on the front', () => {
    const { m } = build('poestling', [rect(45, 20)], { x: 3.3, z: 10, ux: 1, uz: 0, size: 6.6, height: 48, spire: 'onion', twin: true, spacing: 13.4 });
    expect(Math.max(...ys(m))).toBeCloseTo(308, 0);
    unitNormals(m);
    const tips = new Set(m.positions.flatMap((_, i) => (i % 3 === 2 && m.positions[i - 1] > 307 ? [Math.round(m.positions[i])] : [])));
    expect(Math.max(...tips) - Math.min(...tips)).toBeGreaterThan(12);
  });

  it('put the towers at the east end on request', () => {
    const outer = rect(40, 20).flat();
    expect(placeTower(outer, 'church', 1, { tower: 30 })!.x).toBeLessThan(10);
    const east = placeTower(outer, 'church', 1, { tower: 30, front: 'east' })!;
    expect(east.x).toBeGreaterThan(30);
    expect(east.ux).toBeLessThan(0); // still points into the nave
  });

  it('raise a hipped roof over each wing around a courtyard', () => {
    const m = new Mesher();
    wingRoof(m, [rect(60, 50), [[15, 15], [45, 15], [45, 35], [15, 35]]], 100, 6, new THREE.Color(0x77504a));
    expect(Math.min(...ys(m))).toBeCloseTo(100, 5);
    expect(Math.max(...ys(m))).toBeGreaterThan(104);
    expect(Math.max(...ys(m))).toBeLessThanOrEqual(106);
    // Nothing over the courtyard.
    for (let i = 0; i < m.positions.length; i += 3) expect(m.positions[i] > 15.01 && m.positions[i] < 44.99 && m.positions[i + 2] > 15.01 && m.positions[i + 2] < 34.99).toBe(false);
  });

  it('cover the winged buildings of Linz without gaps', () => {
    const all: Landmark[] = JSON.parse(readFileSync('public/routes/linz-ottensheim/landmarks.json', 'utf8'));
    const stone = all.filter((l) => l.kind === 'stone');
    expect(stone.length).toBeGreaterThan(3);
    for (const l of stone) {
      const m = new Mesher();
      wingRoof(m, l.rings, l.top, l.roofHeight, new THREE.Color(1, 1, 1));
      const at = (i: number) => [m.positions[i * 3], m.positions[i * 3 + 2]];
      // An edge that only one triangle uses must lie on the outline, so on the eaves.
      const uses = new Map<string, { n: number; high: number }>();
      let area = 0;
      for (let t = 0; t < m.indices.length; t += 3) {
        const tri = [0, 1, 2].map((k) => m.indices[t + k]);
        const [a, b, c] = tri.map(at);
        area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
        tri.forEach((p, k) => {
          const q = tri[(k + 1) % 3];
          const key = [at(p).join(), at(q).join()].sort().join('|');
          const use = uses.get(key) ?? { n: 0, high: Math.max(m.positions[p * 3 + 1], m.positions[q * 3 + 1]) };
          uses.set(key, { ...use, n: use.n + 1 });
        });
      }
      const ringArea = (r: readonly (readonly number[])[]) => Math.abs(r.reduce((sum, p, k) => sum + p[0] * r[(k + 1) % r.length][1] - r[(k + 1) % r.length][0] * p[1], 0)) / 2;
      const [outer, ...holes] = l.rings as [number, number][][];
      expect(area).toBeCloseTo(ringArea(outer) - holes.reduce((sum, h) => sum + ringArea(h), 0), 0);
      for (const u of uses.values()) if (u.n === 1) expect(u.high).toBeCloseTo(l.top, 2);
      expect(m.indices.length / 3).toBeLessThan(8000);
    }
  });
});
