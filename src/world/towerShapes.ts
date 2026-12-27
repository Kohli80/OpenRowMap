import * as THREE from 'three';
import type { Mesher, Ring, Vec3 } from './mesher';

// Shapes shared by the towers of Sydney (barangaroo.ts, skyline.ts), all of them along an outline seen from above.

/** Direction out of the ring at each corner, long enough to move both edges by one metre. */
function outwards(ring: Ring): Ring {
  const area = ring.reduce((a, [x, z], i) => a + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * z, 0);
  const s = Math.sign(area);
  const edge = (i: number): [number, number] => {
    const [a, b] = [ring[(i + ring.length) % ring.length], ring[(i + 1) % ring.length]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(s * (b[1] - a[1])) / l, (-s * (b[0] - a[0])) / l];
  };
  return ring.map((_, i) => {
    const [a, b] = [edge(i - 1), edge(i)];
    const k = Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]);
    return [(a[0] + b[0]) / k, (a[1] + b[1]) / k];
  });
}
export const grown = (ring: Ring, by: number): Ring => {
  const out = outwards(ring);
  return ring.map(([x, z], i) => [x + out[i][0] * by, z + out[i][1] * by]);
};

/** Glass between rings of the same number of corners, one above the other; bends of less than some 30 degrees look round. */
export function skin(m: Mesher, levels: Array<{ ring: Ring; y: (i: number) => number }>, color: THREE.Color): void {
  const n = levels[0].ring.length;
  const at = (l: number, i: number): Vec3 => [levels[l].ring[i % n][0], levels[l].y(i % n), levels[l].ring[i % n][1]];
  const out = levels.map((l) => outwards(l.ring));
  const run = [0];
  for (let i = 0; i < n; i++) run.push(run[i] + Math.hypot(at(0, i + 1)[0] - at(0, i)[0], at(0, i + 1)[2] - at(0, i)[2]));
  const flat = (l: number, i: number): Vec3 => {
    const [a, b] = [at(l, i), at(l, i + 1)];
    const k = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const v: Vec3 = [(b[2] - a[2]) / k, 0, -(b[0] - a[0]) / k];
    return v[0] * out[l][i % n][0] + v[2] * out[l][i % n][1] < 0 ? [-v[0], 0, -v[2]] : v;
  };
  for (let l = 0; l + 1 < levels.length; l++) for (let i = 0; i < n; i++) {
    const [here, before, after] = [flat(l, i), flat(l, i + n - 1), flat(l, i + 1)];
    const soft = (other: Vec3): Vec3 => {
      if (here[0] * other[0] + here[2] * other[2] < 0.86) return here;
      const v = [here[0] + other[0], here[2] + other[2]];
      const k = Math.hypot(v[0], v[1]);
      return [v[0] / k, 0, v[1] / k];
    };
    const [na, nb] = [soft(before), soft(after)];
    const [a, b, c, d] = [at(l, i), at(l, i + 1), at(l + 1, i + 1), at(l + 1, i)];
    const g = (p: Vec3, k: number): [number, number] => [run[k], p[1]];
    m.face([a, b, c], here, color, [na, nb, nb], [g(a, i), g(b, i + 1), g(c, i + 1)]);
    m.face([a, c, d], here, color, [na, nb, na], [g(a, i), g(c, i + 1), g(d, i)]);
  }
}

/** A closed band around a ring, `out` metres in front of it. */
export function band(m: Mesher, ring: Ring, y0: number, y1: number, out: number, color: THREE.Color): void {
  const outer = grown(ring, out);
  const inner = grown(ring, -0.3);
  m.walls([outer], y0, y1, color);
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    for (const [y, d] of [[y0, -1], [y1, 1]]) m.face([[inner[i][0], y, inner[i][1]], [inner[j][0], y, inner[j][1]], [outer[j][0], y, outer[j][1]], [outer[i][0], y, outer[i][1]]], [0, d, 0], color);
  }
}

/** Places every `step` metres along a ring, with the direction out of the wall; without `closed` not from its last corner back to the first. */
export function along(ring: Ring, step: number, closed = true): Array<{ x: number; z: number; outX: number; outZ: number }> {
  const out = outwards(ring);
  const places = [];
  let left = step / 2;
  for (let i = 0; i < ring.length - (closed ? 0 : 1); i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) continue;
    let [nx, nz] = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    if (nx * out[i][0] + nz * out[i][1] < 0) [nx, nz] = [-nx, -nz];
    for (; left < l; left += step) places.push({ x: a[0] + ((b[0] - a[0]) * left) / l, z: a[1] + ((b[1] - a[1]) * left) / l, outX: nx, outZ: nz });
    left -= l;
  }
  return places;
}
