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
/** Thickness of the deck slab, which crossings.ts draws. */
const SLAB = 1.6;

export interface Axis {
  length: number;
  half: number;
  water: number;
  w0: number;
  w1: number;
  /** Deck height at t metres along the bridge. */
  deck(t: number): number;
  /** From t0 to t1 with every bend of the deck between them. */
  stations(t0: number, t1: number): number[];
  /** Point t along, v across (right of the direction), at height y. */
  at(t: number, v: number, y: number): Vec3;
  ux: number;
  uz: number;
}

export function axisOf(c: Crossing): Axis {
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
    stations: (t0, t1) => [t0, ...ts.filter((t) => t > t0 + 0.01 && t < t1 - 0.01), t1],
    at: (t, v, y) => [ax + ux * t - uz * v, y, az + uz * t + ux * v],
  };
}

const side = (a: Axis, s: number): Vec3 => [-a.uz * s, 0, a.ux * s];
/** A box with t along the bridge and v across it. */
export const block = (m: Mesher, a: Axis, t: number, v: number, along: number, across: number, y0: number, y1: number, color: THREE.Color) => {
  const [x, , z] = a.at(t, v, 0);
  m.box(x, z, a.ux, a.uz, along, across, y0, y1, color);
};
/** A round column, closed at both ends. */
export const column = (m: Mesher, a: Axis, t: number, v: number, r: number, y0: number, y1: number, color: THREE.Color, segments = 12) => {
  const [x, , z] = a.at(t, v, 0);
  m.lathe(x, z, y0, [[0, 0], [0, r], [y1 - y0, r], [y1 - y0, 0]], segments, color);
};

/** A river pier with pointed cutwaters up and down the stream. */
function pier(m: Mesher, a: Axis, t: number, along: number, reach: number, y0: number, y1: number, color: THREE.Color): void {
  const p = (dt: number, v: number): [number, number] => {
    const [x, , z] = a.at(t + dt, v, 0);
    return [x, z];
  };
  const h = along / 2;
  m.prism([[p(-h, -reach), p(0, -reach - along * 0.7), p(h, -reach), p(h, reach), p(0, reach + along * 0.7), p(-h, reach)]], y0, y1, color, color, true);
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
      m.beam(a.at(t, s * (a.half - 0.4), y - 1.15), a.at(t, s * (a.half - 0.4), y + 4), 0.18, LAMP);
      block(m, a, t, s * (a.half - 0.4), 0.55, 0.55, y + 4, y + 4.7, WHITE);
    }
  }
}

/** Parapets along both edges over the whole bridge, hiding the slab; closed all round. */
export function parapet(m: Mesher, a: Axis, below: number, above: number, color: THREE.Color, t0 = 0, t1 = a.length, offset = 0.15): void {
  const ts = a.stations(t0, t1);
  for (const s of [-1, 1]) {
    const v = s * (a.half + offset);
    const inner = v - s * 0.4;
    const edge = s * a.half;
    const p = (t: number, across: number, up: number) => a.at(t, across, a.deck(t) + up);
    for (let i = 1; i < ts.length; i++) {
      const [ta, tb] = [ts[i - 1], ts[i]];
      m.face([p(ta, v, -below), p(tb, v, -below), p(tb, v, above), p(ta, v, above)], side(a, s), color);
      m.face([p(ta, v, above), p(tb, v, above), p(tb, inner, above), p(ta, inner, above)], [0, 1, 0], color);
      m.face([p(ta, inner, -0.1), p(tb, inner, -0.1), p(tb, inner, above), p(ta, inner, above)], side(a, -s), color);
      m.face([p(ta, v, -below), p(tb, v, -below), p(tb, edge, -below), p(ta, edge, -below)], [0, -1, 0], color);
    }
    for (const [t, d] of [[t0, -1], [t1, 1]]) {
      m.face([p(t, v, 0), p(t, inner, 0), p(t, inner, above), p(t, v, above)], [a.ux * d, 0, a.uz * d], color);
      m.face([p(t, v, -below), p(t, edge, -below), p(t, edge, 0), p(t, v, 0)], [a.ux * d, 0, a.uz * d], color);
    }
  }
}

/** Closed stone blocks under the approaches over land, up into the slab; their sides stand `offset` beyond its edge. */
export function approaches(m: Mesher, a: Axis, color: THREE.Color, offset = -0.05): void {
  const half = a.half + offset;
  const foot = a.water - 4;
  // The outer ends stay a little inside the end of the slab.
  for (const [t0, t1] of [[Math.min(0.05, a.w0 - 0.05), a.w0], [a.w1, Math.max(a.length - 0.05, a.w1 + 0.05)]]) {
    const ts = a.stations(t0, t1);
    for (let i = 1; i < ts.length; i++) {
      const [ta, tb] = [ts[i - 1], ts[i]];
      for (const s of [-1, 1]) m.face([a.at(ta, s * half, foot), a.at(tb, s * half, foot), a.at(tb, s * half, a.deck(tb) - 0.8), a.at(ta, s * half, a.deck(ta) - 0.8)], side(a, s), color);
    }
    for (const [t, d] of [[t0, -1], [t1, 1]]) m.face([a.at(t, -half, foot), a.at(t, half, foot), a.at(t, half, a.deck(t) - 0.8), a.at(t, -half, a.deck(t) - 0.8)], [a.ux * d, 0, a.uz * d], color);
    m.face([a.at(t0, -half, foot), a.at(t1, -half, foot), a.at(t1, half, foot), a.at(t0, half, foot)], [0, -1, 0], color);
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
      // The vault stays below the slab.
      const la = Math.min(ya, a.deck(xa) - SLAB - 0.03);
      const lb = Math.min(yb, a.deck(xb) - SLAB - 0.03);
      const h = p.ring ?? 0.7;
      const ha = Math.min(ya + h, a.deck(xa) - 0.5);
      const hb = Math.min(yb + h, a.deck(xb) - 0.5);
      for (const s of [-1, 1]) {
        const v = s * (a.half + 0.06);
        m.face([a.at(xa, v, la), a.at(xb, v, lb), a.at(xb, v, a.deck(xb) - 0.5), a.at(xa, v, a.deck(xa) - 0.5)], side(a, s), color);
        // The arch ring stands out a little.
        const r = s * (a.half + 0.25);
        m.face([a.at(xa, r, la), a.at(xb, r, lb), a.at(xb, r, hb), a.at(xa, r, ha)], side(a, s), trim);
        m.face([a.at(xa, r, ha), a.at(xb, r, hb), a.at(xb, v, hb), a.at(xa, v, ha)], [0, 1, 0], trim);
        for (const [end, x, y0, y1, d] of [[i === 0 && k === 0, xa, la, ha, -1], [i === spans - 1 && k === N - 1, xb, lb, hb, 1]] as const) {
          if (end) m.face([a.at(x, v, y0), a.at(x, r, y0), a.at(x, r, y1), a.at(x, v, y1)], [a.ux * d, 0, a.uz * d], trim);
        }
        const rib = s * (a.half + 0.2);
        if (p.ribs && k % 2 === 1 && a.deck(xa) - 0.8 > ha) m.beam(a.at(xa, rib, ha - 0.05), a.at(xa, rib, a.deck(xa) - 0.6), 0.3, trim);
      }
      const wide = a.half + 0.25;
      m.face([a.at(xa, -wide, la), a.at(xb, -wide, lb), a.at(xb, wide, lb), a.at(xa, wide, la)], [0, -1, 0], under);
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
      block(m, a, end, 0, thick + 0.02, a.half * 2 + 0.6, spring, a.deck(end) - 0.5, stone);
      if (p.columns) {
        // Blackfriars: stout polished red granite columns on the piers carrying a pulpit.
        for (const s of [-1, 1]) {
          column(m, a, end, s * (a.half + 1.6), 1.5, spring + 0.3, a.deck(end) - 0.9, new THREE.Color(0x8c4a3c));
          block(m, a, end, s * (a.half + 1.5), thick * 0.95, 4, a.deck(end) - 0.9, a.deck(end) + 1.4, stone);
        }
      } else for (const s of [-1, 1]) block(m, a, end, s * (a.half + 0.2), thick * 0.7, 1.6, spring, a.deck(end) + 1.5, stone);
    }
    t = end;
  });
  parapet(m, a, 0.9, 1.15, trim);
  approaches(m, a, stone, 0.1);
  if (p.lamps) lamps(m, a, p.lamps);
}

/** Flat girders on rows of columns: the railway bridges at Cannon Street and Blackfriars. */
function beam(m: Mesher, a: Axis, p: Record<string, number>): void {
  const spans = p.spans ?? 5;
  const color = new THREE.Color(p.color ?? 0x77806f);
  const stone = new THREE.Color(p.stone ?? 0xb0aa9c);
  const depth = p.depth ?? 2.6;
  parapet(m, a, depth, 1.2, color);
  const at = (t: number, v: number, up: number) => a.at(t, v, a.deck(t) + up);
  // Underside, main girders and cross beams follow the deck between the abutments.
  const ts = a.stations(a.w0, a.w1);
  for (let i = 1; i < ts.length; i++) {
    const [ta, tb] = [ts[i - 1], ts[i]];
    m.face([at(ta, -a.half, -depth), at(tb, -a.half, -depth), at(tb, a.half, -depth), at(ta, a.half, -depth)], [0, -1, 0], IRON);
  }
  // The deck bends so little that the girders do with longer pieces.
  for (let i = 0; i < 4; i++) {
    const [ta, tb] = [i, i + 1].map((k) => a.w0 + ((a.w1 - a.w0) * k) / 4);
    for (let k = 0; k < 6; k++) {
      const v = -a.half + 1 + ((2 * a.half - 2) * k) / 5;
      m.beam(at(ta, v, -depth - 0.31), at(tb, v, -depth - 0.31), 0.7, color, false);
    }
  }
  for (let t = a.w0 + 5; t < a.w1; t += 10) m.beam(at(t, -a.half + 1, -depth - 0.2), at(t, a.half - 1, -depth - 0.2), 0.4, color, false);
  for (let t = 4; t < a.length; t += 4) for (const s of [-1, 1]) m.beam(at(t, s * (a.half + 0.25), -depth), at(t, s * (a.half + 0.25), 1), 0.25, color);
  const cols = p.cols ?? 5;
  for (const t of pierPlaces(a.w0, a.w1, p, spans)) {
    for (let k = 0; k < cols; k++) {
      const v = -a.half + 1.8 + ((2 * a.half - 3.6) * k) / (cols - 1);
      const [x, , z] = a.at(t, v, 0);
      const r = p.radius ?? 1.8;
      const top = a.deck(t) - depth - a.water + 4;
      // With a wider head.
      m.lathe(x, z, a.water - 4, [[0, 0], [0, r], [top - 1.4, r], [top - 1.4, r * 1.25], [top, r * 1.25]], 12, stone);
    }
    block(m, a, t, 0, 3, a.half * 2, a.deck(t) - depth - 0.5, a.deck(t) - depth + 0.2, color);
  }
  approaches(m, a, STONE_DARK, 0.02);
}

/** Hungerford Bridge: lattice girders for the trains between the two white Golden Jubilee footbridges. */
function truss(m: Mesher, a: Axis, p: Record<string, number>): void {
  const spans = p.spans ?? 7;
  const rail = p.rail ?? 8;
  const iron = new THREE.Color(0x6d5f55);
  const low = -1.6;
  const high = 4.2;
  const panels = Math.round((a.w1 - a.w0) / 4.6);
  const at = (t: number, v: number, up: number) => a.at(t, v, a.deck(t) + up);
  for (const s of [-1, 1]) {
    const v = s * rail;
    const ts = a.stations(a.w0, a.w1);
    for (let i = 1; i < ts.length; i++) {
      m.beam(at(ts[i - 1], v, low), at(ts[i], v, low), 0.9, iron, i === 1 || i === ts.length - 1);
      m.beam(at(ts[i - 1], v, high), at(ts[i], v, high), 0.8, iron, i === 1 || i === ts.length - 1);
    }
    for (let k = 0; k <= panels; k++) {
      const t = a.w0 + ((a.w1 - a.w0) * k) / panels;
      const e = a.w0 + ((a.w1 - a.w0) * (k + 1)) / panels;
      m.beam(at(t, v, low), at(t, v, high), 0.35, iron, false);
      if (k === panels) break;
      m.beam(at(t, v, low), at(e, v, high), 0.4, iron, false);
      m.beam(at(t, v, high), at(e, v, low), 0.4, iron, false);
    }
  }
  for (const s of [-1, 1]) {
    // Footbridge deck beside the railway, lying on the slab, with kerbs and railings.
    const v = s * (a.half - 2.4);
    const ts = a.stations(0, a.length);
    for (let i = 1; i < ts.length; i++) {
      const [t, e] = [ts[i - 1], ts[i]];
      const ends = i === 1 || i === ts.length - 1;
      for (const dv of [-2.3, 2.3]) {
        m.beam(at(t, v + dv, 1.1), at(e, v + dv, 1.1), 0.12, WHITE, ends);
        m.beam(at(t, v + dv, 0.1), at(e, v + dv, 0.1), 0.3, WHITE, ends);
        const posts = Math.max(1, Math.round((e - t) / 5));
        for (let k = i === 1 ? 0 : 1; k <= posts; k++) m.beam(at(t + ((e - t) * k) / posts, v + dv, 0.1), at(t + ((e - t) * k) / posts, v + dv, 1.1), 0.08, WHITE, false);
      }
      m.face([at(t, v - 2.3, 0.08), at(e, v - 2.3, 0.08), at(e, v + 2.3, 0.08), at(t, v + 2.3, 0.08)], [0, 1, 0], STEEL);
    }
    for (const [t, d] of [[0, -1], [a.length, 1]]) m.face([at(t, v - 2.3, 0), at(t, v + 2.3, 0), at(t, v + 2.3, 0.08), at(t, v - 2.3, 0.08)], [a.ux * d, 0, a.uz * d], STEEL);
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
    m.lathe(x, z, a.water - 4, [[0, 0], [0, 3.6], [5, 3.2], [6.5, 1.9], [deck - a.water, 1.5], [deck - a.water, 0]], 14, STONE);
    for (const s of [-1, 1]) m.beam(a.at(t, 0, deck - 4.3), a.at(t, s * 6.6, deck + 2), 0.9, STEEL);
  }
  for (const s of [-1, 1]) {
    for (let t = 0; t < a.length - 0.1; t += 8) {
      const e = Math.min(a.length, t + 8);
      const spread = (x: number) => 4.6 + 2 * Math.max(0, 1 - Math.min(Math.abs(x - p1), Math.abs(x - p2)) / 60);
      const last = e > a.length - 0.1;
      const ends = t === 0 || last;
      for (const k of [0, 0.35]) m.beam(a.at(t, s * (spread(t) - k), a.deck(t) + cable(t)), a.at(e, s * (spread(e) - k), a.deck(e) + cable(e)), 0.16, STEEL, ends);
      for (const x of last ? [t, e] : [t]) m.beam(a.at(x, s * 1.8, a.deck(x) - 0.5), a.at(x, s * spread(x), a.deck(x) + cable(x)), 0.2, STEEL);
      m.beam(a.at(t, s * 2, a.deck(t) + 1.15), a.at(e, s * 2, a.deck(e) + 1.15), 0.08, STEEL, ends);
      for (const x of last ? [t, (t + e) / 2, e] : [t, (t + e) / 2]) m.beam(a.at(x, s * 2, a.deck(x)), a.at(x, s * 2, a.deck(x) + 1.15), 0.06, STEEL, false);
    }
  }
  parapet(m, a, 0.48, 0.1, STEEL);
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
  const g0 = ta + 9.5;
  const g1 = tb - 9.5;
  const N = 14;
  for (let k = 0; k < N; k++) {
    const x = (f: number) => g0 + (g1 - g0) * f;
    const depth = (f: number) => 1.3 + 4.2 * Math.abs(2 * f - 1) ** 1.8;
    const [f0, f1] = [k / N, (k + 1) / N];
    // The sides reach below the slab also where the bascules are thinnest.
    const low = (f: number) => a.deck(x(f)) - Math.max(depth(f), SLAB + 0.03);
    const rim = (f: number) => a.deck(x(f)) - Math.max(depth(f), 1.4);
    for (const s of [-1, 1]) {
      const v = s * (a.half + 0.1);
      m.face([a.at(x(f0), v, low(f0)), a.at(x(f1), v, low(f1)), a.at(x(f1), v, a.deck(x(f1)) - 0.2), a.at(x(f0), v, a.deck(x(f0)) - 0.2)], side(a, s), blue);
      m.beam(a.at(x(f0), v + s * 0.1, rim(f0)), a.at(x(f1), v + s * 0.1, rim(f1)), 0.45, WHITE);
      for (const f of k === N - 1 ? [f0, f1] : [f0]) m.beam(a.at(x(f), v + s * 0.1, rim(f)), a.at(x(f), v + s * 0.1, a.deck(x(f)) + 1.2), 0.3, WHITE);
    }
    const w = a.half + 0.1;
    m.face([a.at(x(f0), -w, low(f0)), a.at(x(f1), -w, low(f1)), a.at(x(f1), w, low(f1)), a.at(x(f0), w, low(f0))], [0, -1, 0], deep);
    // Closed towards the piers.
    for (const [f, d] of [[0, -1], [1, 1]]) {
      if (f === (d < 0 ? f0 : f1)) m.face([a.at(x(f), -w, low(f)), a.at(x(f), w, low(f)), a.at(x(f), w, a.deck(x(f)) - 0.2), a.at(x(f), -w, a.deck(x(f)) - 0.2)], [a.ux * d, 0, a.uz * d], deep);
    }
  }
  // High-level walkways between the towers.
  const y0 = a.water + 42;
  const y1 = y0 + 4.6;
  for (const s of [-1, 1]) {
    const v = s * 7.4;
    // The ends reach into the walls of the towers.
    const [e0, e1] = [ta + 3, tb - 3];
    block(m, a, (e0 + e1) / 2, v, e1 - e0 - 0.2, 3.4, y0 + 0.6, y1 - 0.1, new THREE.Color(0x7d99a8));
    block(m, a, (e0 + e1) / 2, v, e1 - e0 - 0.1, 4, y1 - 0.2, y1 + 0.2, slate);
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
    const start = land + dir;
    const end = main - dir * 5;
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

/** Draws a crossing with one of the CITY_BRIDGE_STYLES, but for those in sydneyBridges.ts. */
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
