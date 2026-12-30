import * as THREE from 'three';
import type { Landmark } from '../route/routeFormat';
import { LENTOS_GRID } from './lentos';
import { shrink } from './linzCastle';
import type { Mesher, Ring, Vec3 } from './mesher';

// The Quadrill Tower in Linz, the tallest thing on the river front: large panes that overlap like shingles, each row
// moved by half a pane, with bronze strips between them; a bent front, a dark cut around the corner to the river, a
// set-back lobby on columns and a clear glass storey on top. Outline from OpenStreetMap (w1470870025), 109 m to the
// parapet as published (the laser scan is older than the tower), rows, cut and strips counted on photographs.
// Panes and their light in the evening come from the material (arsElectronica.ts).

const C = (hex: number) => new THREE.Color(hex);
const PANE = C(0x9fb2bd);
const LOBBY = C(0x2c3336);
const COLUMN = C(0x8a857b);
const SOFFIT = C(0x4a453d);
const DARK = C(0x17191a);
const ROOF = C(0x7d8080);

/** Metres above the sea: street, underside of the panes, parapet; and the rows of panes between the last two. */
export const QUADRILL = { street: 254, soffit: 262.5, top: 363, rows: 26 } as const;
/** The cut: its rows, and the corners of the outline between which it runs. */
export const CUT = { from: 8.45, to: 9, first: 4, last: 6, deep: 1.4 } as const;
/** Width of a pane with its strip, metres. */
const WIDTH = 3.5;
/** In the grid of the glass the rows of this house begin here. */
const ROW = 300;

export function appendQuadrill(l: Landmark, opaque: Mesher, glass: Mesher, glow: Mesher, detail: Mesher): void {
  const ring: Ring = l.rings[0];
  const { street, soffit, top, rows } = QUADRILL;
  const rowAt = (r: number) => soffit + ((top - soffit) * r) / rows;
  const n = ring.length;
  const turn = Math.sign(ring.reduce((s, [x, z], i) => s + x * ring[(i + 1) % n][1] - ring[(i + 1) % n][0] * z, 0));

  /** A wall of panes over one edge between two rows; `start` counts the panes before it. */
  const panes = (i: number, start: number, r0: number, r1: number) => {
    const [a, b] = [ring[i], ring[(i + 1) % n]];
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const wide = Math.hypot(dx, dz) / WIDTH;
    const x = LENTOS_GRID + start;
    const pts: Vec3[] = [[a[0], rowAt(r0), a[1]], [b[0], rowAt(r0), b[1]], [b[0], rowAt(r1), b[1]], [a[0], rowAt(r1), a[1]]];
    glow.face(pts, [dz * turn, 0, -dx * turn], PANE, undefined, [[x, ROW + r0], [x + wide, ROW + r0], [x + wide, ROW + r1], [x, ROW + r1]]);
    return start + wide;
  };
  let start = 0;
  for (let i = 0; i < n; i++) {
    if (i >= CUT.first && i < CUT.last) {
      panes(i, start, 0, CUT.from);
      start = panes(i, start, CUT.to, rows);
    } else start = panes(i, start, 0, rows);
  }

  // The cut: a dark wall further in, with floor, ceiling and both ends.
  const inner = shrink(ring, CUT.deep);
  const [y0, y1] = [rowAt(CUT.from), rowAt(CUT.to)];
  const upright = (a: readonly [number, number], b: readonly [number, number], facing: Vec3) =>
    opaque.face([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], facing, DARK);
  for (let i = CUT.first; i < CUT.last; i++) {
    const [a, b, ia, ib] = [ring[i], ring[i + 1], inner[i], inner[i + 1]];
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    upright(ia, ib, [dz * turn, 0, -dx * turn]);
    for (const [y, up] of [[y0, 1], [y1, -1]] as const) opaque.face([a, b, ib, ia].map(([x, z]): Vec3 => [x, y, z]), [0, up, 0], up > 0 ? SOFFIT : DARK);
    if (i === CUT.first) upright(a, ia, [dx, 0, dz]);
    if (i === CUT.last - 1) upright(b, ib, [-dx, 0, -dz]);
  }

  opaque.cap([ring], top, ROOF);
  opaque.cap([ring], soffit, SOFFIT, false);
  // Dark louvres under the clear storey, on the straight sides.
  for (const i of [2, 3, 4]) {
    const [a, b] = [ring[i], ring[(i + 1) % n]];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    detail.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, ux, uz, long * 0.7, 0.7, rowAt(rows - 2.4), rowAt(rows - 1.5), DARK);
  }

  // The lobby stands back behind columns.
  glass.walls([shrink(ring, 2.4)], l.base, soffit, LOBBY);
  const line = shrink(ring, 0.7);
  line.forEach((a, i) => {
    const b = line[(i + 1) % n];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const count = Math.max(1, Math.round(long / 7));
    for (let k = 0; k < count; k++) {
      const [x, z] = [a[0] + ((b[0] - a[0]) * k) / count, a[1] + ((b[1] - a[1]) * k) / count];
      detail.box(x, z, (b[0] - a[0]) / long, (b[1] - a[1]) / long, 0.7, 0.7, Math.min(l.base, street), soffit, COLUMN);
    }
  });
}
