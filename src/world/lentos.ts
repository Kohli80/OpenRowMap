import * as THREE from 'three';
import type { Landmark } from '../route/routeFormat';
import { Frame } from './greatChurches';
import type { Mesher, Vec3 } from './mesher';
import { SURFACE } from './surfaces';

// The Lentos in Linz: a long, level block of dark concrete behind a shell of printed glass, lifted in its middle over a
// passage from the park to the river. Outline from OpenStreetMap (w13959723), whose corners on the long sides are the ends
// of the passage; heights from the laser scan (DSM and DTM of the BEV, 1 m); windows, terrace and light from photographs.
// Panes, print and light come from the material (arsElectronica.ts). The side to the park cannot be seen and is plain.

const C = (hex: number) => new THREE.Color(hex);
const PANE = C(0x7d8a88);
const WALL = C(0x59615f);
const CEILING = C(0x8f9a95);
const CONCRETE = C(0xa9aaa6);
const DARK = C(0x23282a);
const RIM = C(0xaab3b1);
const POSTER = C(0xd58a9c);
const CLOTH = C(0xece8dc);
const RED = C(0xb3202a);

/** Metres above the sea: floor of the passage, its ceiling, and the upper edge of the glass (the roof lies at 274.7). */
export const LENTOS = { floor: 257.8, ceiling: 264.2, top: 275.6, buried: 250.5 } as const;
/** The passage, metres along the river front from its corner upstream, and where the glazed foyer in it begins. */
export const PASSAGE = { from: 19, foyer: 62, to: 75 } as const;
/** Width of a pane and height of a row, metres: some 1,600 panes around the house, 1,800 are published. */
export const LENTOS_PANE = { width: 1.36, rows: 7 } as const;
/** In the grid of the glass the panes of this house begin at this column, and rows from WINDOW on are clear windows. */
export const LENTOS_GRID = 1000;
const WINDOW = 100;

type Spot = readonly [along: number, inland: number];

export function appendLentos(l: Landmark, opaque: Mesher, glow: Mesher, detail: Mesher): void {
  // Corners of the river front: upstream and downstream.
  const [up, down, back] = [l.rings[0][5], l.rings[0][8], l.rings[0][3]];
  const L = Math.hypot(down[0] - up[0], down[1] - up[1]);
  const W = Math.hypot(back[0] - up[0], back[1] - up[1]);
  const f = new Frame(up[0], up[1], (down[0] - up[0]) / L, (down[1] - up[1]) / L, 0);
  const { floor, ceiling, top, buried } = LENTOS;
  const row = (y: number) => ((y - floor) / (top - floor)) * LENTOS_PANE.rows;

  /** An upright face from a to b, as seen from outside from left to right; `start` is where its columns begin. */
  const upright = (m: Mesher, a: Spot, b: Spot, y0: number, y1: number, color: THREE.Color, start = 0, window = false) => {
    const wide = Math.hypot(b[0] - a[0], b[1] - a[1]) / LENTOS_PANE.width;
    const pts: Vec3[] = [f.at(...a, y0), f.at(...b, y0), f.at(...b, y1), f.at(...a, y1)];
    // Windows count their panes in metres.
    const up = window ? [WINDOW, WINDOW + (y1 - y0) / 3.2] : [row(y0), row(y1)];
    const x = LENTOS_GRID + start;
    m.face(pts, f.dir(a[1] - b[1], b[0] - a[0]), color, undefined, [[x, up[0]], [x + wide, up[0]], [x + wide, up[1]], [x, up[1]]]);
  };
  /** The river front, seen from the water, runs from the corner downstream to the one upstream. */
  const front = (u0: number, u1: number, y0: number, y1: number) => upright(glow, [u1, 0], [u0, 0], y0, y1, PANE, (L - u1) / LENTOS_PANE.width);
  const { from, foyer, to } = PASSAGE;
  // A long window low in the wing downstream.
  const [w0, w1, low, high] = [78.5, 114, 258.4, 261.5];
  front(to, w0, floor, top);
  front(w0, w1, floor, low);
  front(w0, w1, high, top);
  front(w1, L, floor, top);
  front(from, to, ceiling, top);
  front(0, from, floor, top);
  const deep = 0.7;
  upright(glow, [w1, deep], [w0, deep], low, high, DARK, 0, true);
  for (const u of [w0, w1]) opaque.face([f.at(u, 0, low), f.at(u, deep, low), f.at(u, deep, high), f.at(u, 0, high)], f.dir(u === w0 ? 1 : -1, 0), WALL);
  for (const y of [low, high]) opaque.face([f.at(w0, 0, y), f.at(w1, 0, y), f.at(w1, deep, y), f.at(w0, deep, y)], [0, y === low ? 1 : -1, 0], WALL);
  // The narrow ends.
  upright(glow, [0, 0], [0, W], floor, top, PANE, L / LENTOS_PANE.width);
  upright(glow, [L, W], [L, 0], floor, top, PANE, -W / LENTOS_PANE.width);
  // Plain wall to the park.
  for (const [a, b, y] of [[0, from, floor], [from, to, ceiling], [to, L, floor]]) upright(opaque, [a, W], [b, W], y, top, WALL);
  const slab = (m: Mesher, u0: number, u1: number, v0: number, v1: number, y: number, color: THREE.Color, side = 1) =>
    m.face([f.at(u0, v0, y), f.at(u1, v0, y), f.at(u1, v1, y), f.at(u0, v1, y)], [0, side, 0], color);
  slab(opaque, 0, L, 0, W, top, RIM);
  for (const [a, b] of [[0, from], [to, L]]) slab(opaque, a, b, 0, W, floor, WALL, -1);

  // The passage: a mirroring ceiling, the wall upstream, and the foyer set back behind glass.
  slab(opaque, from, to, 0, W, ceiling, CEILING, -1);
  upright(opaque, [from, W], [from, 0], floor, ceiling, WALL);
  const [near, far] = [2.2, W - 1.5];
  for (const [v0, v1] of [[0, near], [far, W]]) upright(opaque, [to, v0], [to, v1], floor, ceiling, WALL);
  upright(glow, [to, near], [foyer, near], floor, ceiling, DARK, 0, true);
  upright(glow, [foyer, near], [foyer, far], floor, ceiling, DARK, 0, true);
  upright(opaque, [foyer, far], [to, far], floor, ceiling, WALL);
  for (let u = foyer + 0.15; u < to; u += 2.14) f.box(detail, u, near - 0.12, 0.16, 0.24, floor, ceiling, RIM);
  // The red porch towards the park.
  f.box(opaque, 57.5, W - 2, 6.5, 5, floor, floor + 4.6, RED);

  // The base in the slope of the bank, with a terrace upstream.
  opaque.surface = SURFACE.concrete;
  f.box(opaque, L / 2 - 0.3, W / 2 - 0.3, L + 0.8, W + 0.8, buried, floor - 0.02, CONCRETE);
  f.box(opaque, -7.7, W / 2 - 0.3, 14, W + 0.8, buried, floor - 0.02, CONCRETE);
  opaque.surface = -1;
  for (let u = 82; u < 118; u += 4.2) f.box(detail, u, -0.7, 2.6, 0.12, 256.1, 256.7, DARK);
  // Thin edges of the shell.
  for (const [a, b, c] of [[L / 2, L + 0.16, top - 0.08], [L / 2, L + 0.16, floor + 0.02]]) if (c > floor + 1) f.box(detail, a, 0, b, 0.16, c, c + 0.14, RIM);
  for (const u of [0, L]) f.box(detail, u, W / 2 + 0.08, 0.16, W - 0.16, top - 0.08, top + 0.06, RIM);
  f.box(detail, (from + to) / 2, 0.05, to - from, 0.22, ceiling - 0.1, ceiling + 0.1, RIM);

  // Restaurant and terrace at the end upstream: windows, a poster, parasols and a rail.
  upright(glow, [-0.1, 2], [-0.1, 13.5], floor + 0.05, floor + 4.2, DARK, 0, true);
  upright(glow, [-0.1, 2], [-0.1, 13.5], 266.4, 267.9, DARK, 0, true);
  f.box(detail, 0, W - 5, 0.4, 5.2, 266.2, 272.4, POSTER);
  for (const [u, v] of [[-3.5, 4.5], [-3.2, 10], [-3.6, 15.5], [-8.6, 6.5], [-8.4, 12.5], [-8.8, 18.5]] as const) {
    f.box(detail, u, v, 0.09, 0.09, floor, floor + 2.6, RIM);
    f.spike(detail, u, v, 1.7, floor + 2.3, floor + 3, 8, CLOTH);
    detail.face(Array.from({ length: 8 }, (_, i): Vec3 => f.at(u + (1.7 / Math.cos(Math.PI / 8)) * Math.cos(((i + 0.5) * Math.PI) / 4), v + (1.7 / Math.cos(Math.PI / 8)) * Math.sin(((i + 0.5) * Math.PI) / 4), floor + 2.3)), [0, -1, 0], CLOTH);
  }
  for (const y of [0.55, 1.05]) f.box(detail, -7.4, -0.55, 14.2, 0.06, floor + y, floor + y + 0.05, RIM);
  for (let u = -14.4; u < 0; u += 1.8) f.box(detail, u, -0.55, 0.06, 0.06, floor - 0.02, floor + 1.05, RIM);
}
