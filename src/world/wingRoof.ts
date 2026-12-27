import earcut from 'earcut';
import type * as THREE from 'three';
import type { Mesher, Ring, Vec3 } from './mesher';

/** Triangles of a roof over a free outline: always split above the first length, never below the second, metres. */
const ROOF_EDGE = [14, 2];
/** How far a roof edge may leave the true roof before it is split, metres. */
const ROOF_BEND = 0.3;

/**
 * Hipped roof over any outline, wings and courtyards included: it rises with the distance from the nearest edge at
 * `slope`, up to `rise`, so ridges form in the middle of each wing.
 */
export function wingRoof(m: Mesher, rings: Ring[], eave: number, rise: number, roof: THREE.Color, slope = 0.9): void {
  const flat: number[] = [];
  const holes: number[] = [];
  rings.forEach((ring, i) => {
    if (i > 0) holes.push(flat.length / 2);
    for (const [x, z] of ring) flat.push(x, z);
  });
  const edges = rings.flatMap((ring) => ring.map((a, i) => [a, ring[(i + 1) % ring.length]] as const));
  const distance = (x: number, z: number): number => {
    let best = Infinity;
    for (const [[ax, az], [bx, bz]] of edges) {
      const [dx, dz] = [bx - ax, bz - az];
      const s = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - ax - s * dx, z - az - s * dz));
    }
    return best;
  };
  const lift = ([x, z]: [number, number]): Vec3 => [x, eave + Math.min(rise, distance(x, z) * slope), z];
  const points = Array.from({ length: flat.length / 2 }, (_, i): [number, number] => [flat[i * 2], flat[i * 2 + 1]]);
  const length = (a: number, b: number): number => Math.hypot(points[a][0] - points[b][0], points[a][1] - points[b][1]);
  const key = (a: number, b: number): string => (a < b ? `${a},${b}` : `${b},${a}`);
  /** Whether an edge is too long, or its roof line bends over a ridge or valley. */
  const bends = (a: number, b: number): boolean => {
    const l = length(a, b);
    if (l > ROOF_EDGE[0] || l < ROOF_EDGE[1]) return l > ROOF_EDGE[0];
    const [p, q] = [points[a], points[b]];
    const [y0, y1] = [lift(p)[1], lift(q)[1]];
    return [0.25, 0.5, 0.75].some((t) => Math.abs(lift([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])[1] - y0 - (y1 - y0) * t) > ROOF_BEND);
  };
  /** Where to split an edge: at the ridge, valley or upper rim it crosses, so that these lines come out straight. */
  const crease = (a: number, b: number): number => {
    const [p, q] = [points[a], points[b]];
    const height = (t: number) => lift([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])[1];
    const [y0, y1] = [height(0), height(1)];
    const off = (t: number) => Math.abs(height(t) - y0 - (y1 - y0) * t);
    let best = 0.5;
    for (let i = 1; i < 20; i++) if (off(i / 20) > off(best) + 1e-6) best = i / 20;
    for (let step = 0.025; step > 0.001; step /= 2) for (const t of [best - step, best + step]) if (off(t) > off(best)) best = t;
    return off(best) < 0.05 ? 0.5 : Math.min(0.85, Math.max(0.15, best));
  };
  // Longest-edge refinement (Rivara): a triangle is always halved over its longest edge first. That ends, keeps the
  // triangles from getting thin, and both sides of an edge get the same middle point, so no gaps open.
  let tris: [number, number, number][] = [];
  const cut = earcut(flat, holes, 2);
  for (let i = 0; i < cut.length; i += 3) tris.push([cut[i], cut[i + 1], cut[i + 2]]);
  const known = new Map<string, boolean>();
  for (;;) {
    // Every triangle starts at its longest edge.
    tris = tris.map(([a, b, c]) => {
      const [ab, bc, ca] = [length(a, b), length(b, c), length(c, a)];
      return ab >= bc && ab >= ca ? [a, b, c] : bc >= ca ? [b, c, a] : [c, a, b];
    });
    const middle = new Map<string, number>();
    const halve = (a: number, b: number): void => {
      middle.set(key(a, b), points.length);
      const t = crease(Math.min(a, b), Math.max(a, b));
      points.push([points[Math.min(a, b)][0] * (1 - t) + points[Math.max(a, b)][0] * t, points[Math.min(a, b)][1] * (1 - t) + points[Math.max(a, b)][1] * t]);
    };
    for (const [a, b, c] of tris) {
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        const k = key(p, q);
        if (!known.has(k)) known.set(k, bends(p, q));
        if (known.get(k) && !middle.has(k)) halve(p, q);
      }
    }
    if (middle.size === 0) break;
    for (let before = -1; before !== middle.size; ) {
      before = middle.size;
      for (const [a, b, c] of tris) if (!middle.has(key(a, b)) && (middle.has(key(b, c)) || middle.has(key(c, a)))) halve(a, b);
    }
    tris = tris.flatMap(([a, b, c]): [number, number, number][] => {
      const m0 = middle.get(key(a, b));
      if (m0 === undefined) return [[a, b, c]];
      const [m1, m2] = [middle.get(key(b, c)), middle.get(key(c, a))];
      return [
        ...(m1 === undefined ? [[m0, b, c]] : [[m0, b, m1], [m0, m1, c]]),
        ...(m2 === undefined ? [[m0, c, a]] : [[m0, c, m2], [m0, m2, a]]),
      ] as [number, number, number][];
    });
  }
  for (const [a, b, c] of tris) m.face([lift(points[a]), lift(points[b]), lift(points[c])], [0, 1, 0], roof);
}
