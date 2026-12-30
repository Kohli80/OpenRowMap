import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { routeFromDisk } from '../tools/check-models/catalogue';
import { FJORD_TYPES, SHIP_TYPES, buildShips } from '../src/world/traffic';

const route = routeFromDisk('geirangerfjord');
const moored = route.meta.moored!;
const sizeOf = (kind: string): { length: number; beam: number } =>
  kind === 'explorer' ? { length: 262, beam: 32 } : kind in SHIP_TYPES ? SHIP_TYPES[kind as 'motorboat'] : FJORD_TYPES[kind as 'liner'];

/** Points along the outline of a ship on the map; the bow is pointed. */
const outline = (s: (typeof moored)[number]) => {
  const { length, beam } = sizeOf(s.kind);
  const a = (s.bearing * Math.PI) / 180;
  const [dx, dz] = [Math.sin(a), -Math.cos(a)];
  const out: Array<[number, number]> = [];
  for (let t = -0.5; t <= 0.5; t += 0.05) for (const v of [-0.5, 0, 0.5]) {
    const w = v * beam * Math.min(1, (0.5 - t) / 0.2);
    out.push([s.x + dx * length * t - dz * w, s.z + dz * length * t + dx * w]);
  }
  return out;
};

describe('ships at anchor and at the pier in Geiranger', () => {
  const { group } = buildShips(route, () => 0);
  group.updateMatrixWorld(true);
  const drawn = group.children.filter((o) => o.visible).map((o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld));

  it('lie where the route has them, also the second and third of a kind', () => {
    expect(drawn).toHaveLength(moored.length);
    moored.forEach((s, i) => {
      expect(drawn[i].x).toBeCloseTo(s.x, 3);
      expect(drawn[i].z).toBeCloseTo(s.z, 3);
    });
    const bow = (i: number) => new THREE.Vector3(0, 0, 1).transformDirection(group.children.filter((o) => o.visible)[i].matrixWorld);
    moored.forEach((s, i) => expect(bow(i).x).toBeCloseTo(Math.sin((s.bearing * Math.PI) / 180), 3));
  });

  it('do not touch each other', () => {
    for (let i = 0; i < moored.length; i++) for (let j = i + 1; j < moored.length; j++) {
      const near = Math.min(...outline(moored[i]).flatMap(([x, z]) => outline(moored[j]).map(([u, v]) => Math.hypot(x - u, z - v))));
      expect(near, `${moored[i].kind} ${i} and ${moored[j].kind} ${j}`).toBeGreaterThan(1.5);
    }
  });

  it('keep clear of the houses on the shore', () => {
    const rings = [...route.parts, ...route.buildings].map((b) => b.rings[0]);
    for (const [i, s] of moored.entries()) for (const [x, z] of outline(s)) for (const r of rings) {
      if (Math.hypot(r[0] - x, r[1] - z) > 80) continue;
      for (let k = 0; k < r.length; k += 2) {
        const [ax, az, bx, bz] = [r[k], r[k + 1], r[(k + 2) % r.length], r[(k + 3) % r.length]];
        const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1)));
        expect(Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)), `${s.kind} ${i}`).toBeGreaterThan(1.5);
      }
    }
  });

  it('lie on the water', () => {
    const { positions, indices } = route.water;
    const wet = (x: number, z: number) => {
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
        const side = (p: number, q: number) => (positions[q] - positions[p]) * (z - positions[p + 2]) - (positions[q + 2] - positions[p + 2]) * (x - positions[p]);
        const [s, t, u] = [side(a, b), side(b, c), side(c, a)];
        if ((s >= 0 && t >= 0 && u >= 0) || (s <= 0 && t <= 0 && u <= 0)) return true;
      }
      return false;
    };
    const t = route.meta.terrain;
    const level = route.path.poseAt(route.path.length).y;
    for (const [i, s] of moored.entries()) for (const [x, z] of outline(s)) {
      expect(wet(x, z), `${s.kind} ${i} at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBe(true);
      const ground = route.heights[Math.round((z - t.minZ) / t.cellSize) * t.width + Math.round((x - t.minX) / t.cellSize)];
      expect(ground, `ground under ${s.kind} ${i}`).toBeLessThan(level + 0.3);
    }
  });
});
