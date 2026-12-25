import * as THREE from 'three';
import type { Crossing } from '../route/routeFormat';
import { Mesher, type Vec3 } from './mesher';
import { SURFACE, surfaceOf } from './surfaces';

// The Thames bridges (add-london-test-route). Each is one straight crossing whose points run from bank to
// bank; `params` say where the water begins and ends along it (w0, w1, metres) and give colours and spans.

const STONE = new THREE.Color(0xb9b2a2);
const STONE_DARK = new THREE.Color(0x8b867a);
const IRON = new THREE.Color(0x5b5a58);
const WHITE = new THREE.Color(0xe8e9e6);
const STEEL = new THREE.Color(0xa9b0b4);
const LAMP = new THREE.Color(0x2e3634);

interface Axis {
  length: number;
  half: number;
  water: number;
  w0: number;
  w1: number;
  /** Deck height at t metres along the bridge. */
  deck(t: number): number;
  /** Point t along, v across (right of the direction), at height y. */
  at(t: number, v: number, y: number): Vec3;
  ux: number;
  uz: number;
}

function axisOf(c: Crossing): Axis {
  const [ax, az] = c.points[0];
  const [bx, bz] = c.points[c.points.length - 1];
  const length = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / length;
  const uz = (bz - az) / length;
  const ts = c.points.map(([x, z]) => (x - ax) * ux + (z - az) * uz);
  return {
    length,
    half: c.width / 2,
    water: c.waterLevel,
    w0: c.params?.w0 ?? 0,
    w1: c.params?.w1 ?? length,
    ux,
    uz,
    deck(t) {
      let i = 1;
      while (i < ts.length - 1 && t > ts[i]) i++;
      const f = Math.min(1, Math.max(0, (t - ts[i - 1]) / (ts[i] - ts[i - 1])));
      return c.heights[i - 1] + (c.heights[i] - c.heights[i - 1]) * f;
    },
    at: (t, v, y) => [ax + ux * t - uz * v, y, az + uz * t + ux * v],
  };
}

const side = (a: Axis, s: number): Vec3 => [-a.uz * s, 0, a.ux * s];
/** A box with t along the bridge and v across it. */
const block = (m: Mesher, a: Axis, t: number, v: number, along: number, across: number, y0: number, y1: number, color: THREE.Color) => {
  const [x, , z] = a.at(t, v, 0);
  m.box(x, z, a.ux, a.uz, along, across, y0, y1, color);
};
const column = (m: Mesher, a: Axis, t: number, v: number, r: number, y0: number, y1: number, color: THREE.Color, segments = 12) => {
  const [x, , z] = a.at(t, v, 0);
  m.lathe(x, z, y0, [[0, r], [y1 - y0, r]], segments, color);
};

/** A river pier with pointed cutwaters up and down the stream. */
function pier(m: Mesher, a: Axis, t: number, along: number, reach: number, y0: number, y1: number, color: THREE.Color): void {
  const p = (dt: number, v: number): [number, number] => {
    const [x, , z] = a.at(t + dt, v, 0);
    return [x, z];
  };
  const h = along / 2;
  m.prism([[p(-h, -reach), p(0, -reach - along * 0.7), p(h, -reach), p(h, reach), p(0, reach + along * 0.7), p(-h, reach)]], y0, y1, color, color);
}

/** Positions of the piers: p1, p2, … if the route knows them, else evenly spaced with wider spans in the middle. */
export function pierPlaces(w0: number, w1: number, p: Record<string, number>, spans: number, grow = 0): number[] {
  if (p.p1 !== undefined) return Array.from({ length: spans - 1 }, (_, i) => p[`p${i + 1}`]);
  const weights = Array.from({ length: spans }, (_, i) => 1 + grow * (1 - Math.abs((2 * i) / Math.max(1, spans - 1) - 1)));
  const sum = weights.reduce((x, y) => x + y, 0);
  let t = w0;
  return weights.slice(0, -1).map((w) => (t += ((w1 - w0) * w) / sum));
}

/** Lamp posts along both parapets. */
function lamps(m: Mesher, a: Axis, step: number): void {
  for (let t = a.w0; t <= a.w1; t += step) {
    for (const s of [-1, 1]) {
      const y = a.deck(t) + 1.1;
      m.beam(a.at(t, s * (a.half - 0.4), y), a.at(t, s * (a.half - 0.4), y + 4), 0.18, LAMP);
      block(m, a, t, s * (a.half - 0.4), 0.55, 0.55, y + 4, y + 4.7, WHITE);
    }
  }
}

/** Parapet bands along both edges over the whole bridge, hiding the slab. */
function parapet(m: Mesher, a: Axis, below: number, above: number, color: THREE.Color, t0 = 0, t1 = a.length, offset = 0.15): void {
  const n = Math.max(1, Math.round((t1 - t0) / 12));
  for (const s of [-1, 1]) {
    const v = s * (a.half + offset);
    for (let i = 0; i < n; i++) {
      const ta = t0 + ((t1 - t0) * i) / n;
      const tb = t0 + ((t1 - t0) * (i + 1)) / n;
      m.face([a.at(ta, v, a.deck(ta) - below), a.at(tb, v, a.deck(tb) - below), a.at(tb, v, a.deck(tb) + above), a.at(ta, v, a.deck(ta) + above)], side(a, s), color);
      m.face([a.at(ta, v, a.deck(ta) + above), a.at(tb, v, a.deck(tb) + above), a.at(tb, v - s * 0.4, a.deck(tb) + above), a.at(ta, v - s * 0.4, a.deck(ta) + above)], [0, 1, 0], color);
    }
  }
}

/** Closed stone sides of the approaches over land, where the deck stands above the street. */
function approaches(m: Mesher, a: Axis, color: THREE.Color): void {
  for (const [t0, t1] of [[0, a.w0], [a.w1, a.length]]) {
    if (t1 - t0 < 1) continue;
    for (const s of [-1, 1]) {
      const v = s * (a.half - 0.05);
      m.face([a.at(t0, v, a.water), a.at(t1, v, a.water), a.at(t1, v, a.deck(t1) - 0.8), a.at(t0, v, a.deck(t0) - 0.8)], side(a, s), color);
    }
  }
  // Abutments at the water.
  for (const [t, s] of [[a.w0, 1], [a.w1, -1]]) {
    m.face([a.at(t, -a.half, a.water - 4), a.at(t, a.half, a.water - 4), a.at(t, a.half, a.deck(t) - 0.8), a.at(t, -a.half, a.deck(t) - 0.8)], [a.ux * s, 0, a.uz * s], color);
  }
}

/** Arches under the deck: Westminster, Waterloo, Blackfriars, Southwark and, with a high springing, London Bridge. */
function deckArch(m: Mesher, a: Axis, p: Record<string, number>): void {
  const spans = p.spans ?? 5;
  const thick = p.pier ?? 5;
  const color = new THREE.Color(p.color ?? 0xb9b2a2);
  const trim = new THREE.Color(p.trim ?? p.color ?? 0xb9b2a2);
  const stone = new THREE.Color(p.stone ?? 0xb9b2a2);
  const under = color.clone().multiplyScalar(0.6);
  const iron = surfaceOf(color, SURFACE.stone) === SURFACE.steel;
  const crown = p.crown ?? 1.6;
  const spring = a.water + (p.spring ?? 2);
  const reach = a.half + (p.reach ?? 0.8);
  // The middle span is the widest: spans grow by `grow` from the banks to the middle.
  const grow = p.grow ?? 0.12;
  let t = a.w0;
  [...pierPlaces(a.w0, a.w1, p, spans, grow), a.w1].forEach((end, i) => {
    const t0 = t + (i ? thick / 2 : 0);
    const t1 = end - (i < spans - 1 ? thick / 2 : 0);
    const N = 16;
    const soffit = (k: number): [number, number] => {
      const f = k / N;
      const x = t0 + (t1 - t0) * f;
      const top = a.deck(x) - crown;
      // Between a parabola and an ellipse, like most of these arches.
      const q = 1 - (2 * f - 1) ** 2;
      return [x, spring + Math.max(0, top - spring) * (0.45 * q + 0.55 * Math.sqrt(q))];
    };
    for (let k = 0; k < N; k++) {
      const [xa, ya] = soffit(k);
      const [xb, yb] = soffit(k + 1);
      for (const s of [-1, 1]) {
        const v = s * a.half;
        m.face([a.at(xa, v, ya), a.at(xb, v, yb), a.at(xb, v, a.deck(xb) - 0.5), a.at(xa, v, a.deck(xa) - 0.5)], side(a, s), color);
        // The arch ring stands out a little.
        const r = v + s * 0.25;
        const h = p.ring ?? 0.7;
        m.face([a.at(xa, r, ya), a.at(xb, r, yb), a.at(xb, r, Math.min(yb + h, a.deck(xb) - 0.5)), a.at(xa, r, Math.min(ya + h, a.deck(xa) - 0.5))], side(a, s), trim);
        if (p.ribs && k % 2 === 1) m.beam(a.at(xa, r, ya + h), a.at(xa, r, a.deck(xa) - 0.6), 0.3, trim);
      }
      m.face([a.at(xa, -a.half, ya), a.at(xb, -a.half, yb), a.at(xb, a.half, yb), a.at(xa, a.half, ya)], [0, -1, 0], under);
      if (iron) {
        // Iron arches are rows of ribs with bracing between them.
        const ribs = Math.max(3, Math.round(a.half / 1.9));
        for (let j = 0; j <= ribs; j++) {
          const v = -a.half + 0.4 + ((2 * a.half - 0.8) * j) / ribs;
          m.beam(a.at(xa, v, ya - 0.3), a.at(xb, v, yb - 0.3), 0.6, color);
        }
        if (k > 0) m.beam(a.at(xa, -a.half + 0.4, ya - 0.25), a.at(xa, a.half - 0.4, ya - 0.25), 0.3, color);
      }
    }
    if (i < spans - 1) {
      pier(m, a, end, thick, reach, a.water - 4, spring + 0.4, stone);
      block(m, a, end, 0, thick * 0.9, a.half * 2 + 0.6, spring, a.deck(end) - 0.5, stone);
      if (p.columns) {
        // Blackfriars: stout polished red granite columns on the piers carrying a pulpit.
        for (const s of [-1, 1]) {
          column(m, a, end, s * (a.half + 1.6), 1.5, spring + 0.4, a.deck(end) - 0.9, new THREE.Color(0x8c4a3c));
          block(m, a, end, s * (a.half + 1.5), thick * 0.95, 4, a.deck(end) - 0.9, a.deck(end) + 1.4, stone);
        }
      } else for (const s of [-1, 1]) block(m, a, end, s * (a.half + 0.2), thick * 0.7, 1.6, spring, a.deck(end) + 1.5, stone);
    }
    t = end;
  });
  parapet(m, a, 0.9, 1.15, trim);
  approaches(m, a, stone);
  if (p.lamps) lamps(m, a, p.lamps);
}

/** Flat girders on rows of columns: the railway bridges at Cannon Street and Blackfriars. */
function beam(m: Mesher, a: Axis, p: Record<string, number>): void {
  const spans = p.spans ?? 5;
  const color = new THREE.Color(p.color ?? 0x77806f);
  const stone = new THREE.Color(p.stone ?? 0xb0aa9c);
  const depth = p.depth ?? 2.6;
  parapet(m, a, depth, 1.2, color);
  m.face([a.at(0, -a.half, a.deck(0) - depth), a.at(a.length, -a.half, a.deck(a.length) - depth), a.at(a.length, a.half, a.deck(a.length) - depth), a.at(0, a.half, a.deck(0) - depth)], [0, -1, 0], IRON);
  // Main girders and cross beams under the deck.
  for (let k = 0; k < 6; k++) {
    const v = -a.half + 1 + ((2 * a.half - 2) * k) / 5;
    m.beam(a.at(0, v, a.deck(0) - depth - 0.35), a.at(a.length, v, a.deck(a.length) - depth - 0.35), 0.7, color);
  }
  for (let t = 5; t < a.length; t += 10) m.beam(a.at(t, -a.half + 1, a.deck(t) - depth - 0.2), a.at(t, a.half - 1, a.deck(t) - depth - 0.2), 0.4, color);
  for (let t = 4; t < a.length; t += 4) for (const s of [-1, 1]) m.beam(a.at(t, s * (a.half + 0.3), a.deck(t) - depth), a.at(t, s * (a.half + 0.3), a.deck(t) + 1), 0.25, color);
  const cols = p.cols ?? 5;
  for (const t of pierPlaces(a.w0, a.w1, p, spans)) {
    for (let k = 0; k < cols; k++) {
      const v = -a.half + 1.8 + ((2 * a.half - 3.6) * k) / (cols - 1);
      column(m, a, t, v, p.radius ?? 1.8, a.water - 4, a.deck(t) - depth - 0.8, stone, 14);
      column(m, a, t, v, (p.radius ?? 1.8) * 1.25, a.deck(t) - depth - 1.4, a.deck(t) - depth, stone, 14);
    }
    block(m, a, t, 0, 3, a.half * 2, a.deck(t) - depth - 0.5, a.deck(t) - depth + 0.2, color);
  }
  approaches(m, a, STONE_DARK);
}

/** Hungerford Bridge: lattice girders for the trains between the two white Golden Jubilee footbridges. */
function truss(m: Mesher, a: Axis, p: Record<string, number>): void {
  const spans = p.spans ?? 7;
  const rail = p.rail ?? 8;
  const iron = new THREE.Color(0x6d5f55);
  const low = -1.6;
  const high = 4.2;
  const step = 4.6;
  for (const s of [-1, 1]) {
    const v = s * rail;
    m.beam(a.at(0, v, a.deck(0) + low), a.at(a.length, v, a.deck(a.length) + low), 0.9, iron);
    m.beam(a.at(0, v, a.deck(0) + high), a.at(a.length, v, a.deck(a.length) + high), 0.8, iron);
    for (let t = a.w0; t + step <= a.w1 + 0.1; t += step) {
      m.beam(a.at(t, v, a.deck(t) + low), a.at(t + step, v, a.deck(t) + high), 0.4, iron);
      m.beam(a.at(t, v, a.deck(t) + high), a.at(t + step, v, a.deck(t) + low), 0.4, iron);
      m.beam(a.at(t, v, a.deck(t) + low), a.at(t, v, a.deck(t) + high), 0.35, iron);
    }
  }
  for (const s of [-1, 1]) {
    // Footbridge deck beside the railway.
    const v = s * (a.half - 2.4);
    for (let t = 0; t < a.length; t += 20) {
      const e = Math.min(a.length, t + 20);
      for (const [dv, dy, w] of [[0, -0.35, 0.7], [-2.3, 1.1, 0.12], [2.3, 1.1, 0.12], [-2.3, 0.1, 0.3], [2.3, 0.1, 0.3]]) {
        m.beam(a.at(t, v + dv, a.deck(t) + dy), a.at(e, v + dv, a.deck(e) + dy), w, WHITE);
      }
      m.face([a.at(t, v - 2.3, a.deck(t)), a.at(e, v - 2.3, a.deck(e)), a.at(e, v + 2.3, a.deck(e)), a.at(t, v + 2.3, a.deck(t))], [0, 1, 0], STEEL);
      m.face([a.at(t, v - 2.3, a.deck(t) - 0.3), a.at(e, v - 2.3, a.deck(e) - 0.3), a.at(e, v + 2.3, a.deck(e) - 0.3), a.at(t, v + 2.3, a.deck(t) - 0.3)], [0, -1, 0], STEEL);
    }
  }
  for (const t of pierPlaces(a.w0, a.w1, p, spans)) {
    const deck = a.deck(t);
    for (const s of [-1, 1]) column(m, a, t, s * (rail - 1), 2.1, a.water - 4, deck + low, STONE_DARK, 14);
    block(m, a, t, 0, 1.6, rail * 2, deck + low - 1.6, deck + low, iron);
    for (const s of [-1, 1]) {
      const v = s * (a.half - 2.4);
      // A slender mast leaning outwards, with a fan of rods to the deck.
      const foot = a.at(t, v + s * 1.5, a.water + 1);
      const top = a.at(t, v + s * 6.5, deck + 21);
      column(m, a, t, v + s * 1.5, 1.6, a.water - 4, a.water + 1.5, STONE, 12);
      m.beam(foot, top, 0.75, WHITE);
      m.beam(a.at(t, v - s * 2.6, deck), a.at(t, v + s * 4, deck), 0.5, WHITE);
      const span = (a.w1 - a.w0) / spans;
      for (let k = 1; k <= 5; k++) {
        for (const d of [-1, 1]) m.beam(a.at(t, v + s * 6.1, deck + 19.5 - k * 0.4), a.at(t + (d * span * k) / 10.5, v + s * 2.3, a.deck(t) + 0.1), 0.1, WHITE);
      }
      m.beam(a.at(t, v + s * 6.3, deck + 20), a.at(t, s * rail, deck + high), 0.12, WHITE);
    }
  }
  approaches(m, a, STONE_DARK);
}

/** Millennium Bridge: a thin ribbon on two Y-shaped piers, with low cables beside the deck. */
function ribbon(m: Mesher, a: Axis, p: Record<string, number>): void {
  const p1 = p.p1 ?? a.w0 + (a.w1 - a.w0) * 0.27;
  const p2 = p.p2 ?? a.w0 + (a.w1 - a.w0) * 0.7;
  const cable = (t: number): number => {
    const [e0, e1] = t < p1 ? [0, p1] : t < p2 ? [p1, p2] : [p2, a.length];
    const f = (t - e0) / (e1 - e0);
    const y0 = e0 === 0 ? -0.8 : 2;
    const y1 = e1 === a.length ? -0.8 : 2;
    return y0 + (y1 - y0) * f - 4 * f * (1 - f) * ((e1 - e0) / 144) * 2.3;
  };
  for (const t of [p1, p2]) {
    const deck = a.deck(t);
    const [x, , z] = a.at(t, 0, 0);
    m.lathe(x, z, a.water - 4, [[0, 3.6], [5, 3.2], [6.5, 1.9], [deck - a.water, 1.5]], 14, STONE);
    for (const s of [-1, 1]) m.beam(a.at(t, 0, deck - 3.6), a.at(t, s * 6.6, deck + 2), 0.9, STEEL);
  }
  for (const s of [-1, 1]) {
    for (let t = 0; t < a.length - 0.1; t += 8) {
      const e = Math.min(a.length, t + 8);
      const spread = (x: number) => 4.6 + 2 * Math.max(0, 1 - Math.min(Math.abs(x - p1), Math.abs(x - p2)) / 60);
      for (const k of [0, 0.35]) m.beam(a.at(t, s * (spread(t) - k), a.deck(t) + cable(t)), a.at(e, s * (spread(e) - k), a.deck(e) + cable(e)), 0.16, STEEL);
      m.beam(a.at(t, s * 1.8, a.deck(t) - 0.5), a.at(t, s * spread(t), a.deck(t) + cable(t)), 0.2, STEEL);
      m.beam(a.at(t, s * 2, a.deck(t) + 1.15), a.at(e, s * 2, a.deck(e) + 1.15), 0.08, STEEL);
    }
  }
  parapet(m, a, 0.5, 0.1, STEEL);
}

/** Tower Bridge without its towers, gates and piers, which come from the building parts: bascules, walkways, chains. */
function bascule(m: Mesher, a: Axis, p: Record<string, number>): void {
  const blue = new THREE.Color(0x5f9fc0);
  const deep = new THREE.Color(0x2f6590);
  const stone = new THREE.Color(0xc2b69c);
  const slate = new THREE.Color(0x5b6468);
  const towers = [p.t1 ?? 0, p.t2 ?? 0].sort((x, y) => x - y);
  const [ta, tb] = towers;
  // Bascules: the soffit rises from the piers to a thin joint in the middle.
  const g0 = ta + 10;
  const g1 = tb - 10;
  const N = 14;
  for (let k = 0; k < N; k++) {
    const x = (f: number) => g0 + (g1 - g0) * f;
    const depth = (f: number) => 1.3 + 4.2 * Math.abs(2 * f - 1) ** 1.8;
    const [f0, f1] = [k / N, (k + 1) / N];
    for (const s of [-1, 1]) {
      const v = s * (a.half + 0.1);
      m.face([a.at(x(f0), v, a.deck(x(f0)) - depth(f0)), a.at(x(f1), v, a.deck(x(f1)) - depth(f1)), a.at(x(f1), v, a.deck(x(f1)) - 0.3), a.at(x(f0), v, a.deck(x(f0)) - 0.3)], side(a, s), blue);
      m.beam(a.at(x(f0), v + s * 0.1, a.deck(x(f0)) - depth(f0)), a.at(x(f1), v + s * 0.1, a.deck(x(f1)) - depth(f1)), 0.45, WHITE);
      m.beam(a.at(x(f0), v + s * 0.1, a.deck(x(f0)) - depth(f0)), a.at(x(f0), v + s * 0.1, a.deck(x(f0)) + 1.2), 0.3, WHITE);
    }
    m.face([a.at(x(f0), -a.half, a.deck(x(f0)) - depth(f0)), a.at(x(f1), -a.half, a.deck(x(f1)) - depth(f1)), a.at(x(f1), a.half, a.deck(x(f1)) - depth(f1)), a.at(x(f0), a.half, a.deck(x(f0)) - depth(f0))], [0, -1, 0], deep);
  }
  // High-level walkways between the towers.
  const y0 = a.water + 42;
  const y1 = y0 + 4.6;
  for (const s of [-1, 1]) {
    const v = s * 7.4;
    const [e0, e1] = [ta + 6, tb - 6];
    block(m, a, (e0 + e1) / 2, v, e1 - e0, 3.4, y0 + 0.6, y1 - 0.3, new THREE.Color(0x7d99a8));
    block(m, a, (e0 + e1) / 2, v, e1 - e0, 4, y1 - 0.3, y1 + 0.2, slate);
    for (const d of [-1.9, 1.9]) {
      m.beam(a.at(e0, v + d, y0), a.at(e1, v + d, y0), 0.7, WHITE);
      m.beam(a.at(e0, v + d, y1), a.at(e1, v + d, y1), 0.6, WHITE);
      for (let t = e0; t + 4 <= e1 + 0.1; t += 4) {
        m.beam(a.at(t, v + d, y0), a.at(t + 4, v + d, y1), 0.3, blue);
        m.beam(a.at(t, v + d, y1), a.at(t + 4, v + d, y0), 0.3, blue);
      }
    }
  }
  // Side spans: stiffened chains from the abutment towers over a low point up to the main towers.
  for (const [land, main] of [[p.g1 ?? a.w0, ta], [p.g2 ?? a.w1, tb]]) {
    const dir = Math.sign(main - land);
    const start = land + dir * 5;
    const end = main - dir * 7;
    const len = Math.abs(end - start);
    const deckLow = 1.5;
    const upper = (f: number): number => {
      const lowAt = 0.34;
      return f < lowAt ? deckLow + 9 * ((lowAt - f) / lowAt) ** 1.7 : deckLow + 27 * ((f - lowAt) / (1 - lowAt)) ** 1.6;
    };
    const M = 22;
    for (const s of [-1, 1]) {
      const v = s * (a.half - 0.6);
      for (let k = 0; k < M; k++) {
        const [f0, f1] = [k / M, (k + 1) / M];
        const [x0, x1] = [start + dir * len * f0, start + dir * len * f1];
        const gap = (f: number) => 0.7 + 3.2 * Math.sin(Math.PI * (f < 0.34 ? f / 0.34 : (f - 0.34) / 0.66));
        const [u0, u1] = [a.deck(x0) + upper(f0), a.deck(x1) + upper(f1)];
        m.beam(a.at(x0, v, u0), a.at(x1, v, u1), 0.8, blue);
        m.beam(a.at(x0, v, u0 + gap(f0)), a.at(x1, v, u1 + gap(f1)), 0.8, blue);
        m.beam(a.at(x0, v, u0), a.at(x1, v, u1 + gap(f1)), 0.3, WHITE);
        m.beam(a.at(x0, v, u0 + gap(f0)), a.at(x1, v, u1), 0.3, WHITE);
        m.beam(a.at(x0, v, a.deck(x0)), a.at(x0, v, u0), 0.28, WHITE);
      }
    }
  }
  parapet(m, a, 1.4, 1.3, blue, a.w0, g0);
  parapet(m, a, 1.4, 1.3, blue, g1, a.w1);
  parapet(m, a, 0.3, 1.2, blue, g0, g1);
  approaches(m, a, stone);
}

/** The red columns of the railway bridge taken down in 1985, standing alone beside Blackfriars Bridge. */
function columns(m: Mesher, a: Axis, p: Record<string, number>): void {
  const red = new THREE.Color(0xa8352c);
  const spans = p.spans ?? 5;
  for (const t of pierPlaces(a.w0, a.w1, p, spans, 0.12)) {
    for (const v of [-a.half * 0.8, 0, a.half * 0.8]) {
      column(m, a, t, v, 1.9, a.water - 4, a.water + 2, STONE_DARK);
      column(m, a, t, v, 1.5, a.water + 2, a.deck(t) - 1.8, red);
      column(m, a, t, v, 2, a.deck(t) - 1.8, a.deck(t) - 1, WHITE);
    }
  }
}

/** Draws a crossing with one of the CITY_BRIDGE_STYLES. */
export function appendCityBridge(m: Mesher, c: Crossing): void {
  const a = axisOf(c);
  const p = c.params ?? {};
  if (c.style === 'deckArch') deckArch(m, a, p);
  else if (c.style === 'beam') beam(m, a, p);
  else if (c.style === 'truss') truss(m, a, p);
  else if (c.style === 'ribbon') ribbon(m, a, p);
  else if (c.style === 'bascule') bascule(m, a, p);
  else if (c.style === 'columns') columns(m, a, p);
}
