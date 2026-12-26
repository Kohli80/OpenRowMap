import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildFlag, flagCloth, staffAt } from '../src/world/shipFlag';
import { STERN_FLAG } from '../src/world/shipModels';
import { SHIP_TYPES, shipModel } from '../src/world/traffic';

const staff = STERN_FLAG.cruiser(SHIP_TYPES.cruiser.length);
const times = Array.from({ length: 200 }, (_, i) => i * 0.37);
const distance = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('flag at the stern (repair-excursion-ship)', () => {
  it('stays tied to its staff', () => {
    const [foot, top] = [staffAt(staff, 0), staffAt(staff, 1)];
    for (const t of times) for (const p of flagCloth(staff, t)[0]) expect(distance(foot, p) + distance(p, top)).toBeCloseTo(distance(foot, top), 6);
  });

  it('waves without stretching, and streams aft', () => {
    const ends: number[] = [];
    for (const t of times) {
      const cloth = flagCloth(staff, t);
      for (const row of [0, 3, 6]) {
        const length = cloth.slice(1).reduce((sum, strip, i) => sum + distance(strip[row], cloth[i][row]), 0);
        expect(length).toBeCloseTo(1.4 * staff.size, 6);
        expect(cloth.at(-1)![row][2]).toBeLessThan(cloth[0][row][2] - 0.6);
      }
      ends.push(cloth.at(-1)![3][0]);
    }
    expect(Math.max(...ends)).toBeGreaterThan(0.1);
    expect(Math.min(...ends)).toBeLessThan(-0.1);
  });

  it('moves smoothly', () => {
    for (const t of times) {
      const [a, b] = [flagCloth(staff, t), flagCloth(staff, t + 1 / 60)];
      a.forEach((strip, i) => strip.forEach((p, r) => expect(distance(p, b[i][r])).toBeLessThan(0.15)));
    }
  });

  it('has two sides that face away from each other, inside its bounds', () => {
    const { mesh, update } = buildFlag(staff, new THREE.MeshPhongMaterial());
    const { position, normal } = mesh.geometry.attributes;
    const index = mesh.geometry.index!;
    const v = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => new THREE.Vector3().fromBufferAttribute(a, i);
    for (const t of [0, 1.3, 7.9]) {
      update(t);
      for (let i = 0; i < index.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => v(position, index.getX(i + k)));
        expect(b.sub(a).cross(c.sub(a)).dot(v(normal, index.getX(i)))).toBeGreaterThan(0);
      }
      for (let i = 0; i < position.count; i++) expect(mesh.geometry.boundingSphere!.containsPoint(v(position, i))).toBe(true);
    }
  });
});

describe('excursion ship (repair-excursion-ship)', () => {
  const { positions } = shipModel('cruiser');
  const points = Array.from({ length: positions.length / 3 }, (_, i) => positions.slice(i * 3, i * 3 + 3));
  const heights = (x: number, z: number, r: number) => points.filter((p) => Math.hypot(p[0] - x, p[2] - z) < r).map((p) => p[1]);

  it('ties the pennants to a staff that stands on the foredeck', () => {
    const ys = heights(0, SHIP_TYPES.cruiser.length / 2 - 0.6, 0.06);
    expect(Math.min(...ys)).toBeLessThan(2.15);
    expect(Math.max(...ys)).toBeGreaterThan(3.9);
  });

  it('stands the flagstaff in the deck', () => {
    expect(staff.y).toBeLessThan(1.25);
    expect(Math.min(...heights(0, staff.z, 0.06))).toBeLessThan(1.25);
  });
});
