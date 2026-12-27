import * as THREE from 'three';
import type { Crossing } from '../route/routeFormat';
import { approaches, axisOf, block, column, parapet, type Axis } from './cityBridges';
import type { Mesher, Vec3 } from './mesher';

// The two bridges of Sydney (add-sydney-route): the Harbour Bridge, a steel arch of 503 m whose deck hangs below it in
// the middle, between two pairs of granite pylons; and Pyrmont Bridge, timber trestles with a swing span of 1902.

const STEEL = new THREE.Color(0x6a7174);
const STEEL_DARK = new THREE.Color(0x474d50);
const GRANITE = new THREE.Color(0xb7ab98);
const GRANITE_LIGHT = new THREE.Color(0xc6bba8);
const OPENING = new THREE.Color(0x3a3630);
const POLE = new THREE.Color(0xdcdedc);
const FLAG = new THREE.Color(0x27408b);
const TIMBER = new THREE.Color(0x6f5f4c);
const CREAM = new THREE.Color(0xd8d1bd);
const ROOF = new THREE.Color(0x56705f);
const PANE = new THREE.Color(0x26323a);

/** Thickness of the deck slab, which crossings.ts draws. */
const SLAB = 1.6;

/** Harbour Bridge: middles of the two pylon towers along it, half the span of the arch, and half the distance of its two trusses. */
const PYLONS = [280.4, 846.6];
const HALF_SPAN = 251.5;
const TRUSS = 15;
const PANELS = 28;
/** Length of the towers and of a span of the approaches along the bridge. */
const TOWER = 28;
const SPAN = 52;
const PYLON_TOP = 89;

const lower = (f: number) => 10 + 106 * 4 * f * (1 - f);
const upper = (f: number) => lower(f) + 18 + 39 * Math.abs(2 * f - 1) ** 2.2;

/** A granite pylon at the edge of the deck, with its arched ways and slits. */
function pylon(m: Mesher, a: Axis, t: number, v: number): void {
  const deck = a.deck(t);
  const stages: Array<[along: number, across: number, y0: number, y1: number, color: THREE.Color]> = [
    [20.4, 13, deck - 6, deck + 1.4, GRANITE],
    [19, 12, deck + 1.4, 79.5, GRANITE],
    [20.2, 13.2, 79.5, 81.2, GRANITE_LIGHT],
    [17, 10, 81.2, 86.6, GRANITE],
    [18, 11, 86.6, 87.8, GRANITE_LIGHT],
    [15.4, 8.6, 87.8, PYLON_TOP, GRANITE],
  ];
  for (const [along, across, y0, y1, color] of stages) block(m, a, t, v, along, across, y0, y1, color);
  for (const s of [-1, 1]) {
    // The way through for walkers, and tall slits above.
    block(m, a, t + s * 9.5, v, 0.3, 4.2, deck + 1.4, deck + 7.4, OPENING);
    for (const d of [-2.4, 2.4]) block(m, a, t + s * 9.5, v + d, 0.3, 1.3, 65, 76, OPENING);
    for (const d of [-5, 0, 5]) block(m, a, t + d, v + s * 6, 1.5, 0.3, 65, 76, OPENING);
  }
}

function harbourArch(m: Mesher, a: Axis): void {
  const middle = (PYLONS[0] + PYLONS[1]) / 2;
  const at = (f: number) => middle + (2 * f - 1) * HALF_SPAN;
  const node = (k: number, s: number, high: boolean): Vec3 => {
    const f = k / PANELS;
    return a.at(at(f), s * TRUSS, high ? upper(f) : lower(f));
  };
  /** Bracing between the trusses would stand in the way of the traffic. */
  const free = (k: number, high: boolean) => {
    const y = (high ? upper : lower)(k / PANELS);
    const deck = a.deck(at(k / PANELS));
    return y < deck - 3.4 || y > deck + 7.5;
  };
  for (const s of [-1, 1]) {
    for (let k = 0; k <= PANELS; k++) {
      m.beam(node(k, s, false), node(k, s, true), 1.1, STEEL, k === 0 || k === PANELS);
      const [t, y] = [at(k / PANELS), lower(k / PANELS)];
      // The deck hangs from the arch.
      if (y > a.deck(t) + 1) m.beam(a.at(t, s * TRUSS, a.deck(t) - 2.4), a.at(t, s * TRUSS, y), 0.7, STEEL, false);
      if (k === PANELS) break;
      m.beam(node(k, s, false), node(k + 1, s, false), 2.3, STEEL);
      m.beam(node(k, s, true), node(k + 1, s, true), 1.9, STEEL);
      // Diagonals fall towards the middle.
      const up = k < PANELS / 2;
      m.beam(node(k, s, up), node(k + 1, s, !up), 1, STEEL, false);
    }
  }
  for (const high of [false, true]) {
    for (let k = 0; k <= PANELS; k++) {
      if (free(k, high)) m.beam(node(k, -1, high), node(k, 1, high), 1, STEEL, false);
      if (k === PANELS || !free(k, high) || !free(k + 1, high)) continue;
      m.beam(node(k, -1, high), node(k + 1, 1, high), 0.6, STEEL, false);
      m.beam(node(k, 1, high), node(k + 1, -1, high), 0.6, STEEL, false);
    }
  }
  // Two flags on the crown.
  for (const s of [-1, 1]) {
    const top = upper(0.5);
    const [x, , z] = a.at(middle, s * TRUSS, 0);
    m.lathe(x, z, top, [[0, 0.45], [15, 0.2], [15, 0]], 8, POLE);
    m.box(x + 2.9, z, 1, 0, 5.8, 0.12, top + 11.4, top + 14.6, FLAG);
  }

  // Deck: edge girders, a dark underside, cross girders at every panel and stringers.
  parapet(m, a, SLAB - 0.05, 1.5, STEEL);
  for (const s of [-1, 1]) for (let i = 1, line = a.stations(0.05, a.length - 0.05); i < line.length; i++) {
    const [p, q] = [line[i - 1], line[i]];
    m.beam(a.at(p, s * (a.half - 0.6), a.deck(p) - SLAB - 0.6), a.at(q, s * (a.half - 0.6), a.deck(q) - SLAB - 0.6), 1.3, STEEL, i === 1 || i === line.length - 1);
  }
  const ts = a.stations(0.1, a.length - 0.1);
  for (let i = 1; i < ts.length; i++) {
    const [p, q] = [ts[i - 1], ts[i]];
    const y = (t: number) => a.deck(t) - SLAB - 0.12;
    m.face([a.at(p, -a.half, y(p)), a.at(q, -a.half, y(q)), a.at(q, a.half, y(q)), a.at(p, a.half, y(p))], [0, -1, 0], STEEL_DARK);
    for (let k = 0; k < 7; k++) {
      const v = -18 + 6 * k;
      m.beam(a.at(p, v, a.deck(p) - SLAB - 0.5), a.at(q, v, a.deck(q) - SLAB - 0.5), 0.9, STEEL, false);
    }
  }
  for (const t of [0.35, a.length - 0.35]) block(m, a, t, 0, 0.6, 2 * a.half - 0.1, a.deck(t) - 2.9, a.deck(t) - SLAB + 0.05, STEEL);
  const step = (2 * HALF_SPAN) / PANELS;
  for (let t = middle - HALF_SPAN - step * 17; t < a.length - 1; t += step) if (t > 1) m.beam(a.at(t, -a.half, a.deck(t) - 2.5), a.at(t, a.half, a.deck(t) - 2.5), 1.5, STEEL);

  // Towers with their pylons, and the blocks that carry the feet of the arch.
  for (const [i, t] of PYLONS.entries()) {
    const inward = i ? -1 : 1;
    block(m, a, t, 0, TOWER, 58, a.water - 4, a.deck(t) - 3.4, GRANITE);
    block(m, a, t, 0, TOWER - 4, 52, a.deck(t) - 3.6, a.deck(t) - 0.6, GRANITE);
    for (const y of [8, 26]) block(m, a, t, 0, TOWER + 0.8, 58.8, y, y + 1.2, GRANITE_LIGHT);
    block(m, a, t + inward * (TOWER / 2 + 4), 0, 12, 42, a.water - 4, 6.5, GRANITE);
    for (const s of [-1, 1]) {
      const foot = middle - inward * HALF_SPAN;
      block(m, a, foot - inward * 1.5, s * TRUSS, 6, 5, 6.3, 9.6, STEEL_DARK);
      pylon(m, a, t, s * 22.6);
    }
  }

  // Approaches: lattice girders from the towers to the land on pairs of granite piers.
  for (const [from, dir, end] of [[PYLONS[0] - TOWER / 2, -1, 0], [PYLONS[1] + TOWER / 2, 1, a.length]]) {
    for (let start = from; dir * (end - start) > 8; start += dir * SPAN) {
      // The last span takes a short rest with it and ends on the wall that carries the road from there on.
      const last = dir * (end - start) <= SPAN + 8;
      const stop = last ? end - dir * 0.5 : start + dir * SPAN;
      const panels = Math.max(2, Math.round(Math.abs(stop - start) / 8.6));
      const p = (k: number, s: number, high: boolean): Vec3 => {
        const t = start + ((stop - start) * k) / panels;
        return a.at(t, s * 13, a.deck(t) - (high ? 2.9 : 10.2));
      };
      for (const s of [-1, 1]) {
        for (let k = 0; k <= panels; k++) {
          m.beam(p(k, s, false), p(k, s, true), 0.7, STEEL, k === 0 || k === panels);
          if (k === panels) break;
          for (const high of [false, true]) m.beam(p(k, s, high), p(k + 1, s, high), 1.1, STEEL);
          m.beam(p(k, s, k % 2 === 0), p(k + 1, s, k % 2 === 1), 0.7, STEEL, false);
        }
      }
      for (let k = 0; k <= panels; k++) m.beam(p(k, -1, false), p(k, 1, false), 0.7, STEEL, false);
      if (last) block(m, a, end - dir * 2, 0, 3.6, 46, a.water - 4, a.deck(end) - SLAB - 0.2, GRANITE);
      else for (const s of [-1, 1]) {
        const top = a.deck(stop) - 10.6;
        block(m, a, stop, s * 13, 4.6, 7, a.water - 4, top - 2, GRANITE);
        block(m, a, stop, s * 13, 5.6, 8, top - 2.1, top, GRANITE_LIGHT);
      }
    }
  }
}

/** Pyrmont Bridge: pivot of the swing span and its half length along the bridge. */
const PIVOT = 135.8;
const SWING = 33.5;

function swing(m: Mesher, a: Axis): void {
  const y = (t: number, v: number, up: number) => a.at(t, v, a.deck(t) + up);
  // Round pier in the middle of the swing span and one under each of its ends.
  const [x, , z] = a.at(PIVOT, 0, 0);
  const under = a.deck(PIVOT) - 2.6 - a.water + 4;
  m.lathe(x, z, a.water - 4, [[0, 0], [0, 6.6], [under - 0.9, 6.4], [under - 0.9, 6.9], [under, 6.9], [under, 0]], 24, GRANITE);
  for (const s of [-1, 1]) {
    const t = PIVOT + s * (SWING + 1.6);
    block(m, a, t, 0, 3.6, 15, a.water - 4, a.deck(t) - 2.2, GRANITE);
    block(m, a, t, 0, 4.4, 15.8, a.deck(t) - 2.4, a.deck(t) - SLAB - 0.05, GRANITE_LIGHT);
  }
  // Its girders stand beside the deck and rise towards the pivot.
  const high = (t: number) => 1.5 + 2.9 * (1 - Math.abs(t - PIVOT) / SWING);
  const N = 12;
  const place = (k: number) => PIVOT - SWING + (2 * SWING * k) / N;
  for (const s of [-1, 1]) {
    const v = s * (a.half + 0.55);
    for (let k = 0; k <= N; k++) {
      const t = place(k);
      m.beam(y(t, v, -2.2), y(t, v, high(t)), 0.36, CREAM);
      if (k === N) break;
      const e = place(k + 1);
      m.beam(y(t, v, -2.2), y(e, v, -2.2), 0.6, CREAM);
      m.beam(y(t, v, high(t)), y(e, v, high(e)), 0.5, CREAM);
      const up = k < N / 2;
      m.beam(y(t, v, up ? -2.2 : high(t)), y(e, v, up ? high(e) : -2.2), 0.3, CREAM, false);
    }
  }
  for (let k = 0; k <= N; k++) m.beam(y(place(k), -a.half - 0.5, -2.1), y(place(k), a.half + 0.5, -2.1), 0.5, CREAM);
  // The cabin of the bridge master over the middle of the deck.
  for (const du of [-2.2, 2.2]) for (const s of [-1, 1]) m.beam(y(PIVOT + du, s * (a.half + 0.55), 0.2), y(PIVOT + du, s * 2.4, 6.2), 0.34, CREAM);
  const deck = a.deck(PIVOT);
  block(m, a, PIVOT, 0, 5.6, 6, deck + 6, deck + 7.2, CREAM);
  block(m, a, PIVOT, 0, 5.2, 5.6, deck + 7.2, deck + 8.7, PANE);
  block(m, a, PIVOT, 0, 5.6, 6, deck + 8.7, deck + 9.1, CREAM);
  for (const du of [-2.6, 2.6]) for (const dv of [-2.8, 0, 2.8]) block(m, a, PIVOT + du, dv, 0.3, 0.3, deck + 7.1, deck + 8.8, CREAM);
  const eave = (u: number, v: number): Vec3 => a.at(PIVOT + u * 3.6, v * 3.9, deck + 9.1);
  const corners: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  corners.forEach(([u, v], i) => {
    const [p, q] = corners[(i + 1) % 4];
    m.face([eave(u, v), eave(p, q), a.at(PIVOT, 0, deck + 11.4)], [a.ux * (u + p) - a.uz * (v + q), 1, a.uz * (u + p) + a.ux * (v + q)], ROOF);
  });
  m.face(corners.map(([u, v]) => eave(u, v)), [0, -1, 0], CREAM);

  // Timber trestles carry the rest.
  for (const [from, to] of [[a.w0, PIVOT - SWING - 3.6], [PIVOT + SWING + 3.6, a.w1]]) {
    const spans = Math.max(1, Math.round((to - from) / 11));
    for (let k = 0; k <= spans; k++) {
      const t = from + ((to - from) * k) / spans;
      const top = a.deck(t) - SLAB - 0.95;
      for (let j = 0; j < 5; j++) column(m, a, t, -a.half + 1 + ((2 * a.half - 2) * j) / 4, 0.36, a.water - 4, top, TIMBER, 8);
      block(m, a, t, 0, 0.7, 2 * a.half, top - 0.1, top + 0.55, TIMBER);
      m.beam(a.at(t, -a.half + 1, a.water + 0.8), a.at(t, a.half - 1, top - 0.4), 0.3, TIMBER);
    }
    for (let j = 0; j < 6; j++) {
      const v = -a.half + 0.8 + ((2 * a.half - 1.6) * j) / 5;
      m.beam(y(from, v, -SLAB - 0.2), y(to, v, -SLAB - 0.2), 0.5, TIMBER);
    }
  }
  // Edge beams over the slab and railings of timber.
  parapet(m, a, SLAB - 0.05, 0.2, TIMBER);
  const posts = Math.round(a.length / 2.6);
  const ts = a.stations(0, a.length);
  for (const s of [-1, 1]) {
    const v = s * (a.half - 0.1);
    for (let k = 0; k <= posts; k++) m.beam(y((a.length * k) / posts, v, 0.1), y((a.length * k) / posts, v, 1.2), 0.14, CREAM);
    for (let i = 1; i < ts.length; i++) for (const [up, size] of [[1.2, 0.16], [0.85, 0.07], [0.55, 0.07]]) m.beam(y(ts[i - 1], v, up), y(ts[i], v, up), size, CREAM);
  }
  approaches(m, a, GRANITE, 0.02);
}

export const SYDNEY_STYLES: readonly Crossing['style'][] = ['harbourArch', 'swing'];

export function appendSydneyBridge(m: Mesher, c: Crossing): void {
  if (c.style === 'harbourArch') harbourArch(m, axisOf(c));
  else swing(m, axisOf(c));
}
