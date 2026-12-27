import * as THREE from 'three';
import type { Mesher, Vec3 } from './mesher';
import { hullAt, hullNormal, type Hull } from './shipModels';

// Shapes shared by the museum ships (museumShips.ts): bodies drawn through a row of rings, tubes, and hulls whose
// colours change at a height above the water instead of at a share of the side.

/** A body through rings of the same number of points, closed at both ends; round if `smooth`, without its lower side if `open`. Each ring is convex. */
export function appendLoft(m: Mesher, rings: Vec3[][], color: THREE.Color, smooth = true, open = false): void {
  const n = rings[0].length;
  const middles = rings.map((r) => r.reduce((a, p) => a.map((v, k) => v + p[k] / n) as Vec3, [0, 0, 0] as Vec3));
  const v = (p: Vec3) => new THREE.Vector3(...p);
  const normal = (i: number, k: number): Vec3 => {
    const along = v(rings[Math.min(i + 1, rings.length - 1)][k]).sub(v(rings[Math.max(i - 1, 0)][k]));
    const around = v(rings[i][open ? Math.min(k + 1, n - 1) : (k + 1) % n]).sub(v(rings[i][open ? Math.max(k - 1, 0) : (k + n - 1) % n]));
    const out = around.cross(along).normalize();
    if (out.dot(v(rings[i][k]).sub(v(middles[i]))) < 0) out.negate();
    return [out.x, out.y, out.z];
  };
  const normals = rings.map((r, i) => r.map((_, k) => normal(i, k)));
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < (open ? n - 1 : n); k++) {
    const j = (k + 1) % n;
    const facing = normals[i][k].map((c, q) => c + normals[i][j][q] + normals[i + 1][k][q] + normals[i + 1][j][q]) as Vec3;
    // Two triangles, as the four points need not lie in one plane.
    const [a, b, c, d] = [rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]];
    const [na, nb, nc, nd] = [normals[i][k], normals[i][j], normals[i + 1][j], normals[i + 1][k]];
    m.face([a, b, c], facing, color, smooth ? [na, nb, nc] : undefined);
    m.face([a, c, d], facing, color, smooth ? [na, nc, nd] : undefined);
  }
  const last = rings.length - 1;
  const axis = (a: Vec3, b: Vec3) => a.map((c, k) => c - b[k]) as Vec3;
  m.face(rings[0], axis(middles[0], middles[1]), color);
  m.face(rings[last], axis(middles[last], middles[last - 1]), color);
}

/** A round spar, barrel or pipe from a to b, `ra` and `rb` thick in radius. */
export function appendTube(m: Mesher, a: Vec3, b: Vec3, ra: number, rb: number, color: THREE.Color, sides = 8): void {
  const d = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).normalize();
  const s = new THREE.Vector3().crossVectors(d, Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
  const t = new THREE.Vector3().crossVectors(d, s);
  const ring = (p: Vec3, r: number): Vec3[] =>
    Array.from({ length: sides }, (_, i) => {
      const [c, q] = [Math.cos((i / sides) * 2 * Math.PI) * r, Math.sin((i / sides) * 2 * Math.PI) * r];
      return [p[0] + s.x * c + t.x * q, p[1] + s.y * c + t.y * q, p[2] + s.z * c + t.z * q];
    });
  appendLoft(m, [ring(a, ra), ring(b, rb)], color);
}

/** A ball, for example over a radar dish. */
export function appendBall(m: Mesher, x: number, y: number, z: number, r: number, color: THREE.Color): void {
  m.lathe(x, z, y, Array.from({ length: 11 }, (_, i): [number, number] => {
    const a = (i / 10 - 0.5) * Math.PI;
    return [Math.sin(a) * r, i === 0 || i === 10 ? 0 : Math.cos(a) * r];
  }), 18, color, 0, true);
}

/** Height above the water at a place along the ship, 0 at the stern to 1 at the bow. */
export type Level = (t: number) => number;

/** Sides, flat stern and stem of a hull in bands: each reaches up to its level, the first one starts below the water. */
export function appendSides(m: Mesher, hull: Hull, bands: Array<[Level, THREE.Color]>, stations: readonly number[]): void {
  const share = (t: number, y: number) => (y + 0.6) / (hull.deck(t) + 0.6);
  let low: Level = () => -0.6;
  for (const [high, color] of bands) {
    for (const s of [-1, 1]) for (let i = 0; i + 1 < stations.length; i++) {
      const [t0, t1] = [stations[i], stations[i + 1]];
      const corners: Array<[number, number]> = [[t0, low(t0)], [t1, low(t1)], [t1, high(t1)], [t0, high(t0)]];
      const normals = corners.map(([t, y]) => hullNormal(hull, s, t, share(t, y)));
      const pts = corners.map(([t, y]) => hullAt(hull, s, t, y));
      m.face([pts[0], pts[1], pts[2]], normals[0], color, [normals[0], normals[1], normals[2]]);
      m.face([pts[0], pts[2], pts[3]], normals[0], color, [normals[0], normals[2], normals[3]]);
    }
    for (const [t, d] of [[0, -1], [1, 1]]) {
      m.face([hullAt(hull, -1, t, low(t)), hullAt(hull, 1, t, low(t)), hullAt(hull, 1, t, high(t)), hullAt(hull, -1, t, high(t))], [0, 0, d], color);
    }
    low = high;
  }
}

/** A flag in fields of 3 by 3 from its staff at `z` towards the stern, hanging a little: the cross `cross` or none on `field`, the corner at the staff blue. */
export function appendEnsign(m: Mesher, y: number, z: number, long: number, field: THREE.Color, corner: THREE.Color, cross: THREE.Color): void {
  const high = long * 0.55;
  // The corner holds an upright cross of its own; its four fields, the cross, and the rest of the flag.
  const us = [0, 0.2, 0.3, 0.5, 1];
  const vs = [1, 0.8, 0.7, 0.5, 0];
  const at = (u: number, v: number): Vec3 => [0, y + v * high - u * long * 0.12, z - u * long];
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) {
    const color = i === 3 || k === 3 ? field : i === 1 || k === 1 ? cross : corner;
    m.face([at(us[i], vs[k]), at(us[i + 1], vs[k]), at(us[i + 1], vs[k + 1]), at(us[i], vs[k + 1])], [s, 0, 0], color);
  }
}
