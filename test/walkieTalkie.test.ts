import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeParts, type RouteMeta } from '../src/route/routeFormat';
import { Mesher } from '../src/world/mesher';
import { buildParts } from '../src/world/parts';
import { SHADE_LAYER, castShade } from '../src/world/shade';
import { WALKIE_TALKIE, appendShaft, appendWalkieTalkie, isWalkieTalkie } from '../src/world/walkieTalkie';

const dir = 'public/routes/london-thames';
const meta: RouteMeta = JSON.parse(readFileSync(`${dir}/route.json`, 'utf8'));
const b = readFileSync(`${dir}/parts.bin`);
const parts = decodeParts(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), meta.parts!.count);
const mapped = parts.filter(isWalkieTalkie);

/** Points of a mesh: across (east), along (north), height. */
const points = (m: Mesher) =>
  Array.from({ length: m.vertexCount }, (_, i) => {
    const [x, y, z] = m.positions.slice(i * 3, i * 3 + 3);
    const [dx, dz] = [x - WALKIE_TALKIE.x, z - WALKIE_TALKIE.z];
    return { east: -dx * WALKIE_TALKIE.northZ + dz * WALKIE_TALKIE.northX, north: dx * WALKIE_TALKIE.northX + dz * WALKIE_TALKIE.northZ, y };
  });

describe('20 Fenchurch Street, the Walkie-Talkie', () => {
  const [glass, plain] = [new Mesher(), new Mesher()];
  appendWalkieTalkie(glass, plain);
  const width = (from: number, to: number) => {
    const across = points(glass).filter((p) => p.y >= from && p.y <= to).map((p) => p.east);
    return Math.max(...across) - Math.min(...across);
  };

  it('replaces all parts of the tower on the map and nothing around it', () => {
    expect(mapped.length).toBeGreaterThan(200);
    // The columns at the corners, which stood free, and the topmost slices.
    expect(mapped.filter((p) => p.bottom < 11 && p.top > 170)).toHaveLength(4);
    const left = parts.filter((p) => !isWalkieTalkie(p) && p.top > 45 && Math.hypot(p.rings[0][0] - WALKIE_TALKIE.x, p.rings[0][1] - WALKIE_TALKIE.z) < 40);
    expect(left).toEqual([]);
  });

  it('has the measures of the map: broader at the head than at the foot', () => {
    const top = Math.max(...mapped.map((p) => p.top));
    expect(Math.abs(Math.max(...points(glass).map((p) => p.y)) - top)).toBeLessThan(1);
    expect(Math.min(...points(glass).map((p) => p.y))).toBeCloseTo(10.5, 5);
    expect(width(115, 130)).toBeGreaterThan(width(10, 20) + 10);
    for (const p of [...points(glass), ...points(plain)]) {
      expect(Math.abs(p.east)).toBeLessThan(31);
      expect(Math.abs(p.north)).toBeLessThan(39);
    }
  });

  it('has sound faces and does not cost much', () => {
    for (const m of [glass, plain]) {
      for (const n of [...m.positions, ...m.normals]) expect(Number.isFinite(n)).toBe(true);
      for (let i = 0; i < m.normals.length; i += 3) expect(Math.hypot(m.normals[i], m.normals[i + 1], m.normals[i + 2])).toBeCloseTo(1, 4);
    }
    expect((glass.indices.length + plain.indices.length) / 3).toBeLessThan(12_000);
  });

  it('is shaded by a shaft within its foot, not by its own head', () => {
    const shaft = new Mesher();
    appendShaft(shaft);
    for (const p of points(shaft)) expect(Math.abs(p.east)).toBeLessThan(width(10, 11) / 2);

    const steps = buildParts({ parts: mapped });
    let step = steps.next();
    while (!step.done) step = steps.next();
    const { group } = step.value;
    castShade(group);
    const seen = new THREE.Layers();
    const shade = new THREE.Layers();
    shade.set(SHADE_LAYER);
    expect(group.children.filter((o) => o.layers.test(shade))).toHaveLength(1);
    expect(group.children.filter((o) => o.layers.test(shade) && o.layers.test(seen))).toHaveLength(0);
    expect(group.children.filter((o) => o.layers.test(seen))).toHaveLength(2);
  });
});
