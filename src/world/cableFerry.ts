import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import { vehicleModel } from './bridgeTraffic';
import { Mesher, type Vec3 } from './mesher';
import { CURRENT } from './ripples';
import { Fitter, appendHull, type Hull } from './shipModels';
import { SURFACE, addSurfaces } from './surfaces';
import { deckLights, lightPoints } from './shipLights';

// The cable ferry ("Drahtseilbrücke") between Ottensheim and Wilhering (model-linz-landmarks D8): a platform for cars on
// two pontoons that hangs on a cable across the river and is pushed over by the current. Its line and the pontoons of
// the landings come from OpenStreetMap (w24374998, w90650875, w90650876), deck, wheelhouse, ramps and hoists from the
// laser scan, which caught the ferry at both landings (DSM of the BEV), looks from photographs. The mast at Ottensheim
// lies where two photographs see it; the cable's end at Wilhering stands opposite, hidden in trees.
//
// Places are [u: metres from the landing at Ottensheim towards Wilhering, v: metres upstream of the line].

export const FERRY_LINE = { from: [-9330.7, -1010] as const, to: [-9253.5, -873.7] as const };
const LENGTH = Math.hypot(FERRY_LINE.to[0] - FERRY_LINE.from[0], FERRY_LINE.to[1] - FERRY_LINE.from[1]);
const U = [(FERRY_LINE.to[0] - FERRY_LINE.from[0]) / LENGTH, (FERRY_LINE.to[1] - FERRY_LINE.from[1]) / LENGTH] as const;
/** Where the middle of the deck lies at the two landings. */
export const DOCKS = [9, LENGTH - 11] as const;
/** From the middle of the deck to its ends, and from the line to the ends of the pontoons, metres. */
export const FERRY_HALF = { across: 10, along: 13 } as const;
/** Heights above the water: deck, pontoons. */
const DECK = 3.2;
const FLOAT = 1.1;
const MASTS = { north: { u: -40, v: 108, high: 25 }, south: { u: 183, v: 108, high: 15 }, sag: 7 } as const;

export const ferryPlace = (u: number, v: number): [number, number] => [FERRY_LINE.from[0] + U[0] * u - U[1] * v, FERRY_LINE.from[1] + U[1] * u + U[0] * v];
/** [u, v] of a place in the world. */
export const ferryLine = (x: number, z: number): [number, number] => {
  const [dx, dz] = [x - FERRY_LINE.from[0], z - FERRY_LINE.from[1]];
  return [dx * U[0] + dz * U[1], -dx * U[1] + dz * U[0]];
};

/** Where the line crosses the rowing path: metres along the route and along the line. Undefined on other routes. */
export function ferryCrossing(route: Pick<LoadedRoute, 'path'> & { meta?: { id?: string } }): { at: number; u: number } | undefined {
  if (route.meta?.id !== 'linz-ottensheim') return undefined;
  const side = (d: number) => {
    const p = route.path.poseAt(d);
    return ferryLine(p.x, p.z);
  };
  let last = side(0);
  for (let d = 10; d <= route.path.length; d += 10) {
    const next = side(d);
    if (last[1] * next[1] <= 0 && next[0] > 0 && next[0] < LENGTH) {
      const f = last[1] / (last[1] - next[1] || 1);
      return { at: d - 10 + 10 * f, u: last[0] + (next[0] - last[0]) * f };
    }
    last = next;
  }
  return undefined;
}

/** No nearer than this to the boat, metres. */
export const FERRY_CLEARANCE = 25;
/** Speed and how fast it changes; the real ferry takes some five minutes, too long to be seen crossing. */
const SPEED = 4;
const PUSH = 0.5;
/** No rower is faster than this, m/s; a boat may speed up to it at any time. */
const SPRINT = 7;
/** The boat is so near that people on it see the ferry well, metres. */
const IN_SIGHT = 340;
/** Seconds at a landing before it goes back. */
const STAY = 25;

/** A ship near the line: metres before it (negative: past it), speed over ground, length. */
export interface Passing {
  before: number;
  speed: number;
  length: number;
}

/** Decides when the ferry crosses, without any drawing. */
export class FerryTimetable {
  u: number = DOCKS[0];
  speed = 0;
  /** Landing it lies at or goes to. */
  private goal = 0;
  private wait = 0;
  private fast = 0;
  private last: number | undefined;
  /** The stretch of its line where it would come too close to a boat on the path. */
  readonly zone: readonly [number, number];

  constructor(readonly path: number) {
    const reach = FERRY_CLEARANCE + FERRY_HALF.across + 2;
    this.zone = [path - reach, path + reach];
  }

  get docked(): boolean {
    return this.u === DOCKS[this.goal];
  }

  /** Seconds until it has left the zone on its way to a landing, from where it is. */
  private clearing(goal: number): number {
    const exit = goal ? this.zone[1] : this.zone[0];
    const way = Math.max(0, (exit - this.u) * (goal ? 1 : -1));
    const start = Math.max(0, (SPEED - this.speed) / PUSH);
    const gained = this.speed * start + (PUSH * start * start) / 2;
    return gained >= way ? (Math.sqrt(this.speed ** 2 + 2 * PUSH * way) - this.speed) / PUSH : start + (way - gained) / SPEED;
  }

  /** Whether the boat, `gap` metres before the line, leaves enough time for it to get through the zone. */
  private free(gap: number, goal: number): boolean {
    const near = FERRY_CLEARANCE + FERRY_HALF.along;
    if (gap < -near - 5) return true;
    return gap > near && (gap - near) / Math.max(SPRINT, this.fast * 1.25) > this.clearing(goal) * 1.05 + 1;
  }

  update(dt: number, gap: number, ships: readonly Passing[] = []): void {
    const moved = this.last === undefined || dt <= 0 ? 0 : Math.max(0, this.last - gap) / dt;
    this.last = gap;
    this.fast = Math.max(moved, this.fast + (moved - this.fast) * Math.min(1, dt / 2));
    const near = FERRY_CLEARANCE + FERRY_HALF.along;
    if (this.docked) {
      this.speed = 0;
      this.wait -= dt;
      const other = 1 - this.goal;
      const whole = this.clearing(other) + 20;
      const clear = ships.every((s) => {
        const reach = s.length / 2 + FERRY_HALF.along + 12;
        return s.before < -reach || (s.before - reach) / Math.max(1, s.speed) > whole;
      });
      if (this.wait > 0 || Math.abs(gap) > IN_SIGHT || !clear || !this.free(gap, other)) return;
      this.goal = other;
    }
    const to = this.goal ? 1 : -1;
    const left = (DOCKS[this.goal] - this.u) * to;
    let wanted = Math.min(SPEED, Math.sqrt(2 * PUSH * left) + 0.05);
    // Not yet in the way of the boat: it stops there if the boat has become too fast.
    const before = ((to > 0 ? this.zone[0] : this.zone[1]) - this.u) * to;
    const inZone = this.u > this.zone[0] && this.u < this.zone[1];
    if (before > 0 && !this.free(gap, this.goal)) wanted = Math.min(wanted, Math.sqrt(Math.max(0, 2 * PUSH * (before - 1))));
    this.speed = wanted > this.speed ? Math.min(wanted, this.speed + PUSH * dt) : wanted;
    let step = this.speed * dt;
    if (inZone && gap > -near) {
      // Only a simulation can become so fast that it has to hurry, or even to be gone at once.
      const time = (gap - near) / Math.max(this.fast, 0.1);
      const out = ((to > 0 ? this.zone[1] : this.zone[0]) - this.u) * to;
      if (time < 2 * dt) step = out;
      else if (out / time > this.speed * 1.3) step = Math.max(step, (out / time) * 1.3 * dt);
    }
    if (step >= left - 0.01) {
      this.u = DOCKS[this.goal];
      this.speed = 0;
      this.wait = STAY;
    } else this.u += step * to;
  }
}

const C = (hex: number) => new THREE.Color(hex);
const BLACK = C(0x24262a);
const RUST = C(0x5b3a2c);
const PLANKS = C(0x8f7a63);
const WHITE = C(0xe9e7e0);
const RED = C(0xb92a26);
const BLUE = C(0x1f5fa8);
const PALE = C(0x9fb7bd);
const ROOF = C(0x8d9290);
const GLASS = C(0x1f2a33);
const STEEL = C(0x8c9397);
const RAIL = C(0x33373a);

/** Adds a part turned by quarter turns about the upright axis and moved; white takes the colour `paint`. */
function put(m: Mesher, part: Mesher, x: number, y: number, z: number, quarters = 0, paint?: THREE.Color): void {
  const [c, s] = [[1, 0], [0, 1], [-1, 0], [0, -1]][quarters & 3];
  const { positions: p, normals: n, colors: k, indices } = part;
  for (let i = 0; i < indices.length; i += 3) {
    const at = [0, 1, 2].map((j) => indices[i + j] * 3);
    const turn = (a: ArrayLike<number>, o: number): Vec3 => [a[o] * c + a[o + 2] * s, a[o + 1], a[o + 2] * c - a[o] * s];
    const normals = at.map((o) => turn(n, o));
    const color = new THREE.Color(k[at[0]], k[at[0] + 1], k[at[0] + 2]);
    if (paint && Math.min(color.r, color.g, color.b) > 0.99) color.copy(paint);
    const facing: Vec3 = [normals[0][0] + normals[1][0] + normals[2][0], normals[0][1] + normals[1][1] + normals[2][1], normals[0][2] + normals[1][2] + normals[2][2]];
    m.face(at.map((o) => { const q = turn(p, o); return [q[0] + x, q[1] + y, q[2] + z] as Vec3; }), facing, color, normals);
  }
}

/** A barrier striped in red and white from one end to the other. */
function barrier(m: Mesher, a: Vec3, b: Vec3, thick: number): void {
  const n = 7;
  const at = (t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  for (let i = 0; i < n; i++) m.beam(at(i / n), at((i + 1) / n), thick, i % 2 ? WHITE : RED);
}

/** A slab from a to b with its upper side there, `width` wide, `deep` thick, moved sideways by `shift`. */
function slope(m: Mesher, a: Vec3, b: Vec3, width: number, deep: number, color: THREE.Color, shift = 0, low: THREE.Color = color): void {
  const p = (e: Vec3, s: number, d: number): Vec3 => [e[0], e[1] - d, e[2] + shift + (s * width) / 2];
  m.face([p(a, -1, 0), p(b, -1, 0), p(b, 1, 0), p(a, 1, 0)], [0, 1, 0], color);
  m.face([p(a, -1, deep), p(b, -1, deep), p(b, 1, deep), p(a, 1, deep)], [0, -1, 0], low);
  for (const s of [-1, 1]) m.face([p(a, s, 0), p(b, s, 0), p(b, s, deep), p(a, s, deep)], [0, 0, s], color);
  const d = Math.sign(b[0] - a[0]);
  m.face([p(a, -1, 0), p(a, 1, 0), p(a, 1, deep), p(a, -1, deep)], [-d, 0, 0], color);
  m.face([p(b, -1, 0), p(b, 1, 0), p(b, 1, deep), p(b, -1, deep)], [d, 0, 0], color);
}

/** The ferry: x towards Wilhering, upstream at +z, waterline at y = 0. */
export function ferryModel(): Mesher {
  const m = new Mesher();
  const f = new Fitter(m);
  const pontoon: Hull = {
    length: 26, beam: 5.2, stern: 0.16, bow: 0.16, transom: 0.35, stem: 0.35, round: 1.9, flare: 0.1,
    deck: () => FLOAT, bands: [[0.45, RUST], [0.9, BLACK], [1, RUST]],
  };
  for (const s of [-1, 1]) {
    const hull = new Mesher();
    appendHull(hull, pontoon, BLACK, [0, 0.02, 0.05, 0.1, 0.16, 0.5, 0.84, 0.9, 0.95, 0.98, 1]);
    put(m, hull, s * 5.6, 0, 0);
    // Bollards at both ends, and frames of steel that carry the deck.
    for (const z of [-11, 11]) for (const d of [-0.5, 0.5]) f.pole(s * 5.6 + d, z, FLOAT - 0.05, FLOAT + 0.6, 0.16, BLACK);
    for (const z of [-11.2, -6.4, -1.8, 2.8, 7.4]) {
      for (const x of [3.8, 7.4]) f.box(z, 0.24, 0.24, FLOAT - 0.05, DECK - 0.5, BLACK, s * x);
      m.beam([s * 3.8, FLOAT + 0.1, z + 0.15], [s * 7.4, DECK - 0.55, z + 0.15], 0.14, BLACK);
    }
    for (const x of [3.8, 7.4]) for (const [a, b] of [[-11.2, -6.4], [-1.8, 2.8], [7.4, 2.8]]) m.beam([s * x + 0.02, FLOAT + 0.1, a], [s * x + 0.02, DECK - 0.55, b], 0.13, BLACK);
  }
  // Deck: planks on girders, wider upstream, with room for the house downstream.
  f.box(1, 14, 18, DECK - 0.22, DECK, PLANKS);
  f.box(1, 13.9, 17.8, DECK - 0.52, DECK - 0.2, BLACK);
  f.box(-9, 6.02, 15.4, DECK - 0.24, DECK - 0.02, PLANKS, -0.3);
  f.box(-9, 5.9, 15.2, DECK - 0.52, DECK - 0.22, BLACK, -0.3);
  for (let z = -5; z < 8; z += 1.4) f.box(z, 0.05, 17.9, DECK - 0.1, DECK + 0.012, C(0x6b5b4a));

  // The house of the crew with the wheelhouse on top, downstream.
  f.box(-9, 5, 12.6, DECK - 0.05, DECK + 2.6, WHITE, -0.6);
  f.box(-9, 5.6, 13.4, DECK + 2.55, DECK + 2.75, ROOF, -0.6);
  f.box(-9.2, 3.8, 4.2, DECK + 2.7, DECK + 5.1, WHITE, -3.2);
  f.box(-9.2, 4.4, 4.8, DECK + 5.05, DECK + 5.22, ROOF, -3.2);
  /** Panes on a wall that looks along z. */
  const panesZ = (z: number, d: number, x0: number, x1: number, n: number, y0: number, y1: number, color = GLASS) => {
    const step = (x1 - x0) / n;
    for (let i = 0; i < n; i++) f.box(z + d * 0.02, 0.08, step * 0.72, y0, y1, color, x0 + step * (i + 0.5));
  };
  for (const d of [-1, 1]) {
    panesZ(-9 + d * 2.5, d, -6.4, d > 0 ? 2.7 : 5.2, d > 0 ? 4 : 5, DECK + 1.1, DECK + 1.95);
    panesZ(-9.2 + d * 1.9, d, -5.1, -1.3, 3, DECK + 3.7, DECK + 4.6);
    for (const [x, z, n] of [[-0.6 + d * 6.3, -9, 2]] as const) for (let i = 0; i < n; i++) f.box(z - 1.1 + i * 2.2, 1.2, 0.08, DECK + 1.1, DECK + 1.95, GLASS, x + d * 0.02);
    f.box(-9.2, 2.9, 0.08, DECK + 3.7, DECK + 4.6, GLASS, -3.2 + d * 2.12);
  }
  panesZ(-6.5, 1, 2.9, 3.9, 1, DECK - 0.02, DECK + 2, C(0x39523f));
  f.buoy(-6.88, DECK + 1.5, -9, -1);
  // Mast in red and white, signal disc, chimney.
  barrier(m, [-5.6, DECK + 0.05, -6.2], [-5.6, DECK + 7.6, -6.2], 0.16);
  f.pole(-1.9, -8.4, DECK + 5.2, DECK + 7.4, 0.05, WHITE);
  f.box(-8.4, 0.06, 0.9, DECK + 6.3, DECK + 7.2, C(0x2e8a57), -1.9);
  f.pole(2.4, -10, DECK + 2.7, DECK + 3.9, 0.12, STEEL);

  // Railings upstream and beside the house; barriers and flaps where the cars come on board.
  f.rail([[-8.9, DECK, 7.8], [8.9, DECK, 7.8]], 1.05, 1.5, RAIL);
  for (const s of [-1, 1]) {
    f.rail([[s * 8.9, DECK, 7.8], [s * 8.9, DECK, 4]], 1.05, 1.3, RAIL);
    f.rail([[s * 8.9, DECK, -5.8], [s * 8.9, DECK, -3.2]], 1.05, 1.3, RAIL);
    f.box(4, 0.55, 0.5, DECK, DECK + 1.15, RED, s * 8.75);
    barrier(m, [s * 8.75, DECK + 1.02, 3.7], [s * 8.75, DECK + 1.02, -3.1], 0.14);
    slope(m, [s * 9, DECK - 0.04, 0], [s * 10.2, DECK - 0.18, 0], 5.4, 0.14, PALE);
    f.box(3.1, 0.2, 1.3, DECK - 0.3, DECK + 0.35, BLUE, s * 9.55);
    f.box(-3.1, 0.2, 1.3, DECK - 0.3, DECK + 0.35, BLUE, s * 9.55);
  }
  // Winch of the cable and the blue box with its levers; benches.
  f.box(6.6, 1.1, 1.3, DECK, DECK + 1.9, BLUE, 1.4);
  f.box(6.6, 1.16, 0.9, DECK + 1, DECK + 1.6, GLASS, 1.4);
  f.pole(-1.2, 6.8, DECK, DECK + 1.5, 0.32, C(0x7a4a2c));
  f.box(6.8, 0.8, 0.8, DECK + 1.45, DECK + 1.62, BLUE, -1.2);
  f.box(7.1, 0.45, 2.2, DECK + 0.38, DECK + 0.46, PLANKS, 4.4);
  for (const x of [3.5, 5.3]) f.box(7.1, 0.35, 0.1, DECK, DECK + 0.4, BLACK, x);

  // On board: two cars, people, a bicycle leaning at the railing.
  for (const [x, z, color] of [[-3.4, 1.2, 0x2b4f86], [3.2, -1.4, 0xa9adb0]]) {
    put(m, vehicleModel('car'), x, DECK + 0.01, z, 1, C(color));
    // One looks from below here: each wheel, a disc facing outwards, gets its inner side.
    for (const d of [-1.35, 1.35]) for (const s of [-1, 1]) {
      const rim = Array.from({ length: 10 }, (_, i): Vec3 => [x + d + 0.32 * Math.cos((i / 5) * Math.PI), DECK + 0.33 + 0.32 * Math.sin((i / 5) * Math.PI), z + s * 0.9]);
      m.face(rim, [0, 0, -s], BLACK);
    }
  }
  f.person(4, DECK, 7, Math.PI, true, 0xb23a35, 0x2c3444, 0x3a2a1e);
  f.person(5, DECK, 7, Math.PI, true, 0xe8e4da, 0x3d3a38, 0x6b4a2c);
  f.person(-3.6, DECK, 6.9, 0.3, false, 0x3f6d8c, 0x2c3444, 0x3a2a1e);
  f.person(2.7, DECK, 6.2, -2.2, false, 0xd9b54a, 0x2f3d55, 0x3a2a1e);
  f.person(-0.4, DECK, -5.6, 0.4, false, 0x5a7a52, 0x3d3a38, 0x3a2a1e);
  bicycle(m, -6.6, DECK, 7.45);
  bicycle(m, -5, DECK, 7.3);
  // The name on the outer sides of the pontoons.
  for (const s of [-1, 1]) f.box(2, 6.4, 0.2, 0.34, 0.92, WHITE, s * 8.15);
  f.name('OTTENSHEIM', 8.27, 0.45, 2, 0.36, BLACK);
  return m;
}

function bicycle(m: Mesher, x: number, y: number, z: number): void {
  for (const d of [0, 1.05]) for (let i = 0; i < 10; i++) {
    const p = (k: number): Vec3 => [x + d + 0.33 * Math.cos((k * Math.PI) / 5), y + 0.35 + 0.33 * Math.sin((k * Math.PI) / 5), z];
    m.beam(p(i), p(i + 1), 0.045, BLACK);
  }
  const [a, b, c, d] = [[x, y + 0.35, z], [x + 0.35, y + 0.8, z], [x + 0.45, y + 0.33, z], [x + 0.95, y + 0.85, z]] as Vec3[];
  for (const [p, q] of [[a, b], [a, c], [b, c], [b, d], [c, d], [d, [x + 1.05, y + 0.35, z] as Vec3]]) m.beam(p, q, 0.045, BLUE);
  m.box(x + 0.32, z, 1, 0, 0.25, 0.12, y + 0.77, y + 0.9, BLACK);
  m.beam([x + 0.95, y + 0.82, z], [x + 0.93, y + 1.01, z], 0.045, BLACK);
  m.beam([x + 0.93, y + 1, z - 0.25], [x + 0.93, y + 1, z + 0.25], 0.04, BLACK);
}

/** Heights of the cable's ends and its height above the water at a place u. */
function cableHeights(ground: (u: number, v: number) => number) {
  const { north, south, sag } = MASTS;
  const [a, b] = [ground(north.u, north.v) + north.high, ground(south.u, south.v) + south.high];
  return (u: number) => {
    const t = Math.min(1, Math.max(0, (u - north.u) / (south.u - north.u)));
    return a + (b - a) * t - 4 * sag * t * (1 - t);
  };
}

/** Landings, masts and the cable, in the frame of the line: x = u, z = v, y above the water. `ground` likewise. */
export function landingsModel(ground: (u: number, v: number) => number, water: number): Mesher {
  const m = new Mesher();
  const f = new Fitter(m);
  // [middle of the pontoon, direction to the river, where the ramp begins on the bank, its height above the sea]
  for (const [u, to, bank, high, hoist] of [[-5, 1, -39, 258.9, -18], [LENGTH + 3, -1, LENGTH + 21, 258.4, 0]] as const) {
    const pontoon: Hull = {
      length: 27, beam: 4.4, stern: 0.14, bow: 0.14, transom: 0.3, stem: 0.3, round: 1.8, flare: 0.1,
      deck: () => 1.4, bands: [[0.4, RUST], [1, BLACK]],
    };
    const hull = new Mesher();
    appendHull(hull, pontoon, BLACK, [0, 0.03, 0.08, 0.14, 0.86, 0.92, 0.97, 1]);
    put(m, hull, u, 0, 1);
    for (const z of [-9.5, 11.5]) for (const d of [-0.5, 0.5]) f.pole(u + d, z, 1.35, 2, 0.17, BLACK);
    // The ramp: planks between two blue girders, on a frame that stands on the pontoon.
    const end: Vec3 = [u + to * 3.4, DECK - 0.06, 0];
    const top: Vec3 = [bank, high - water, 0];
    slope(m, top, end, 4.6, 0.25, PLANKS, 0, BLACK);
    for (const s of [-1, 1]) {
      const up = (p: Vec3, y: number): Vec3 => [p[0], p[1] + y, 0];
      slope(m, up(top, 0.75), up(end, 0.75), 0.22, 1.5, BLUE, s * 2.42);
      const long = Math.abs(end[0] - top[0]);
      for (let k = 1; k < long / 2.2; k++) {
        const t = (k * 2.2) / long;
        const [x, y] = [top[0] + (end[0] - top[0]) * t, top[1] + (end[1] - top[1]) * t];
        f.box(s * 2.56, 0.1, 0.1, y - 0.65, y + 0.65, C(0x174a86), x);
      }
      for (const d of [-1.2, 1.2]) f.box(s * 1.9, 0.26, 0.26, 1.35, DECK - 0.2, BLACK, u + d);
      m.beam([u - 1.2, 1.5, s * 1.9], [u + 1.2, DECK - 0.4, s * 1.9], 0.14, BLACK);
      if (hoist) {
        // Two blue posts lift the ramp when the river rises.
        const foot = ground(hoist, s * 3.4) - water - 1;
        f.box(s * 3.4, 0.55, 0.55, foot, 261 - water, BLUE, hoist);
        f.box(s * 2.75, 1.5, 0.4, 260.4 - water, 260.75 - water, BLUE, hoist);
        m.beam([hoist, 257.2 - water, s * 2.62], [hoist, 260.5 - water, s * 2.62], 0.08, BLACK);
      }
    }
    // Barrier at the bank and the lamp.
    const y = high - water;
    f.box(3.1, 0.5, 0.5, y - 1.6, y + 1.1, RED, bank + to * 0.4);
    barrier(m, [bank + to * 0.4, y + 0.95, 2.85], [bank + to * 0.4, y + 0.95, -2.9], 0.12);
    const lamp = ground(bank - to, -4.4) - water;
    f.pole(bank - to, -4.4, lamp - 1, lamp + 5.4, 0.07, C(0x2a3a5c));
    m.lathe(bank - to, -4.4, lamp + 5.1, [[0, 0.12], [0.35, 0.16], [0.4, 0.75], [0.52, 0.3], [0.56, 0]], 12, C(0xb7b9b2));
  }

  // Lattice masts: legs that lean together, with cross bars.
  const cable = cableHeights(ground);
  for (const { u, v, high } of [MASTS.north, MASTS.south]) {
    const foot = ground(u, v) - water;
    const at = (h: number, a: number, b: number): Vec3 => {
      const w = 2.9 - 2.5 * (h / high);
      return [u + a * w * 0.6, foot + h, v + b * w];
    };
    for (const a of [-1, 1]) for (const b of [-1, 1]) m.beam(at(-2, a, b), at(high, a, b), 0.24, STEEL);
    const n = Math.round(high / 4);
    for (let i = 0; i < n; i++) {
      const [h0, h1] = [(high * i) / n, (high * (i + 1)) / n];
      for (const s of [-1, 1]) {
        m.beam(at(h1, -1, s), at(h1, 1, s), 0.1, STEEL);
        m.beam(at(h1, s, -1), at(h1, s, 1), 0.1, STEEL);
        m.beam(at(h0, s, -1), at(h1, s, 1), 0.1, STEEL);
        m.beam(at(h0, s, 1), at(h1, s, -1), 0.1, STEEL);
      }
    }
    f.box(v, 1.3, 1, foot + high - 0.1, foot + high + 0.5, STEEL, u);
  }
  // Thicker than the real cable, or it falls into dashes from where the boat sees it.
  const n = 24;
  const { north, south } = MASTS;
  const on = (i: number): Vec3 => {
    const u = north.u + ((south.u - north.u) * i) / n;
    return [u, cable(u) - water + 0.1, north.v];
  };
  for (let i = 0; i < n; i++) m.beam(on(i), on(i + 1), 0.24, RAIL);
  return m;
}

export interface CableFerry {
  group: THREE.Group;
  /** `gap`: metres the boat still has to the line, negative behind it. */
  update(dt: number, gap: number, ships: readonly Passing[], near: boolean): { x: number; z: number; dirX: number; dirZ: number };
}

export function buildCableFerry(crossing: { at: number; u: number }, water: number, heightAt: (x: number, z: number) => number, lit = false): CableFerry {
  const group = new THREE.Group();
  group.name = 'cable ferry';
  // +z looks upstream, +x to Wilhering.
  group.position.set(FERRY_LINE.from[0], water, FERRY_LINE.from[1]);
  group.rotation.y = Math.atan2(-U[1], U[0]);
  const ground = (u: number, v: number) => heightAt(...ferryPlace(u, v));
  const material = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 30, specular: 0x22262a });
  addSurfaces(material, true, 0.5, lit);
  const still = new THREE.Mesh(landingsModel(ground, water).geometry(false, SURFACE.steel, true), material);
  const ferry = new THREE.Mesh(ferryModel().geometry(false, SURFACE.steel, true), material);
  if (lit) ferry.add(lightPoints(deckLights(ferry.geometry)));
  // The rope from the ferry up to the cable, one metre long, stretched to its place.
  const line = new Mesher();
  line.beam([0, 0, 0], [0, 0, 1], 0.2, RAIL);
  const rope = new THREE.Mesh(line.geometry(false, SURFACE.steel, true), material);
  group.add(still, ferry, rope);
  const cable = cableHeights(ground);
  const times = new FerryTimetable(crossing.u);
  const [from, to] = [new THREE.Vector3(), new THREE.Vector3()];
  return {
    group,
    update(dt, gap, ships, near) {
      times.update(dt, gap, ships);
      group.visible = near;
      ferry.position.x = times.u;
      from.set(times.u - 1.2, DECK + 1.4, 7);
      to.set(times.u, cable(times.u) - water, MASTS.north.v);
      rope.position.copy(from);
      rope.scale.z = from.distanceTo(to);
      const d = to.sub(from).normalize();
      rope.rotation.set(-Math.asin(d.y), Math.atan2(d.x, d.z), 0, 'YXZ');
      const [x, z] = ferryPlace(times.u, 0);
      return { x, z, dirX: -U[1], dirZ: U[0] };
    },
  };
}

/** What the water has to know: the current runs past the pontoons, wherever the ferry lies. */
export const FERRY_WATER = { length: 2 * FERRY_HALF.along, beam: 17, speed: 0, waterSpeed: CURRENT } as const;
