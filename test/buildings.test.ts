import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parseRoute } from '../src/route/route';
import { decodeBuildings, encodeBuildings, type Building, type RouteMeta } from '../src/route/routeFormat';
import { appendBuilding, concaveCorners, emptyArrays, facadeOf } from '../src/world/buildings';
import { buildingHeight, parseMetres, placeOnTerrain, withinCorridor } from '../tools/build-route/lib/buildings';

describe('building heights (5.1)', () => {
  it('uses the height tag first', () => {
    expect(buildingHeight({ building: 'yes', height: '14.5', 'building:levels': '2' })).toBe(14.5);
    expect(buildingHeight({ building: 'yes', height: '9 m' })).toBe(9);
    expect(buildingHeight({ building: 'yes', height: '7,5' })).toBe(7.5);
  });

  it('derives the height from levels when there is no height', () => {
    expect(buildingHeight({ building: 'apartments', 'building:levels': '4' })).toBe(13);
  });

  it('falls back to the building type, then to a default', () => {
    expect(buildingHeight({ building: 'house' })).toBe(7);
    expect(buildingHeight({ building: 'church' })).toBe(20);
    expect(buildingHeight({ building: 'garage' })).toBe(3);
    expect(buildingHeight({ building: 'yes' })).toBe(8);
  });

  it('ignores heights it cannot read', () => {
    expect(parseMetres('approx. 10')).toBeUndefined();
    expect(parseMetres('30 ft')).toBeUndefined();
    expect(buildingHeight({ building: 'house', height: 'tall' })).toBe(7);
  });
});

describe('building corridor and placement (5.1)', () => {
  const square = [
    { x: 0, z: 0 },
    { x: 10, z: 0 },
    { x: 10, z: 10 },
    { x: 0, z: 10 },
  ];

  it('keeps buildings with a corner within the corridor and drops the rest', () => {
    const fromPathAtX = (x0: number) => (p: { x: number; z: number }) => Math.abs(p.x - x0);
    expect(withinCorridor(square, fromPathAtX(1505), 1500)).toBe(true);
    expect(withinCorridor(square, fromPathAtX(1511), 1500)).toBe(false);
  });

  it('puts the base below the lowest ground point and the roof above the highest', () => {
    const slope = (p: { x: number; z: number }) => 300 + p.x; // rises 10 m across the building
    expect(placeOnTerrain(square, 7, slope)).toEqual({ base: 299, top: 317 });
  });
});

describe('building geometry (5.2)', () => {
  const look = { kind: 'house', levels: 3, roof: 'flat', roofHeight: 0, color: 0xe8e0d0 } as const;
  const square: Building = { base: 100, top: 110, ...look, rings: [new Float32Array([0, 0, 10, 0, 10, 10, 0, 10])] };

  it('makes one wall quad per edge and two roof triangles for a square', () => {
    const a = emptyArrays();
    appendBuilding(square, new THREE.Color(1, 1, 1), a);
    expect(a.wallPositions.length / 3).toBe(16);
    expect(a.wallIndices.length / 3).toBe(8);
    expect(a.roofIndices.length / 3).toBe(2);
    for (let i = 1; i < a.roofPositions.length; i += 3) expect(a.roofPositions[i]).toBe(110);
  });

  it('faces walls outwards and roofs upwards, whatever the ring orientation', () => {
    for (const ring of [[0, 0, 10, 0, 10, 10, 0, 10], [0, 0, 0, 10, 10, 10, 10, 0]]) {
      const a = emptyArrays();
      appendBuilding({ ...square, rings: [new Float32Array(ring)] }, new THREE.Color(), a);
      const p = (i: number) => new THREE.Vector3(a.wallPositions[i * 3], a.wallPositions[i * 3 + 1], a.wallPositions[i * 3 + 2]);
      for (let t = 0; t < a.wallIndices.length; t += 3) {
        const [i, j, k] = [a.wallIndices[t], a.wallIndices[t + 1], a.wallIndices[t + 2]];
        const face = new THREE.Vector3().subVectors(p(j), p(i)).cross(new THREE.Vector3().subVectors(p(k), p(i)));
        const centre = p(i).add(p(j)).add(p(k)).divideScalar(3);
        const outwards = new THREE.Vector3(centre.x - 5, 0, centre.z - 5);
        expect(face.dot(outwards)).toBeGreaterThan(0);
        const n = new THREE.Vector3(a.wallNormals[i * 3], 0, a.wallNormals[i * 3 + 2]);
        expect(n.dot(outwards)).toBeGreaterThan(0);
      }
      const r = (i: number) => new THREE.Vector3(a.roofPositions[i * 3], a.roofPositions[i * 3 + 1], a.roofPositions[i * 3 + 2]);
      for (let t = 0; t < a.roofIndices.length; t += 3) {
        const [i, j, k] = [a.roofIndices[t], a.roofIndices[t + 1], a.roofIndices[t + 2]];
        const face = new THREE.Vector3().subVectors(r(j), r(i)).cross(new THREE.Vector3().subVectors(r(k), r(i)));
        expect(face.y).toBeGreaterThan(0);
      }
    }
  });

  it('builds courtyard walls for a building with a hole', () => {
    const courtyard: Building = {
      base: 0,
      top: 10,
      ...look,
      rings: [new Float32Array([0, 0, 30, 0, 30, 30, 0, 30]), new Float32Array([10, 10, 20, 10, 20, 20, 10, 20])],
    };
    const a = emptyArrays();
    appendBuilding(courtyard, new THREE.Color(), a);
    expect(a.wallIndices.length / 6).toBe(8);
    // Courtyard walls face into the courtyard (towards its centre at 15, 15).
    for (let q = 4; q < 8; q++) {
      const v = q * 4;
      const mx = (a.wallPositions[v * 3] + a.wallPositions[(v + 1) * 3]) / 2;
      const mz = (a.wallPositions[v * 3 + 2] + a.wallPositions[(v + 1) * 3 + 2]) / 2;
      expect(a.wallNormals[v * 3] * (15 - mx) + a.wallNormals[v * 3 + 2] * (15 - mz)).toBeGreaterThan(0);
    }
  });

  it('round-trips through buildings.bin', () => {
    expect(decodeBuildings(encodeBuildings([square]), 1)).toEqual([square]);
  });
});

describe('pitched roofs (add-realistic-buildings 2.1)', () => {
  /** l × w rectangle turned by `angle` around (cx, cz). */
  const rectRing = (l: number, w: number, angle: number, cx = 40, cz = -20) => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return new Float32Array(
      [
        [-l / 2, -w / 2],
        [l / 2, -w / 2],
        [l / 2, w / 2],
        [-l / 2, w / 2],
      ].flatMap(([u, v]) => [cx + u * c - v * s, cz + u * s + v * c]),
    );
  };
  const house = (roof: 'gabled' | 'hipped', l: number, w: number, angle: number): Building => ({
    base: 100,
    top: 110,
    kind: 'house',
    levels: 2,
    roof,
    roofHeight: 3,
    color: 0xffffff,
    rings: [rectRing(l, w, angle)],
  });
  const vec = (arr: number[], i: number) => new THREE.Vector3(arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]);

  for (const roof of ['gabled', 'hipped'] as const) {
    it(`${roof}: roof faces point up and outwards, and nothing over the footprint is below the eaves`, () => {
      const b = house(roof, roof === 'gabled' ? 15 : 10, roof === 'gabled' ? 8 : 9, 0.4);
      const a = emptyArrays();
      appendBuilding(b, new THREE.Color(), a);
      expect(a.roofIndices.length).toBeGreaterThan(0);
      for (let t = 0; t < a.roofIndices.length; t += 3) {
        const [p, q, r] = [0, 1, 2].map((k) => vec(a.roofPositions, a.roofIndices[t + k]));
        const face = new THREE.Vector3().subVectors(q, p).cross(new THREE.Vector3().subVectors(r, p));
        expect(face.y).toBeGreaterThan(0);
        const centre = p.clone().add(q).add(r).divideScalar(3);
        expect(face.x * (centre.x - 40) + face.z * (centre.z + 20)).toBeGreaterThan(0);
        // The stored normal matches the winding.
        expect(vec(a.roofNormals, a.roofIndices[t]).dot(face)).toBeGreaterThan(0);
      }
      // Roof points below the eaves are only on the overhang, outside the walls.
      const eave = b.top - b.roofHeight;
      const ring = b.rings[0];
      const inside = (x: number, z: number) => {
        let inRing = false;
        for (let i = 0, j = 3; i < 4; j = i++) {
          const [ax, az, bx, bz] = [ring[i * 2], ring[i * 2 + 1], ring[j * 2], ring[j * 2 + 1]];
          if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inRing = !inRing;
        }
        return inRing;
      };
      for (let i = 0; i < a.roofPositions.length / 3; i++) {
        const p = vec(a.roofPositions, i);
        expect(p.y).toBeLessThanOrEqual(b.top + 1e-9);
        if (p.y < eave - 1e-6) expect(inside(p.x, p.z)).toBe(false);
      }
      // Outline walls end at the eaves; only gable walls rise above them.
      for (let i = 0; i < 16; i++) expect(a.wallPositions[i * 3 + 1]).toBeLessThanOrEqual(eave + 1e-9);
    });
  }

  it('gabled: the ridge lies at the top along the long side, with gable walls up to it', () => {
    const b = house('gabled', 15, 8, 0.4);
    const a = emptyArrays();
    appendBuilding(b, new THREE.Color(), a);
    const ridge: THREE.Vector3[] = [];
    for (let i = 0; i < a.roofPositions.length / 3; i++) if (Math.abs(a.roofPositions[i * 3 + 1] - 110) < 1e-9) ridge.push(vec(a.roofPositions, i));
    const span = ridge.reduce((m, p) => Math.max(m, ...ridge.map((q) => p.distanceTo(q))), 0);
    expect(span).toBeCloseTo(15 + 2 * 0.3, 4);
    const [p, q] = ridge.filter((x) => ridge.some((y) => x.distanceTo(y) > 15));
    const dir = new THREE.Vector3().subVectors(q, p).normalize();
    expect(Math.abs(dir.x * Math.cos(0.4) + dir.z * Math.sin(0.4))).toBeCloseTo(1, 6);
    // Two gable triangles: 6 extra wall vertices, reaching the top.
    expect(a.wallPositions.length / 3).toBe(16 + 6);
    expect(Math.max(...a.wallPositions.filter((_, i) => i % 3 === 1))).toBeCloseTo(110, 9);
  });

  it('hipped: the ridge is shorter than the rectangle', () => {
    const b = house('hipped', 10, 9, 0.4);
    const a = emptyArrays();
    appendBuilding(b, new THREE.Color(), a);
    const ridge: THREE.Vector3[] = [];
    for (let i = 0; i < a.roofPositions.length / 3; i++) if (Math.abs(a.roofPositions[i * 3 + 1] - 110) < 1e-9) ridge.push(vec(a.roofPositions, i));
    const span = ridge.reduce((m, p) => Math.max(m, ...ridge.map((q) => p.distanceTo(q))), 0);
    expect(span).toBeCloseTo(1, 6);
    expect(a.wallPositions.length / 3).toBe(16);
  });
});

describe('facade attributes (add-realistic-buildings 3.1)', () => {
  it('marks the inside corner of an L-shaped outline, whatever its orientation', () => {
    const l = [0, 0, 12, 0, 12, 6, 6, 6, 6, 12, 0, 12];
    expect(concaveCorners(l, false)).toEqual([false, false, false, true, false, false]);
    const reversed = [0, 12, 6, 12, 6, 6, 12, 6, 12, 0, 0, 0];
    expect(concaveCorners(reversed, false)).toEqual([false, false, true, false, false, false]);
    // A rectangular courtyard: all its corners are inside corners.
    expect(concaveCorners([10, 10, 20, 10, 20, 20, 10, 20], true)).toEqual([true, true, true, true]);
    expect(concaveCorners([0, 0, 10, 0, 10, 10, 0, 10], false)).toEqual([false, false, false, false]);
  });

  it('gives each wall vertex its place on the wall, the storey height and the corner flags', () => {
    const b: Building = {
      base: 99,
      top: 115,
      kind: 'residential',
      levels: 5,
      roof: 'flat',
      roofHeight: 0,
      color: 0xffffff,
      rings: [new Float32Array([0, 0, 12, 0, 12, 6, 6, 6, 6, 12, 0, 12])],
    };
    const a = emptyArrays();
    appendBuilding(b, new THREE.Color(), a);
    const nv = a.wallPositions.length / 3;
    expect(a.wallUV.length).toBe(nv * 2);
    expect(a.wallFacade.length).toBe(nv * 4);
    expect(a.wallCorner.length).toBe(nv * 2);
    const f = facadeOf(b);
    expect(f.ground).toBe(100);
    expect(f.wallHeight).toBe(15);
    expect(f.storey).toBe(3);
    expect(Math.floor(f.kindSeed)).toBe(0);
    // First wall (0,0)->(12,0): 12 m long, from 1 m below the ground to 15 m above it.
    expect(a.wallUV.slice(0, 8)).toEqual([0, -1, 12, -1, 12, 15, 0, 15]);
    expect(a.wallFacade.slice(0, 4)).toEqual([3, f.kindSeed, 12, 15]);
    // Wall 2 (12,6)->(6,6) ends at the inside corner; wall 3 (6,6)->(6,12) starts there.
    expect(a.wallCorner.slice(2 * 4 * 2, 2 * 4 * 2 + 2)).toEqual([0, 1]);
    expect(a.wallCorner.slice(3 * 4 * 2, 3 * 4 * 2 + 2)).toEqual([1, 0]);
    expect(a.wallCorner.slice(0, 2)).toEqual([0, 0]);
  });

  it('gives gable walls no window height above the eaves', () => {
    const b: Building = {
      base: 99,
      top: 110,
      kind: 'house',
      levels: 2,
      roof: 'gabled',
      roofHeight: 3,
      color: 0xffffff,
      rings: [new Float32Array([0, 0, 15, 0, 15, 8, 0, 8])],
    };
    const a = emptyArrays();
    appendBuilding(b, new THREE.Color(), a);
    const wallHeight = facadeOf(b).wallHeight;
    expect(wallHeight).toBe(7);
    // The 6 gable vertices after the 16 outline vertices reach 10 m above the ground, above wallHeight.
    const gableTops = a.wallUV.filter((_, i) => i % 2 === 1).slice(16);
    expect(Math.max(...gableTops)).toBeCloseTo(10, 5);
    expect(a.wallFacade.filter((_, i) => i % 4 === 3).every((h) => h === 7)).toBe(true);
  });
});

describe('Linz-Ottensheim buildings', () => {  const dir = 'public/routes/linz-ottensheim';
  const file = (name: string) => {
    const b = readFileSync(`${dir}/${name}`);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  };
  const meta: RouteMeta = JSON.parse(readFileSync(`${dir}/route.json`, 'utf8'));
  // Vegetation is not needed here.
  const route = parseRoute({ ...meta, vegetation: undefined }, {
    path: file('path.bin'),
    terrain: file('terrain.bin'),
    water: file('water.bin'),
    buildings: file('buildings.bin'),
  });

  it('neither floats above nor sinks fully into the terrain (5.2)', () => {
    const { width, height, cellSize, minX, minZ } = meta.terrain;
    const ground = (x: number, z: number) => {
      const fc = (x - minX) / cellSize;
      const fr = (z - minZ) / cellSize;
      const c = Math.min(width - 2, Math.floor(fc));
      const r = Math.min(height - 2, Math.floor(fr));
      const tx = fc - c;
      const tz = fr - r;
      const h = (cc: number, rr: number) => route.heights[rr * width + cc];
      return (h(c, r) * (1 - tx) + h(c + 1, r) * tx) * (1 - tz) + (h(c, r + 1) * (1 - tx) + h(c + 1, r + 1) * tx) * tz;
    };
    expect(route.buildings.length).toBe(meta.buildings!.count);
    // Collected first: one expect per corner takes seconds when the computer is busy.
    const wrong: unknown[] = [];
    for (const b of route.buildings) {
      const outer = b.rings[0];
      for (let i = 0; i < outer.length; i += 2) {
        const g = ground(outer[i], outer[i + 1]);
        if (!(b.base <= g + 0.1 && b.top > g + 2)) wrong.push({ x: outer[i], z: outer[i + 1], base: b.base, top: b.top, ground: g });
      }
    }
    expect(wrong).toEqual([]);
  });
});
