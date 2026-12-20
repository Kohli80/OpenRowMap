import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parseRoute } from '../src/route/route';
import { decodeBuildings, encodeBuildings, type Building, type RouteMeta } from '../src/route/routeFormat';
import { appendBuilding, emptyArrays } from '../src/world/buildings';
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

describe('Linz-Ottensheim buildings', () => {
  const dir = 'public/routes/linz-ottensheim';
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
    for (const b of route.buildings) {
      const outer = b.rings[0];
      for (let i = 0; i < outer.length; i += 2) {
        const g = ground(outer[i], outer[i + 1]);
        expect(b.base).toBeLessThanOrEqual(g + 0.1);
        expect(b.top).toBeGreaterThan(g + 2);
      }
    }
  });
});
