import * as THREE from 'three';
import { minAreaRect } from '../route/footprint';
import type { Crossing } from '../route/routeFormat';
import { Mesher, type Vec3 } from './mesher';

/** Deck slab thickness, as in crossings.ts. */
const DECK = 1.6;

const STEEL_GREEN = new THREE.Color(0x56635a);
const STEEL_LIGHT = new THREE.Color(0xd3d6d4);
const STEEL_GREY = new THREE.Color(0x8d9499);
const CABLE = new THREE.Color(0x2f3336);
const STONE = new THREE.Color(0xa59d8b);
const CONCRETE = new THREE.Color(0xb8b4aa);
const GATE_ROOF = new THREE.Color(0x5a5f63);

/** A bridge's axis and cross-section, estimated from all its OSM ways (add-linz-landmarks L6). */
export interface BridgeAxis {
  /** Origin on the axis, unit direction along it (ux, uz), and perpendicular (vx, vz) = (-uz, ux). */
  ox: number;
  oz: number;
  ux: number;
  uz: number;
  /** Extent along the axis, metres from the origin. */
  t0: number;
  t1: number;
  /** Cross-section: centre offset and half width of all decks together. */
  vc: number;
  halfWidth: number;
  /** Deck top height at a distance t along the axis. */
  deckAt(t: number): number;
  waterLevel: number;
}

/** Principal axis of the crossings' points, with the extent and the decks' combined width. */
export function bridgeAxis(crossings: Crossing[]): BridgeAxis {
  const pts = crossings.flatMap((c) => c.points);
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const mz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  let sxx = 0;
  let sxz = 0;
  let szz = 0;
  // Weight each segment by its length, so dense vertex runs do not tilt the axis.
  for (const c of crossings) {
    for (let i = 1; i < c.points.length; i++) {
      const [ax, az] = c.points[i - 1];
      const [bx, bz] = c.points[i];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 1e-6) continue;
      sxx += (dx * dx) / len;
      sxz += (dx * dz) / len;
      szz += (dz * dz) / len;
    }
  }
  const angle = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  const ux = Math.cos(angle);
  const uz = Math.sin(angle);
  const vx = -uz;
  const vz = ux;
  let t0 = Infinity;
  let t1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  const samples: Array<[number, number]> = [];
  const pieces: Array<[t0: number, h0: number, t1: number, h1: number]> = [];
  for (const c of crossings) {
    c.points.forEach(([x, z], i) => {
      const t = (x - mx) * ux + (z - mz) * uz;
      const v = (x - mx) * vx + (z - mz) * vz;
      t0 = Math.min(t0, t);
      t1 = Math.max(t1, t);
      v0 = Math.min(v0, v - c.width / 2);
      v1 = Math.max(v1, v + c.width / 2);
      samples.push([t, c.heights[i]]);
      if (i > 0) pieces.push([...samples[samples.length - 2], t, c.heights[i]]);
    });
  }
  samples.sort((a, b) => a[0] - b[0]);
  const deckAt = (t: number) => {
    // Highest deck at t, else the nearest sample.
    let best = -Infinity;
    for (const [ta, ha, tb, hb] of pieces) {
      if (Math.min(ta, tb) > t || Math.max(ta, tb) < t) continue;
      best = Math.max(best, Math.abs(tb - ta) < 1e-6 ? Math.max(ha, hb) : ha + ((hb - ha) * (t - ta)) / (tb - ta));
    }
    if (best > -Infinity) return best;
    return samples.reduce((n, s) => (Math.abs(s[0] - t) < Math.abs(n[0] - t) ? s : n))[1];
  };
  return {
    ox: mx,
    oz: mz,
    ux,
    uz,
    t0,
    t1,
    vc: (v0 + v1) / 2,
    halfWidth: (v1 - v0) / 2,
    deckAt,
    waterLevel: Math.min(...crossings.map((c) => c.waterLevel)),
  };
}

/** World position of axis coordinates (t along, v across) at height y. */
function at(a: BridgeAxis, t: number, v: number, y: number): Vec3 {
  return [a.ox + a.ux * t - a.uz * v, y, a.oz + a.uz * t + a.ux * v];
}

/** Range along the axis over water: where the ground lies below the water level. */
export function waterSpan(a: BridgeAxis, groundAt: (x: number, z: number) => number): [number, number] | undefined {
  let first: number | undefined;
  let last: number | undefined;
  for (let t = a.t0; t <= a.t1; t += 5) {
    const [x, , z] = at(a, t, a.vc, 0);
    if (groundAt(x, z) < a.waterLevel - 0.3) {
      first ??= t;
      last = t;
    }
  }
  return first === undefined ? undefined : [first, last!];
}

type Clear = (x: number, z: number) => boolean;

/** Side girders below the deck edges, plus stone piers in the river (girder style). */
function girder(m: Mesher, a: BridgeAxis, water: [number, number] | undefined, depth: number, clear: Clear): void {
  const step = 10;
  for (const s of [-1, 1]) {
    const v = a.vc + s * (a.halfWidth - 0.3);
    for (let t = a.t0; t < a.t1; t += step) {
      const t2 = Math.min(a.t1, t + step);
      const y1 = a.deckAt(t) - DECK + 0.2;
      const y2 = a.deckAt(t2) - DECK + 0.2;
      const outer: Vec3 = [-a.uz * s, 0, a.ux * s];
      m.face([at(a, t, v, y1 - depth), at(a, t2, v, y2 - depth), at(a, t2, v, y2), at(a, t, v, y1)], outer, STEEL_GREEN);
      m.face([at(a, t, v, y1 - depth), at(a, t2, v, y2 - depth), at(a, t2, v - s * 0.6, y2 - depth), at(a, t, v - s * 0.6, y1 - depth)], [0, -1, 0], STEEL_GREEN);
    }
  }
  if (!water) return;
  for (const f of [1 / 3, 2 / 3]) {
    const t = water[0] + (water[1] - water[0]) * f;
    const [x, , z] = at(a, t, a.vc, 0);
    if (!clear(x, z)) continue;
    m.box(x, z, -a.uz, a.ux, a.halfWidth * 2 * 0.9, 5, a.waterLevel - 4, a.deckAt(t) - DECK - depth, STONE);
  }
}

/** Steel arches above the deck with hangers (arch style). */
function arches(m: Mesher, a: BridgeAxis, water: [number, number] | undefined, count: number, clear: Clear): void {
  const [w0, w1] = water ?? [a.t0 + (a.t1 - a.t0) * 0.2, a.t1 - (a.t1 - a.t0) * 0.2];
  const start = Math.max(a.t0, w0 - 15);
  const end = Math.min(a.t1, w1 + 15);
  const span = (end - start) / count;
  const rise = span / 7;
  for (let k = 0; k < count; k++) {
    const a0 = start + span * k;
    for (const s of [-1, 1]) {
      const v = a.vc + s * (a.halfWidth - 1);
      const steps = 16;
      let prev: Vec3 | undefined;
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        const t = a0 + span * f;
        const p = at(a, t, v, a.deckAt(t) + 4 * rise * f * (1 - f));
        if (prev) m.beam(prev, p, 1.4, STEEL_LIGHT);
        prev = p;
      }
      for (let t = a0 + 8; t < a0 + span - 4; t += 8) {
        const f = (t - a0) / span;
        const deck = a.deckAt(t);
        m.beam(at(a, t, v, deck), at(a, t, v, deck + 4 * rise * f * (1 - f)), 0.25, STEEL_LIGHT);
      }
    }
    // Cross ties between the two ribs near the crown.
    for (const f of [0.35, 0.5, 0.65]) {
      const t = a0 + span * f;
      const y = a.deckAt(t) + 4 * rise * f * (1 - f);
      m.beam(at(a, t, a.vc - a.halfWidth + 1, y), at(a, t, a.vc + a.halfWidth - 1, y), 0.6, STEEL_LIGHT);
    }
    // Pier under each inner arch joint, if clear of the rowing path.
    if (k > 0) {
      const [x, , z] = at(a, a0, a.vc, 0);
      if (clear(x, z)) m.box(x, z, -a.uz, a.ux, a.halfWidth * 2 * 0.8, 4, a.waterLevel - 4, a.deckAt(a0) - DECK, CONCRETE);
    }
  }
}

/** A-frame pylon at the bank with harp cables into the main and back span (cableStayed style). */
function cableStayed(m: Mesher, a: BridgeAxis, water: [number, number] | undefined, height: number, cables: number, mast: boolean, clear: Clear): void {
  const [w0, w1] = water ?? [a.t0 + 20, a.t1 - 20];
  // The pylon stands at the bank where the bridge runs on further over land.
  const leftLand = w0 - a.t0;
  const rightLand = a.t1 - w1;
  const dir = leftLand >= rightLand ? 1 : -1; // main span direction from the pylon
  let tp = dir === 1 ? w0 - 4 : w1 + 4;
  // Move the pylon away from the river until it is clear of the rowing path.
  for (let i = 0; i < 20; i++) {
    const [x, , z] = at(a, tp, a.vc, 0);
    if (clear(x, z)) break;
    tp -= dir * 5;
  }
  const deck = a.deckAt(tp);
  const apex = deck + height;
  const foot = a.waterLevel - 2;
  // A-frame with two cable planes at the deck edges, or (mast) a single mast with one central plane.
  const legV = mast ? 0 : a.halfWidth + 1.5;
  const legAt = (y: number, s: number) => a.vc + s * legV * (1 - ((y - foot) / (apex - foot)) * 0.85);
  const sides = mast ? [0] : [-1, 1];
  for (const s of sides) m.beam(at(a, tp, legAt(foot, s), foot), at(a, tp, legAt(apex, s), apex), mast ? 2 : 2.6, STEEL_GREY);
  if (!mast) {
    m.beam(at(a, tp, legAt(deck - DECK - 1, -1), deck - DECK - 1), at(a, tp, legAt(deck - DECK - 1, 1), deck - DECK - 1), 1.8, STEEL_GREY);
    m.beam(at(a, tp, legAt(apex - 2, -1), apex - 2), at(a, tp, legAt(apex - 2, 1), apex - 2), 1.4, STEEL_GREY);
  }
  const main = dir === 1 ? Math.min(a.t1, w1 + 10) - tp : tp - Math.max(a.t0, w0 - 10);
  const back = dir === 1 ? tp - a.t0 : a.t1 - tp;
  for (let k = 1; k <= cables; k++) {
    const f = k / cables;
    const y = deck + height * (0.3 + 0.62 * f);
    for (const s of sides) {
      const anchor = at(a, tp, legAt(y, s), y);
      const v = a.vc + s * (a.halfWidth - 0.5);
      const tMain = tp + dir * main * 0.92 * f;
      m.beam(anchor, at(a, tMain, v, a.deckAt(tMain)), 0.3, CABLE);
      const tBack = tp - dir * Math.min(back - 5, main * 0.92 * f * 0.45);
      if (Math.abs(tBack - tp) > 3) m.beam(anchor, at(a, tBack, v, a.deckAt(tBack)), 0.3, CABLE);
    }
  }
}

/** A single pylon at a known place with one plane of parallel cables, as the VOEST-Brücke has (fix-voest-piers). */
function mastBridge(m: Mesher, a: BridgeAxis, p: Record<string, number>, groundAt: (x: number, z: number) => number): void {
  const { mastX: x, mastZ: z, dirX: ux, dirZ: uz, thick } = p;
  const deckAt = (d: number) => a.deckAt((x + ux * d - a.ox) * a.ux + (z + uz * d - a.oz) * a.uz);
  const deck = deckAt(0);
  // Two boxes, the upper one slimmer.
  m.box(x, z, ux, uz, thick * 1.7, thick, groundAt(x, z) - 1, deck + p.cable, STEEL_GREY);
  m.box(x, z, ux, uz, thick * 1.2, thick * 0.75, deck + p.cable, deck + p.height, STEEL_GREY);
  for (const reach of [-p.towardsStart, p.towardsEnd]) for (let k = 1; k <= p.cables; k++) {
    const d = (reach * k) / p.cables;
    m.beam([x, deck + (p.cable * k) / p.cables, z], [x + ux * d, deckAt(d) + 0.3, z + uz * d], 0.4, CABLE);
  }
}

/** Main cables anchored in the slopes beyond both ends, sagging to the deck, with hangers; no pylons. */
function suspension(m: Mesher, a: BridgeAxis, rise: number, groundAt: (x: number, z: number) => number): void {
  const e0 = a.t0 - 40;
  const e1 = a.t1 + 40;
  const mid = (a.t0 + a.t1) / 2;
  const yEnd0 = a.deckAt(a.t0) + rise;
  const yEnd1 = a.deckAt(a.t1) + rise;
  const yMid = a.deckAt(mid) + 2;
  // Parabola through the two anchors and the low point at mid-span (Lagrange form).
  const y = (t: number) =>
    (yEnd0 * (t - mid) * (t - e1)) / ((e0 - mid) * (e0 - e1)) +
    (yMid * (t - e0) * (t - e1)) / ((mid - e0) * (mid - e1)) +
    (yEnd1 * (t - e0) * (t - mid)) / ((e1 - e0) * (e1 - mid));
  for (const s of [-1, 1]) {
    const v = a.vc + s * (a.halfWidth + 0.5);
    let prev: Vec3 | undefined;
    for (let t = e0; t <= e1 + 0.01; t += 10) {
      const p = at(a, t, v, y(t));
      if (prev) m.beam(prev, p, 0.9, CABLE);
      prev = p;
      if (t > a.t0 && t < a.t1 && y(t) > a.deckAt(t) + 0.6) m.beam(at(a, t, v, a.deckAt(t)), p, 0.15, CABLE);
    }
    // Anchor blocks in the slopes.
    for (const [t, yy] of [[e0, yEnd0], [e1, yEnd1]] as const) {
      const [x, , z] = at(a, t, v, 0);
      const ground = groundAt(x, z);
      m.box(x, z, a.ux, a.uz, 6, 4, Math.min(ground, yy) - 2, yy + 1, CONCRETE);
    }
  }
}

/** Gate houses on the weir crest, over the water only (weir style). */
function weir(m: Mesher, c: Crossing, spacing: number, groundAt: (x: number, z: number) => number): void {
  const r = minAreaRect(c.points.flat());
  const crest = Math.max(...c.heights);
  const width = Math.min(r.halfWidth * 2, 14);
  for (let u = -r.halfLength + spacing / 2; u < r.halfLength; u += spacing) {
    const x = r.cx + u * r.ux;
    const z = r.cz + u * r.uz;
    if (groundAt(x, z) >= c.waterLevel - 0.3) continue;
    m.box(x, z, r.ux, r.uz, 6, width, crest, crest + 7, CONCRETE);
    m.lathe(x, z, crest + 7, [[0, Math.hypot(3, width / 2) * 1.02], [2.5, 0]], 4, GATE_ROOF, Math.atan2(r.uz, r.ux) + Math.atan2(width / 2, 3));
  }
}

/**
 * Adds the structures of all styled crossings (L6). Returns the number of groups drawn.
 * `clear` says whether a point is far enough from the rowing path for a pier or pylon.
 */
export function appendBridgeStructures(m: Mesher, crossings: Crossing[], groundAt: (x: number, z: number) => number, clear: Clear): number {
  const groups = new Map<string, Crossing[]>();
  for (const c of crossings) {
    if (!c.style) continue;
    const key = c.group ?? `${c.style}:${c.name ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  for (const group of groups.values()) {
    const style = group[0].style!;
    const params = group[0].params ?? {};
    if (style === 'weir') {
      for (const c of group) weir(m, c, params.spacing ?? 24, groundAt);
      continue;
    }
    const a = bridgeAxis(group.filter((c) => !c.area));
    const water = waterSpan(a, groundAt);
    if (style === 'girder') girder(m, a, water, params.girder ?? 3, clear);
    else if (style === 'arch') arches(m, a, water, Math.max(1, Math.round(params.arches ?? 3)), clear);
    else if (style === 'cableStayed' && params.mastX !== undefined) mastBridge(m, a, params, groundAt);
    else if (style === 'cableStayed') cableStayed(m, a, water, params.pylon ?? 60, Math.max(2, Math.round(params.cables ?? 8)), (params.mast ?? 0) > 0, clear);
    else if (style === 'suspension') suspension(m, a, params.anchorRise ?? 25, groundAt);
  }
  return groups.size;
}
