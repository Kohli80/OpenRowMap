import * as THREE from 'three';
import type { BuildingPart } from '../route/routeFormat';
import type { Mesher, Vec3 } from './mesher';

// 20 Fenchurch Street, the Walkie-Talkie: OpenStreetMap maps it as a pile of some 200 glass slices, with columns at
// the corners that stand free where the tower is narrower than at its head. This model takes its measures from there:
// the tower widens upwards and leans to the river, its south and north faces are hollow and shaded by level blades,
// and silver fins run up the west side, over the vaulted roof of the Sky Garden and down the east side.

/** Middle of the tower and its direction from the river to the north. */
export const WALKIE_TALKIE = { x: 1140.65, z: -754.15, northX: 0.168, northZ: -0.9858, base: 10.5 };
/** Wall colours of its parts on the map: sides, middle and corner columns. */
const MAPPED_COLOURS = new Set([0xc4c7c4, 0x6e786e, 0x86a0b0]);
const REACH = 46;

/** Whether a building part belongs to the tower and is replaced by the model. */
export function isWalkieTalkie(p: BuildingPart): boolean {
  if (p.surface !== 'glass' || !MAPPED_COLOURS.has(p.wallColor)) return false;
  const ring = p.rings[0];
  for (let i = 0; i < ring.length; i += 2) if (Math.hypot(ring[i] - WALKIE_TALKIE.x, ring[i + 1] - WALKIE_TALKIE.z) > REACH) return false;
  return true;
}

/** By height: width, and how far the south and the north face stand from the middle. */
const SHAPE: Array<[y: number, width: number, south: number, north: number]> = [
  [10.5, 40.2, 22.4, 22],
  [43, 43.8, 23.4, 23.4],
  [81, 49.7, 25.9, 25.9],
  [100, 51.8, 28.4, 27.2],
  [120, 52.8, 31.2, 28.1],
  [135, 51.9, 33.9, 29.1],
  [143, 50.6, 35.6, 29.6],
  [156, 47.4, 37, 30.6],
  [172, 41, 37.4, 32],
];
/** How far the west and east sides swell, and how far the south and north faces are hollowed. */
const SWELL = 2.8;
const HOLLOW = 1.3;
/** Height of the roof's edge at the south and how much higher it is at the north. */
const EDGE = 148;
const EDGE_RISE = 20.3;
/** One blade to a storey; finer ones would flicker when seen from the river. */
const BLADE_EVERY = 4;
const FINS = 25;
const GLASS = new THREE.Color(0x86a0b0);
const FIN = new THREE.Color(0xcbd1d2);
const BLADE = new THREE.Color(0xa7b3b9);

function shapeAt(y: number): [width: number, south: number, north: number] {
  const above = SHAPE.findIndex((s) => s[0] > y);
  const at = above < 0 ? SHAPE.length - 2 : Math.max(0, above - 1);
  const [a, b] = [SHAPE[at], SHAPE[at + 1]];
  const t = Math.min(1, Math.max(0, (y - a[0]) / (b[0] - a[0])));
  const mix = (k: 1 | 2 | 3) => a[k] + (b[k] - a[k]) * t;
  return [mix(1), mix(2), mix(3)];
}

/** Height of the roof; `u` runs from the west side (-1) to the east side (1), `v` from the south (0) to the north (1). */
const roofAt = (u: number, v: number): number => EDGE + EDGE_RISE * (1 - (1 - v) ** 1.9) + (7.5 - 3.8 * v) * (1 - u * u);

/** The point (u, v) of the tower's plan at height y. */
function point(u: number, v: number, y: number): Vec3 {
  const { x, z, northX, northZ } = WALKIE_TALKIE;
  const [width, south, north] = shapeAt(y);
  const hollow = HOLLOW * (1 - u * u);
  const along = -south + hollow + v * (south + north - 2 * hollow);
  const across = u * (width / 2 + SWELL * (1 - (2 * v - 1) ** 2));
  return [x + northX * along - northZ * across, y, z + northZ * along + northX * across];
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const plus = (a: Vec3, b: Vec3, s: number): Vec3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

/** Level direction out of the wall at (u, v); `side`: of the west or east wall, else of the south or north one. */
function outOf(u: number, v: number, y: number, side: boolean): Vec3 {
  const h = 0.01;
  const t = side ? sub(point(u, v + h, y), point(u, v - h, y)) : sub(point(u + h, v, y), point(u - h, v, y));
  const n = unit([t[2], 0, -t[0]]);
  const from = sub(point(u, v, y), [WALKIE_TALKIE.x, y, WALKIE_TALKIE.z]);
  return n[0] * from[0] + n[2] * from[2] < 0 ? [-n[0], 0, -n[2]] : n;
}

/** One of the four walls from the ground to the roof's edge, in rows of `row` metres. */
function wall(at: (s: number) => [u: number, v: number], steps: number, row: number, glass: Mesher): void {
  const side = at(0)[0] === at(1)[0];
  const { base } = WALKIE_TALKIE;
  for (let k = 0; k < steps; k++) {
    const [a, b] = [at(k / steps), at((k + 1) / steps)];
    const [topA, topB] = [roofAt(...a), roofAt(...b)];
    for (let y = base; y < Math.max(topA, topB); y += row) {
      const corners: Array<[[number, number], number]> = [[a, Math.min(y, topA)], [b, Math.min(y, topB)], [b, Math.min(y + row, topB)], [a, Math.min(y + row, topA)]];
      const kept = corners.filter(([p, h], i) => corners.findIndex(([q, g]) => q === p && g === h) === i);
      if (kept.length < 3) continue;
      // The panes stand upright in their storeys, so they mirror the sky and not the streets below the leaning wall.
      const normals = kept.map(([p, h]) => outOf(p[0], p[1], h, side));
      glass.face(kept.map(([p, h]) => point(p[0], p[1], h)), normals[0], GLASS, normals, kept.map(([p, h]) => [(p[0] + 2 * p[1]) * 26, h]));
    }
  }
}

/** A level blade in front of the south or north face. */
function blade(v: number, y: number, plain: Mesher): void {
  const steps = 6;
  for (let k = 0; k < steps; k++) {
    const [u0, u1] = [(k / steps) * 2 - 1, ((k + 1) / steps) * 2 - 1];
    if (y > Math.min(roofAt(u0, v), roofAt(u1, v)) - 1) continue;
    const [a, b] = [point(u0, v, y), point(u1, v, y)];
    const out = outOf((u0 + u1) / 2, v, y, false);
    const [c, d] = [plus(b, out, 0.5), plus(a, out, 0.5)];
    const up = (p: Vec3): Vec3 => [p[0], p[1] + 0.8, p[2]];
    plain.face([d, c, up(c), up(d)], out, BLADE);
    plain.face([a, b, c, d], [0, -1, 0], BLADE);
    plain.face([up(a), up(b), up(c), up(d)], [0, 1, 0], BLADE);
  }
}

/** A fin up the west side, over the roof and down the east side; `back` where it reaches past the corner of the tower. */
function fin(v: number, width: number, depth: number, plain: Mesher, back: boolean): void {
  const { base, northX, northZ } = WALKIE_TALKIE;
  const edge = roofAt(1, v);
  const rows = 16;
  const west = Array.from({ length: rows }, (_, i): Vec3 => point(-1, v, base + ((edge - base) * i) / rows));
  const roof = Array.from({ length: 13 }, (_, i): Vec3 => point(i / 6 - 1, v, roofAt(i / 6 - 1, v)));
  const east = Array.from({ length: rows }, (_, i): Vec3 => point(1, v, edge - ((edge - base) * (i + 1)) / rows));
  const line = [...west, ...roof, ...east];
  const north: Vec3 = [northX, 0, northZ];
  const outer = line.map((_, i): Vec3 => {
    const t = sub(line[Math.min(line.length - 1, i + 1)], line[Math.max(0, i - 1)]);
    return unit(cross(north, t));
  });
  const flip = outer[0][0] * (line[0][0] - WALKIE_TALKIE.x) + outer[0][2] * (line[0][2] - WALKIE_TALKIE.z) < 0 ? -1 : 1;
  const rim = line.map((p, i) => plus(p, outer[i], flip * depth));
  for (let i = 0; i + 1 < line.length; i++) {
    const side = (p: Vec3, s: number) => plus(p, north, (s * width) / 2);
    const out = plus([0, 0, 0], outer[i], flip);
    plain.face([side(rim[i], -1), side(rim[i], 1), side(rim[i + 1], 1), side(rim[i + 1], -1)], out, FIN);
    if (back) plain.face([side(line[i], -1), side(line[i], 1), side(line[i + 1], 1), side(line[i + 1], -1)], [-out[0], -out[1], -out[2]], FIN);
    for (const s of [-1, 1]) plain.face([side(line[i], s), side(line[i + 1], s), side(rim[i + 1], s), side(rim[i], s)], [north[0] * s, 0, north[2] * s], FIN);
  }
}

/** Appends the tower: panes to `glass`, fins and blades to `plain`. */
export function appendWalkieTalkie(glass: Mesher, plain: Mesher): void {
  for (const u of [-1, 1]) wall((s) => [u, s], 8, 8, glass);
  for (const v of [0, 1]) {
    wall((s) => [s * 2 - 1, v], 8, 8, glass);
    for (let y = WALKIE_TALKIE.base + 8; y < roofAt(0, v); y += BLADE_EVERY) blade(v, y, plain);
  }
  const [across, along] = [12, 12];
  const roofPoint = (i: number, j: number): Vec3 => {
    const [u, v] = [(i / across) * 2 - 1, j / along];
    return point(u, v, roofAt(u, v));
  };
  const roofNormal = (i: number, j: number): Vec3 => {
    const n = unit(cross(sub(roofPoint(i, Math.min(along, j + 1)), roofPoint(i, Math.max(0, j - 1))), sub(roofPoint(Math.min(across, i + 1), j), roofPoint(Math.max(0, i - 1), j))));
    return n[1] < 0 ? [-n[0], -n[1], -n[2]] : n;
  };
  for (let i = 0; i < across; i++)
    for (let j = 0; j < along; j++) {
      const nodes: Array<[number, number]> = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      glass.face(nodes.map((n) => roofPoint(...n)), [0, 1, 0], GLASS, nodes.map((n) => roofNormal(...n)));
    }
  // The fins at both ends are broad and frame the south and north faces.
  for (let k = 0; k < FINS; k++) {
    const end = k === 0 || k === FINS - 1;
    fin(k / (FINS - 1), end ? 1.1 : 0.4, end ? 1.1 : 0.8, plain, end);
  }
}

/**
 * What throws the tower's shadow: a plain shaft within its foot. The picture of the shade knows only one height for
 * each place, so the tower itself would lay its own walls in the shade of its broad head.
 */
export function appendShaft(m: Mesher): void {
  const { x, z, base } = WALKIE_TALKIE;
  const corner = (u: number, v: number): [number, number] => {
    const p = point(u, v, base);
    return [x + (p[0] - x) * 0.88, z + (p[2] - z) * 0.88];
  };
  m.prism([[corner(-1, 0), corner(1, 0), corner(1, 0.5), corner(1, 1), corner(-1, 1), corner(-1, 0.5)]], base, 165, GLASS, GLASS);
}
