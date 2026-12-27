import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RoutePath, type LoadedRoute } from '../src/route/route';
import type { Crossing, RouteMeta } from '../src/route/routeFormat';
import { buildCrossings } from '../src/world/crossings';
import { HARBOUR_KINDS, SHIP_KINDS, bridgeDistances, laneAt, ownSpans, routeShips, shipModel } from '../src/world/traffic';

// Ships and bridges as drawn must not touch (raise-bridges).

const load = (id: string) => {
  const dir = `public/routes/${id}`;
  const meta: RouteMeta = JSON.parse(readFileSync(`${dir}/route.json`, 'utf8'));
  const crossings: Crossing[] = JSON.parse(readFileSync(`${dir}/crossings.json`, 'utf8'));
  const p = readFileSync(`${dir}/path.bin`);
  const path = new RoutePath(new Float32Array(p.buffer.slice(p.byteOffset, p.byteOffset + p.byteLength)));
  const t = readFileSync(`${dir}/terrain.bin`);
  const cells = new Uint16Array(t.buffer.slice(t.byteOffset, t.byteOffset + t.byteLength));
  const g = meta.terrain;
  const ground = (x: number, z: number) => {
    const c = Math.min(g.width - 1, Math.max(0, Math.round((x - g.minX) / g.cellSize)));
    const r = Math.min(g.height - 1, Math.max(0, Math.round((z - g.minZ) / g.cellSize)));
    return cells[r * g.width + c] * g.heightScale + g.heightOffset;
  };
  return { meta, crossings, path, ground };
};

describe.each(['linz-ottensheim', 'london-thames', 'sydney-harbour'])('ships under the bridges of %s', (id) => {
  const { meta, crossings, path, ground } = load(id);
  const route = { meta, crossings, path } as unknown as LoadedRoute;
  const bridges = bridgeDistances(route).filter((b) => b < path.length - (meta.shipMargin ?? 0));
  const types = routeShips(meta.ships);
  const spans = ownSpans(route, bridges);
  // Points on all faces of the bridges, 0.8 m apart, in a grid of 20 m cells.
  const cells = new Map<string, number[]>();
  const near = new Set<string>();
  const key = (x: number, z: number) => `${Math.floor(x / 20)}_${Math.floor(z / 20)}`;
  for (const b of bridges) for (let d = b - 40; d <= b + 40; d += 10) {
    const p = path.poseAt(d);
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) near.add(key(p.x + i * 20, p.z + j * 20));
  }
  buildCrossings(route, ground).traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const pos = o.geometry.getAttribute('position');
    const index = o.geometry.index;
    const n = index ? index.count : pos.count;
    const v = [0, 1, 2].map(() => new THREE.Vector3());
    for (let i = 0; i < n; i += 3) {
      v.forEach((p, k) => p.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k));
      const [a, b, c] = v;
      // Most faces are far from the ships.
      const [i0, i1] = [Math.min(a.x, b.x, c.x), Math.max(a.x, b.x, c.x)].map((x) => Math.floor(x / 20));
      const [j0, j1] = [Math.min(a.z, b.z, c.z), Math.max(a.z, b.z, c.z)].map((z) => Math.floor(z / 20));
      let use = false;
      for (let x = i0; x <= i1 && !use; x++) for (let z = j0; z <= j1 && !use; z++) use = near.has(`${x}_${z}`);
      if (!use) continue;
      const na = Math.max(1, Math.ceil(a.distanceTo(b) / 0.8));
      const nb = Math.max(1, Math.ceil(a.distanceTo(c) / 0.8));
      for (let s = 0; s <= na; s++) for (let t = 0; t <= nb; t++) {
        const [f, g] = [s / na, t / nb];
        if (f + g > 1.0001) continue;
        const x = a.x + (b.x - a.x) * f + (c.x - a.x) * g;
        const z = a.z + (b.z - a.z) * f + (c.z - a.z) * g;
        const k = key(x, z);
        if (!near.has(k)) continue;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k)!.push(x, a.y + (b.y - a.y) * f + (c.y - a.y) * g, z);
      }
    }
  });

  it('knows the bridges', () => expect(bridges.length).toBeGreaterThan(id === 'sydney-harbour' ? 0 : 5));

  it.each([...SHIP_KINDS, ...HARBOUR_KINDS, 'catamaran' as const].filter((k) => types[k]))('%s passes without touching', { timeout: 60_000 }, (kind) => {
    // Greatest height of the ship at each half metre from its middle outwards.
    const { positions } = shipModel(kind, types[kind]!.low);
    const profile = new Float32Array(20);
    for (let i = 0; i < positions.length; i += 3) for (let k = 0; k <= Math.min(19, Math.floor(Math.abs(positions[i]) * 2)); k++) profile[k] = Math.max(profile[k], positions[i + 1]);
    let least = Infinity;
    const hits: string[] = [];
    const at = new Set(bridges.flatMap((b) => Array.from({ length: 41 }, (_, i) => Math.round(b / 2 + i - 20) * 2)));
    for (const d of at) {
      const p = path.poseAt(d);
      const o = laneAt(kind, d, bridges, types, spans);
      const [x, z] = [p.x - p.dirZ * o, p.z + p.dirX * o];
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const list = cells.get(key(x + i * 20, z + j * 20)) ?? [];
        for (let k = 0; k < list.length; k += 3) {
          const [dx, dz] = [list[k] - x, list[k + 2] - z];
          if (Math.abs(dx * p.dirX + dz * p.dirZ) > 1) continue;
          const across = Math.abs(-dx * p.dirZ + dz * p.dirX);
          const top = profile[Math.floor(across * 2)];
          const y = list[k + 1] - p.y;
          if (!top || y < 0) continue;
          least = Math.min(least, y - top);
          if (y < top + 0.3) hits.push(`${d} m: ${y.toFixed(1)} at ${across.toFixed(1)}`);
        }
      }
    }
    console.log(id, kind, 'tallest', profile[0].toFixed(1), 'least room above', least.toFixed(2));
    expect([...new Set(hits)].slice(0, 12)).toEqual([]);
  });
});

describe('piers of the VOEST-Brücke (fix-voest-piers)', () => {
  const { crossings, path, ground } = load('linz-ottensheim');
  const own = crossings.filter((c) => c.piers);
  const piers = own.flatMap((c) => c.piers!.map(([x, z, top, width]) => ({ name: c.name, x, z, top, width, river: ground(x, z) < c.waterLevel })));

  it('has one river pier for the main bridge and two for each bypass', () => {
    const river = piers.filter((p) => p.river);
    expect(river.filter((p) => p.name === 'VOEST-Brücke')).toHaveLength(1);
    expect(river).toHaveLength(5);
  });

  it('carries the pylon on that pier, 215 m from the right bank and 132 m beyond the bypass pylons', () => {
    const main = own.find((c) => c.name === 'VOEST-Brücke')!.params!;
    const pier = piers.find((p) => p.river && p.name === 'VOEST-Brücke')!;
    expect(Math.hypot(pier.x - main.mastX, pier.z - main.mastZ)).toBeLessThan(1);
    const bypass = own.filter((c) => c.name?.startsWith('Bypass')).map((c) => c.params!);
    expect(new Set(bypass.map((p) => p.mastX)).size).toBe(2);
    for (const p of bypass) expect((main.mastX - p.mastX) * p.dirX + (main.mastZ - p.mastZ) * p.dirZ).toBeCloseTo(132.5, 0);
  });

  it('keeps the rowing path clear', () => {
    for (const p of piers) for (let d = 0; d < 700; d += 5) {
      const at = path.poseAt(d);
      expect(Math.hypot(at.x - p.x, at.z - p.z)).toBeGreaterThan(p.width / 2 + 15);
    }
  });

  it('leads no road from a bank back over the river', () => {
    for (const c of crossings) for (const [lead, end] of [[c.before, 0], [c.after, c.points.length - 1]] as const) {
      if (!lead || ground(c.points[end][0], c.points[end][1]) < c.waterLevel - 0.5) continue;
      expect(lead.filter(([x, z]) => ground(x, z) < c.waterLevel - 1.5)).toEqual([]);
    }
  });
});
